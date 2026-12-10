import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { createTunnelServer, loadConfig, parseDotEnv } from "../src/server.mjs";
import { listenLocal, startMockProxy } from "./helpers/loopback.mjs";

const LOOPBACK = "127.0.0.1";
const DOMAIN = "relay.test";
const PANEL_KEY = "PrivateOutboundPanelFixture";
const RELAY_KEY = "PrivateOutboundRelayFixture";
const PANEL = `/${PANEL_KEY}`;
const fixture = (name) => fs.readFileSync(new URL(`./fixtures/${name}.pem`, import.meta.url));
const TEST_CA = fileURLToPath(new URL("./fixtures/loopback-ca.pem", import.meta.url));
const CERTIFICATES = { key: fixture("loopback-key"), cert: fixture("loopback-cert"), maxVersion: "TLSv1.2" };
const UUID = "bd40750c-7b17-45f3-af36-190118ec02fe";
const PUBLIC_KEY = Buffer.alloc(32, 11).toString("base64url");
const SHORT_ID = "421ae651b8d731f9";
const REALITY_URI = `vless://${UUID}@edge.test:8443?security=reality&encryption=none&pbk=${PUBLIC_KEY}&sid=${SHORT_ID}&sni=cover.test&fp=firefox&type=grpc&serviceName=relay.test.v1&authority=rpc.test%3A9443&mode=multi#fixture-label`;
const REALITY_SECRETS = [UUID, PUBLIC_KEY, SHORT_ID, REALITY_URI];
const BAD_CSRF = "not-a-csrf-token";
const MODES = ["auto", "direct", "proxy", "reality", "aether"];
const modeUrl = (mode, lang = "en", flags = {}) => `?${new URLSearchParams({ section: "outbound", mode, ...flags, lang })}`;

function request(port, path, form, headers = {}) {
  const body = form == null ? undefined : new URLSearchParams(form).toString();
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: LOOPBACK, port, path, agent: false, signal: AbortSignal.timeout(8000), method: body === undefined ? "GET" : "POST",
      headers: { Host: DOMAIN, ...(body === undefined ? {} : {
        "Content-Type": "application/x-www-form-urlencoded", "Content-Length": Buffer.byteLength(body)
      }), ...headers }
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.once("error", reject);
      res.once("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.once("error", reject);
    req.end(body);
  });
}

function scratch(t, settings = {}) {
  const dir = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), "tg-outbound-panel-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  const env = { OUTBOUND_MODE: "direct", ...settings };
  const original = "# Keep unrelated settings\nUNRELATED_FIXTURE=kept\n" + Object.entries(env).map(([key, value]) => `${key}=${value}\n`).join("");
  fs.writeFileSync(file, original, { mode: 0o600 });
  return { dir, env, file, original, bytes: () => fs.readFileSync(file, "utf8"), values: () => parseDotEnv(file) };
}

async function startPanel(t, env, options = {}) {
  const cfg = loadConfig({ PUBLIC_DOMAIN: DOMAIN, PANEL_KEY, RELAY_KEY, QUIET: "1",
    UPSTREAM_URL: "https://localhost:1", UPSTREAM_IP: LOOPBACK, ...env }, { allowHttpInTests: true });
  const { server, shutdown } = createTunnelServer(cfg, { updateOptions: false, aetherScanFixture: { candidates: [] },
    warpFixture: { endpoint: "https://127.0.0.1:1", timeoutMs: 250 }, ...options });
  server.listen(0, LOOPBACK);
  await once(server, "listening");
  t.after(shutdown);
  const send = (path, form, headers) => request(server.address().port, path, form, headers);
  return {
    send,
    get: (mode, lang, flags) => send(PANEL + modeUrl(mode, lang, flags)),
    post(html, action, fields = {}, headers) {
      const form = actionForm(html, action);
      const path = attr(form.split(">")[0], "action");
      const hidden = Object.fromEntries([...form.matchAll(/<input type="hidden"[^>]*>/g)]
        .map(([tag]) => [attr(tag, "name"), attr(tag, "value")]));
      return send(PANEL + path, { ...hidden, outbound_action: action, ...fields }, headers);
    },
    async activeMode() {
      const reply = await send("/_tg_relay_ping", null, { "X-TunnelGosha-Auth": RELAY_KEY });
      assert.equal(reply.status, 200);
      assertRedacted(reply);
      return JSON.parse(reply.body).outboundMode;
    }
  };
}

const attr = (tag, name) => tag?.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]
  .replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const control = (html, name) => html.match(new RegExp(`<(?:input|select|textarea)\\b[^>]*\\bname="${name}"[^>]*>`))?.[0];
