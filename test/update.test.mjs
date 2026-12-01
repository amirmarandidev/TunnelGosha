import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { createUpdater } from "../src/update.mjs";
import { compareVersions, createUpdateNetwork, LATEST_RELEASE_URL, parseUpdateVersion, REPO } from "../src/update-network.mjs";

const OLD = "1.2.0";
const NEXT = "1.3.0";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const TAG_SHA = "a".repeat(40);
const ARCHIVE = "TunnelGosha.tar.gz";
const PRIVATE = "secret-fixture-do-not-print-4782";
const ENV = `# Operator settings\nRELAY_KEY=${PRIVATE}\n`;
const LATEST_PATH = new URL(LATEST_RELEASE_URL).pathname;
const ROOT = `/repos/${REPO}/git`;
const BASH = process.platform === "win32" ? path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "/bin/bash";
const WIN = process.platform === "win32";
const MODULES = [
  "server.mjs", "outbound.mjs", "outbound-reality.mjs", "reality-runtime.mjs", "relay.mjs", "relay-websocket.mjs", "local-ca.mjs",
  "scanner.mjs", "scanner-panel.mjs", "panel-icons.mjs", "vazirmatn.woff2", "vazirmatn.OFL.txt", "outbound-aether.mjs", "aether-runtime.mjs",
  "build-seal.mjs", "update.mjs", "update-network.mjs", "update-install.mjs", "update-control.mjs"
];

// Public test-only keypair, trusted explicitly by tests and valid only for the fixture's loopback IP.
const testTls = {
  key: `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgnGInGbfCuk9VtYZi
Nh3l1giUtk77YB2OkcDGqwKV4r6hRANCAAR9//ZsnP/pUwj/ltuuwiwSYzYJCNcR
3TRNXcy465PooyOYXsSSDmSsCAxGK3GZ7GAY6SfB58H4n2Cwe7KrrlOw
-----END PRIVATE KEY-----`,
  cert: `-----BEGIN CERTIFICATE-----
MIIBcTCCARegAwIBAgIBATAKBggqhkjOPQQDAjAuMSwwKgYDVQQDDCNUdW5uZWxH
b3NoYSBvZmZsaW5lIHVwZGF0ZXIgZml4dHVyZTAgFw0yMDAxMDEwMDAwMDBaGA8y
MDk5MDEwMTAwMDAwMFowLjEsMCoGA1UEAwwjVHVubmVsR29zaGEgb2ZmbGluZSB1
cGRhdGVyIGZpeHR1cmUwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAR9//ZsnP/p
Uwj/ltuuwiwSYzYJCNcR3TRNXcy465PooyOYXsSSDmSsCAxGK3GZ7GAY6SfB58H4
n2Cwe7KrrlOwoyQwIjAPBgNVHREECDAGhwR/AAABMA8GA1UdEwEB/wQFMAMBAf8w
CgYIKoZIzj0EAwIDSAAwRQIgEINKjweLp7qBY4tqW+Ku3ywMuPSIP4biccuUd+Jx
XlsCIQCcsN84XIz2sQHNamZUP2+v0W/NJ3RHpH6Fzp+gAxHySQ==
-----END CERTIFICATE-----`
};

function errorCode(code) {
  return (error) => {
    assert.equal(error.code, `ERR_TG_UPDATE_${code}`);
    assert.doesNotMatch(error.stack, new RegExp(PRIVATE));
    assert.equal(Object.hasOwn(error, "cause"), false);
    return true;
  };
}

function json(res, value) {
  res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(value));
}

async function listen(t, handler, tls) {
  const visits = [];
  const handle = (req, res) => {
    visits.push(req.url);
    handler(req, res);
  };
  const server = tls ? https.createServer(tls, handle) : http.createServer(handle);
  await once(server.listen(0, "127.0.0.1"), "listening");
  t.after(async () => {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  });
  const port = server.address().port;
  const origin = `${tls ? "https" : "http"}://127.0.0.1:${port}`;
  return { port, origin, visits, options: { currentVersion: OLD, allowHttpInTests: true, latestUrl: origin + LATEST_PATH } };
}

function payload(version, modules = MODULES) {
  const files = new Map([
    ["install.sh", `#!/usr/bin/env bash\nRELAY_MODULES=(\n  ${modules.join(" ")}\n)\n`],
    ["tunnelgosha-cli.sh", "#!/usr/bin/env bash\nexit 0\n"],
    ["package.json", JSON.stringify({ name: "tunnelgosha", version, type: "module" })]
  ]);
  for (const module of modules) files.set(`src/${module}`, `export default ${JSON.stringify(version)};\n`);
  files.set("src/server.mjs", `export const VERSION = "${version}";\n`);
  files.set("src/vazirmatn.woff2", Buffer.from([0x77, 0x4f, 0x46, 0x32, 0, 0, 0xff, 0x0a]));
  files.set("src/vazirmatn.OFL.txt", "Font license fixture\n");
  return files;
}

