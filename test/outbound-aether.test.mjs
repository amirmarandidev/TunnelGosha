import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import { dirname, join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { createAetherRuntime } from "../src/aether-runtime.mjs";
import { AETHER_NOIZE_PROFILES, AETHER_SCANS, buildAetherArgs, loadAetherConfig } from "../src/outbound-aether.mjs";
import { activeOutboundMode, createOutbound, launchAether, loadOutboundConfig } from "../src/outbound.mjs";
import { aetherFixture } from "./fixtures/aether-socks.mjs";
import { listenLocal, startMockDns } from "./helpers/loopback.mjs";

const LOOPBACK = "127.0.0.1";
const HOST = "worker-fixture.invalid";
const PORT = 1819;
const CONFIG = join(dirname(process.execPath), "Aether state fixture", "aether.toml");
const FIXTURE = fileURLToPath(new URL("./fixtures/aether-socks.mjs", import.meta.url));
const ROOT = process.getuid?.() === 0 || process.geteuid?.() === 0;

function outboundConfig(env = {}, overrides = {}) {
  const { upstreamIp = "", upstreamFamily = "4" } = overrides;
  return { ...loadOutboundConfig(env, { upstreamIp, upstreamFamily }), upstreamIp, upstreamFamily, upstreamHost: HOST,
    upstreamPort: 443, upstreamIsHttps: false, tcpBufferBytes: 64 * 1024, wsKeepAliveMs: 2000, wsHandshakeTimeoutMs: 5000, ...overrides };
}

test("Aether is explicit or auto-selected after Reality and before ordinary proxy", () => {
  const proxy = { UPSTREAM_PROXY: "socks5h://127.0.0.1:12345" };
  const aether = { ...proxy, AETHER_SOCKS_PORT: String(PORT) };
  const reality = { ...aether, UPSTREAM_REALITY_URL: "vless://99c80931-f3f1-4f84-bffd-6eed6030f53d@relay.test:443?" +
    "security=reality&fp=chrome&pbk=hSDwCYkwp1R0i33ctD73Wg2_Og0mOBr066SpjqqbTmo" };
  for (const [env, mode] of [[{}, "direct"], [proxy, "proxy"], [aether, "aether"], [reality, "reality"],
    [{ AETHER_BIN: process.execPath }, "aether"], [{ ...reality, OUTBOUND_MODE: "aether" }, "aether"],
    [{ ...reality, OUTBOUND_MODE: "proxy" }, "proxy"], [{ ...reality, OUTBOUND_MODE: "direct" }, "direct"],
    [{ AETHER_PROTOCOL: "mim" }, "direct"]]) {
    assert.equal(activeOutboundMode(outboundConfig(env)), mode);
  }
  assert.throws(() => outboundConfig({ OUTBOUND_MODE: "aether" }), /requires AETHER_BIN or AETHER_SOCKS_PORT/);
});

test("builds only explicit, source-compatible Aether arguments for every protocol and family", () => {
  const options = { port: PORT, configPath: CONFIG };
  for (const [protocol, flag, carrier] of [["masque", "--masque", "--h3"], ["masque-h2", "--masque", "--h2"],
    ["wg", "--wg"], ["gool", "--gool", "--h3"], ["gool-classic", "--gool-classic"], ["mim", "--mim", "--h3"]]) {
    for (const [family, familyFlag] of [["4", "-4"], ["6", "-6"], ["auto", "--dual"]]) {
      const { aether } = loadAetherConfig({ AETHER_BIN: process.execPath, AETHER_PROTOCOL: protocol }, family);
      assert.deepEqual(buildAetherArgs(aether, options), ["--bind", `${LOOPBACK}:${PORT}`, "--config", CONFIG,
        flag, familyFlag, "--no-quick-reconnect", ...(carrier ? [carrier, "--tls-verify"] : [])]);
      assert.ok(Object.isFrozen(aether));
    }
  }
  for (const scan of AETHER_SCANS) {
    for (const noize of AETHER_NOIZE_PROFILES) {
      const cfg = outboundConfig({ AETHER_BIN: process.execPath, AETHER_PROTOCOL: "gool", AETHER_SCAN: scan, AETHER_NOIZE: noize,
        AETHER_FRAGMENT: "true", AETHER_PEER: "192.0.2.2:8443", AETHER_GOOL_PEER: "[2001:0db8::0008]:2408",
        AETHER_ARGS: "--http-proxy 0.0.0.0:1819", AETHER_TLS_VERIFY: "false" }, { upstreamIp: "192.0.2.99" });
      const args = buildAetherArgs(cfg.aether, options);
      assert.deepEqual(args.slice(9), ["--scan", scan, "--noize", noize, "--fragment", "--peer", "192.0.2.2:8443",
        "--gool-peer", "[2001:db8::8]:2408"]);
      assert.ok(!args.includes(cfg.upstreamIp));
      assert.throws(() => buildAetherArgs({ ...cfg.aether }, options), /already parsed/);
    }
  }
});

test("rejects non-allowlisted values, malformed ports and endpoints without reflecting input", () => {
  const base = { AETHER_BIN: process.execPath };
  const invalid = (key, value, overrides = {}) => assert.throws(() => loadAetherConfig({ ...base, ...overrides, [key]: value }),
    (error) => error.message.includes(key) && !error.message.includes("INJECTED"));
  for (const value of ["aether", "./aether", "INJECTED\naether"]) invalid("AETHER_BIN", value);
  if (process.platform === "win32") {
    for (const value of ["\\aether.exe", "C:aether.exe", "\\\\INJECTED\\share\\aether.exe", "C:\\aether.exe:INJECTED"]) invalid("AETHER_BIN", value);
  }
  for (const value of ["0", "1023", "01819", "65536", "1e4", "1819.0", "127.0.0.1:1819"]) invalid("AETHER_SOCKS_PORT", value);
  for (const value of ["1", "0", "on", "false --INJECTED", true, "\ttrue"]) invalid("AETHER_FRAGMENT", value);
  invalid("AETHER_PROTOCOL", "--INJECTED");
  invalid("AETHER_SCAN", "verified");
  invalid("AETHER_NOIZE", "light;INJECTED");
  for (const value of ["192.000.2.1:443", "192.0.2.1", "192.0.2.1:0", "192.0.2.1:0443", "192.0.2.1:65536",
    "2001:db8::1:443", "[fe80::1%eth0]:443", "[192.0.2.1]:443", "example.test:443", "https://192.0.2.1:443",
    "[2001:db8::1]:2 --INJECTED", "192.0.2.1:443,192.0.2.2:443"]) {
    invalid("AETHER_PEER", value);
    invalid("AETHER_GOOL_PEER", value, { AETHER_PROTOCOL: "gool" });
  }
  invalid("AETHER_PEER", "192.0.2.2:443", { AETHER_PROTOCOL: "mim" });
  invalid("AETHER_GOOL_PEER", "192.0.2.2:2408");
  const { aether } = loadAetherConfig({ ...base, AETHER_FRAGMENT: "false", AETHER_PEER: "[2001:db8::1]:65535" });
  assert.equal(aether.fragment, false);
  assert.throws(() => buildAetherArgs(aether, { port: 0, configPath: CONFIG }), /SOCKS port/);
  assert.throws(() => buildAetherArgs(aether, { port: PORT, configPath: "./aether.toml" }), /absolute/);
});

test("managed Aether delegates DNS, preserves explicit Worker pins, and supports a different raw destination", async (t) => {
  const requests = [];
  let agentHost;
  const origin = await listenLocal(http.createServer((req, res) => {
    agentHost = req.headers.host;
    res.end("fixture");
  }));
  const local = await listenLocal(aetherFixture({ targetPort: origin.port, requests }));
  const dns = await startMockDns({ silent: true });
  t.after(async () => Promise.all([local.close(), origin.close(), dns.close()]));
  const env = { OUTBOUND_MODE: "aether", AETHER_SOCKS_PORT: String(local.port), AETHER_BIN: `${process.execPath}.missing`,
    AETHER_PEER: "192.0.2.42:8443", UPSTREAM_DNS_MODE: "custom", UPSTREAM_DNS: `${LOOPBACK}:${dns.port}` };
  const cfg = outboundConfig(env);
  const route = createOutbound(cfg);
  const pinned = createOutbound(outboundConfig(env, { upstreamIp: "192.0.2.84" }));
  const otherHost = createOutbound({ ...cfg, upstreamHost: "github.com", upstreamDnsMode: "system" });
  t.after(() => { route.destroy(); pinned.destroy(); otherHost.destroy(); });
  const response = await new Promise((resolve, reject) => {
    const req = http.get({ host: HOST, port: 443, agent: route.agent }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode)).on("error", reject);
    });
    req.on("error", reject);
  });
  assert.equal(response, 200);
  assert.equal(agentHost, `${HOST}:443`);
  const pinnedSocket = await pinned.connect();
  pinnedSocket.destroy();
  const otherSocket = await otherHost.connect();
  const otherClosed = once(otherSocket, "close");
  otherHost.destroy();
  await otherClosed;
  assert.deepEqual(requests, [{ type: 3, host: HOST, port: 443 }, { type: 1, host: "192.0.2.84", port: 443 },
    { type: 3, host: "github.com", port: 443 }]);
  assert.deepEqual(dns.queries, []);
});