const forms = (html) => [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(([form]) => form);
const actionValues = (html) => [...html.matchAll(/<button\b[^>]*name="outbound_action" value="([^"]+)"[^>]*>/g)].map(([, action]) => action);

function field(html, name) {
  const tag = control(html, name);
  if (tag?.startsWith("<select")) {
    const options = html.slice(html.indexOf(tag) + tag.length).split("</select>")[0];
    return attr(options.match(/<option\b[^>]*\bselected[^>]*>/)?.[0], "value");
  }
  return attr(tag, "value");
}

function choices(html, name) {
  const tag = control(html, name);
  assert.ok(tag?.startsWith("<select"), `Missing ${name} select`);
  return [...html.slice(html.indexOf(tag) + tag.length).split("</select>")[0].matchAll(/<option\b[^>]*\bvalue="([^"]*)"[^>]*>/g)]
    .map(([, value]) => value);
}

function actionForm(html, action) {
  const form = forms(html).find((item) => actionValues(item).includes(action));
  assert.ok(form, `Missing ${action} form`);
  return form;
}

function assertRedacted(response, values = []) {
  const content = typeof response === "string" ? response : response.body + JSON.stringify(response.headers);
  assert.ok([PANEL_KEY, RELAY_KEY, ...values].every((value) => !content.includes(value)), "A secret was exposed in HTML, headers, or logs");
}

function assertHtml(res, lang = "en", secrets = []) {
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-type"], "text/html; charset=utf-8");
  assert.equal(res.headers["cache-control"], "no-store");
  assert.equal(res.headers["referrer-policy"], "no-referrer");
  assert.equal(res.headers["content-disposition"], undefined);
  assert.match(res.headers["content-security-policy"], /(?:^|; )script-src 'none'(?:;|$)/);
  assert.match(res.headers["content-security-policy"], /(?:^|; )form-action 'self'(?:;|$)/);
  assert.match(res.body, new RegExp(`<html lang="${lang}" dir="${lang === "fa" ? "rtl" : "ltr"}">`));
  assert.doesNotMatch(res.body, /<script\b|<[^>]+\s(?:on[a-z]+|style)\s*=|javascript:/i);
  assertRedacted(res, secrets);
  return res.body;
}

function assertRedirect(res, mode, lang, saved = "ok", secrets = []) {
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, modeUrl(mode, lang, { saved }));
  assert.equal(res.headers["cache-control"], "no-store");
  assert.equal(res.headers["content-disposition"], undefined);
  assertRedacted(res, secrets);
}

function assertWriteOnly(html, ...names) {
  for (const name of names) {
    const input = control(html, name);
    assert.ok(input, `Missing write-only ${name}`);
    assert.equal(attr(input, "type"), "password");
    assert.equal(attr(input, "value") ?? "", "", `Pre-filled ${name}`);
  }
}

async function captureLogs(t, run) {
  const logs = [];
  const mocks = [process.stdout, process.stderr].map((stream) => t.mock.method(stream, "write", (chunk, ...args) => {
    logs.push(String(chunk));
    if (typeof args.at(-1) === "function") queueMicrotask(args.at(-1));
    return true;
  }));
  try { await run(); } finally { for (const mock of mocks) mock.mock.restore(); }
  return logs.join("");
}

async function tlsListener(t, options = {}) {
  const handshakes = [];
  let dials = 0;
  const fixture = await listenLocal(tls.createServer({ ...CERTIFICATES, ...options }, (socket) => {
    handshakes.push([socket.servername, socket.alpnProtocol]);
    socket.end();
  }).on("connection", () => { dials++; }));
  t.after(fixture.close);
  return { ...fixture, handshakes, dials: () => dials };
}