function digest(body) {
  return createHash("sha256").update(body).digest("hex");
}

function archive(files, extra = []) {
  const chunks = [];
  for (const [name, content, type = "0"] of [...[...files].map(([name, contents]) => [`release/${name}`, contents]), ...extra]) {
    const body = Buffer.from(content);
    const header = Buffer.alloc(512);
    header.write(name);
    header.write("0000644\0", 100);
    header.write(body.length.toString(8).padStart(11, "0") + "\0", 124);
    header[156] = type.charCodeAt(0);
    header.write("ustar\0" + "00", 257);
    header.fill(32, 148, 156);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    chunks.push(header, body, Buffer.alloc((512 - body.length % 512) % 512));
  }
  chunks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(chunks));
}

async function releaseServer(t, files = payload(NEXT)) {
  const status = { tag: `v${NEXT}`, assets: [], notes: "", annotated: true, overrides: new Map(), attachments: new Map() };
  const info = await listen(t, (req, res) => {
    const overridden = status.overrides.get(req.url);
    if (overridden) return overridden(res);
    if (req.url === LATEST_PATH) return json(res, {
      tag_name: status.tag, draft: false, prerelease: false, assets: status.assets,
      html_url: `https://bad.invalid/${PRIVATE}`, tarball_url: `https://codeload.github.com/${PRIVATE}`, target_commitish: "main", body: status.notes
    });
    if (req.url === `${ROOT}/ref/tags/${encodeURIComponent(status.tag)}`) return json(res, {
      ref: `refs/tags/${status.tag}`, object: status.annotated ? { sha: TAG_SHA, type: "tag" } : { sha: SHA, type: "commit" }
    });
    if (req.url === `${ROOT}/tags/${TAG_SHA}`) return json(res, { tag: status.tag, sha: TAG_SHA, object: { sha: SHA, type: "commit" } });
    const raw = `/${REPO}/${SHA}/`;
    if (req.url.startsWith(raw) && files.has(req.url.slice(raw.length))) return res.end(files.get(req.url.slice(raw.length)));
    const assets = `/${REPO}/releases/download/${encodeURIComponent(status.tag)}/`;
    if (req.url.startsWith(assets) && status.attachments.has(req.url.slice(assets.length))) return res.end(status.attachments.get(req.url.slice(assets.length)));
    res.writeHead(404).end(PRIVATE);
  });
  return { ...info, status };
}

async function exchangeFixture(live, staged) {
  // Test transport only; production uses RENAME_EXCHANGE, never three renames.
  const previous = `${staged}-previous`;
  await fs.rename(live, previous);
  await fs.rename(staged, live);
  await fs.rename(previous, staged);
}

async function layout(t) {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "tg-update-fixture-"));
  const appDir = path.join(root, "live app");
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(appDir, { mode: 0o750 });
  const old = payload(OLD, [...MODULES, "obsolete.mjs"]);
  for (const [name, body] of old) await fs.writeFile(path.join(appDir, path.basename(name)), body, { mode: 0o644 });
  const envFile = path.join(appDir, ".env");
  await fs.writeFile(envFile, ENV, { mode: 0o600 });
  const configDir = path.join(appDir, "private");
  await fs.mkdir(configDir, { mode: 0o700 });
  await fs.writeFile(path.join(configDir, "local.key"), PRIVATE, { mode: 0o640 });
  const external = path.join(root, "external.env");
  await fs.writeFile(external, ENV, { mode: 0o600 });
  return { root, appDir, envFile, external, original: old, activate: () => assert.fail("must not activate"), rollback: () => assert.fail("must not restart"),
    async clean() { assert.deepEqual((await fs.readdir(root)).sort(), ["external.env", "live app"]); },
    async version() { return JSON.parse(await fs.readFile(path.join(appDir, "package.json"))).version; },
    async unchanged() {
      for (const [name, body] of old) assert.deepEqual(await fs.readFile(path.join(appDir, path.basename(name))), Buffer.from(body), name);
      assert.equal(await fs.readFile(envFile, "utf8"), ENV);
      assert.equal(await fs.readFile(external, "utf8"), ENV);
      assert.equal(await fs.readFile(path.join(configDir, "local.key"), "utf8"), PRIVATE);
    }
  };
}

function fixtureUpdater(fixture, options = {}) {
  return createUpdater({ ...fixture.options, exchangeForTests: exchangeFixture, bashPathForTests: BASH, ...options });
}