test("a broken Aether SOCKS listener does not fall back to proxy or direct", async (t) => {
  let fallbacks = 0;
  const fallback = await listenLocal(net.createServer((socket) => { fallbacks++; socket.destroy(); }));
  const broken = await listenLocal(net.createServer((socket) => socket.once("data", () => socket.end(Buffer.from([5, 255])))));
  const route = createOutbound(outboundConfig({ AETHER_SOCKS_PORT: String(broken.port), UPSTREAM_PROXY: `socks5h://${LOOPBACK}:${fallback.port}` },
    { upstreamIp: LOOPBACK, upstreamPort: fallback.port }));
  t.after(async () => { route.destroy(); await Promise.all([broken.close(), fallback.close()]); });
  await assert.rejects(route.connect(), { code: "ERR_TG_PROXY_AUTH" });
  assert.equal(fallbacks, 0);
});

test("Aether preserves TLS SNI and rejects an untrusted origin even through a Worker IP pin", async (t) => {
  const file = (name) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
  const context = tls.createSecureContext({ cert: file("loopback-untrusted.pem"), key: file("loopback-key.pem") });
  let sni;
  const origin = await listenLocal(tls.createServer({ SNICallback(name, callback) { sni = name; callback(null, context); } }));
  const requests = [];
  const local = await listenLocal(aetherFixture({ targetPort: origin.port, requests }));
  const route = createOutbound(outboundConfig({ AETHER_SOCKS_PORT: String(local.port), AETHER_TLS_VERIFY: "false" },
    { upstreamIsHttps: true, upstreamIp: "192.0.2.9" }));
  t.after(async () => { route.destroy(); await Promise.all([local.close(), origin.close()]); });
  await assert.rejects(route.connect(), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" });
  assert.equal(sni, HOST);
  assert.deepEqual(requests, [{ type: 1, host: "192.0.2.9", port: 443 }]);
});

function mockUid(t, uid) {
  for (const name of ["getuid", "geteuid"]) {
    const original = Object.getOwnPropertyDescriptor(process, name);
    Object.defineProperty(process, name, { configurable: true, value: () => uid });
    t.after(() => original ? Object.defineProperty(process, name, original) : delete process[name]);
  }
}

function fixtureChildren(t, mode = "echo") {
  const records = [];
  const spawnChild = (bin, args, options) => {
    const wrapped = bin === "/usr/bin/setpriv";
    const prefix = wrapped ? args.slice(0, 3) : [];
    if (wrapped) assert.deepEqual(prefix, ["--no-new-privs", "--", process.execPath]);
    else assert.equal(bin, process.execPath);
    const aetherArgs = args.slice(prefix.length);
    const child = spawn(bin, [...prefix, FIXTURE, mode, ...aetherArgs], options);
    const record = { child, args: aetherArgs, options, closed: false };
    record.exited = new Promise((resolve) => child.once("close", () => { record.closed = true; resolve(); }));
    records.push(record);
    return child;
  };
  t.after(async () => {
    for (const record of records) if (!record.closed) record.child.kill("SIGKILL");
    await Promise.all(records.map(waitForExit));
  });
  return { spawnChild, records };
}

async function waitForExit(record) {
  let timeout;
  try {
    await Promise.race([record.exited, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error("Fixture child did not exit")), 4000);
    })]);
  } finally { clearTimeout(timeout); }
}