function runTests() {
  test("Outbound tabs are localized, isolated, script-free GET navigation", async (t) => {
    let dials = 0;
    const target = await listenLocal(net.createServer((socket) => { dials++; socket.destroy(); }));
    t.after(target.close);
    const local = scratch(t, { UPSTREAM_URL: `https://localhost:${target.port}`, UPSTREAM_REALITY_URL: REALITY_URI,
      UPSTREAM_PROXY: `socks5h://${LOOPBACK}:${target.port}`, TLS_FRAGMENT_MODE: "tls-record", TLS_FRAGMENT_LEN: "8-12" });
    const panel = await startPanel(t, { ...local.env, ENV_FILE: local.file }, {
      aetherScanFixture: { candidates: [{ host: LOOPBACK, port: target.port }], servername: "localhost", ca: fixture("loopback-ca") },
      warpFixture: { endpoint: `https://${LOOPBACK}:${target.port}`, timeoutMs: 250 }
    });
    const buttons = {
      auto: ["test", "activate"], direct: ["test", "activate"], proxy: ["save", "activate", "test", "clear"],
      reality: ["import", "save", "activate", "test", "export", "clear"],
      aether: ["scan", "save", "activate", "test", "clear", "preview", "enroll", "clear-warp"]
    };
    const prefixes = { proxy: /^(?:proxy_|upstream_proxy$)/,
      reality: /^(?:reality_|xray_|upstream_reality_|clear_reality_)/, aether: /^(?:aether_|warp_|upstream_family$)/ };
    for (const lang of ["en", "fa"]) {
      const initial = assertHtml(await panel.get("auto", lang), lang, REALITY_SECRETS);
      const nav = initial.match(/<nav class="panel-choices"[^>]*>[\s\S]*?<\/nav>/)?.[0];
      assert.ok(nav);
      const links = [...nav.matchAll(/<a\b[^>]*>/g)].map(([tag]) => attr(tag, "href"));
      assert.deepEqual(links, MODES.map((mode) => modeUrl(mode, lang)));
      assert.match(nav, lang === "fa" ? />\u062e\u0648\u062f\u06a9\u0627\u0631<\/a>/ : />Automatic<\/a>/);
      assert.match(initial, /Reality &gt; Aether Core &gt; [^<]+ &gt; [^<]+/);
      for (const [index, href] of links.entries()) {
        const mode = MODES[index];
        const html = assertHtml(await panel.send(PANEL + href), lang, REALITY_SECRETS);
        const selected = html.match(/<a\b[^>]*aria-current="true"[^>]*>/g) || [];
        assert.deepEqual(selected.map((tag) => attr(tag, "href")), [href]);
        const language = html.match(/<nav class="panel-language"[^>]*>\s*(<a\b[^>]*>)/)?.[1];
        assert.equal(attr(language, "href"), modeUrl(mode, lang === "en" ? "fa" : "en"));
        assert.deepEqual(actionValues(html).sort(), buttons[mode].slice().sort(), `Wrong buttons in ${mode}`);
        for (const form of forms(html)) {
          const tag = form.slice(0, form.indexOf(">"));
          assert.equal(attr(tag, "method"), "POST");
          assert.equal(attr(tag, "action"), modeUrl(mode, lang, { save: "1" }));
          assert.equal(field(form, "lang"), lang);
          assert.ok(field(form, "_csrf")?.length > 20);
          for (const [, name] of form.matchAll(/<(?:input|select|textarea)\b[^>]*name="([^"]+)"/g)) {
            assert.ok(["_csrf", "lang"].includes(name) || prefixes[mode]?.test(name), `${name} leaked into the ${mode} form`);
          }
        }
        for (const action of buttons[mode]) {
          const inert = assertHtml(await panel.get(mode, lang, { save: "1", outbound_action: action,
            _csrf: field(html, "_csrf") }), lang, REALITY_SECRETS);
          assert.doesNotMatch(inert, /name="outbound_draft"|Outbound test result|WARP registration completed/);
        }
      }
    }
    assert.equal(await panel.activeMode(), "direct");
    assert.equal(local.bytes(), local.original);
    assert.equal(dials, 0, "Tab and action-shaped GETs must not test, scan, or enroll");

    const direct = (await panel.get("direct", "fa")).body;
    assertRedirect(await panel.post(direct, "activate", { outbound_mode: "proxy", aether_scan: "turbo",
      upstream_proxy: "http://example.invalid:9898", upstream_family: "6", tls_fragment_mode: "off" }), "direct", "fa");
    assert.deepEqual(local.values(), { ...local.env, UNRELATED_FIXTURE: "kept" });
    assert.equal(await panel.activeMode(), "direct");
  });

  test("Core paths and ports are editable locally, but systemd settings remain CLI-only", async (t) => {
    for (const managed of [false, true]) {
      const installed = fileURLToPath(new URL("./fixtures", import.meta.url));
      const local = scratch(t, { ...(managed ? { TUNNELGOSHA_MANAGED_SYSTEMD: "1", XRAY_BIN: installed, AETHER_BIN: installed } : {}),
        AETHER_CLI_STYLE: "auto" });
      const mockXray = join(local.dir, "not-xray");
      const mockAether = join(local.dir, "not-aether");
      if (process.platform !== "win32") assert.equal(fs.statSync(local.file).mode & 0o777, 0o600);
      const panel = await startPanel(t, { ...local.env, ENV_FILE: local.file });
      const editable = !managed && process.getuid?.() !== 0;
      const reality = assertHtml(await panel.get("reality"));
      const aether = assertHtml(await panel.get("aether"));
      for (const [page, names] of [[reality, ["xray_bin", "xray_socks_port"]], [aether, ["aether_bin", "aether_socks_port", "aether_cli_style"]]]) {
        for (const name of names) {
          const input = control(page, name);
          assert.ok(input, `Missing core control ${name}`);
          assert.equal(/\bdisabled\b/.test(input), !editable, name);
        }
      }
      if (managed) {
        assert.match(reality, /sudo tunnelgosha reality set --xray-bin=\/usr\/local\/bin\/xray --socks-port=1080/);
        assert.match(reality, /sudo tunnelgosha reality install-core --file=\/path\/to\/xray --sha256=SHA256/);
        assert.match(aether, /sudo tunnelgosha aether set --aether-bin=\/usr\/local\/bin\/aether --socks-port=1819 --cli-style=auto/);
        assert.match(aether, /sudo tunnelgosha aether install-core --file=\/path\/to\/aether --sha256=SHA256/);
      }
      const realitySave = await panel.post(reality, "save", { xray_bin: mockXray, xray_socks_port: "18190",
        aether_bin: mockXray, env_file: "ignore.env" });
      assertRedirect(realitySave, "reality", "en", editable ? "ok" : "invalid");
      assertRedirect(await panel.post(aether, "save", { aether_bin: mockAether, aether_socks_port: "18191", aether_cli_style: "pattng",
        aether_scan: "turbo", xray_bin: mockAether, aether_state_dir: mockAether }), "aether", "en");
      assert.deepEqual(local.values(), { ...local.env, UNRELATED_FIXTURE: "kept", AETHER_SCAN: "turbo", ...(editable ? {
        XRAY_BIN: mockXray, XRAY_SOCKS_PORT: "18190", AETHER_BIN: mockAether, AETHER_SOCKS_PORT: "18191", AETHER_CLI_STYLE: "pattng"
      } : {}) });
      assert.equal(await panel.activeMode(), "direct");
      if (process.platform !== "win32") assert.equal(fs.statSync(local.file).mode & 0o777, 0o600);
    }
  });

  test("Proxy tests and saves structured credentials or a pasted URL without exposing either credential", async (t) => {
    const target = await tlsListener(t);
    const user = "private-outbound-user@fixture";
    const password = "private-proxy-pass:/+@";
    const basic = Buffer.from(`${user}:${password}`).toString("base64");
    const secrets = [user, password, encodeURIComponent(user), encodeURIComponent(password), basic];
    const socks = await startMockProxy("socks5", target.port, user, password);
    t.after(socks.close);
    const connect = await startMockProxy("http", target.port, user, password);
    t.after(connect.close);
    const local = scratch(t, { QUIET: "false", UPSTREAM_URL: `https://localhost:${target.port}`,
      UPSTREAM_REALITY_URL: REALITY_URI, AETHER_NOIZE: "light", TLS_FRAGMENT_MODE: "off" });
    const panel = await startPanel(t, { ...local.env, ENV_FILE: local.file });
    const structured = { proxy_scheme: "socks5h", proxy_host: LOOPBACK, proxy_port: String(socks.port), proxy_username: user, proxy_password: password };
    const proxyUrl = (scheme, port) => `${scheme}://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${LOOPBACK}:${port}`;
    const page = () => panel.get("proxy", "fa").then((res) => assertHtml(res, "fa", [...secrets, ...REALITY_SECRETS]));
    const logs = await captureLogs(t, async () => {
      const initial = await page();
      assertWriteOnly(initial, "proxy_username", "proxy_password", "upstream_proxy");
      assert.deepEqual(choices(initial, "proxy_scheme").sort(), ["http", "socks5", "socks5h"]);
      assertRedirect(await panel.post(initial, "test", { ...structured, _csrf: BAD_CSRF }), "proxy", "fa", "csrf", secrets);
      assert.equal(socks.requests.length, 0);
      assert.equal(target.dials(), 0);
      const tested = assertHtml(await panel.post(initial, "test", structured), "fa", secrets);
      assert.match(tested, /TLS \u062a\u0623\u06cc\u06cc\u062f\u0634\u062f\u0647/);
      assertWriteOnly(tested, "proxy_username", "proxy_password", "upstream_proxy");
      assert.deepEqual(socks.requests, [{ host: LOOPBACK, port: target.port, authorized: true }]);
      assert.deepEqual(target.handshakes, [["localhost", false]]);
      assert.equal(local.bytes(), local.original);
      assert.equal(await panel.activeMode(), "direct");

      // The test result can be saved without re-entering the write-only credentials.
      assert.match(field(tested, "outbound_draft"), /^[A-Za-z0-9_-]{24,64}$/);
      assertRedirect(await panel.post(tested, "save", { ...structured, proxy_username: "", proxy_password: "", outbound_mode: "auto",
        aether_noize: "off", upstream_reality_url: "invalid" }),
        "proxy", "fa", "ok", secrets);
      assert.deepEqual(local.values(), { ...local.env, UNRELATED_FIXTURE: "kept", UPSTREAM_PROXY: proxyUrl("socks5h", socks.port) });
      const saved = await page();
      assert.equal(field(saved, "proxy_host"), LOOPBACK);
      assert.equal(field(saved, "proxy_port"), String(socks.port));
      assertWriteOnly(saved, "proxy_username", "proxy_password", "upstream_proxy");
      const blanks = { ...structured, proxy_username: "", proxy_password: "" };
      const beforeBlank = local.bytes();
      assertRedirect(await panel.post(saved, "save", blanks), "proxy", "fa", "ok", secrets);
      assert.equal(local.bytes(), beforeBlank, "An untouched credential control must preserve both credentials");
      assertRedirect(await panel.post(saved, "save", { ...blanks, proxy_port: String(connect.port) }), "proxy", "fa", "invalid", secrets);
      assert.equal(local.bytes(), beforeBlank, "Credentials must not follow an address change implicitly");

      const pasted = proxyUrl("http", connect.port);
      assertRedirect(await panel.post(saved, "activate", { proxy_scheme: "invalid", proxy_host: "ignored", upstream_proxy: pasted }),
        "proxy", "fa", "ok", secrets);
      assert.equal(local.values().UPSTREAM_PROXY, pasted);
      assert.equal(await panel.activeMode(), "proxy");
      const activated = await page();
      assert.equal(field(activated, "proxy_scheme"), "http");
      assert.equal(field(activated, "proxy_port"), String(connect.port));
      assertWriteOnly(activated, "proxy_username", "proxy_password", "upstream_proxy");
      const ok = assertHtml(await panel.post(activated, "test"), "fa", secrets);
      assert.match(ok, /TLS \u062a\u0623\u06cc\u06cc\u062f\u0634\u062f\u0647/);
      assert.ok(connect.requests.length > 0 && connect.requests.every(({ authorized, host, port }) => authorized && host === LOOPBACK && port === target.port));

      assertRedirect(await panel.post(activated, "save", { proxy_scheme: "http", proxy_host: LOOPBACK, proxy_port: String(connect.port),
        proxy_clear_auth: "1" }), "proxy", "fa", "ok", secrets);
      assert.equal(local.values().UPSTREAM_PROXY, `http://${LOOPBACK}:${connect.port}`);
      assertRedirect(await panel.post(activated, "clear"), "proxy", "fa", "ok", secrets);
      assert.equal(local.values().UPSTREAM_PROXY, undefined);
      assert.equal(field(await page(), "proxy_host"), "");
      assert.notEqual(await panel.activeMode(), "proxy");
    });
    assert.match(logs, /live tuning updated:/);
    assertRedacted(logs, [...secrets, ...REALITY_SECRETS]);
  });

  test("Proxy Test fails closed for wrong hostnames and untrusted TLS chains", async (t) => {
    const trusted = await tlsListener(t);
    const untrusted = await tlsListener(t, { cert: fixture("loopback-untrusted") });
    const user = "invalid-tls-proxy-user";
    const password = "invalid-tls-proxy-password";
    const originalOverride = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    const logs = await captureLogs(t, async () => {
      process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
      try {
        for (const [target, hostname, reason] of [[trusted, "wrong-name.test", "ERR_TLS_CERT_ALTNAME_INVALID"],
          [untrusted, "localhost", "DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE"]]) {
          const proxy = await startMockProxy("http", target.port, user, password);
          t.after(proxy.close);
          const panel = await startPanel(t, { OUTBOUND_MODE: "direct", UPSTREAM_URL: `https://${hostname}:${target.port}`,
            UPSTREAM_PROXY: `http://${user}:${password}@${LOOPBACK}:${proxy.port}`, QUIET: "false" });
          const html = assertHtml(await panel.get("proxy"), "en", [user, password]);
          const result = assertHtml(await panel.post(html, "test"), "en", [user, password]);
          assert.match(result, /Route test failed/);
          assert.match(result, new RegExp(reason));
          assert.doesNotMatch(result, /Verified TLS/);
          assert.deepEqual(proxy.requests, [{ host: LOOPBACK, port: target.port, authorized: true }]);
          assert.equal(target.dials(), 1, "A certificate failure must not try an additional direct route");
          assert.equal(await panel.activeMode(), "direct");
        }
      } finally {
        if (originalOverride === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
        else process.env.NODE_TLS_REJECT_UNAUTHORIZED = originalOverride;
      }
    });
    assertRedacted(logs, [user, password]);
  });

  test("Reality import keeps secrets in an opaque draft until Save; export is a CSRF-protected download", async (t) => {
    const local = scratch(t, { QUIET: "false", UPSTREAM_IP: LOOPBACK });
    const panel = await startPanel(t, { ...local.env, ENV_FILE: local.file });
    const getReality = () => panel.get("reality").then((res) => assertHtml(res, "en", REALITY_SECRETS));
    const logs = await captureLogs(t, async () => {
      const html = await getReality();
      const secretFields = ["upstream_reality_url", "reality_id", "reality_publickey", "reality_shortid"];
      assertWriteOnly(html, ...secretFields);
      assert.deepEqual(choices(html, "reality_fingerprint"), ["chrome", "firefox", "safari", "ios", "android", "edge", "360", "qq", "random", "randomized"]);
      assert.deepEqual(choices(html, "reality_network"), ["tcp", "xhttp", "grpc"]);
      assert.deepEqual(choices(html, "reality_xhttpmode"), ["auto", "packet-up", "stream-up", "stream-one"]);
      assert.deepEqual(choices(html, "reality_grpcmode"), ["gun", "multi"]);
      assertRedirect(await panel.post(html, "import", { upstream_reality_url: REALITY_URI, _csrf: BAD_CSRF }), "reality", "en", "csrf", REALITY_SECRETS);
      assertRedirect(await panel.post(html, "import", { upstream_reality_url: REALITY_URI.replace("firefox", "invalid-fp") }),
        "reality", "en", "invalid", REALITY_SECRETS);
      const draft = assertHtml(await panel.post(html, "import", { upstream_reality_url: REALITY_URI }), "en", REALITY_SECRETS);
      assert.match(draft, /Unsaved draft\. The active route is unchanged/);
      assertWriteOnly(draft, ...secretFields);
      assert.equal(attr(control(draft, "outbound_draft"), "type"), "hidden");
      const token = field(draft, "outbound_draft");
      assert.match(token, /^[A-Za-z0-9_-]{24,64}$/);
      assertRedacted(Buffer.from(token, "base64url").toString("utf8"), REALITY_SECRETS);
      const grpc = { reality_host: "edge.test", reality_port: "8443", reality_network: "grpc", reality_servername: "cover.test",
        reality_fingerprint: "firefox", reality_grpcservicename: "relay.test.v1", reality_grpcauthority: "rpc.test:9443", reality_grpcmode: "multi" };
      for (const [name, value] of Object.entries(grpc)) assert.equal(field(draft, name), value, name);
      assert.equal(field(await getReality(), "reality_host"), "", "GET must not reuse the imported profile implicitly");
      const ignoredToken = assertHtml(await panel.get("reality", "en", { save: "1", outbound_action: "export",
        outbound_draft: token, _csrf: field(draft, "_csrf") }), "en", [...REALITY_SECRETS, token]);
      assert.equal(field(ignoredToken, "reality_host"), "", "An imported draft must not be available through GET");
      assert.equal(local.bytes(), local.original);
      assert.equal(await panel.activeMode(), "direct");

      assertRedirect(await panel.post(draft, "save", { ...grpc, outbound_draft: `${token}x` }), "reality", "en", "invalid", REALITY_SECRETS);
      const proxy = assertHtml(await panel.get("proxy"));
      assertRedirect(await panel.post(proxy, "save", { outbound_draft: token, upstream_proxy: `socks5h://${LOOPBACK}:8080` }), "proxy", "en", "invalid");
      assertRedirect(await panel.post(draft, "save", { ...grpc, reality_flow: "xtls-rprx-vision" }), "reality", "en", "invalid", REALITY_SECRETS);
      assert.equal(local.bytes(), local.original);

      const pin = "192.0.2.23";
      assertRedirect(await panel.post(draft, "save", { ...grpc, upstream_reality_clean_ip: pin, reality_id: "", reality_publickey: "",
        reality_shortid: "", upstream_ip: "198.51.100.45", upstream_proxy: `http://${LOOPBACK}:8080` }), "reality", "en", "ok", REALITY_SECRETS);
      const persisted = local.values();
      const grpcUri = persisted.UPSTREAM_REALITY_URL;
      const grpcUrl = new URL(grpcUri);
      assert.equal(grpcUrl.username, UUID);
      assert.deepEqual([...grpcUrl.searchParams.entries()].filter(([key]) => ["pbk", "sid", "mode", "fp", "serviceName", "authority"].includes(key)).sort(),
        [["authority", "rpc.test:9443"], ["fp", "firefox"], ["mode", "multi"], ["pbk", PUBLIC_KEY], ["serviceName", "relay.test.v1"], ["sid", SHORT_ID]]);
      assert.equal(persisted.UPSTREAM_REALITY_CLEAN_IP, pin);
      assert.equal(persisted.UPSTREAM_IP, LOOPBACK);
      assert.equal(persisted.UPSTREAM_PROXY, undefined);
      assert.equal(await panel.activeMode(), "direct");
      const saved = await getReality();
      assertWriteOnly(saved, ...secretFields);
      assert.equal(field(saved, "outbound_draft"), undefined);
      assert.equal(field(saved, "upstream_reality_clean_ip"), pin);
      assertRedirect(await panel.post(draft, "save", { ...grpc }), "reality", "en", "invalid", REALITY_SECRETS);
      assertHtml(await panel.get("reality", "en", { save: "1", outbound_action: "export", _csrf: field(saved, "_csrf") }), "en", REALITY_SECRETS);
      for (const _csrf of ["", BAD_CSRF]) {
        assertRedirect(await panel.post(saved, "export", { _csrf }), "reality", "en", "csrf", REALITY_SECRETS);
      }
      const crossSite = await panel.post(saved, "export", {}, { "Sec-Fetch-Site": "cross-site" });
      assert.equal(crossSite.status, 404);
      assert.equal(crossSite.headers["content-disposition"], undefined);
      assertRedacted(crossSite, REALITY_SECRETS);
      const before = local.bytes();
      const assertExport = (exported, uri) => {
        assert.equal(exported.status, 200);
        assert.equal(exported.headers["content-type"], "text/plain; charset=utf-8");
        assert.equal(exported.headers["content-disposition"], 'attachment; filename="reality.vless.txt"');
        assert.equal(exported.headers["x-content-type-options"], "nosniff");
        assert.equal(exported.headers["cache-control"], "no-store");
        assert.equal(exported.body, `${uri}\n`);
      };
      assertExport(await panel.post(saved, "export"), grpcUri);
      assert.equal(local.bytes(), before);

      const xhttpFields = { reality_host: "edge.test", reality_network: "xhttp", reality_xhttppath: "/relay/v2",
        reality_xhttphost: "front.test", reality_xhttpmode: "stream-up", reality_fingerprint: "randomized" };
      const draftExport = await panel.post(saved, "export", xhttpFields);
      assert.equal(local.bytes(), before, "Export of edited fields must not persist them");
      assertRedirect(await panel.post(saved, "save", xhttpFields), "reality", "en", "ok", REALITY_SECRETS);
      const xhttp = await getReality();
      assertWriteOnly(xhttp, ...secretFields);
      for (const [name, value] of [["reality_network", "xhttp"], ["reality_xhttppath", "/relay/v2"], ["reality_xhttphost", "front.test"],
        ["reality_xhttpmode", "stream-up"], ["reality_fingerprint", "randomized"], ["upstream_reality_clean_ip", pin]]) assert.equal(field(xhttp, name), value);
      const changed = new URL(local.values().UPSTREAM_REALITY_URL);
      assertExport(draftExport, changed.href);
      assert.equal(changed.username, UUID);
      assert.equal(changed.searchParams.get("pbk"), PUBLIC_KEY);
      assert.equal(changed.searchParams.get("sid"), SHORT_ID);
      assert.equal(changed.searchParams.get("serviceName"), null);
    });
    assert.match(logs, /live tuning updated:/);
    assertRedacted(logs, REALITY_SECRETS);
  });

  test("Aether exposes its controls without a core and renders a redacted POST-only command preview", async (t) => {
    const local = scratch(t, { AETHER_CLI_STYLE: "pattng" });
    const state = join(local.dir, "private-preview-state-fixture");
    const panel = await startPanel(t, { ...local.env, ENV_FILE: local.file, AETHER_STATE_DIR: state });
    const expected = {
      aether_cli_style: ["auto", "cluvex", "pattng"], aether_protocol: ["masque", "masque-h2", "mim", "gool", "gool-classic", "wg"],
      upstream_family: ["4", "6", "auto"], aether_scan: ["default", "turbo", "balanced", "thorough", "stealth", "ironclad"],
      aether_quick_reconnect: ["true", "false"], aether_noize: ["auto", "off", "light", "firewall", "balanced", "gfw", "aggressive"],
      aether_fragment: ["true", "false"], aether_exit_node: ["freedom", "psiphon", "tor", "custom"],
      aether_psiphon: ["off", "auto", "US", "DE", "NL", "GB", "FR", "CA", "JP", "SG"], aether_tor: ["true", "false"],
      aether_dial_mode: ["", "oob.0"], warp_via: ["direct", "outbound"]
    };
    for (const lang of ["en", "fa"]) {
      const html = assertHtml(await panel.get("aether", lang), lang, [state]);
      assert.match(html, lang === "en" ? /Direct \(Auto Anti-DPI \+ DoH\)/ : /مستقیم \(ضدِفیلتر خودکار \+ DoH\)/);
      assert.match(html, lang === "en" ? /Executable missing/ : /\u0641\u0627\u06cc\u0644 \u0627\u062c\u0631\u0627\u06cc\u06cc \u0645\u0648\u062c\u0648\u062f \u0646\u06cc\u0633\u062a/);
      for (const [name, values] of Object.entries(expected)) assert.deepEqual(choices(html, name).sort(), values.slice().sort(), name);
      for (const name of ["aether_bin", "aether_socks_port", "aether_address", "aether_port", "aether_gool_peer", "aether_finalmask"]) {
        assert.ok(control(html, name), `Missing ${name}`);
      }
      assertWriteOnly(html, "warp_team", "warp_team_token", "warp_license");
    }
    const html = assertHtml(await panel.get("aether"));
    const preview = { aether_protocol: "masque-h2", upstream_family: "6", aether_scan: "ironclad", aether_address: "2001:db8::15",
      aether_port: "444", warp_team_token: "private-preview-token-fixture", warp_license: "private-preview-license-fixture" };
    const secrets = [state, preview.warp_team_token, preview.warp_license];
    const get = assertHtml(await panel.get("aether", "en", { save: "1", outbound_action: "preview", ...Object.fromEntries(
      Object.entries(preview).filter(([key]) => !key.startsWith("warp_"))) }), "en", secrets);
    assert.equal(field(get, "aether_protocol"), "masque");
    assertRedirect(await panel.post(html, "preview", { ...preview, _csrf: BAD_CSRF }), "aether", "en", "csrf", secrets);
    const draft = assertHtml(await panel.post(html, "preview", preview), "en", secrets);
    assert.match(draft, /Unsaved draft/);
    assert.equal(field(draft, "aether_protocol"), "masque-h2");
    assert.equal(field(draft, "upstream_family"), "6");
    const command = draft.match(/<pre\b[^>]*>([^<]+)<\/pre>/)?.[1];
    assert.match(command, /^aether\s/);
    assert.match(command, /--config &lt;private-state&gt;/);
    assert.match(command, /--protocol masque\b/);
    assert.match(command, /--ip v6\b/);
    assert.match(command, /--scan ironclad\b/);
    assert.ok(command.includes("[2001:db8::15]:444"));
    assertRedacted(command, secrets);
    assert.equal(local.bytes(), local.original);
    assert.equal(await panel.activeMode(), "direct");
  });

  test("Aether scan requires CSRF, verifies TLS with h2, and leaves the selected peer as a draft", async (t) => {
    const http1 = await tlsListener(t, { ALPNProtocols: ["http/1.1"] });
    const h2 = await tlsListener(t, { ALPNProtocols: ["h2"] });
    const local = scratch(t, { UPSTREAM_FAMILY: "4" });
    const panel = await startPanel(t, { ...local.env, ENV_FILE: local.file }, {
      aetherScanFixture: { candidates: [http1, h2].map(({ port }) => ({ host: LOOPBACK, port })), servername: "localhost", ca: fixture("loopback-ca") }
    });
    const page = () => panel.get("aether").then((res) => assertHtml(res));
    const html = await page();
    const fields = { aether_protocol: "masque-h2", aether_scan: "thorough", aether_address: "", aether_port: "" };
    assertHtml(await panel.get("aether", "en", { save: "1", outbound_action: "scan", _csrf: field(html, "_csrf") }));
    assertRedirect(await panel.post(html, "scan", { ...fields, _csrf: BAD_CSRF }), "aether", "en", "csrf");
    assertRedirect(await panel.post(html, "test", { _csrf: BAD_CSRF }), "aether", "en", "csrf");
    assert.equal(http1.dials() + h2.dials(), 0);
    assert.equal(local.bytes(), local.original);
    const draft = assertHtml(await panel.post(html, "scan", fields));
    assert.match(draft, /TLS \/ HTTP\/2 ingress verified \(\d+ ms\)\. UDP and WARP were not tested/);
    assert.match(draft, /Unsaved draft/);
    assert.equal(http1.dials(), 1, "Scanner must reject a candidate without ALPN h2");
    assert.deepEqual(h2.handshakes, [["localhost", "h2"]]);
    assert.equal(field(draft, "aether_address"), LOOPBACK);
    assert.equal(field(draft, "aether_port"), String(h2.port));
    assert.equal(field(await page(), "aether_address"), "");
    assert.equal(local.bytes(), local.original);
    assert.equal(await panel.activeMode(), "direct");
    assertRedirect(await panel.post(draft, "save", { ...fields, aether_address: field(draft, "aether_address"), aether_port: field(draft, "aether_port") }),
      "aether", "en");
    assert.deepEqual(local.values(), { ...local.env, UNRELATED_FIXTURE: "kept", AETHER_PEER: `${LOOPBACK}:${h2.port}`,
      AETHER_PROTOCOL: "masque-h2", AETHER_SCAN: "thorough" });
    const saved = await page();
    assert.equal(field(saved, "aether_address"), LOOPBACK);
    assert.equal(field(saved, "aether_port"), String(h2.port));
    const unavailable = assertHtml(await panel.post(saved, "test"));
    assert.match(unavailable, /Route test failed[^<]*<\/span>\s*Aether Core[^<]+Route is not configured/);
    assert.equal(await panel.activeMode(), "direct");
  });

  test("WARP enrollment and clear require CSRF; the active outbound can reach a verified local WARP API", async (t) => {
    const cert = fixture("aether-warp-loopback-cert");
    const key = fixture("aether-warp-loopback-key");
    const registration = "/v0a4471/reg";
    const license = "testWARP-PlusOnly-testONLY";
    const bearer = "private-panel-warp-bearer";
    const teamToken = "private-panel-warp-team-token";
    const device = (n) => `OutboundFixtureDevice-${n}`;
    const calls = [];
    let devices = 0;
    const api = await listenLocal(https.createServer({ cert, key }, async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      calls.push({ method: req.method, path: req.url, data: Buffer.concat(chunks).toString(),
        auth: req.headers.authorization, proxyAuth: req.headers["proxy-authorization"] });
      const id = req.url.split("/")[3];
      const body = req.method === "POST" && req.url === registration ? {
        id: device(++devices), token: `${bearer}.${devices}`, account: { id: `account-${devices}`, account_type: "free" }, config: {
          interface: { addresses: { v4: `172.16.0.${devices + 2}/32`, v6: `2606:4700:110::${devices}/128` } },
          client_id: "AQID", peers: [{ public_key: Buffer.alloc(32, 7).toString("base64"), endpoint: { v4: "198.51.100.42:2408" } }]
        }
      } : req.method === "PUT" ? { warp_plus: true } : { id };
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    }));
    t.after(api.close);
    const proxy = await startMockProxy("http", api.port, "warp-proxy-user-fixture", "warp-proxy-pass-fixture");
    t.after(proxy.close);
    const local = scratch(t, { OUTBOUND_MODE: "proxy", QUIET: "false", UPSTREAM_IP: "127.0.0.2",
      UPSTREAM_PROXY: `http://warp-proxy-user-fixture:warp-proxy-pass-fixture@${LOOPBACK}:${proxy.port}` });
    const state = join(local.dir, ".aether", "warp-keys.json");
    const panel = await startPanel(t, { ...local.env, ENV_FILE: local.file }, {
      warpFixture: { endpoint: `https://${LOOPBACK}:${api.port}`, testCa: cert, timeoutMs: 4000 }
    });
    const secrets = [license, bearer, device(1), device(2), teamToken, "warp-proxy-user-fixture", "warp-proxy-pass-fixture", local.dir];
    const logs = await captureLogs(t, async () => {
      const html = assertHtml(await panel.get("aether"), "en", secrets);
      assert.match(html, /WARP keys: Not enrolled/);
      assertHtml(await panel.get("aether", "en", { save: "1", outbound_action: "enroll", _csrf: field(html, "_csrf") }), "en", secrets);
      const fields = { warp_via: "outbound", warp_license: license };
      assertRedirect(await panel.post(html, "enroll", { ...fields, _csrf: BAD_CSRF }), "aether", "en", "csrf", secrets);
      const invalid = assertHtml(await panel.post(html, "enroll", { warp_team: "test-team", warp_team_token: teamToken }), "en", secrets);
      assert.match(invalid, /WARP registration failed/);
      assert.deepEqual(calls, []);
      assert.deepEqual(proxy.requests, []);
      assert.ok(!fs.existsSync(state));

      const enrolled = await panel.post(html, "enroll", fields);
      assert.match(assertHtml(enrolled, "en", secrets), /WARP registration completed/);
      const stored = JSON.parse(fs.readFileSync(state, "utf8"));
      secrets.push(stored.wireguard.wg_private_key, stored.masque.wg_private_key, "BEGIN PRIVATE KEY", "BEGIN CERTIFICATE");
      const result = assertHtml(enrolled, "en", secrets);
      assert.match(result, /WARP keys: Enrolled/);
      assert.match(result, /MASQUE P-256 ready/);
      assert.match(result, /WG X25519 ready/);
      assert.match(result, /warp-plus/);
      assert.deepEqual(calls.map(({ method, path }) => `${method} ${path}`), [`POST ${registration}`, `PUT ${registration}/${device(1)}/account`,
        `PATCH ${registration}/${device(1)}`, `POST ${registration}`, `PUT ${registration}/${device(2)}/account`,
        `PATCH ${registration}/${device(2)}`, `PATCH ${registration}/${device(2)}`]);
      assert.deepEqual(calls.filter(({ method }) => method === "PUT").map(({ data, auth }) => [JSON.parse(data), auth]),
        [[{ license }, `Bearer ${bearer}.1`], [{ license }, `Bearer ${bearer}.2`]]);
      assert.ok(calls.every(({ proxyAuth }) => proxyAuth === undefined));
      assert.deepEqual(proxy.requests, calls.map(() => ({ host: LOOPBACK, port: api.port, authorized: true })));
      assertWriteOnly(result, "warp_team", "warp_team_token", "warp_license");
      const refreshed = assertHtml(await panel.get("aether"), "en", secrets);
      assert.match(refreshed, /WARP keys: Enrolled/);

      assertRedirect(await panel.post(refreshed, "clear-warp", { _csrf: BAD_CSRF }), "aether", "en", "csrf", secrets);
      assert.ok(fs.existsSync(state));
      const inert = assertHtml(await panel.get("aether", "en", { save: "1", outbound_action: "clear-warp", _csrf: field(refreshed, "_csrf") }), "en", secrets);
      assert.match(inert, /WARP keys: Enrolled/);
      const cleared = assertHtml(await panel.post(refreshed, "clear-warp"), "en", secrets);
      assert.match(cleared, /Local WARP keys cleared/);
      assert.match(cleared, /WARP keys: Not enrolled/);
      assert.ok(!fs.existsSync(state));
      assert.equal(calls.length, 7, "Clearing local credentials must not call the registration API");
      assert.equal(local.bytes(), local.original);
      assert.equal(await panel.activeMode(), "proxy");
    });
    assertRedacted(logs, secrets);
  });

  test("WARP enrollment fails closed for an explicit outbound and reports sanitized bilingual diagnostics", async (t) => {
    const cert = fixture("warp-api-cert");
    const key = fixture("warp-api-key");
    const calls = [];
    const api = await listenLocal(https.createServer({ cert, key }, (req, res) => {
      calls.push(`${req.method} ${req.url}`);
      res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
    }));
    t.after(api.close);
    const dead = await listenLocal(net.createServer((socket) => socket.destroy()));
    t.after(dead.close);
    const local = scratch(t, { OUTBOUND_MODE: "proxy", UPSTREAM_PROXY: `http://${LOOPBACK}:${dead.port}`,
      UPSTREAM_IP: "127.0.0.2" });
    const panel = await startPanel(t, { ...local.env, ENV_FILE: local.file }, {
      warpFixture: { endpoint: `https://${LOOPBACK}:${api.port}`, testCa: cert, timeoutMs: 2500 }
    });
    const html = assertHtml(await panel.get("aether"), "en");
    const failed = assertHtml(await panel.post(html, "enroll", { warp_via: "outbound" }), "en");
    assert.match(failed, /WARP registration failed/);
    assert.match(failed, /ERR_TG_WARP_[A-Z_]+/);
    assert.deepEqual(calls, [], "An explicit outbound failure must never fall back to direct");
    assert.equal(await panel.activeMode(), "proxy");

    const stalled = await listenLocal(net.createServer(() => {}));
    t.after(stalled.close);
    const timeoutPanel = await startPanel(t, { ...local.env, OUTBOUND_MODE: "direct", UPSTREAM_PROXY: "",
      ENV_FILE: local.file }, {
      warpFixture: { endpoint: `https://${LOOPBACK}:${stalled.port}`, testCa: cert, timeoutMs: 300 }
    });
    const page = assertHtml(await timeoutPanel.get("aether", "fa"), "fa");
    const timed = assertHtml(await timeoutPanel.post(page, "enroll", { warp_via: "direct" }), "fa");
    assert.match(timed, /ERR_TG_WARP_TIMEOUT/);
    assert.match(timed, /مهلت ثبت‌نام/);
    assert.match(timed, /ثبت‌نام WARP ناموفق بود/);
  });
}

if (process.env.NODE_EXTRA_CA_CERTS === TEST_CA) {
  runTests();
} else {
  // The extra trust store is read at process startup, including on Node 18.
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
    env: { ...process.env, NODE_EXTRA_CA_CERTS: TEST_CA }, stdio: "inherit"
  });
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
}