test("strict SemVer precedence, identifiers, and bounds", () => {
  const versions = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.0.1", "10.0.0"];
  for (const [i, a] of versions.entries()) {
    for (const [j, b] of versions.entries()) assert.equal(compareVersions(parseUpdateVersion(a), parseUpdateVersion(b)), Math.sign(i - j));
  }
  assert.equal(compareVersions(parseUpdateVersion("v1.2.3+01"), parseUpdateVersion("1.2.3+different")), 0);
  assert.equal(compareVersions(parseUpdateVersion("9007199254740993.0.0"), parseUpdateVersion("9007199254740992.0.0")), 1);
  for (const value of [undefined, 123, [], "V1.2.3", "1.2", "01.2.3", "1.02.3", "1.2.03", "1.2.3-01", "1.2.3-", "1.2.3+a..b",
    "1.2.3\n", "v1.2.3/v2.0.0", `1.2.3+${"x".repeat(128)}`, PRIVATE]) assert.throws(() => parseUpdateVersion(value), errorCode("VERSION"));
});

test("production uses the fixed latest endpoint and exact HTTPS origins, not environment or connector URLs", async () => {
  const options = { currentVersion: OLD, allowHttpInTests: true };
  for (const url of ["http://localhost:8000", "http://127.1:8000", "http://2130706433:8000", "http://0x7f000001:8000", "http://127.00.0.1:8000",
    "http://127.0.0.1.:8000", "https://api.github.com/elsewhere", "http://[::ffff:127.0.0.1]:8000", "http://192.0.2.1", "http://@127.0.0.1:8000"])
    assert.throws(() => createUpdater({ ...options, latestUrl: url }), errorCode("ORIGIN"));
  assert.throws(() => createUpdater({ currentVersion: OLD, latestUrl: "http://127.0.0.1:8000" }), errorCode("ORIGIN"));
  assert.throws(() => createUpdater({ ...options, testCa: testTls.cert }), errorCode("OPTIONS"));
  assert.throws(() => createUpdater({ ...options, exchangeForTests: exchangeFixture }), errorCode("OPTIONS"));
  const attempted = [];
  const connect = (url) => { attempted.push(url.href); throw new Error(PRIVATE); };
  const prior = process.env.TUNNELGOSHA_UPDATE_URL;
  process.env.TUNNELGOSHA_UPDATE_URL = "http://127.0.0.1:8000";
  try { await assert.rejects(createUpdater({ ...options, connect }).check(), errorCode("REQUEST")); }
  finally {
    if (prior === undefined) delete process.env.TUNNELGOSHA_UPDATE_URL;
    else process.env.TUNNELGOSHA_UPDATE_URL = prior;
  }
  assert.deepEqual(attempted, [LATEST_RELEASE_URL]);
  const network = createUpdateNetwork({ connect });
  const allowed = ["api.github.com", "github.com", "objects.githubusercontent.com", "raw.githubusercontent.com"];
  const get = (url) => network.get(url, { signal: new AbortController().signal, limit: 1024 });
  for (const host of allowed) await assert.rejects(get(`https://${host}/test`), errorCode("REQUEST"));
  for (const url of ["http://api.github.com/test", "https://github.com:444/test", "https://github.com./test", "https://github.com.bad.invalid",
    "https://bad.github.com", "https://codeload.github.com", "https://release-assets.githubusercontent.com", `https://${PRIVATE}@github.com/test`,
    "https://github.com/test#", "https://%67ithub.com/test", "https://github.com\\@bad.invalid/"])
    await assert.rejects(get(url), errorCode("ORIGIN"));
  assert.deepEqual(attempted.slice(1), allowed.map((host) => `https://${host}/test`));
});

test("cache coalesces active checks, expires, and does not expose release metadata or redirects", async (t) => {
  let version = "v1.3.0";
  const fixture = await listen(t, (req, res) => json(res, { tag_name: version, body: PRIVATE, html_url: `https://bad.invalid/${PRIVATE}` }));
  const updater = createUpdater({ ...fixture.options, ttlMs: 100 });
  const request = updater.check();
  assert.equal(updater.check({ force: true }), request);
  const result = await request;
  assert.deepEqual(result, { currentVersion: OLD, latestVersion: NEXT, updateAvailable: true, releaseUrl: `https://github.com/${REPO}/releases/tag/v${NEXT}` });
  assert.equal(Object.isFrozen(result), true);
  version = "v1.1.0";
  assert.equal(await updater.check(), result);
  assert.equal(fixture.visits.length, 1);
  await delay(120);
  assert.equal((await updater.check()).updateAvailable, false);
  version = `v${OLD}+rebuild`;
  assert.equal((await updater.check({ force: true })).updateAvailable, false);
  assert.equal(fixture.visits.length, 3);
});

