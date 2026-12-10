import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { buildSealedRuntime, encodeFooterSeal, unseal } from "../src/build-seal.mjs";
import { createTunnelServer, loadConfig, VERSION } from "../src/server.mjs";
import { listenLocal, startMockProxy } from "./helpers/loopback.mjs";

const LOOPBACK = "127.0.0.1";
const RELAY_KEY = "FixturePrivateRelayKey";
const PANEL_KEY = "FixturePrivatePanelKey";
const PANEL = `/${PANEL_KEY}`;
const CREDIT = "by Amir Marandi";
const WALLETS = [
  { label: "USDT (BEP20)", address: "0xd593ae9D32bEA690EC62460C54BF3951aFFF7803" },
  { label: "USDT (TRC20)", address: "THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M" }
];
const FUTURE = "999.0.0";
const DECOY = "Fixture decoy page";
const LEAK = "fixture-private-update-error-token";

function request(port, path, form, headers) {
  const method = form ? "POST" : "GET";
  return new Promise((resolve, reject) => {
    const req = http.request({ host: LOOPBACK, port, path, method, agent: false, signal: AbortSignal.timeout(3000), headers }, (res) => {
      res.setEncoding("utf8");
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.once("error", reject);
      res.once("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.once("error", reject);
    req.end(form && new URLSearchParams(form).toString());
  });
}

async function startPanel(t, options, env = {}) {
  const decoy = await listenLocal(http.createServer((req, res) => res.end(DECOY)));
  t.after(decoy.close);
  const cfg = loadConfig({ PUBLIC_DOMAIN: "relay.test", UPSTREAM_URL: `http://${LOOPBACK}:${decoy.port}`, RELAY_KEY,
    PANEL_KEY, QUIET: "1", ...env }, { allowHttpInTests: true });
  const { server, shutdown } = createTunnelServer(cfg, options);
  server.listen(0, LOOPBACK);
  await once(server, "listening");
  t.after(shutdown);
  return (path = PANEL, form, headers) => request(server.address().port, path, form, headers);
}

async function waitForView(get, pattern) {
  const deadline = performance.now() + 3500;
  do {
    const res = await get();
    assert.equal(res.status, 200);
    if (pattern.test(res.body)) return res;
    await delay(20);
  } while (performance.now() < deadline);
  assert.fail(`Panel status did not become ${pattern}`);
}

const csrf = (html) => /name="_csrf" value="([^"]+)"/.exec(html)?.[1];

test("the source contains only sealed credit and wallet data, bound to both signing domains", async () => {
  const src = new URL("../src/", import.meta.url);
  for (const file of readdirSync(src).filter((name) => name.endsWith(".mjs"))) {
    const source = readFileSync(new URL(file, src), "utf8");
    for (const value of [CREDIT, ...WALLETS.map(({ address }) => address)]) assert.ok(!source.includes(value), `Plaintext in ${file}`);
  }

  const runtime = buildSealedRuntime(PANEL_KEY, RELAY_KEY);
  assert.deepEqual(runtime.footer, { credit: CREDIT, wallets: WALLETS });
  const payload = "fixture.payload";
  const sign = (r, domain) => r.sign(domain, payload);
  const domains = ["tg-panel-csrf-v2", "tg-panel-dpi-v1"];
  assert.notEqual(sign(runtime, domains[0]), sign(runtime, domains[1]));
  for (const domain of domains) assert.notEqual(sign(runtime, domain), sign(buildSealedRuntime("DifferentFixturePanelKey", RELAY_KEY), domain));

  const seal = unseal();
  seal.bytes[seal.bytes.length - 2] ^= 1;
  assert.throws(() => buildSealedRuntime(PANEL_KEY, RELAY_KEY, seal), { code: "ERR_TG_BUILD_SEAL" });
  assert.throws(() => buildSealedRuntime(PANEL_KEY, RELAY_KEY, { bytes: Buffer.alloc(0) }), { code: "ERR_TG_BUILD_SEAL" });

  const source = readFileSync(new URL("build-seal.mjs", src), "utf8");
  const { encoded, digest } = encodeFooterSeal({ credit: CREDIT, wallets: [...WALLETS].reverse() });
  const changed = source.replace(/const BUILD_SEAL = "[^"]+";/, `const BUILD_SEAL = "${encoded}";`);
  const load = (body) => import(`data:text/javascript;base64,${Buffer.from(body).toString("base64")}`);
  const corrupt = await load(changed);
  assert.throws(() => corrupt.buildSealedRuntime(PANEL_KEY, RELAY_KEY), { code: "ERR_TG_BUILD_SEAL" });
  const resealed = await load(changed.replace(/const BUILD_SEAL_DIGEST = "[^"]+";/, `const BUILD_SEAL_DIGEST = "${digest}";`));
  for (const domain of domains) assert.notEqual(sign(runtime, domain), sign(resealed.buildSealedRuntime(PANEL_KEY, RELAY_KEY), domain));
});

test("private footer uses a fresh nonce and clipboard-only enhancement, with a working selection fallback", async (t) => {
  const get = await startPanel(t, { updateOptions: false });
  async function footer(lang) {
    const page = await get(`${PANEL}?section=network&lang=${lang}`);
    assert.equal(page.status, 200);
    const csp = page.headers["content-security-policy"];
    const nonce = /(?:^|;\s*)script-src 'nonce-([\w-]{24})'(?:;|$)/.exec(csp)?.[1];
    assert.ok(nonce);
    assert.match(csp, /script-src-attr 'none'/);
    assert.doesNotMatch(csp, /unsafe-inline|script-src-elem/);
    const scripts = [...page.body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0][1], ` nonce="${nonce}"`);
    assert.doesNotMatch(page.body, /<[^>]+\son[a-z]+\s*=/i);
    const view = /<footer class="credit"[\s\S]*?<\/footer>/.exec(page.body)?.[0];
    assert.ok(view?.includes(`TunnelGosha v${VERSION} &middot; ${CREDIT}`));
    for (const { label, address } of WALLETS) {
      assert.ok(view.includes(label));
      assert.ok(view.includes(`value="${address}"`));
    }
    assert.equal([...view.matchAll(/<button\b[^>]*type="button" data-copy-wallet hidden>/g)].length, WALLETS.length);
    assert.equal([...view.matchAll(/<input\b[^>]*readonly/g)].length, WALLETS.length);
    return { nonce, script: scripts[0][2], view, token: csrf(page.body) };
  }
  const en = await footer("en");
  const fa = await footer("fa");
  assert.notEqual(en.nonce, fa.nonce);
  assert.match(en.view, /Click to Copy/);
  assert.match(en.view, /Copied!/);
  assert.match(fa.view, /کپی شد!/);

  async function click({ failClipboard, fallbackCopies }) {
    let handler;
    let selected = false;
    const copied = [];
    const status = { textContent: "" };
    const input = { value: WALLETS[0].address, focus() {}, select() { selected = true; },
      setSelectionRange(start, end) { assert.deepEqual([start, end], [0, this.value.length]); } };
    const wallet = { querySelector: (css) => css === "input" ? input : status };
    const button = { closest: () => wallet, hidden: true };
    const footer = { addEventListener(name, cb) { assert.equal(name, "click"); handler = cb; }, querySelectorAll: () => [button],
      dataset: { copied: "Copied!", selected: "Selected" } };
    const document = { querySelector: () => footer, execCommand(action) { assert.equal(action, "copy"); assert.ok(selected); return fallbackCopies; } };
    const navigator = { clipboard: { async writeText(text) {
      if (failClipboard) throw new Error();
      copied.push(text);
    } } };
    runInNewContext(en.script, { document, navigator });
    assert.equal(button.hidden, false);
    await handler({ target: { closest: () => null } });
    assert.equal(status.textContent, "");
    await handler({ target: { closest: () => button } });
    return [copied, selected, status.textContent];
  }
  assert.deepEqual(await click({}), [[WALLETS[0].address], false, "Copied!"]);
  assert.deepEqual(await click({ failClipboard: true, fallbackCopies: true }), [[], true, "Copied!"]);
  assert.deepEqual(await click({ failClipboard: true, fallbackCopies: false }), [[], true, "Selected"]);

  const [expiry, nonce] = en.token.split(".");
  const oldMac = createHmac("sha256", `${PANEL_KEY}\0${RELAY_KEY}`).update(`tg-panel-csrf-v1\n${expiry}.${nonce}`).digest("base64url");
  const action = `${PANEL}?section=network&save=1`;
  const invalid = await get(action, { _csrf: `${expiry}.${nonce}.${oldMac}`, tunnel_profile: "mobile" });
  assert.equal(invalid.headers.location, "?section=network&saved=csrf");
  const saved = await get(action, { _csrf: en.token, tunnel_profile: "mobile" });
  assert.equal(saved.headers.location, "?section=network&saved=ok_mem");
});

test("update checks do not block rendering; authenticated actions and status never reach the decoy", async (t) => {
  let releaseResponse;
  let firstRequest;
  const requested = new Promise((resolve) => { firstRequest = resolve; });
  let hits = 0;
  const releases = await listenLocal(http.createServer((req, res) => {
    assert.equal(req.url, "/releases/latest");
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers["x-tunnelgosha-auth"], undefined);
    if (++hits === 1) {
      releaseResponse = res;
      firstRequest();
    }
    else res.writeHead(503).end(LEAK);
  }));
  t.after(releases.close);
  const get = await startPanel(t, { updateOptions: { allowHttpInTests: true, latestUrl: `http://${LOOPBACK}:${releases.port}/releases/latest` } });
  await Promise.race([requested, delay(3000, undefined, { ref: false }).then(() => assert.fail("Release check did not start"))]);
  const initial = await get();
  assert.equal(initial.status, 200);
  assert.match(initial.body, /Checking GitHub Releases/);
  assert.match(initial.body, /Check for updates/);
  assert.ok(releaseResponse && !releaseResponse.writableEnded);
  releaseResponse.end(JSON.stringify({ tag_name: `v${FUTURE}`, html_url: `https://invalid.example/${LEAK}`, body: LEAK }));
  const available = await waitForView(get, /New release available/);
  assert.ok(available.body.includes(`<code dir="ltr">sudo tunnelgosha update</code>`));
  assert.ok(available.body.includes(`https://github.com/amirmarandidev/TunnelGosha/releases/tag/v${FUTURE}`));
  assert.doesNotMatch(available.body, /value="install"/);
  assert.doesNotMatch(available.body, new RegExp(LEAK));
  assert.match((await get(`${PANEL}?lang=fa`)).body, /انتشار تازه در دسترس است/);

  for (const path of ["/", "/_tg_relay_ping", "/wrong-key?update=1", "/wrong-key/save?update=1"]) {
    const res = await get(path, { update_action: "check", _csrf: csrf(available.body) });
    assert.equal(res.body, DECOY);
    for (const privateData of [LEAK, RELAY_KEY, PANEL_KEY, FUTURE, CREDIT, ...WALLETS.map(({ address }) => address)]) {
      assert.ok(!JSON.stringify(res).includes(privateData));
    }
  }
  const action = `${PANEL}?update=1`;
  const submit = (form, headers) => get(action, { update_action: "check", ...form }, headers);
  assert.equal((await submit({ _csrf: "invalid" })).headers.location, "?saved=csrf");
  assert.equal((await submit({ _csrf: csrf(available.body) }, { "Sec-Fetch-Site": "cross-site" })).status, 404);
  assert.equal((await submit({ update_action: "install", release_version: FUTURE, _csrf: csrf(available.body) })).headers.location, "?saved=invalid");
  assert.equal(hits, 1);
  assert.equal((await submit({ _csrf: csrf(available.body) })).status, 303);
  const failed = await waitForView(get, /The relay is unaffected/);
  assert.ok(!failed.body.includes(LEAK));
  assert.ok(!failed.body.includes(FUTURE));
  assert.equal((await get("/wrong-key")).body, DECOY);
  assert.equal(hits, 2);
});