test("managed launch uses isolated state, honors the static port, and cleans up on stop", async (t) => {
  if (ROOT) mockUid(t, 1000);
  const { spawnChild, records } = fixtureChildren(t);
  const missing = outboundConfig({ AETHER_BIN: `${process.execPath}.missing` });
  await assert.rejects(launchAether(missing, false, { spawnChild }), { code: "ERR_TG_AETHER_EXECUTABLE" });
  const reservation = await listenLocal(net.createServer());
  const cfg = outboundConfig({ AETHER_BIN: process.execPath, AETHER_SOCKS_PORT: String(reservation.port) });
  try {
    await assert.rejects(launchAether(cfg, true, { spawnChild }), { code: "ERR_TG_AETHER_BIND" });
    assert.equal(records.length, 0);
  } finally { await reservation.close(); }
  const runner = await launchAether(cfg, true, { spawnChild, startupMs: 4000 });
  assert.deepEqual(runner.proxy, { scheme: "socks5h", host: LOOPBACK, port: reservation.port, auth: null });
  const [{ args, options }] = records;
  assert.equal(options.shell, false);
  assert.equal(options.stdio, "ignore");
  assert.equal(options.env.HOME, options.cwd);
  assert.equal(options.env.TMPDIR, options.cwd);
  assert.ok(Object.keys(options.env).every((name) => ["HOME", "TMPDIR", "SYSTEMROOT", "WINDIR", "USERPROFILE", "TEMP", "TMP"].includes(name.toUpperCase())));
  const configFile = args[args.indexOf("--config") + 1];
  assert.equal(dirname(configFile), options.cwd);
  assert.equal(fs.readFileSync(configFile, "ascii"), "fixture identity\n");
  if (process.platform !== "win32") assert.equal(fs.statSync(options.cwd).mode & 0o777, 0o700);
  runner.stop();
  runner.stop();
  await runner.exited;
  assert.equal(runner.dead, true);
  assert.equal(fs.existsSync(options.cwd), false);
});