test("rejects malformed, unpublished, oversized, encoded or incomplete latest metadata", async (t) => {
  let send;
  const fixture = await listen(t, (_req, res) => send(res));
  const updater = createUpdater(fixture.options);
  for (const [code, response] of [
    ["RELEASE", (res) => res.end(`{"invalid": ${PRIVATE}`)],
    ["RELEASE", (res) => res.end(Buffer.from([0xff, 0xfe]))],
    ["VERSION", (res) => json(res, { tag_name: PRIVATE })],
    ["RELEASE", (res) => json(res, { tag_name: `v${NEXT}`, draft: true })],
    ["RELEASE", (res) => json(res, { tag_name: `v${NEXT}`, prerelease: true })],
    ["RELEASE", (res) => json(res, { tag_name: `v${NEXT}`, assets: "invalid" })],
    ["HTTP", (res) => res.writeHead(404).end(PRIVATE)],
    ["HTTP", (res) => res.writeHead(200, { "Content-Encoding": "gzip" }).end(PRIVATE)],
    ["SIZE", (res) => res.writeHead(200, { "Content-Length": 262145 }).end(PRIVATE)],
    ["SIZE", (res) => { res.write(Buffer.alloc(262144)); res.end("x"); }],
    ["REQUEST", (res) => { res.writeHead(200, { "Content-Length": 4096 }); res.end(PRIVATE); }]
  ]) {
    send = response;
    await assert.rejects(updater.check({ force: true }), errorCode(code));
  }
});

test("checks every redirect and literal loopback authority without allowing port changes", async (t) => {
  let location;
  const fixture = await listen(t, (req, res) => {
    if (req.url === "/redirected") return json(res, { tag_name: NEXT });
    res.writeHead(302, location ? { Location: location } : {}).end(PRIVATE);
  });
  const updater = createUpdater(fixture.options);
  location = "/redirected";
  assert.equal((await updater.check()).latestVersion, NEXT);
  for (const candidate of ["https://codeload.github.com/a", "http://127.0.0.1:1/", `//127.0.0.2:${fixture.port}/`,
    `http://2130706433:${fixture.port}/redirected`, `http://localhost:${fixture.port}/redirected`,
    `http://${PRIVATE}@127.0.0.1:${fixture.port}/redirected`, "/redirected#private"]) {
    location = candidate;
    await assert.rejects(updater.check({ force: true }), errorCode("ORIGIN"));
  }
  location = null;
  await assert.rejects(updater.check({ force: true }), errorCode("REDIRECT"));
  location = LATEST_PATH;
  fixture.visits.length = 0;
  await assert.rejects(updater.check({ force: true }), errorCode("REDIRECT"));
  assert.equal(fixture.visits.length, 5);
});

test("the shared check deadline covers connector negotiation and a stalled body", async (t) => {
  const fixture = await listen(t, (_req, res) => { res.write('{"tag_name":'); });
  let signalSeen;
  const hung = createUpdater({ ...fixture.options, timeoutMs: 30, connect(_url, { signal }) {
    signalSeen = signal;
    return new Promise(() => {});
  } });
  await assert.rejects(hung.check(), errorCode("TIMEOUT"));
  assert.equal(signalSeen.aborted, true);
  assert.deepEqual(fixture.visits, []);
  await assert.rejects(createUpdater({ ...fixture.options, timeoutMs: 80 }).check(), errorCode("TIMEOUT"));
  assert.deepEqual(fixture.visits, [LATEST_PATH]);
});

test("TLS remains verified with and without the active raw connector; no direct fallback", async (t) => {
  const fixture = await listen(t, (_req, res) => json(res, { tag_name: NEXT }), testTls);
  assert.equal((await createUpdater({ ...fixture.options, testCa: testTls.cert }).check()).latestVersion, NEXT);
  await assert.rejects(createUpdater(fixture.options).check(), errorCode("REQUEST"));
  const urls = [];
  const connect = async (url, { signal }) => {
    urls.push(url.href);
    const socket = net.connect(fixture.port, "127.0.0.1");
    await once(socket, "connect", { signal });
    socket.pause();
    url.hostname = "bad.invalid"; // A hook cannot change the HTTP destination or TLS identity.
    return socket;
  };
  const routed = { ...fixture.options, testCa: testTls.cert, connect };
  assert.equal((await createUpdater(routed).check()).latestVersion, NEXT);
  const wrongHost = fixture.options.latestUrl.replace("127.0.0.1", "127.0.0.2");
  await assert.rejects(createUpdater({ ...routed, latestUrl: wrongHost }).check(), errorCode("REQUEST"));
  await assert.rejects(createUpdater({ ...routed, connect() { throw new Error(PRIVATE); } }).check(), errorCode("REQUEST"));
  assert.deepEqual(urls, [fixture.options.latestUrl, wrongHost]);
  assert.deepEqual(fixture.visits, [LATEST_PATH, LATEST_PATH]);
});