test("the explicit install action uses an authenticated release selection over the active outbound checker route", async (t) => {
  const requests = [];
  const releases = await listenLocal(http.createServer((req, res) => {
    requests.push(req.headers);
    res.end(JSON.stringify({ tag_name: `v${FUTURE}` }));
  }));
  t.after(releases.close);
  const proxy = await startMockProxy("http", releases.port, "fixture", "fixture-proxy-password");
  t.after(proxy.close);
  const selection = [];
  const updateControl = {
    requestInstall(version) { selection.push(version); return true; },
    status: () => ({ state: selection.length ? "installing" : "idle" })
  };
  const get = await startPanel(t, { updateControl, updateOptions: {
    allowHttpInTests: true, latestUrl: `http://${LOOPBACK}:${releases.port}/releases/latest`
  } }, { UPDATE_CHECK_ROUTE: "outbound", UPSTREAM_IP: "192.0.2.2", OUTBOUND_MODE: "proxy",
    UPSTREAM_PROXY: `http://fixture:fixture-proxy-password@${LOOPBACK}:${proxy.port}` });
  const { body } = await waitForView(get, /Install update/);
  assert.deepEqual(proxy.requests, [{ host: LOOPBACK, port: releases.port, authorized: true }]);
  assert.equal(requests.length, 1);
  for (const header of ["authorization", "proxy-authorization", "x-tunnelgosha-auth"]) assert.equal(requests[0][header], undefined);
  assert.ok(!body.includes("fixture-proxy-password"));
  const action = `${PANEL}?update=1`;
  const fields = { update_action: "install", release_version: FUTURE };
  assert.equal((await get(action, fields)).headers.location, "?saved=csrf");
  assert.equal((await get(action, { ...fields, release_version: "999.0.1", _csrf: csrf(body) })).headers.location, "?saved=invalid");
  assert.deepEqual(selection, []);
  assert.equal((await get(action, { ...fields, _csrf: csrf(body) })).headers.location, "?");
  assert.deepEqual(selection, [FUTURE]);
  assert.match((await get()).body, /Verifying the release/);
});