test("ephemeral child starts once, survives concurrent leases, exits when idle, and can restart", async (t) => {
  if (ROOT) mockUid(t, 1000);
  const { spawnChild, records } = fixtureChildren(t);
  const acquire = createAetherRuntime({ spawnChild, startupMs: 4000, idleMs: 160 });
  const cfg = outboundConfig({ AETHER_BIN: process.execPath });
  const waiter = new AbortController();
  const canceled = acquire(cfg, waiter.signal);
  const [lease1, lease2] = [acquire(cfg, AbortSignal.timeout(5000)),
    acquire(outboundConfig({ AETHER_BIN: process.execPath }, { upstreamHost: "other.invalid" }), AbortSignal.timeout(5000))];
  waiter.abort();
  await assert.rejects(canceled, { name: "AbortError" });
  const [first, second] = await Promise.all([lease1, lease2]);
  assert.strictEqual(first.proxy, second.proxy);
  assert.equal(records.length, 1);
  first.release();
  first.release();
  await delay(220);
  assert.equal(records[0].closed, false);
  second.release();
  const prior = await acquire(cfg, AbortSignal.timeout(1000));
  assert.strictEqual(prior.proxy, first.proxy);
  await delay(220);
  assert.equal(records[0].closed, false);
  prior.release();
  await waitForExit(records[0]);
  assert.equal(fs.existsSync(records[0].options.cwd), false);
  const fresh = await acquire(cfg, AbortSignal.timeout(5000));
  assert.equal(records.length, 2);
  fresh.release(true);
  await waitForExit(records[1]);
  assert.equal(fs.existsSync(records[1].options.cwd), false);
});

test("readiness rejects a listener that never speaks SOCKS and a child that exits", async (t) => {
  if (ROOT) mockUid(t, 1000);
  const cfg = outboundConfig({ AETHER_BIN: process.execPath });
  const stall = fixtureChildren(t, "stall");
  const pending = launchAether(cfg, false, { spawnChild: stall.spawnChild, startupMs: 2500 });
  const rejected = assert.rejects(pending, { code: "ERR_TG_AETHER_START" });
  let tcpOpen = false;
  const until = performance.now() + 2200;
  while (!tcpOpen && performance.now() < until) {
    await delay(30);
    if (!stall.records.length) continue;
    const [bind] = stall.records[0].args.slice(1, 2);
    const probe = net.connect({ host: LOOPBACK, port: Number(bind.split(":")[1]) });
    tcpOpen = await once(probe, "connect").then(() => true, () => false);
    probe.destroy();
  }
  assert.equal(tcpOpen, true);
  await rejected;
  assert.equal(fs.existsSync(stall.records[0].options.cwd), false);
  const crashed = fixtureChildren(t, "exit");
  await assert.rejects(launchAether(cfg, false, { spawnChild: crashed.spawnChild, startupMs: 4000 }),
    (err) => err.code === "ERR_TG_AETHER_START" && !err.stack.includes("PRIVATE FIXTURE OUTPUT") && !err.cause);
  assert.equal(fs.existsSync(crashed.records[0].options.cwd), false);
});

test("shutdown cancels the last pending child startup without waiting for idle expiry", async (t) => {
  if (ROOT) mockUid(t, 1000);
  const { spawnChild, records } = fixtureChildren(t, "stall");
  const stopping = new AbortController();
  const acquire = createAetherRuntime({ startupMs: 10000, idleMs: 10000, spawnChild: (...args) => {
    const child = spawnChild(...args);
    stopping.abort();
    return child;
  } });
  await assert.rejects(acquire(outboundConfig({ AETHER_BIN: process.execPath }), stopping.signal, stopping.signal),
    { name: "AbortError" });
  await waitForExit(records[0]);
  assert.equal(fs.existsSync(records[0].options.cwd), false);
});

test("root refuses to spawn even with an absolute executable and test dependency", async (t) => {
  if (!ROOT) mockUid(t, 0);
  const cfg = outboundConfig({ AETHER_BIN: process.execPath });
  const spawnChild = () => assert.fail("root must not reach spawn");
  await assert.rejects(launchAether(cfg, false, { spawnChild }), { code: "ERR_TG_AETHER_ROOT" });
});