test("install revalidates cached selection and refuses equal, older, or independently changed versions", async (t) => {
  const fixture = await releaseServer(t);
  const local = await layout(t);
  const updater = fixtureUpdater(fixture);
  assert.equal((await updater.check()).latestVersion, NEXT);
  fixture.status.tag = "v1.4.0";
  await assert.rejects(updater.install({ ...local, expectedVersion: NEXT }), errorCode("STALE"));
  fixture.status.tag = `v${OLD}+build-only`;
  await assert.rejects(updater.install(local), errorCode("CURRENT"));
  fixture.status.tag = "v1.0.0";
  await assert.rejects(updater.install(local), errorCode("CURRENT"));
  assert.equal(fixture.visits.length, 4);
  assert.ok(fixture.visits.every((url) => url === LATEST_PATH));
  await local.unchanged();
  const pkg = path.join(local.appDir, "package.json");
  await fs.writeFile(pkg, JSON.stringify({ name: "tunnelgosha", type: "module", version: "1.9.0" }));
  await assert.rejects(updater.install(local), errorCode("STALE"));
  assert.equal(await local.version(), "1.9.0");
  assert.equal(fixture.visits.length, 4);
  await local.clean();
});

test("installs complete commit-pinned files atomically, including new modules and private writable layout data", async (t) => {
  const files = payload(NEXT, [...MODULES, "next-feature.mjs", "maintenance.sh"]);
  files.set("src/maintenance.sh", "#!/usr/bin/env bash\nexit 0\n");
  const fixture = await releaseServer(t, files);
  const local = await layout(t);
  const events = [];
  const routed = [];
  const updater = fixtureUpdater(fixture, {
    async connect(url, { signal }) {
      routed.push(url.pathname);
      const socket = net.connect(fixture.port, "127.0.0.1");
      await once(socket, "connect", { signal });
      socket.pause();
      return socket;
    },
    async exchangeForTests(live, staged) {
      events.push("exchange");
      if (!WIN) assert.equal((await fs.stat(path.dirname(staged))).mode & 0o777, 0o700);
      assert.equal(await local.version(), OLD);
      assert.equal(await fs.readFile(path.join(staged, "next-feature.mjs"), "utf8"), `export default "${NEXT}";\n`);
      await exchangeFixture(live, staged);
    }
  });
  const result = await updater.install({ ...local, expectedVersion: `v${NEXT}`, envFile: local.external,
    async quiesce({ version }) {
      events.push("quiesce");
      assert.equal(version, OLD);
      await fs.appendFile(local.envFile, "LAST_MINUTE_VALUE=yes\n");
    },
    async activate({ appDir, version, signal }) {
      events.push("activate");
      assert.equal(appDir, local.appDir);
      assert.equal(version, NEXT);
      assert.equal(signal.aborted, false);
      assert.equal(await local.version(), NEXT);
      for (const [file, bytes] of files) assert.deepEqual(await fs.readFile(path.join(appDir, path.basename(file))), Buffer.from(bytes));
      assert.equal(await fs.readFile(local.envFile, "utf8"), ENV + "LAST_MINUTE_VALUE=yes\n");
      assert.equal(await fs.readFile(local.external, "utf8"), ENV);
      assert.equal(await fs.readFile(path.join(appDir, "private", "local.key"), "utf8"), PRIVATE);
      if (!WIN) {
        assert.equal((await fs.stat(local.envFile)).mode & 0o777, 0o600);
        assert.equal((await fs.stat(path.join(appDir, "private"))).mode & 0o777, 0o700);
        assert.equal((await fs.stat(path.join(appDir, "tunnelgosha-cli.sh"))).mode & 0o777, 0o755);
      }
    }
  });
  assert.deepEqual(result, { previousVersion: OLD, version: NEXT });
  assert.deepEqual(events, ["quiesce", "exchange", "activate"]);
  assert.deepEqual(fixture.visits, [LATEST_PATH, `${ROOT}/ref/tags/v${NEXT}`, `${ROOT}/tags/${TAG_SHA}`, ...[...files.keys()].map((name) => `/${REPO}/${SHA}/${name}`)]);
  assert.deepEqual(routed, fixture.visits);
  await assert.rejects(fs.access(path.join(local.appDir, "obsolete.mjs")), { code: "ENOENT" });
  await local.clean();
});

