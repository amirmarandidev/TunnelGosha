import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { promises as dnsLookup } from "node:dns";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createSecureContext } from "node:tls";
import { fileURLToPath } from "node:url";
import { canScanCloudflare, parseCleanScanOptions, parseScanOptions, scanSelection, startCleanIpScan, startIpScan } from "../src/scanner.mjs";
import { renderScannerPanel } from "../src/scanner-panel.mjs";
import { createTunnelServer, loadConfig, parseDotEnv } from "../src/server.mjs";
import { listenLocal, startMockDns } from "./helpers/loopback.mjs";

const fixture = (name) => new URL(`fixtures/${name}.pem`, import.meta.url);
const CA = fileURLToPath(fixture("loopback-ca"));
const IPV4 = "127.0.0.1";
const IPV6 = "::1";
const UNTRUSTED_IP = "127.0.0.2";
const MISDIRECTED_IP = "127.0.0.3";
const FORBIDDEN_IP = "127.0.0.4";
const PANEL_KEY = "PrivateScannerPanelFixture";
const RELAY_KEY = "PrivateScannerRelayFixture";
const PANEL = `/${PANEL_KEY}`;
const DNS_QUERY = "scanner=1";
const CLEAN_QUERY = `${DNS_QUERY}&tab=clean`;
const DNS_SCANNER = `${PANEL}?${DNS_QUERY}`;
const CLEAN_SCANNER = `${PANEL}?${CLEAN_QUERY}`;
const CLEAN_START = { scan_action: "start", scan_source: "manual", scan_family: "auto", scan_samples: "4" };
const DECOY = "Loopback upstream fixture";
const DEFAULT_ENV = { PUBLIC_DOMAIN: "relay.test", PANEL_KEY, RELAY_KEY, QUIET: "1" };

function request(port, path, form, headers) {
  const body = form && new URLSearchParams(form).toString();
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: IPV4, port, path, agent: false, signal: AbortSignal.timeout(5000),
      method: body == null ? "GET" : "POST",
      headers: body == null ? headers : {
        "Content-Type": "application/x-www-form-urlencoded", "Content-Length": Buffer.byteLength(body), ...headers
      }
    }, (res) => {
      let html = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { html += chunk; });
      res.once("error", reject);
      res.once("end", () => resolve({ status: res.statusCode, headers: res.headers, html }));
    });
    req.once("error", reject);
    req.end(body);
  });
}

async function startRelay(t, env) {
  const { server, shutdown } = createTunnelServer(loadConfig({ ...DEFAULT_ENV, ...env }), { updateOptions: false });
  server.listen(0, IPV4);
  await once(server, "listening");
  const { port } = server.address();
  t.after(shutdown);
  return (path, form, headers) => request(port, path, form, headers);
}

function field(html, name) {
  const input = html.match(new RegExp(`<input\\b[^>]*\\bname="${name}"[^>]*>`))?.[0];
  if (input) return input.match(/\bvalue="([^"]*)"/)?.[1];
  const text = html.match(new RegExp(`<textarea\\b[^>]*\\bname="${name}"[^>]*>([\\s\\S]*?)<\\/textarea>`))?.[1];
  if (text !== undefined) return text;
  const select = html.match(new RegExp(`<select\\b[^>]*\\bname="${name}"[^>]*>([\\s\\S]*?)<\\/select>`))?.[1];
  return select?.match(/<option value="([^"]+)" selected>/)?.[1];
}

function resultRow(html, value) {
  const row = [...html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)].find(([tr]) => tr.includes(`>${value}<`));
  assert.ok(row, `Missing scanner result for ${value}`);
  return row[0];
}

function scanForm(html, action, tab = "dns") {
  const form = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)]
    .find(([tag]) => field(tag, "scan_action") === action)?.[0];
  assert.ok(form, `Missing scanner ${action} form`);
  const attrs = form.match(/^<form\b[^>]*>/)[0];
  assert.match(attrs, /\bmethod="POST"/i);
  const url = /\baction="(\?[^"]*)"/.exec(attrs)?.[1];
  assert.ok(url, `Scanner ${action} must use a relative action`);
  const [query, fragment] = url.replaceAll("&amp;", "&").split("#");
  const params = new URLSearchParams(query);
  assert.equal(params.get("scanner"), "1");
  assert.equal(params.get("tab"), tab === "clean" ? "clean" : null);
  assert.equal(fragment, undefined);
  assert.ok(field(form, "_csrf"), `Missing CSRF token in scanner ${action} form`);
  return form;
}

function assertTabs(html, selected, lang = null) {
  const tabs = [...html.matchAll(/<a\b[^>]*class="[^"]*\bscan-nav-link\b[^"]*"[^>]*>/g)].map(([tag]) => {
    const href = /\bhref="(\?[^"]+)"/.exec(tag)?.[1];
    assert.ok(href, "Scanner tabs must link to relative URLs");
    const params = new URLSearchParams(href.replaceAll("&amp;", "&"));
    assert.equal(params.get("scanner"), "1");
    assert.equal(params.get("lang"), lang);
    const tab = params.get("tab") ?? "dns";
    assert.equal(tag.includes('aria-current="page"'), tab === selected);
    return tab;
  });
  assert.deepEqual(tabs.sort(), ["clean", "dns"]);
}

function assertPanel(res, { scripts = res.html.includes('<footer class="credit"') } = {}) {
  assert.equal(res.status, 200);
  assert.equal(res.headers["cache-control"], "no-store");
  assert.equal(res.headers["referrer-policy"], "no-referrer");
  const csp = res.headers["content-security-policy"] || "";
  assert.match(csp, /(?:^|;\s*)default-src 'none'(?:;|$)/);
  assert.match(csp, /(?:^|;\s*)form-action 'self'(?:;|$)/);
  assert.match(csp, /(?:^|;\s*)frame-ancestors 'none'(?:;|$)/);
  assert.doesNotMatch(csp, /unsafe-inline|script-src-elem/);
  assert.match(csp, /(?:^|;\s*)script-src-attr 'none'(?:;|$)/);
  const nonce = /(?:^|;\s*)style-src 'nonce-([A-Za-z0-9_-]{24})'(?:;|$)/.exec(csp)?.[1];
  assert.ok(nonce);
  assert.match(res.html, new RegExp(`<style nonce="${nonce}">`));
  if (scripts) {
    assert.match(csp, new RegExp(`(?:^|;\\s*)script-src 'nonce-${nonce}'(?:;|$)`));
    assert.deepEqual([...res.html.matchAll(/<script\b[^>]*>/gi)].map(([tag]) => tag), [`<script nonce="${nonce}">`]);
    assert.match(res.html, /navigator\.clipboard\.writeText/);
  } else {
    assert.match(csp, /(?:^|;\s*)script-src 'none'(?:;|$)/);
    assert.doesNotMatch(res.html, /<script\b/i);
  }
  assert.doesNotMatch(res.html, /<[^>]+\s(?:on[a-z]+|style)\s*=|javascript:/i);
  for (const secret of [PANEL_KEY, RELAY_KEY]) assert.ok(!res.html.includes(secret));
}

function assertRedirect(res, query) {
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, `?${query}`);
  assert.equal(res.headers["cache-control"], "no-store");
}

function scanState(html) {
  const progress = html.match(/<section\b[^>]*aria-labelledby="scan-progress-title"[^>]*>[\s\S]*?<\/section>/)?.[0];
  return progress?.match(/class="scan-badge is-([a-z]+)"/)?.[1];
}