test("the bilingual outbound panel edits child Aether profiles but not managed service settings", async (t) => {
  const child = await startPanel(t, { updateOptions: false }, { OUTBOUND_MODE: "direct" });
  const section = `${PANEL}?section=outbound&mode=aether&lang=fa`;
  const editor = await child(section);
  assert.match(editor.body, /mode=aether&amp;lang=fa" aria-current="true">Aether Core<\/a>/);
  assert.match(editor.body, /<option value="masque-h2">masque-h2 \(MASQUE HTTP\/2\)<\/option>/);
  assert.ok(!editor.body.includes(process.execPath));
  const save = (get, form) => get(`${section}&save=1`, form);
  const fields = { _csrf: csrf(editor.body), outbound_action: "save", aether_protocol: "masque-h2" };
  const redirect = (state) => `?section=outbound&mode=aether&saved=${state}&lang=fa`;
  assert.equal((await save(child, { ...fields, aether_address: "192.0.2.2 --bind 0.0.0.0", aether_port: "443" })).headers.location, redirect("invalid"));
  assert.equal((await save(child, fields)).headers.location, redirect("ok_mem"));
  assert.match((await child(section)).body, /<option value="masque-h2" selected>/);

  const managed = await startPanel(t, { updateOptions: false }, { AETHER_SOCKS_PORT: "19050", OUTBOUND_MODE: "aether", TUNNELGOSHA_MANAGED_SYSTEMD: "1" });
  const status = await managed(section);
  assert.match(status.body, /sudo tunnelgosha aether set/);
  assert.match(status.body, /name="aether_protocol"/);
  assert.match(status.body, /name="outbound_action" value="save" disabled>/);
  assert.equal((await save(managed, { ...fields, _csrf: csrf(status.body) })).headers.location, redirect("invalid"));
});