test("verifies both release asset SHA-256 and checksum list before extracting the complete bundle", async (t) => {
  const files = payload(NEXT);
  const body = archive(files);
  const sum = `${digest(body)} *${ARCHIVE}\n`;
  const fixture = await releaseServer(t);
  fixture.status.assets = [{ name: ARCHIVE, id: 41, digest: `sha256:${digest(body)}` }, { name: "SHA256SUMS", id: 42, digest: `sha256:${digest(sum)}` }];
  fixture.status.notes = `**SHA-256:** \`${digest(body)}\`\n`;
  const assetApi = `/repos/${REPO}/releases/assets`;
  fixture.status.overrides.set(`${assetApi}/41`, (res) => res.writeHead(200, { "Content-Type": "application/octet-stream" }).end(body));
  fixture.status.overrides.set(`${assetApi}/42`, (res) => json(res, { name: "SHA256SUMS" }));
  fixture.status.attachments.set("SHA256SUMS", sum);
  const local = await layout(t);
  await fixtureUpdater(fixture).install({ ...local, async activate() { assert.equal(await local.version(), NEXT); } });
  assert.deepEqual(fixture.visits, [LATEST_PATH, `${assetApi}/42`, `/${REPO}/releases/download/v${NEXT}/SHA256SUMS`, `${assetApi}/41`]);
  await local.clean();
});

test("off-allowlist archive redirect falls back only when there is no advertised checksum", async (t) => {
  const fixture = await releaseServer(t);
  fixture.status.annotated = false;
  const asset = { name: ARCHIVE };
  fixture.status.assets = [asset];
  fixture.status.overrides.set(`/${REPO}/releases/download/v${NEXT}/${ARCHIVE}`, (res) => res.writeHead(302, {
    Location: `https://release-assets.githubusercontent.com/${PRIVATE}`
  }).end());
  const local = await layout(t);
  const updater = fixtureUpdater(fixture);
  asset.digest = `sha256:${"a".repeat(64)}`;
  await assert.rejects(updater.install(local), errorCode("CHECKSUM"));
  assert.equal(fixture.visits.length, 2);
  await local.unchanged();
  delete asset.digest;
  await updater.install({ ...local, activate: () => local.version().then((version) => version === NEXT) });
  assert.ok(fixture.visits.some((name) => name === `/${REPO}/${SHA}/src/server.mjs`));
  assert.ok(!fixture.visits.includes(`${ROOT}/tags/${TAG_SHA}`));
  await local.clean();
});

test("missing, malformed, tampered or conflicting checksums do not change any installed files", async (t) => {
  const fixture = await releaseServer(t);
  const local = await layout(t);
  const updater = fixtureUpdater(fixture);
  const body = archive(payload(NEXT));
  fixture.status.attachments.set(ARCHIVE, body);
  for (const [assets, sidecar] of [
    [[{ name: "SHA256SUMS" }], `${digest(body)} ${ARCHIVE}\n`],
    [[{ name: "TunnelGosha.zip", digest: `sha256:${digest(body)}` }], undefined],
    [[{ name: ARCHIVE }, { name: "alternate.tar.xz", digest: `sha256:${digest(body)}` }], undefined],
    [[{ name: ARCHIVE, digest: `sha256:${PRIVATE}` }], undefined],
    [[{ name: ARCHIVE, digest: `sha256:${"0".repeat(64)}` }], undefined],
    [[{ name: ARCHIVE }, { name: "SHA256SUMS" }], undefined],
    [[{ name: ARCHIVE }, { name: "SHA256SUMS" }], `${digest(body)} wrong-file\n`],
    [[{ name: ARCHIVE, digest: `sha256:${digest(body)}` }, { name: "SHA256SUMS" }], `${"0".repeat(64)} ${ARCHIVE}\n`]
  ]) {
    fixture.status.assets = assets;
    if (sidecar) fixture.status.attachments.set("SHA256SUMS", sidecar);
    else fixture.status.attachments.delete("SHA256SUMS");
    await assert.rejects(updater.install(local), errorCode("CHECKSUM"));
  }
  fixture.status.assets = [];
  fixture.status.notes = `SHA-256: ${digest(body)}`;
  await assert.rejects(updater.install(local), errorCode("CHECKSUM"));
  assert.ok(!fixture.visits.some((name) => name.startsWith(ROOT)));
  await local.unchanged();
  await local.clean();
});