async function waitForScan(get, path, state) {
  const end = Date.now() + 8000;
  do {
    const res = await get(path);
    assert.equal(res.status, 200);
    const current = scanState(res.html);
    if (current === state) return res;
    assert.equal(current, "running", `Scan did not reach ${state}`);
    await delay(25);
  } while (Date.now() < end);
  assert.fail(`Timed out waiting for scan state ${state}`);
}

async function startWireDoh(t, tls) {
  const media = "application/dns-message";
  const queries = [];
  let hold = true;
  const questions = new Map([1, 28].map((type) => [
    Buffer.concat([Buffer.from("000001000001000000000000", "hex"), Buffer.from("\x09localhost\x00"),
      Buffer.from([0, type, 0, 1])]).toString("base64url"), type
  ]));
  const local = await listenLocal(https.createServer(tls, (req, res) => {
    const url = new URL(req.url, "https://doh.test");
    const accept = req.headers.accept;
    const query = url.searchParams.get("dns");
    const type = questions.get(query);
    if (req.method !== "GET" || req.socket.servername !== "doh.test" || url.pathname !== "/dns-query") {
      return res.writeHead(404).end();
    }
    if (accept === "application/dns-json" && url.searchParams.get("name") === "localhost") {
      queries.push(url.searchParams.get("type"));
      if (!hold) res.writeHead(406).end();
      return;
    }
    if (accept !== media || !type || [...url.searchParams].length !== 1) return res.writeHead(400).end();
    queries.push(type);
    const question = Buffer.from(query, "base64url").subarray(12);
    const address = type === 1 ? Buffer.from([127, 0, 0, 1]) : Buffer.from("00000000000000000000000000000001", "hex");
    const header = Buffer.from("000081800001000100000000", "hex");
    const answer = Buffer.from([0xc0, 0x0c, 0, type, 0, 1, 0, 0, 0, 60, 0, address.length]);
    res.writeHead(200, { "Content-Type": media }).end(Buffer.concat([header, question, answer, address]));
  }));
  t.after(local.close);
  return { url: `https://doh.test:${local.port}/dns-query`, queries, release: () => { hold = false; } };
}