test("rejects traversal, links, invalid gzip and oversized expansion even with a correct digest", async (t) => {
  const fixture = await releaseServer(t);
  const local = await layout(t);
  const updater = fixtureUpdater(fixture);
  const files = payload(NEXT);
  const bodies = [archive(files, [["release/../outside", "invalid"]]), archive(files, [["release/link", "", "2"]]),
    archive(files, [["release/INSTALL.SH", "duplicate"]]), archive(files, [["release/src", "not a directory"]]),
    Buffer.from("not gzip"), gzipSync(Buffer.alloc(32 * 1024 * 1024 + 1))];
  for (const body of bodies) {
    fixture.status.assets = [{ name: ARCHIVE, digest: `sha256:${digest(body)}` }];
    fixture.status.attachments.set(ARCHIVE, body);
    await assert.rejects(updater.install(local), errorCode("BUNDLE"));
  }
  await local.unchanged();
  await local.clean();
});

test("invalid tag ref, raw path redirects, invalid manifest, missing modules, and syntax errors preserve the install", async (t) => {
  const files = payload(NEXT);
  const fixture = await releaseServer(t, files);
  const local = await layout(t);
  const updater = fixtureUpdater(fixture);
  const overrides = fixture.status.overrides;
  const ref = `${ROOT}/ref/tags/v${NEXT}`;
  overrides.set(ref, (res) => json(res, { ref: `refs/tags/v${NEXT}`, object: { sha: "../wrong", type: "commit" } }));
  await assert.rejects(updater.install(local), errorCode("TAG"));
  overrides.delete(ref);
  const cli = `/${REPO}/${SHA}/tunnelgosha-cli.sh`;
  overrides.set(cli, (res) => res.writeHead(302, { Location: `/${REPO}/main/tunnelgosha-cli.sh` }).end());
  await assert.rejects(updater.install(local), errorCode("ORIGIN"));
  overrides.delete(cli);
  const installer = files.get("install.sh");
  for (const [code, filename, contents] of [
    ["BUNDLE", "install.sh", installer.replace("vazirmatn.OFL.txt", "")],
    ["BUNDLE", "install.sh", installer.replace("server.mjs", "../server.mjs")],
    ["BUNDLE", "install.sh", installer + "RELAY_MODULES=(other.mjs)\n"],
    ["HTTP", "src/vazirmatn.woff2", undefined],
    ["SIZE", "src/vazirmatn.woff2", Buffer.alloc(2 * 1024 * 1024 + 1)],
    ["BUNDLE", "src/vazirmatn.woff2", ""],
    ["BUNDLE", "src/vazirmatn.woff2", "not a WOFF2 font"],
    ["BUNDLE", "package.json", payload(OLD).get("package.json")],
    ["BUNDLE", "src/server.mjs", payload(OLD).get("src/server.mjs")],
    ["SYNTAX", "tunnelgosha-cli.sh", `if true; then #${PRIVATE}\n`],
    ["SYNTAX", "install.sh", installer + `if true; then #${PRIVATE}\n`],
    ["SYNTAX", "src/panel-icons.mjs", `export default [ // ${PRIVATE}\n`]
  ]) {
    const previous = files.get(filename);
    if (contents === undefined) files.delete(filename);
    else files.set(filename, contents);
    await assert.rejects(updater.install(local), errorCode(code));
    files.set(filename, previous);
    await local.unchanged();
    await local.clean();
  }
});

test("checkout, configuration collision and nonworking exchange fail closed", async (t) => {
  const fixture = await releaseServer(t, payload(NEXT, [...MODULES, "private"]));
  const local = await layout(t);
  for (const dir of [local.appDir, local.root]) {
    const git = path.join(dir, ".git");
    await fs.writeFile(git, "gitdir: worktree path");
    await assert.rejects(fixtureUpdater(fixture).install(local), errorCode("LAYOUT"));
    await fs.unlink(git);
  }
  assert.deepEqual(fixture.visits, []);
  await assert.rejects(fixtureUpdater(fixture).install(local), errorCode("CONFIG"));
  const general = await releaseServer(t);
  const updater = fixtureUpdater(general, { exchangeForTests() { throw new Error(PRIVATE); } });
  await assert.rejects(updater.install(local), errorCode("EXCHANGE"));
  await local.unchanged();
  await local.clean();
});

test("failed health stops the candidate, restores all original files atomically, and verifies previous health", async (t) => {
  const fixture = await releaseServer(t);
  const local = await layout(t);
  const events = [];
  const updater = fixtureUpdater(fixture, { exchangeForTests: async (...args) => { events.push("exchange"); await exchangeFixture(...args); } });
  await assert.rejects(updater.install({ ...local,
    quiesce() { events.push("quiesce"); },
    async activate({ version }) {
      events.push("activate");
      assert.equal(version, NEXT);
      assert.equal(await local.version(), NEXT);
      await fs.writeFile(local.envFile, "changed by failed candidate\n");
      await fs.writeFile(path.join(local.appDir, "private", "local.key"), "changed too");
      throw new Error(PRIVATE);
    },
    async deactivate({ version }) { events.push("deactivate"); assert.equal(await local.version(), version); },
    async rollback({ version, signal }) {
      events.push("rollback");
      assert.equal(version, OLD);
      assert.equal(signal.aborted, false);
      await local.unchanged();
    }
  }), errorCode("ROLLED_BACK"));
  assert.deepEqual(events, ["quiesce", "exchange", "activate", "deactivate", "exchange", "rollback"]);
  await local.unchanged();
  await local.clean();
});

test("verifies exchanged release bytes before activation and restores if they changed", async (t) => {
  const fixture = await releaseServer(t);
  const local = await layout(t);
  let exchanges = 0;
  let restored = false;
  const updater = fixtureUpdater(fixture, { exchangeForTests: async (live, staged) => {
    await exchangeFixture(live, staged);
    if (++exchanges === 1) await fs.writeFile(path.join(live, "panel-icons.mjs"), "export default 'changed after validation';\n");
  } });
  await assert.rejects(updater.install({ ...local, async rollback() { await local.unchanged(); restored = true; } }), errorCode("ROLLED_BACK"));
  assert.equal(restored, true);
  assert.equal(exchanges, 2);
  await local.clean();
});

test("rollback restart failure is distinct from verified restoration; cancellation cannot cancel rollback", async (t) => {
  const fixture = await releaseServer(t);
  const local = await layout(t);
  const updater = fixtureUpdater(fixture);
  const controller = new AbortController();
  let verified = false;
  await assert.rejects(updater.install({ ...local, signal: controller.signal,
    activate({ signal }) {
      assert.equal(signal.aborted, false);
      controller.abort(new Error(PRIVATE));
      return new Promise(() => {});
    },
    async rollback({ signal }) { assert.equal(signal.aborted, false); await local.unchanged(); verified = true; return false; }
  }), errorCode("ROLLBACK"));
  assert.equal(verified, true);
  await local.unchanged();
  await local.clean();
  await assert.rejects(updater.install({ ...local, signal: controller.signal }), errorCode("CANCELLED"));
});

test("rollback exchange failure retains owner-only original data and prevents another install", async (t) => {
  const fixture = await releaseServer(t);
  const local = await layout(t);
  let backup;
  const updater = fixtureUpdater(fixture, { exchangeForTests: async (live, staged) => {
    if (backup) throw new Error(PRIVATE);
    backup = staged;
    await exchangeFixture(live, staged);
  } });
  await assert.rejects(updater.install({ ...local, activate: () => false }), errorCode("ROLLBACK"));
  assert.equal(await local.version(), NEXT);
  assert.equal(JSON.parse(await fs.readFile(path.join(backup, "package.json"))).version, OLD);
  assert.equal(await fs.readFile(path.join(backup, ".env"), "utf8"), ENV);
  if (!WIN) assert.equal((await fs.stat(path.dirname(backup))).mode & 0o777, 0o700);
  await assert.rejects(updater.install(local), errorCode("LOCKED"));
});

test("concurrent installs serialize before fetching and a successful install invalidates the old writer", async (t) => {
  const fixture = await releaseServer(t);
  const local = await layout(t);
  const updater = fixtureUpdater(fixture);
  let enter;
  let finish;
  const started = new Promise((resolve) => { enter = resolve; });
  const held = new Promise((resolve) => { finish = resolve; });
  const install = updater.install({ ...local, activate() { enter(); return held; } });
  await Promise.race([started, install]);
  try {
    const before = fixture.visits.length;
    await assert.rejects(updater.install(local), errorCode("LOCKED"));
    assert.equal(fixture.visits.length, before);
  } finally { finish(true); }
  assert.equal((await install).version, NEXT);
  await assert.rejects(updater.install(local), errorCode("STALE"));
  await local.clean();
});

test("native Linux directory exchange or the platform fixture also verifies rollback", async (t) => {
  const fixture = await releaseServer(t);
  const local = await layout(t);
  const updater = fixtureUpdater(fixture, { exchangeForTests: process.platform === "linux" ? undefined : exchangeFixture });
  let attempted = false;
  let restored = false;
  await assert.rejects(updater.install({ ...local,
    async activate() { assert.equal(await local.version(), NEXT); attempted = true; return false; },
    async rollback() { await local.unchanged(); restored = true; }
  }), errorCode("ROLLED_BACK"));
  assert.equal(attempted, true);
  assert.equal(restored, true);
  await local.clean();
});