function runTests() {
  test("Section saves are isolated; TLS mode gates length and delay; DoH presets are drafts", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "tg-panel-settings-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, ".env");
    const env = { UPSTREAM_URL: "https://localhost", TLS_FRAGMENT_MODE: "off", TLS_FRAGMENT_LEN: "5-12", TLS_FRAGMENT_DELAY_MS: "3-8",
      UPSTREAM_DOH: "https://doh.test/dns-query?key=LocalPrivateDohFixture", UPSTREAM_DOH_IP: IPV4 };
    const original = Object.entries(env).map(([key, value]) => `${key}=${value}\n`).join("");
    writeFileSync(file, original);
    const send = await startRelay(t, { ...env, ENV_FILE: file });
    const get = async (query) => {
      const res = await send(`${PANEL}?${query}`);
      assertPanel(res, { scripts: !query.startsWith("section=outbound&") });
      return res.html;
    };
    const overview = await get("");
    assert.match(overview, /class="panel-page-link" aria-label="Clean IP" href="\?section=clean"/);
    assert.doesNotMatch(overview, /<form\b/);
    for (const page of ["overview", "network", "clean", "dns", "fragment", "relay", "outbound"]) {
      assert.match(overview, new RegExp(`<span class="panel-nav-icon"><svg[^>]*data-icon="${page}"[^>]*aria-hidden="true"[^>]*focusable="false"`));
    }
    assert.doesNotMatch(overview, /<bdi aria-hidden="true">0[1-7]<\/bdi>/);
    assert.doesNotMatch(overview, /<svg[^>]*(?:onload|onclick)|<use\b/);
    const direct = await get("section=outbound&mode=direct&lang=fa");
    for (const [section, control] of [["clean", "upstream_ip"], ["fragment", "tls_fragment_len"]]) {
      const link = direct.match(new RegExp(`<a class="navbtn" href="(\\?section=${section}&amp;lang=fa)">`))?.[1];
      assert.ok(link, `Outbound Direct must link to ${section} in the selected language`);
      const destination = await get(link.slice(1).replaceAll("&amp;", "&"));
      assert.match(destination, /<html lang="fa" dir="rtl">/);
      assert.match(destination, new RegExp(`name="${control}"`));
      assert.equal(field(destination, "lang"), "fa");
      if (section === "clean") assert.match(destination, /class="scan-launch" href="\?scanner=1&amp;tab=clean&amp;lang=fa"/);
    }
    const off = await get("section=fragment&lang=fa");
    assert.match(off, /href="\?section=fragment&amp;lang=fa" aria-current="page"/);
    assert.match(off, /name="tls_fragment_len"[^>]* disabled>/);
    assert.match(off, /name="tls_fragment_delay_ms"[^>]* disabled>/);
    assert.doesNotMatch(off, /name="(?:upstream_ip|upstream_doh|relay_transport|tunnel_profile)"/);
    const record = await get("section=fragment&fragment=tls-record");
    assert.match(record, /name="tls_fragment_delay_ms"[^>]* disabled>/);
    assert.doesNotMatch(record, /name="tls_fragment_len"[^>]* disabled>/);
    const both = await get("section=fragment&fragment=both");
    assert.doesNotMatch(both, /name="tls_fragment_(?:len|delay_ms)"[^>]* disabled>/);
    assert.equal(readFileSync(file, "utf8"), original);

    const save = (section, html, fields) => send(`${PANEL}?section=${section}&save=1`, { _csrf: field(html, "_csrf"), lang: "fa", ...fields });
    assertRedirect(await save("fragment", off, { tls_fragment_mode: "off", tls_fragment_len: "bad", tls_fragment_delay_ms: "bad", tunnel_profile: "video" }),
      "section=fragment&saved=ok&lang=fa");
    assert.deepEqual(parseDotEnv(file), env);
    assertRedirect(await save("fragment", record, { tls_fragment_mode: "tls-record", tls_fragment_len: "8-16", tls_fragment_delay_ms: "bad" }),
      "section=fragment&saved=ok&lang=fa");
    assert.equal(parseDotEnv(file).TLS_FRAGMENT_LEN, "8-16");
    assert.equal(parseDotEnv(file).TLS_FRAGMENT_DELAY_MS, "3-8");
    assertRedirect(await save("fragment", both, { tls_fragment_mode: "both", tls_fragment_len: "8-16", tls_fragment_delay_ms: "bad" }),
      "section=fragment&saved=invalid&lang=fa");

    const beforePresets = readFileSync(file, "utf8");
    const dns = await get("section=dns");
    assert.ok(!dns.includes("LocalPrivateDohFixture"));
    assert.doesNotMatch(dns, /name="(?:tls_fragment_mode|upstream_ips|relay_transport)"/);
    for (const [preset, url, ip] of [
      ["cloudflare", "https://cloudflare-dns.com/dns-query", "1.1.1.1"],
      ["google", "https://dns.google/dns-query", "8.8.8.8"],
      ["adguard", "https://unfiltered.adguard-dns.com/dns-query", ""]
    ]) {
      const draft = await get(`section=dns&preset=${preset}&lang=fa`);
      assert.equal(field(draft, "upstream_doh"), url);
      assert.equal(field(draft, "upstream_doh_ip"), ip);
      assert.equal(field(draft, "upstream_dns_mode"), "doh");
      assert.ok(!draft.includes("LocalPrivateDohFixture"));
    }
    assert.equal(readFileSync(file, "utf8"), beforePresets);
    const chosen = await get("section=dns&preset=google");
    assertRedirect(await save("dns", chosen, { upstream_dns_mode: field(chosen, "upstream_dns_mode"), upstream_doh: field(chosen, "upstream_doh"),
      upstream_doh_ip: field(chosen, "upstream_doh_ip") }), "section=dns&saved=ok&lang=fa");
    assert.deepEqual([parseDotEnv(file).UPSTREAM_DOH, parseDotEnv(file).UPSTREAM_DOH_IP], ["https://dns.google/dns-query", "8.8.8.8"]);
  });

  test("DNS scanner normalizes public DNS and pinned HTTPS DoH inputs", () => {
    const result = parseScanOptions(new URLSearchParams({
      scan_family: "auto", scan_catalog: "1", scan_dns: "1.1.1.1:53, [2606:4700:4700::1111]:5353",
      scan_doh: "https://dns.google/dns-query 8.8.8.8\nhttps://[2001:4860:4860::8888]/dns-query"
    }));
    assert.equal(result.family, "auto");
    assert.equal(result.catalog, true);
    assert.deepEqual(result.resolvers, ["1.1.1.1:53", "[2606:4700:4700::1111]:5353"]);
    assert.deepEqual(result.doh.map(({ url, address }) => [url.href, address]), [
      ["https://dns.google/dns-query", "8.8.8.8"], ["https://[2001:4860:4860::8888]/dns-query", "2001:4860:4860::8888"]
    ]);
    for (const fields of [
      { scan_family: "IPv6" }, { scan_dns: "10.0.0.1" }, { scan_doh: "https://dns.google/dns-query fd00::1" },
      { scan_doh: "http://dns.google/dns-query" }, { scan_doh: "https://user:pass@dns.google/dns-query" }
    ]) assert.throws(() => parseScanOptions(new URLSearchParams(fields)), undefined, JSON.stringify(fields));
  });

  test("DNS scanner checks only the requested family and skips public resolvers for an IP target", async () => {
    const cfg = loadConfig({ ...DEFAULT_ENV, UPSTREAM_URL: `https://${IPV4}`, UPSTREAM_IP: IPV4, UPSTREAM_IPS: "::1,::2" });
    const options = parseScanOptions(new URLSearchParams({ scan_family: "6", scan_catalog: "1" }));
    const calls = [];
    const job = startIpScan(cfg, options, async (address) => {
      calls.push(address);
      return address === IPV6 ? "tls" : null;
    });
    await job.done;
    assert.equal(job.state, "done");
    assert.equal(job.catalogSkipped, true);
    assert.equal(job.dnsTotal, 0);
    assert.deepEqual(calls.sort(), [IPV6, "::2"]);
    assert.equal(job.ipDone, job.ipTotal);
    assert.equal(job.ips.find(({ address }) => address === IPV6)?.ok, true);
    assert.equal(job.ips.find(({ address }) => address === "::2")?.ok, false);
  });

  test("Clean IP scanner bounds sample options, accepts only public additions, and gates Cloudflare targets", () => {
    assert.deepEqual(parseCleanScanOptions(new URLSearchParams({
      ...CLEAN_START, scan_ips: "1.0.0.1\n[2606:4700:4700:0:0:0:0:1001]"
    })), { source: "manual", family: "auto", samples: 4, ips: ["1.0.0.1", "2606:4700:4700::1001"] });
    for (const [family, samples] of [["4", 12], ["6", 24]]) {
      assert.deepEqual(parseCleanScanOptions(new URLSearchParams({
        scan_source: "cloudflare", scan_family: family, scan_samples: samples
      })), { source: "cloudflare", family, samples, ips: [] });
    }
    for (const fields of [
      { scan_source: "dns" }, { scan_family: "both" }, { scan_samples: "5" }, { scan_samples: "25" },
      ...["127.0.0.1", "100.64.0.1", "::ffff:127.0.0.1", "fd00::1", "2001:db8::1", "1.1.1.1:443"].map((scan_ips) => ({ scan_ips }))
    ]) assert.throws(() => parseCleanScanOptions(new URLSearchParams({ ...CLEAN_START, ...fields })), undefined, JSON.stringify(fields));

    const target = (UPSTREAM_URL) => loadConfig({ ...DEFAULT_ENV, UPSTREAM_URL }, { allowHttpInTests: true });
    assert.equal(canScanCloudflare(target("https://pg.workers.dev:8443")), true);
    for (const url of ["https://localhost", "https://pg.internal", "https://1.1.1.1", "https://[2606:4700::1]", "http://pg.workers.dev"]) {
      assert.equal(canScanCloudflare(target(url)), false, url);
    }
  });

  test("Clean IP results sort by measured ping, with deterministic ties and missing readings last", () => {
    const ips = [
      { id: 3, address: "2606:4700::1111", ok: true, verification: "https", ms: 18 },
      { id: 1, address: "1.1.1.1", ok: true, verification: "websocket", ms: 48 },
      { id: 2, address: "1.0.0.1", ok: true, verification: "https", ms: 18 },
      { id: 4, address: "8.8.8.8", ok: true, verification: "https", ms: null },
      { id: 5, address: "9.9.9.9", ok: false, ms: 5 }
    ];
    const base = { lang: "en", tab: "clean", job: { id: "fixture", state: "done", ips }, canImport: true };
    const addresses = (html) => [...html.matchAll(/class="scan-ip-row">\s*<th scope="row"><code dir="ltr">([^<]+)<\/code>/g)].map(([, address]) => address);
    const fast = renderScannerPanel(base);
    assert.match(fast, /aria-sort="ascending">Ping/);
    assert.match(fast, /href="\?scanner=1&amp;tab=clean#scan-ips-title" aria-current="true">Fastest first/);
    assert.deepEqual(addresses(fast), ["1.0.0.1", "2606:4700::1111", "1.1.1.1", "8.8.8.8", "9.9.9.9"]);
    const slow = renderScannerPanel({ ...base, sort: "slow", poll: false });
    assert.match(slow, /aria-sort="descending">Ping/);
    assert.match(slow, /href="\?scanner=1&amp;tab=clean&amp;poll=0&amp;sort=slow#scan-ips-title" aria-current="true">Slowest first/);
    assert.deepEqual(addresses(slow), ["1.1.1.1", "1.0.0.1", "2606:4700::1111", "8.8.8.8", "9.9.9.9"]);
    assert.match(slow, /class="scan-best">Best ping<b><bdi dir="ltr">18<\/bdi> ms/);
    assert.doesNotMatch(resultRow(slow, "9.9.9.9"), /name="scan_pick"/);
    assert.deepEqual(ips.map(({ id }) => id), [3, 1, 2, 4, 5], "Rendering must not reorder the job's data");
  });

  test("New search submits the active tab's start form from beside Close", () => {
    for (const tab of ["dns", "clean"]) for (const lang of ["en", "fa"]) {
      const base = { tab, lang, csrf: "fixture-csrf", https: true, job: { id: "fixture", state: "done", ips: [], resolvers: [] } };
      const html = renderScannerPanel(base);
      const header = html.match(/<header class="scan-head">[\s\S]*?<\/header>/)?.[0];
      assert.match(header, /<div class="scan-head-actions">\s*<button type="submit" form="scan-start-form" class="scan-button scan-primary">/);
      assert.match(header, /<\/button>\s*<a class="scan-button scan-close"/);
      const form = scanForm(html, "start", tab);
      assert.match(form, /id="scan-start-form"/);
      assert.equal(field(form, "lang"), lang);
      assert.equal(field(form, "_csrf"), "fixture-csrf");
      assert.match(renderScannerPanel({ ...base, https: false }), /form="scan-start-form" class="scan-button scan-primary" disabled/);
      for (const blocked of [{ job: { ...base.job, state: "running" } }, { busyTab: tab === "dns" ? "clean" : "dns" }]) {
        assert.doesNotMatch(renderScannerPanel({ ...base, ...blocked }), /form="scan-start-form"/);
      }
    }
  });

  test("Multiple scanner choices reject invalid rows and incompatible DNS families", () => {
    const ips = Array.from({ length: 34 }, (_, i) => ({ id: i + 1, address: `192.0.2.${i + 1}`, ok: i !== 33, ms: 35 - i }));
    const clean = { state: "done", source: "manual", ips };
    assert.equal(scanSelection(clean, "pool-selected", ["1", "3"]).UPSTREAM_IPS, "192.0.2.3,192.0.2.1");
    for (const ids of [[], ["1", "1"], ["1", "34"], ["0"], ["10", "999999"], ips.slice(0, 33).map((row) => String(row.id))]) {
      assert.equal(scanSelection(clean, "pool-selected", ids), null);
    }
    const dns = { state: "done", resolvers: [
      { id: 1, kind: "dns", status: "verified", endpoint: "1.1.1.1", verifiedFamilies: [4, 6], ms: 30 },
      { id: 2, kind: "dns", status: "verified", endpoint: "8.8.8.8", verifiedFamilies: [4], ms: 20 },
      { id: 3, kind: "dns", status: "verified", endpoint: "[2620:fe::fe]:53", verifiedFamilies: [6], ms: 10 },
      { id: 4, kind: "doh", status: "verified", verifiedFamilies: [4], ms: 5 }
    ] };
    assert.deepEqual(scanSelection(dns, "dns-selected", ["1", "2"]), {
      UPSTREAM_DNS_MODE: "custom", UPSTREAM_IP: "", UPSTREAM_FAMILY: "4", UPSTREAM_DNS: "8.8.8.8,1.1.1.1"
    });
    assert.equal(scanSelection(dns, "dns-selected", ["2", "3"]), null);
    assert.equal(scanSelection(dns, "dns-selected", ["1", "4"]), null);
  });

  test("Clean IP probes exactly four distinct addresses per Cloudflare prefix across IPv4 and IPv6", { timeout: 20000 }, async (t) => {
    const lookup = t.mock.method(dnsLookup, "lookup", async () => []);
    const fetchRanges = t.mock.method(https, "get", () => { throw new Error("Unexpected HTTPS request"); });
    const cfg = loadConfig({ ...DEFAULT_ENV, UPSTREAM_URL: "https://pg.workers.dev" });
    const options = parseCleanScanOptions(new URLSearchParams({ ...CLEAN_START, scan_source: "cloudflare" }));
    const manifests = {
      4: { ranges: ["104.16.0.0/13", "162.158.0.0/15"], source: "live" },
      6: { ranges: ["2606:4700::/32", "2a06:98c0::/29"], source: "snapshot" }
    };
    const prefixes = Object.entries(manifests).flatMap(([family, { ranges, source }]) => ranges.map((cidr) => {
      const [network, size] = cidr.split("/");
      const subnet = new BlockList();
      subnet.addSubnet(network, Number(size), `ipv${family}`);
      return { cidr, family: Number(family), source, subnet };
    }));
    const loaded = [];
    const calls = [];
    const job = startCleanIpScan(cfg, options, (address) => {
      const family = isIP(address);
      const cidr = prefixes.find((p) => p.family === family && p.subnet.check(address, `ipv${family}`))?.cidr;
      const verification = ["https", "websocket", "tls", "tcp"][calls.filter((call) => call.cidr === cidr).length];
      calls.push({ address, cidr, verification });
      return verification;
    }, { loadRanges: async (family, signal) => {
      loaded.push([family, signal instanceof AbortSignal && !signal.aborted]);
      return manifests[family];
    } });
    assert.equal(scanSelection(job, "pool"), null);
    await job.done;
    assert.equal(job.state, "done");
    assert.equal(lookup.mock.callCount(), 0, "An injected plan must not resolve the upstream hostname");
    assert.equal(fetchRanges.mock.callCount(), 0, "An injected plan must not fetch public range manifests");
    assert.deepEqual(loaded.sort(([a], [b]) => a - b), [[4, true], [6, true]]);
    assert.equal(job.ipTotal, 16);
    assert.equal(job.ipDone, 16);
    assert.equal(calls.length, 16);
    assert.equal(new Set(calls.map(({ address }) => address)).size, 16);
    assert.equal(job.ips.length, 16);
    assert.equal(job.prefixes.length, prefixes.length);
    for (const { cidr, family, source } of prefixes) {
      assert.equal(calls.filter((call) => call.cidr === cidr).length, 4, `Wrong probe count for ${cidr}`);
      assert.deepEqual(job.prefixes.find((prefix) => prefix.cidr === cidr), { cidr, family, source, total: 4, done: 4, verified: 2 });
    }
    const verified = [];
    for (const { address, cidr, verification } of calls) {
      assert.ok(cidr, `Out-of-prefix probe to ${address}`);
      const row = job.ips.find((entry) => entry.address === address);
      assert.equal(row?.prefix, cidr);
      const ok = verification === "https" || verification === "websocket";
      assert.equal(row.ok, ok, `${address} must not be verified by ${verification} alone`);
      assert.equal(row.verification, ok ? verification : null);
      if (ok) verified.push(address);
      assert.deepEqual(scanSelection(job, `pin:${row.id}`), ok ? { UPSTREAM_IP: address } : null);
    }
    const pool = scanSelection(job, "pool");
    assert.equal(pool?.UPSTREAM_DNS_MODE, "pool");
    assert.equal(pool.UPSTREAM_FAMILY, "auto");
    assert.deepEqual(pool.UPSTREAM_IPS.split(",").sort(), verified.sort());
  });

  test("Clean IP can cancel a high-depth IPv6-only plan without starting more probes", async () => {
    const cfg = loadConfig({ ...DEFAULT_ENV, UPSTREAM_URL: "https://pg.workers.dev" });
    const options = parseCleanScanOptions(new URLSearchParams({
      scan_source: "cloudflare", scan_family: "6", scan_samples: "24"
    }));
    const loaded = [];
    const probes = [];
    const job = startCleanIpScan(cfg, options, (address, signal) => {
      probes.push([isIP(address), signal]);
      job.cancel();
      return "https";
    }, { loadRanges: async (family) => {
      loaded.push(family);
      return { ranges: ["2400:cb00::/32"], source: "snapshot" };
    } });
    await job.done;
    assert.equal(job.state, "cancelled");
    assert.deepEqual(loaded, [6]);
    assert.equal(job.ipTotal, 24);
    assert.equal(job.ipDone, 0);
    assert.equal(probes.length, 1);
    assert.equal(probes[0][0], 6);
    assert.equal(probes[0][1].aborted, true);
    assert.equal(scanSelection(job, "pool"), null);
  });

  test("DNS and Clean IP keep separate results and prefill settings without applying them until Save", { timeout: 20000 }, async (t) => {
    // TLS 1.2 lets the fixture observe secureConnection before the TLS-only probe closes.
    const tls = { key: readFileSync(fixture("loopback-key")), cert: readFileSync(fixture("loopback-cert")), maxVersion: "TLSv1.2" };
    const handshakes = [];
    const requests = [];
    const probePath = "/upstream-probe";
    let holdClean = false;
    const makeUpstream = (address, headStatus, getStatus = 200) => https.createServer(tls, (req, res) => {
      const { host } = req.headers;
      const auth = Object.keys(req.headers).filter((name) => name.endsWith("authorization") || name.startsWith("x-tunnelgosha-"));
      requests.push({ address, method: req.method, url: req.url, servername: req.socket.servername, host, auth });
      if (req.url !== probePath) return res.end(DECOY);
      if (req.method === "HEAD") {
        if (holdClean && address === IPV4) return;
        return res.writeHead(headStatus).end();
      }
      const headers = getStatus === 302 ? { Location: "/do-not-follow" } : {};
      res.writeHead(req.method === "GET" ? getStatus : 400, headers).end();
    }).on("secureConnection", (sock) => handshakes.push([sock.localAddress, sock.servername]));
    const v4 = await listenLocal(makeUpstream(IPV4, 405, 302));
    t.after(v4.close);
    let hasIPv6 = true;
    try {
      const v6 = await listenLocal(makeUpstream(IPV6, 204), IPV6, v4.port);
      t.after(v6.close);
    } catch (err) {
      if (!["EAFNOSUPPORT", "EADDRNOTAVAIL", "EPROTONOSUPPORT"].includes(err.code)) throw err;
      hasIPv6 = false;
      t.diagnostic(`IPv6 loopback unavailable (${err.code}); checking IPv4-only import`);
    }
    const misdirected = await listenLocal(makeUpstream(MISDIRECTED_IP, 501, 421), MISDIRECTED_IP, v4.port);
    t.after(misdirected.close);
    const forbidden = await listenLocal(makeUpstream(FORBIDDEN_IP, 403), FORBIDDEN_IP, v4.port);
    t.after(forbidden.close);

    // Keep the localhost SAN but break its CA signature, isolating trust from name matching.
    const leaf = new X509Certificate(tls.cert).raw;
    leaf[leaf.length - 1] ^= 1;
    let untrustedDials = 0;
    let untrustedRequests = 0;
    const untrusted = await listenLocal(https.createServer({ ...tls, cert: new X509Certificate(leaf).toString() }, (_req, res) => {
      untrustedRequests++;
      res.end(DECOY);
    }).on("connection", () => { untrustedDials++; }), UNTRUSTED_IP, v4.port);
    t.after(untrusted.close);

    const dns = await startMockDns();
    t.after(dns.close);
    const backupDns = await startMockDns();
    t.after(backupDns.close);
    const doh = await startWireDoh(t, tls);
    const dir = mkdtempSync(join(tmpdir(), "tg-scanner-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const envFile = join(dir, ".env");
    const failedIps = [UNTRUSTED_IP, MISDIRECTED_IP, FORBIDDEN_IP];
    const goodIps = hasIPv6 ? [IPV4, IPV6] : [IPV4];
    const family = hasIPv6 ? "auto" : "4";
    const env = {
      UPSTREAM_URL: `https://localhost:${v4.port}${probePath}`, UPSTREAM_IP: IPV4, UPSTREAM_FAMILY: "4",
      UPSTREAM_DNS_MODE: "system", UPSTREAM_DNS: `${IPV4}:${dns.port},${IPV4}:${backupDns.port}`,
      UPSTREAM_DOH: doh.url, UPSTREAM_DOH_IP: IPV4, UPSTREAM_IPS: [...failedIps, ...goodIps.slice(1)].join(",")
    };
    const original = Object.entries(env).map(([key, value]) => `${key}=${value}\n`).join("");
    writeFileSync(envFile, original);
    const send = await startRelay(t, { ...env, ENV_FILE: envFile });
    const liveRoute = async () => {
      const res = await send("/_tg_relay_ping", null, { "X-TunnelGosha-Auth": RELAY_KEY });
      assert.equal(res.status, 200);
      const { dnsMode, upstreamFamily } = JSON.parse(res.html);
      return [dnsMode, upstreamFamily];
    };

    const decoy = await send("/incorrect-panel-key?scanner=1");
    assert.equal(decoy.status, 200);
    assert.equal(decoy.html, DECOY);
    assert.equal(decoy.headers.refresh, undefined);
    const main = await send(PANEL);
    assertPanel(main);
    assert.match(main.html, /class="panel-page-link" aria-label="IP Scanner" href="\?scanner=1"[^>]*><span class="panel-nav-icon"><svg[^>]*data-icon="search"[^>]*aria-hidden="true"[\s\S]*?<\/svg><\/span>IP Scanner<\/a>/);
    assert.match((await send(`${PANEL}?section=clean&lang=fa`)).html, /class="scan-launch"[^>]*href="\?scanner=1&amp;tab=clean&amp;lang=fa"/);
    assert.doesNotMatch(main.html, /id="ip-scanner"/);

    const english = await send(DNS_SCANNER);
    assertPanel(english);
    assertTabs(english.html, "dns");
    assert.equal(english.headers.refresh, undefined);
    assert.match(english.html, /id="ip-scanner"[^>]+role="dialog"[^>]+aria-modal="true"[^>]+lang="en" dir="ltr"/);
    assert.match(english.html, /<h2[^>]*>IP Scanner<\/h2>/);
    const persian = await send(`${DNS_SCANNER}&lang=fa`);
    assertPanel(persian);
    assertTabs(persian.html, "dns", "fa");
    assert.match(persian.html, /id="ip-scanner"[^>]+lang="fa" dir="rtl"/);
    assert.match(persian.html, /<h2[^>]*>\u0627\u0633\u06a9\u0646\u0631 \u0622\u06cc\u200c\u067e\u06cc<\/h2>/);
    assert.match(persian.html, /href="\?section=dns&amp;lang=fa"/);
    const startForm = scanForm(persian.html, "start");
    assert.equal(field(startForm, "lang"), "fa");
    assert.match(startForm, /name="scan_family">\s*<option value="auto"/);
    assert.match(startForm, /name="scan_dns"/);
    assert.match(startForm, /name="scan_doh"/);
    assert.doesNotMatch(persian.html, /name="scan_(?:ips|source|samples)"|id="scan-ips-title"/);
    const scanDns = (fields) => send(DNS_SCANNER, { _csrf: field(startForm, "_csrf"), lang: "fa", ...fields });

    const idleClean = await send(`${CLEAN_SCANNER}&lang=fa`);
    assertPanel(idleClean);
    assertTabs(idleClean.html, "clean", "fa");
    assert.equal(scanState(idleClean.html), undefined);
    assert.doesNotMatch(idleClean.html, /name="scan_(?:dns|doh|catalog)"/);
    const cleanStartForm = scanForm(idleClean.html, "start", "clean");
    assert.match(cleanStartForm, /name="scan_source" value="manual"[^>]*\bchecked>/);
    assert.match(cleanStartForm, /name="scan_source" value="cloudflare"[^>]*\bdisabled>/);
    assert.match(cleanStartForm, /name="scan_samples">\s*<option value="4"[^>]*>[^<]*<\/option><option value="12"[^>]*>[^<]*<\/option><option value="24"/);
    assert.match(cleanStartForm, /name="scan_ips"/);
    const scanClean = (fields, paused = false) => send(`${CLEAN_SCANNER}${paused ? "&poll=0" : ""}`, {
      _csrf: field(cleanStartForm, "_csrf"), lang: "fa", ...fields
    });

    const start = { scan_action: "start", scan_family: "auto", scan_catalog: "1" };
    assertRedirect(await scanDns({ ...start, _csrf: "wrong-token" }), `${DNS_QUERY}&scan_message=csrf&lang=fa`);
    for (const fields of [{ scan_ips: "1.1.1.1" }, { scan_dns: "[::1]:5353" }, { scan_doh: "https://[::1]/dns-query" }]) {
      assertRedirect(await scanDns({ ...start, ...fields }), `${DNS_QUERY}&scan_message=invalid&lang=fa`);
    }
    assertRedirect(await scanClean({ ...CLEAN_START, _csrf: "wrong-token" }), `${CLEAN_QUERY}&scan_message=csrf&lang=fa`);
    assertRedirect(await scanClean({ ...CLEAN_START, scan_ips: IPV4 }), `${CLEAN_QUERY}&scan_message=invalid&lang=fa`);
    assertRedirect(await scanClean({ ...CLEAN_START, scan_source: "cloudflare" }), `${CLEAN_QUERY}&scan_message=invalid&lang=fa`);

    assertRedirect(await scanDns(start), `${DNS_QUERY}&lang=fa`);
    const running = await send(`${DNS_SCANNER}&lang=fa`);
    assert.match(running.headers.refresh, /^\d+;\s*url=\?scanner=1&lang=fa$/);
    assert.match(running.html, /<progress[^>]+aria-labelledby="scan-dns-progress"/);
    const paused = await send(`${DNS_SCANNER}&poll=0`);
    assert.equal(paused.headers.refresh, undefined);
    assert.equal(scanState(paused.html), "running");
    assert.match(paused.html, /Check progress/);
    assert.doesNotMatch(paused.html, /name="scan_pick"/);
    const cancelForm = scanForm(running.html, "cancel");
    const runningJob = field(cancelForm, "scan_job");
    assert.ok(runningJob);
    assert.equal(field(scanForm(paused.html, "cancel"), "scan_job"), runningJob);
    assertRedirect(await scanDns(start), `${DNS_QUERY}&scan_message=busy&lang=fa`);

    const cleanWhileDnsRuns = await send(`${CLEAN_SCANNER}&lang=fa`);
    assert.equal(cleanWhileDnsRuns.headers.refresh, undefined);
    assert.equal(scanState(cleanWhileDnsRuns.html), undefined);
    assert.match(cleanWhileDnsRuns.html, /id="scan-busy-note"[\s\S]*?href="\?scanner=1&amp;lang=fa"/);
    assert.doesNotMatch(cleanWhileDnsRuns.html, /name="scan_(?:action|job|pick)"|id="scan-resolvers-title"/);
    assertRedirect(await scanClean(CLEAN_START), `${CLEAN_QUERY}&scan_message=busy&lang=fa`);
    const dnsCancel = { scan_action: "cancel", scan_job: runningJob, _csrf: field(cancelForm, "_csrf") };
    assertRedirect(await scanClean(dnsCancel), `${CLEAN_QUERY}&scan_message=expired&lang=fa`);
    assert.equal(field(scanForm((await send(DNS_SCANNER)).html, "cancel"), "scan_job"), runningJob);
    assertRedirect(await scanDns(dnsCancel), `${DNS_QUERY}&lang=fa`);
    const cancelled = await waitForScan(send, DNS_SCANNER, "cancelled");
    assert.equal(cancelled.headers.refresh, undefined);
    assert.doesNotMatch(cancelled.html, /name="scan_pick"/);
    assertRedirect(await scanDns({ scan_action: "import", scan_job: runningJob, scan_pick: "doh" }), `${DNS_QUERY}&scan_message=expired&lang=fa`);

    doh.release();
    handshakes.length = 0;
    const beforeProbe = doh.queries.length;
    assertRedirect(await scanDns(start), `${DNS_QUERY}&lang=fa`);
    const finished = await waitForScan(send, DNS_SCANNER, "done");
    assertPanel(finished);
    assert.equal(finished.headers.refresh, undefined);
    assert.doesNotMatch(finished.html, /id="scan-ips-title"|name="scan_ips"|name="scan_pick" value="(?:pool|pin:\d+)"/);
    assert.ok(!/<bdi>(?:Cloudflare|Google Public DNS)<\/bdi>/.test(finished.html), "A local host must not use public catalog resolvers");
    assert.ok(dns.queries.some(({ name, type }) => name === "localhost" && type === 1));
    assert.ok(dns.queries.some(({ name, type }) => name === "localhost" && type === 28));
    assert.deepEqual(new Set(doh.queries.slice(beforeProbe)), new Set(["A", "AAAA", 1, 28]));
    for (const ip of goodIps) {
      assert.ok(handshakes.some(([address, sni]) => address === ip && sni === "localhost"), `DNS verification never reached ${ip}`);
    }
    assert.ok(untrustedDials > 0, "Scanner never dialed the untrusted certificate fixture");
    assert.match(resultRow(finished.html, "Configured DNS"), /class="scan-badge is-verified"/);
    const dohRow = resultRow(finished.html, "Configured DoH");
    assert.match(dohRow, /class="scan-badge is-verified"/);
    assert.ok(dohRow.includes(`>${new URL(doh.url).origin}`));
    assert.ok(!dohRow.includes("/dns-query"));
    assert.doesNotMatch(dohRow, /name="scan_selected"/);

    const dnsImport = scanForm(finished.html, "import");
    const dnsJob = field(dnsImport, "scan_job");
    assert.ok(dnsJob && dnsJob !== runningJob);
    const importPick = (form, pick) => ({
      scan_action: "import", scan_job: field(form, "scan_job"), scan_pick: pick, _csrf: field(form, "_csrf")
    });
    const picked = (form, pick, ids) => new URLSearchParams([
      ...Object.entries({ ...importPick(form, pick), lang: "fa" }), ...ids.map((id) => ["scan_selected", id])
    ]);
    assertRedirect(await scanDns(importPick(dnsImport, "pool")), `${DNS_QUERY}&scan_message=invalid&lang=fa`);

    holdClean = true;
    assertRedirect(await scanClean(CLEAN_START), `${CLEAN_QUERY}&lang=fa`);
    const cleanRunning = await send(`${CLEAN_SCANNER}&lang=fa`);
    assert.match(cleanRunning.headers.refresh, /^\d+;\s*url=\?scanner=1&tab=clean&lang=fa$/);
    const cleanPaused = await send(`${CLEAN_SCANNER}&poll=0`);
    assert.equal(cleanPaused.headers.refresh, undefined);
    assert.equal(scanState(cleanPaused.html), "running");
    assert.match(cleanPaused.html, /href="\?scanner=1&amp;tab=clean&amp;poll=0"><svg[^>]*data-icon="refresh"[\s\S]*?<\/svg>Check progress<\/a>/);
    assert.doesNotMatch(cleanPaused.html, /name="scan_pick"|id="scan-resolvers-title"/);
    const cleanCancel = scanForm(cleanPaused.html, "cancel", "clean");
    const cleanRunningJob = field(cleanCancel, "scan_job");
    assert.ok(cleanRunningJob && cleanRunningJob !== dnsJob);
    assert.equal(field(scanForm(cleanRunning.html, "cancel", "clean"), "scan_job"), cleanRunningJob);

    const dnsWhileCleanRuns = await send(DNS_SCANNER);
    assert.equal(dnsWhileCleanRuns.headers.refresh, undefined);
    assert.equal(scanState(dnsWhileCleanRuns.html), "done");
    assert.match(dnsWhileCleanRuns.html, /id="scan-busy-note"[\s\S]*?href="\?scanner=1&amp;tab=clean"/);
    assert.doesNotMatch(dnsWhileCleanRuns.html, /name="scan_action" value="(?:start|cancel)"|id="scan-ips-title"/);
    assert.equal(field(scanForm(dnsWhileCleanRuns.html, "import"), "scan_job"), dnsJob);
    assertRedirect(await scanDns(start), `${DNS_QUERY}&scan_message=busy&lang=fa`);
    assertRedirect(await scanClean(CLEAN_START), `${CLEAN_QUERY}&scan_message=busy&lang=fa`);
    const cancelClean = { scan_action: "cancel", scan_job: cleanRunningJob, _csrf: field(cleanCancel, "_csrf") };
    assertRedirect(await scanDns(cancelClean), `${DNS_QUERY}&scan_message=expired&lang=fa`);
    assertRedirect(await scanClean({ ...cancelClean, scan_job: dnsJob }), `${CLEAN_QUERY}&scan_message=expired&lang=fa`);
    assertRedirect(await scanClean({ ...cancelClean, _csrf: "wrong-token" }), `${CLEAN_QUERY}&scan_message=csrf&lang=fa`);
    assertRedirect(await scanClean(cancelClean, true), `${CLEAN_QUERY}&poll=0&lang=fa`);
    const cleanCancelled = await waitForScan(send, CLEAN_SCANNER, "cancelled");
    assert.equal(cleanCancelled.headers.refresh, undefined);
    assert.doesNotMatch(cleanCancelled.html, /name="scan_pick"/);
    assertRedirect(await scanClean({ scan_action: "import", scan_job: cleanRunningJob, scan_pick: "pool" }), `${CLEAN_QUERY}&scan_message=expired&lang=fa`);

    holdClean = false;
    const beforeClean = requests.length;
    const beforeUntrusted = untrustedDials;
    assertRedirect(await scanClean(CLEAN_START), `${CLEAN_QUERY}&lang=fa`);
    const cleanDone = await waitForScan(send, CLEAN_SCANNER, "done");
    assertPanel(cleanDone);
    assert.equal(cleanDone.headers.refresh, undefined);
    assert.doesNotMatch(cleanDone.html, /id="scan-resolvers-title"|name="scan_pick" value="(?:dns|doh)[:"]|class="scan-evidence">TLS</);
    const cleanRequests = requests.slice(beforeClean);
    const expectedMethods = new Map([[IPV4, ["HEAD", "GET"]], [MISDIRECTED_IP, ["HEAD", "GET"]], [FORBIDDEN_IP, ["HEAD"]]]);
    if (hasIPv6) expectedMethods.set(IPV6, ["HEAD"]);
    assert.equal(cleanRequests.length, hasIPv6 ? 6 : 5);
    for (const [address, methods] of expectedMethods) {
      assert.deepEqual(cleanRequests.filter((req) => req.address === address), methods.map((method) => ({
        address, method, url: probePath, servername: "localhost", host: `localhost:${v4.port}`, auth: []
      })));
    }
    assert.ok(untrustedDials > beforeUntrusted, "Clean IP never dialed the same-name untrusted certificate fixture");
    assert.equal(untrustedRequests, 0, "Untrusted TLS must fail before any HTTP request");
    for (const ip of goodIps) {
      const row = resultRow(cleanDone.html, ip);
      assert.match(row, /class="scan-badge is-verified"/);
      assert.match(row, /class="scan-evidence">HTTPS<\/small>/);
      assert.match(row, /name="scan_pick" value="pin:\d+"[^>]*formaction="\?scanner=1&amp;tab=clean#p-ip-en"/s);
      assert.match(row, /type="checkbox" name="scan_selected"/);
    }
    for (const ip of failedIps) {
      const row = resultRow(cleanDone.html, ip);
      assert.match(row, /class="scan-badge is-failed"/);
      assert.doesNotMatch(row, /name="scan_(?:pick|selected)"|class="scan-evidence"/);
    }
    const cleanImport = scanForm(cleanDone.html, "import", "clean");
    const cleanJob = field(cleanImport, "scan_job");
    assert.ok(cleanJob && cleanJob !== cleanRunningJob && cleanJob !== dnsJob);
    assert.equal(field(scanForm((await send(DNS_SCANNER)).html, "import"), "scan_job"), dnsJob);
    assert.equal(field(scanForm((await send(CLEAN_SCANNER)).html, "import", "clean"), "scan_job"), cleanJob);
    assertRedirect(await scanDns(importPick(cleanImport, "doh")), `${DNS_QUERY}&scan_message=expired&lang=fa`);
    assertRedirect(await scanDns(importPick(dnsImport, "pin:1")), `${DNS_QUERY}&scan_message=invalid&lang=fa`);
    assertRedirect(await scanClean(importPick(dnsImport, "pool")), `${CLEAN_QUERY}&scan_message=expired&lang=fa`);
    assertRedirect(await scanClean({ ...importPick(cleanImport, "pool"), _csrf: "wrong-token" }), `${CLEAN_QUERY}&scan_message=csrf&lang=fa`);
    // The pin is row 1; the next three configured addresses failed TLS, HTTP 421, or HTTP 403.
    for (const pick of ["doh", "pin", "pin:2", "pin:3", "pin:4", "pool:1"]) {
      assertRedirect(await scanClean(importPick(cleanImport, pick)), `${CLEAN_QUERY}&scan_message=invalid&lang=fa`);
    }

    const copy = async (path, importForm, pick, mode, expectedFamily, selected = []) => {
      assert.ok(importForm.includes(`name="scan_pick" value="${pick}"`), `Missing one-click prefill for ${pick}`);
      const res = await send(path, picked(importForm, pick, selected));
      assertPanel(res);
      assert.doesNotMatch(res.html, /id="ip-scanner"/);
      assert.equal(field(res.html, "upstream_dns_mode"), mode);
      assert.equal(field(res.html, "upstream_family"), expectedFamily);
      assert.equal(field(res.html, "upstream_ip"), "");
      assert.deepEqual(await liveRoute(), ["pinned", "4"]);
      assert.equal(readFileSync(envFile, "utf8"), original);
      return res.html;
    };
    const pool = await copy(CLEAN_SCANNER, cleanImport, "pool", "pool", family);
    assert.deepEqual(field(pool, "upstream_ips").split(",").sort(), goodIps.slice().sort());
    const pickedIps = goodIps.map((ip) => field(resultRow(cleanDone.html, ip), "scan_selected"));
    assert.ok(pickedIps.every(Boolean));
    assertRedirect(await send(CLEAN_SCANNER, picked(cleanImport, "pool-selected", [])), `${CLEAN_QUERY}&scan_message=selection&lang=fa`);
    assertRedirect(await send(CLEAN_SCANNER, picked(cleanImport, "pool-selected", [...pickedIps, "2"])), `${CLEAN_QUERY}&scan_message=selection&lang=fa`);
    const chosenPool = await copy(CLEAN_SCANNER, cleanImport, "pool-selected", "pool", family, pickedIps);
    assert.deepEqual(field(chosenPool, "upstream_ips").split(",").sort(), goodIps.slice().sort());

    const sortedQuery = `${CLEAN_QUERY}&poll=0&sort=slow&lang=fa`;
    const sortedPath = `${PANEL}?${sortedQuery}`;
    const beforeSort = requests.length;
    const sorted = await send(sortedPath);
    assertPanel(sorted);
    assert.match(sorted.html, /aria-sort="descending"/);
    assert.equal(requests.length, beforeSort, "Sorting must not launch another scan");
    const chosen = goodIps.at(-1);
    const pick = resultRow(sorted.html, chosen).match(/name="scan_pick" value="(pin:\d+)"/)?.[1];
    assert.ok(pick);
    const sortedForm = scanForm(sorted.html, "import", "clean");
    const preview = await send(sortedPath, { ...importPick(sortedForm, pick), lang: "fa" });
    assertPanel(preview);
    assert.doesNotMatch(preview.html, /id="ip-scanner"/);
    assert.match(preview.html, /id="p-ip-fa"[^>]* autofocus aria-describedby="p-ip-fa-note"/s);
    assert.match(preview.html, /href="\?scanner=1&amp;tab=clean&amp;poll=0&amp;sort=slow&amp;lang=fa#scan-ips-title"/);
    assert.equal(field(preview.html, "upstream_ip"), chosen);
    assert.doesNotMatch(preview.html, /name="upstream_(?:ips|dns_mode|family)"/);
    assert.deepEqual(await liveRoute(), ["pinned", "4"]);
    assert.equal(readFileSync(envFile, "utf8"), original);

    const dnsEndpoints = env.UPSTREAM_DNS.split(",");
    const pickedDns = dnsEndpoints.map((address) => field(resultRow(finished.html, address), "scan_selected"));
    assert.ok(pickedDns.every(Boolean));
    const autoDns = await copy(DNS_SCANNER, dnsImport, "dns", "custom", "4");
    assert.deepEqual(field(autoDns, "upstream_dns").split(",").sort(), dnsEndpoints.slice().sort());
    const chosenDns = await copy(DNS_SCANNER, dnsImport, "dns-selected", "custom", "4", pickedDns);
    assert.deepEqual(field(chosenDns, "upstream_dns").split(",").sort(), dnsEndpoints.slice().sort());
    const dohCopy = await copy(DNS_SCANNER, dnsImport, "doh", "doh", family);
    assert.equal(field(dohCopy, "upstream_doh"), doh.url);
    assert.equal(field(dohCopy, "upstream_doh_ip"), IPV4);

    const save = (preview, ...fields) => {
      const action = preview.match(/<form method="POST" action="(\?[^"#]+)"/)?.[1];
      assert.ok(action);
      return send(`${PANEL}${action.replaceAll("&amp;", "&")}`, Object.fromEntries(
        ["_csrf", "lang", "upstream_dns_mode", "upstream_family", "upstream_ip", ...fields]
          .map((name) => [name, field(preview, name)]).filter(([, value]) => value !== undefined)
      ));
    };
    assertRedirect(await save(dohCopy, "upstream_doh", "upstream_doh_ip"), "section=dns&saved=ok&lang=fa");
    assert.deepEqual(await liveRoute(), ["doh", family]);
    const persisted = loadConfig({ ...DEFAULT_ENV, ...parseDotEnv(envFile) });
    assert.deepEqual([
      persisted.upstreamDnsMode, persisted.upstreamFamily, persisted.upstreamIp, persisted.upstreamDoh.href, persisted.upstreamDohIp
    ], ["doh", family, "", doh.url, IPV4]);
    const beforeRelay = doh.queries.length;
    const routed = await send("/");
    assert.equal(routed.status, 200);
    assert.equal(routed.html, DECOY);
    assert.deepEqual(new Set(doh.queries.slice(beforeRelay)), new Set(hasIPv6 ? ["A", "AAAA", 1, 28] : ["A", 1]));
    assertRedirect(await scanDns(importPick(dnsImport, "doh")), `${DNS_QUERY}&scan_message=expired&lang=fa`);
    assertRedirect(await scanClean(importPick(cleanImport, "pool")), `${CLEAN_QUERY}&scan_message=expired&lang=fa`);
    assertRedirect(await save(chosenDns, "upstream_dns"), "section=dns&saved=ok&lang=fa");
    assert.deepEqual(await liveRoute(), ["custom", "4"]);
    assert.deepEqual(parseDotEnv(envFile).UPSTREAM_DNS.split(",").sort(), dnsEndpoints.slice().sort());
    assertRedirect(await save(chosenPool, "upstream_ips"), "section=clean&saved=ok&lang=fa");
    assert.deepEqual(await liveRoute(), ["pool", family]);
    assert.deepEqual(parseDotEnv(envFile).UPSTREAM_IPS.split(",").sort(), goodIps.slice().sort());
    const beforePin = parseDotEnv(envFile);
    assertRedirect(await save(preview.html), "section=clean&saved=ok&lang=fa");
    assert.deepEqual(await liveRoute(), ["pinned", family]);
    assert.deepEqual(parseDotEnv(envFile), { ...beforePin, UPSTREAM_IP: chosen });
  });

  test("Clean IP sends the configured SNI and rejects a trusted certificate for another hostname", { timeout: 10000 }, async (t) => {
    const host = "wrong-name.test";
    // Keep a real TLS connection without resolving the intentionally mismatched hostname externally.
    t.mock.method(dnsLookup, "lookup", async () => [{ address: IPV4, family: 4 }]);
    const tls = { key: readFileSync(fixture("loopback-key")), cert: readFileSync(fixture("loopback-cert")) };
    const context = createSecureContext(tls);
    const names = [];
    let httpRequests = 0;
    const upstream = await listenLocal(https.createServer({
      ...tls, SNICallback: (name, cb) => { names.push(name); cb(null, context); }
    }, (_req, res) => {
      httpRequests++;
      res.end(DECOY);
    }));
    t.after(upstream.close);
    const send = await startRelay(t, { UPSTREAM_URL: `https://${host}:${upstream.port}`, UPSTREAM_IP: IPV4 });
    const modal = await send(CLEAN_SCANNER);
    const csrf = field(scanForm(modal.html, "start", "clean"), "_csrf");
    assertRedirect(await send(CLEAN_SCANNER, { ...CLEAN_START, scan_family: "4", _csrf: csrf }), CLEAN_QUERY);
    const rejected = await waitForScan(send, CLEAN_SCANNER, "done");
    assert.deepEqual(names, [host], "The actual ClientHello must use the configured hostname");
    assert.equal(httpRequests, 0, "A mismatched hostname must fail before HTTP");
    assert.match(resultRow(rejected.html, IPV4), /class="scan-badge is-failed"/);
    assert.doesNotMatch(rejected.html, /name="scan_pick"/);
  });
}

if (process.env.NODE_EXTRA_CA_CERTS === CA) {
  runTests();
} else {
  // Node reads the extra trust store only at process startup.
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
    env: { ...process.env, NODE_EXTRA_CA_CERTS: CA }, stdio: "inherit"
  });
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
}
