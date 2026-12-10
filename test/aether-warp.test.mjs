import assert from "node:assert/strict";
import { createHash, createPrivateKey, createPublicKey, X509Certificate } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import tls from "node:tls";
import { clearWarpKeys, enrollWarpKeys, readWarpStatus, resolveWarpCandidates, stageWarpConfig } from "../src/aether-warp.mjs";
import { listenLocal, startWireTap } from "./helpers/loopback.mjs";

const REG = "/v0a4471/reg";
const STATE = "warp-keys.json";
const MARKER = "redacted-secret-in-error";
const TEST_LICENSE = "testWARP-PlusOnly-demoONLY";
const TEST_TEAM = "fixture-team";
const WIN = process.platform === "win32";
const PEER = Buffer.alloc(32, 9).toString("base64");
const fixture = (name) => fs.readFileSync(new URL(`./fixtures/${name}.pem`, import.meta.url));
const cert = fixture("aether-warp-loopback-cert");
const key = fixture("aether-warp-loopback-key");
const apiCert = fixture("warp-api-cert");
const apiKey = fixture("warp-api-key");

function scratch(t) {
  const root = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), "tg-warp-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, stateDir: join(root, "state"), destination: () => fs.mkdtempSync(join(root, "child-")) };
}

async function warpApi(t, { intercept, serverTls = { key, cert }, httpOnly = false, host = "127.0.0.1" } = {}) {
  const calls = [];
  const devices = new Map();
  const handler = (req, res) => {
    const chunks = [];
    req.on("data", (data) => chunks.push(data));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const call = { method: req.method, path: req.url, headers: req.headers, encrypted: req.socket.encrypted === true,
        body: raw ? JSON.parse(raw) : null };
      calls.push(call);
      const [, id, account] = req.url.slice(REG.length).split("/");
      let body;
      let status = 200;
      if (req.method === "POST" && req.url === REG) {
        const number = devices.size + 1;
        const id = `fixtureDevice-${number}`;
        const device = { id, token: `mock-bearer.${number}`, account: { id: `fixtureAccount-${number}`, account_type: "free" },
          config: { interface: { addresses: { v4: `172.16.0.${number + 2}/32`, v6: `2606:4700:110::${number}/128` } },
            client_id: "AQID", peers: [{ public_key: PEER, endpoint: { v4: "198.51.100.42:2408" } }] } };
        devices.set(id, device);
        body = structuredClone(device);
      } else if (!devices.has(id)) {
        status = 404;
        body = { success: false, errors: [{ message: "unrecognized device" }] };
      } else if (req.method === "PUT" && account === "account") {
        body = { id: "fixtureAccount-premium", warp_plus: true };
      } else if (req.method === "PATCH") {
        body = { id, ...(call.body?.warp_enabled ? { warp_enabled: true } : {}) };
      } else if (req.method === "GET") {
        body = { id, warp_enabled: true, account: { account_type: "team", organization: 'Example "Test" \\ Group' },
          config: { interface: { addresses: { v4: "172.17.0.9" } }, services: { http_proxy: "172.17.0.1:2480" },
            peers: [{ endpoint: { v4: "203.0.113.14:0" } }] } };
      }
      const reply = { status, body };
      if (intercept?.(call, res, reply)) return;
      res.writeHead(reply.status, { "Content-Type": "application/json" }).end(JSON.stringify(reply.body));
    });
  };
  const local = await listenLocal(httpOnly ? http.createServer(handler) : https.createServer(serverTls, handler), host);
  t.after(local.close);
  return { ...local, calls, options: { allowHttpInTests: true, endpoint: `${httpOnly ? "http" : "https"}://${host.includes(":") ? `[${host}]` : host}:${local.port}`,
    ...(httpOnly ? {} : { testCa: cert }), timeoutMs: 4000 } };
}

function handshakePayload(buffer) {
  const parts = [];
  for (let offset = 0; offset + 5 <= buffer.length;) {
    if (buffer[offset] !== 0x16) break;
    const end = offset + 5 + buffer.readUInt16BE(offset + 3);
    if (end > buffer.length) break;
    parts.push(buffer.subarray(offset + 5, end));
    offset = end;
  }
  return Buffer.concat(parts);
}

async function startSniDpiTap(t, targetPort, { mode = "record" } = {}) {
  const drops = [];
  const accepted = [];
  const sni = Buffer.from("api.cloudflareclient.com", "ascii");
  let connections = 0;
  const server = net.createServer((socket) => {
    connections++;
    let pending = Buffer.alloc(0);
    let decided = false;
    let firstChunkChecked = false;
    let upstream;
    const onData = (chunk) => {
      if (decided) return;
      if (mode === "tcp-and-record" && !firstChunkChecked) {
        firstChunkChecked = true;
        // Reassemble any handshake records that arrived in a single TCP segment.
        if (chunk.includes(sni) || handshakePayload(chunk).includes(sni)) {
          drops.push({ stage: "tcp", size: chunk.length });
          socket.destroy();
          return;
        }
      }
      pending = Buffer.concat([pending, chunk]);
      if (pending.length < 5) return;
      const size = pending.readUInt16BE(3);
      if (pending.length < size + 5) return;
      decided = true;
      const first = pending.subarray(5, size + 5);
      if (first.includes(sni)) {
        drops.push({ stage: "record", size });
        socket.destroy();
        return;
      }
      accepted.push(size);
      socket.off("data", onData);
      upstream = net.connect({ host: "127.0.0.1", port: targetPort });
      upstream.once("error", () => socket.destroy());
      upstream.once("connect", () => {
        upstream.write(pending);
        socket.pipe(upstream).pipe(socket);
      });
      socket.once("close", () => upstream.destroy());
    };
    socket.on("data", onData);
    socket.on("error", () => {});
  });
  const local = await listenLocal(server);
  t.after(local.close);
  return { ...local, drops, accepted, connections: () => connections };
}

const code = (reason) => (error) => {
  assert.equal(error.code, `ERR_TG_WARP_${reason}`);
  assert.equal(error.cause, undefined);
  assert.doesNotMatch(error.message, new RegExp(MARKER));
  return true;
};
const extractToml = (path) => Object.fromEntries(fs.readFileSync(path, "utf8").trimEnd().split("\n").map((line) => {
  const [, name, value] = /^([a-z_0-9]+) = (.+)$/.exec(line);
  return [name, JSON.parse(value)];
}));
const callNames = ({ calls }) => calls.map(({ method, path }) => `${method} ${path}`);
const privateMode = (path, expected) => { if (!WIN) assert.equal(fs.statSync(path).mode & 0o777, expected); };

function jwt({ team = TEST_TEAM, expiry = Math.floor(Date.now() / 1000) + 300, alg = "RS256" } = {}) {
  // Mock only: Cloudflare checks the real assertion's signature and enrollment permission.
  return [{ alg, typ: "JWT" }, { iss: `https://${team}.cloudflareaccess.com`, exp: expiry }, MARKER]
    .map((value) => Buffer.from(JSON.stringify(value)).toString("base64url")).join(".");
}

test("registers separate WG and MASQUE devices through verified HTTPS and stages both actual engine layouts", async (t) => {
  const { stateDir, destination } = scratch(t);
  const api = await warpApi(t, { intercept(call, _res, reply) {
    if (call.body?.tunnel_type === "masque") {
      reply.body.token = "rotated.masque-bearer";
      reply.body.config = { interface: { addresses: { v4: "172.18.0.6" } } };
    }
  } });
  const status = await enrollWarpKeys(stateDir, api.options);
  const statusJson = JSON.stringify(status);
  assert.deepEqual(readWarpStatus(stateDir), status);
  assert.equal(status.enrolled, true);
  assert.equal(status.state, "enrolled");
  assert.equal(status.account, "warp");
  assert.match(status.generation, /^[0-9a-f-]{36}$/);
  assert.deepEqual(status.wireguard, { ready: true,
    deviceIdPrefix: createHash("sha256").update("fixtureDevice-1").digest("hex").slice(0, 8), ipv4: "172.16.0.3", ipv6: "2606:4700:110::1" });
  assert.equal(status.masque.ready, true);
  assert.equal(status.masque.ipv4, "172.18.0.6");
  assert.doesNotMatch(statusJson, /fixtureDevice|mock-bearer|rotated|PRIVATE KEY|CERTIFICATE|access_token|client_id|license/);
  assert.deepEqual(callNames(api), [`POST ${REG}`, `PATCH ${REG}/fixtureDevice-1`, `POST ${REG}`,
    `PATCH ${REG}/fixtureDevice-2`, `PATCH ${REG}/fixtureDevice-2`]);
  assert.deepEqual(api.calls.map((call) => call.headers.authorization), [undefined, "Bearer mock-bearer.1",
    undefined, "Bearer mock-bearer.2", "Bearer rotated.masque-bearer"]);
  assert.ok(api.calls.every((call) => call.encrypted && call.headers["cf-client-version"] === "a-6.35-4471" &&
    call.headers["user-agent"] === "WARP for Android" && call.headers["content-type"] === "application/json; charset=UTF-8" &&
    call.headers["cf-access-jwt-assertion"] === undefined));
  const registered = api.calls.filter((call) => call.method === "POST");
  for (const { body: { key, serial_number, tos, ...payload } } of registered) {
    assert.equal(Buffer.from(key, "base64").length, 32);
    assert.match(serial_number, /^[0-9a-f]{16}$/);
    assert.ok(Math.abs(Date.now() - Date.parse(tos)) < 10_000);
    assert.deepEqual(payload, { model: "PC", locale: "en_US", install_id: "", fcm_token: "", os_version: "",
      key_type: "curve25519", tunnel_type: "wireguard" });
  }
  assert.notEqual(registered[0].body.key, registered[1].body.key);
  assert.deepEqual(api.calls[1].body, { warp_enabled: true });
  assert.deepEqual(api.calls[4].body, { warp_enabled: true });
  const { key: spki, ...update } = api.calls[3].body;
  assert.deepEqual(update, { key_type: "secp256r1", tunnel_type: "masque" });

  const saved = JSON.parse(fs.readFileSync(join(stateDir, STATE), "utf8"));
  assert.equal(saved.version, 1);
  assert.equal(saved.generation, status.generation);
  assert.deepEqual(fs.readdirSync(stateDir), [STATE]);
  privateMode(stateDir, 0o700);
  privateMode(join(stateDir, STATE), 0o600);

  for (const style of ["cluvex", "pattng"]) {
    for (const protocol of ["wg", "gool-classic", "masque", "masque-h2", "gool", "mim"]) {
      const dir = destination();
      const runtimeEnv = {};
      const base = stageWarpConfig(stateDir, dir, { style, protocol, expectedGeneration: status.generation, runtimeEnv });
      assert.deepEqual(runtimeEnv, {});
      const wg = protocol === "wg" || protocol === "gool-classic";
      assert.equal(base, join(dir, wg && style === "pattng" ? "aether-wg.toml" : "aether.toml"));
      const path = wg ? base : join(dir, "aether-masque.toml");
      assert.deepEqual(fs.readdirSync(dir), [basename(path)]);
      privateMode(path, 0o600);
      const staged = extractToml(path);
      assert.deepEqual(staged, saved[wg ? "wireguard" : "masque"]);
      assert.equal(staged.wg_peer_public_key, PEER);
      assert.equal(staged.client_id, "AQID");
      assert.equal(staged.assigned_endpoint, "198.51.100.42");
      const rawKey = Buffer.from(staged.wg_private_key, "base64");
      assert.equal(rawKey.length, 32);
      assert.equal(rawKey[0] & 7, 0);
      assert.equal(rawKey[31] & 192, 64);
      const privateKey = createPrivateKey({ format: "der", type: "pkcs8",
        key: Buffer.concat([Buffer.from("302e020100300506032b656e04220420", "hex"), rawKey]) });
      assert.equal(createPublicKey(privateKey).export({ format: "der", type: "spki" }).subarray(-32).toString("base64"),
        registered[wg ? 0 : 1].body.key);
      if (wg) assert.equal(staged.cert_pem, undefined);
      else {
        const certificate = new X509Certificate(staged.cert_pem);
        assert.ok(certificate.verify(certificate.publicKey));
        assert.ok(certificate.checkPrivateKey(createPrivateKey(staged.key_pem)));
        assert.equal(certificate.publicKey.asymmetricKeyDetails.namedCurve, "prime256v1");
        assert.equal(certificate.publicKey.export({ format: "der", type: "spki" }).toString("base64"), spki);
        assert.equal(Date.parse(certificate.validFrom), staged.cert_issued_at * 1000);
        assert.equal(Date.parse(certificate.validTo) - Date.parse(certificate.validFrom), 365 * 86_400_000);
        assert.doesNotThrow(() => tls.createSecureContext({ cert: staged.cert_pem, key: staged.key_pem }));
      }
    }
  }
});

test("applies a WARP+ license only by authenticated account PUT and does not store it", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t);
  const status = await enrollWarpKeys(stateDir, { ...api.options, license: TEST_LICENSE });
  assert.equal(status.account, "warp-plus");
  assert.deepEqual(callNames(api), [`POST ${REG}`, `PUT ${REG}/fixtureDevice-1/account`, `PATCH ${REG}/fixtureDevice-1`,
    `POST ${REG}`, `PUT ${REG}/fixtureDevice-2/account`, `PATCH ${REG}/fixtureDevice-2`, `PATCH ${REG}/fixtureDevice-2`]);
  for (const [index, call] of api.calls.entries()) {
    if (call.method === "PUT") {
      assert.deepEqual(call.body, { license: TEST_LICENSE });
      assert.equal(call.headers.authorization, `Bearer mock-bearer.${index === 1 ? 1 : 2}`);
    } else assert.equal(call.body.license, undefined);
  }
  assert.ok(!fs.readFileSync(join(stateDir, STATE), "utf8").includes(TEST_LICENSE));
  assert.ok(!JSON.stringify(status).includes(TEST_LICENSE));

  const refused = await warpApi(t, { intercept(call, _res, reply) {
    if (call.method === "PUT") reply.body.warp_plus = false;
  } });
  await assert.rejects(enrollWarpKeys(stateDir, { ...refused.options, license: TEST_LICENSE }), code("LICENSE"));
  assert.deepEqual(readWarpStatus(stateDir), status);
  assert.equal(refused.calls.length, 2);
});

test("enrolls both Zero Trust devices using a browser WARP JWT only on registration", async (t) => {
  const { stateDir, destination } = scratch(t);
  const api = await warpApi(t);
  const token = jwt();
  const status = await enrollWarpKeys(stateDir, { ...api.options, team: TEST_TEAM.toUpperCase(), teamToken: token });
  assert.equal(status.account, "team");
  assert.equal(status.wireguard.ipv4, "172.17.0.9");
  assert.equal(status.masque.ipv4, "172.17.0.9");
  assert.deepEqual(callNames(api), [`POST ${REG}`, `PATCH ${REG}/fixtureDevice-1`, `GET ${REG}/fixtureDevice-1`, `POST ${REG}`,
    `PATCH ${REG}/fixtureDevice-2`, `PATCH ${REG}/fixtureDevice-2`, `GET ${REG}/fixtureDevice-2`]);
  for (const { method, path, headers, body } of api.calls) {
    if (method === "POST") {
      assert.equal(headers["cf-access-jwt-assertion"], token);
      assert.equal(headers.authorization, undefined);
      assert.equal(Buffer.from(body.key, "base64").length, 32);
      assert.match(body.install_id, /^[A-Za-z0-9]{22}$/);
      assert.match(body.fcm_token, new RegExp(`^${body.install_id}:APA91b[A-Za-z0-9]{134}$`));
      assert.equal(body.name, body.install_id);
      assert.equal(body.serial_number, body.install_id);
      assert.equal(body.key_type, undefined);
      assert.equal(body.team, undefined);
    } else {
      assert.equal(headers["cf-access-jwt-assertion"], undefined);
      assert.equal(headers.authorization, `Bearer mock-bearer.${path.at(-1)}`);
      if (method === "GET") assert.equal(body, null);
    }
    assert.ok(!JSON.stringify(body).includes(token));
  }
  assert.notEqual(api.calls[0].body.install_id, api.calls[3].body.install_id);
  const dir = destination();
  const runtimeEnv = {};
  stageWarpConfig(stateDir, dir, { protocol: "masque-h2", style: "pattng", runtimeEnv });
  const staged = extractToml(join(dir, "aether-masque.toml"));
  assert.equal(staged.organization, 'Example "Test" \\ Group');
  assert.equal(staged.gateway_proxy, "172.17.0.1:2480");
  assert.equal(staged.assigned_endpoint, "203.0.113.14");
  assert.deepEqual(runtimeEnv, { AETHER_TEAM_ENDPOINT: "203.0.113.14:443" });
  stageWarpConfig(stateDir, destination(), { protocol: "wg", style: "cluvex", runtimeEnv });
  assert.deepEqual(runtimeEnv, { AETHER_TEAM_ENDPOINT: "203.0.113.14:2408" });
  for (const protocol of ["gool", "gool-classic", "mim"]) {
    assert.throws(() => stageWarpConfig(stateDir, dir, { protocol, style: "cluvex" }), code("SCOPE"));
  }
  for (const content of [JSON.stringify(status), fs.readFileSync(join(stateDir, STATE), "utf8"), JSON.stringify(staged)]) {
    assert.ok(!content.includes(token) && !content.includes(TEST_TEAM));
  }
});

test("rejects a bare team, the wrong or expired JWT, and unconfirmed Teams enrollment", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t, { intercept(call, _res, reply) {
    if (call.method === "GET") delete reply.body.account.organization;
  } });
  for (const token of [undefined, MARKER, jwt({ expiry: 1 }), jwt({ team: "other-team" }), jwt({ alg: "none" }), jwt({ expiry: null })]) {
    await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, team: TEST_TEAM, teamToken: token }), code("TEAM_TOKEN"));
  }
  for (const options of [{ teamToken: jwt() }, { team: "https://fixture-team.cloudflareaccess.com/warp" },
    { team: TEST_TEAM, teamToken: jwt(), license: TEST_LICENSE }, { license: "test\nlicense" }, { timeoutMs: 0 }]) {
    await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, ...options }), code("INPUT"));
  }
  assert.deepEqual(api.calls, []);
  assert.ok(!fs.existsSync(stateDir));
  await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, team: TEST_TEAM, teamToken: jwt() }), code("TEAM"));
  assert.deepEqual(callNames(api), [`POST ${REG}`, `PATCH ${REG}/fixtureDevice-1`, `GET ${REG}/fixtureDevice-1`]);
  assert.equal(readWarpStatus(stateDir).state, "missing");
});

test("requires explicit literal loopback overrides, cannot derive one from environment, and never weakens production TLS", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t);
  for (const endpoint of ["http://api.cloudflareclient.com", "https://api.cloudflareclient.com", "https://192.0.2.1",
    "https://localhost", "https://127.1", "https://2130706433", "https://0x7f000001", "https://127.0.0.1.evil.invalid",
    "https://127.0.0.1@evil.invalid", "https://user:pass@127.0.0.1", "https://127.0.0.1:65536", "https://127.0.0.1/reg",
    "https://127.0.0.1/?", "https://127.0.0.1/#", "https://127.0.0.1\\", " https://127.0.0.1"]) {
    await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, endpoint, connect: () => assert.fail("unexpected dial") }), code("ENDPOINT"));
  }
  for (const allowHttpInTests of [false, "true"]) {
    await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, allowHttpInTests }), code("ENDPOINT"));
  }
  await assert.rejects(enrollWarpKeys(stateDir, { testCa: cert, allowHttpInTests: true }), code("ENDPOINT"));
  assert.ok(!fs.existsSync(stateDir));
  const env = ["AETHER_API_HOST", "AETHER_API_ADDRESS", "WARP_API_URL", "NODE_TLS_REJECT_UNAUTHORIZED"];
  const original = env.map((name) => [name, process.env[name]]);
  t.after(() => {
    for (const [name, value] of original) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  for (const name of env) process.env[name] = name === "NODE_TLS_REJECT_UNAUTHORIZED" ? "0" : api.options.endpoint;
  const dials = [];
  const names = [];
  const context = tls.createSecureContext({ cert, key });
  const wrongOrigin = await listenLocal(https.createServer({ cert, key, SNICallback(name, done) {
    names.push(name);
    done(null, context);
  } }, () => assert.fail("must not send HTTP until verifying the fixed host")));
  t.after(wrongOrigin.close);
  await assert.rejects(enrollWarpKeys(stateDir, { timeoutMs: 2000, async connect(url, { signal }) {
    dials.push(url.origin);
    url.hostname = "evil.invalid";
    const socket = net.connect({ host: "127.0.0.1", port: wrongOrigin.port, signal });
    await once(socket, "connect");
    return socket;
  } }), code("NETWORK"));
  assert.deepEqual(dials, ["https://api.cloudflareclient.com"]);
  assert.deepEqual(names, ["api.cloudflareclient.com"]);
  assert.deepEqual(api.calls, []);
  assert.equal(readWarpStatus(stateDir).enrolled, false);
});

test("rejects an untrusted or hostname-mismatched HTTPS certificate even on loopback", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t);
  await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, testCa: undefined }), code("NETWORK"));
  const mismatched = await warpApi(t, { serverTls: { key: fixture("loopback-key"), cert: fixture("loopback-cert") } });
  await assert.rejects(enrollWarpKeys(stateDir, { ...mismatched.options, testCa: fixture("loopback-ca") }), code("NETWORK"));
  assert.deepEqual([...api.calls, ...mismatched.calls], []);
  assert.equal(readWarpStatus(stateDir).enrolled, false);
});

test("uses a provided raw proxy socket for every request and establishes TLS itself", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t);
  const wire = await startWireTap(api.port);
  t.after(wire.close);
  const connect = async (url, { signal }) => {
    assert.equal(url.origin, api.options.endpoint);
    assert.ok(!signal.aborted);
    const s = net.connect({ host: "127.0.0.1", port: wire.port });
    await once(s, "connect");
    return s.pause();
  };
  await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, connect, testCa: undefined }), code("NETWORK"));
  assert.deepEqual(api.calls, []);
  await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, connect: () => { throw new Error(MARKER); } }), code("NETWORK"));
  assert.deepEqual(api.calls, []);
  const status = await enrollWarpKeys(stateDir, { ...api.options, connect });
  assert.equal(status.enrolled, true);
  assert.equal(wire.connections.length, 6); // One failed TLS handshake, then the five successful requests.
  for (const connection of wire.connections) {
    const bytes = Buffer.concat(connection);
    assert.equal(bytes[0], 0x16);
    assert.ok(!bytes.includes("Authorization") && !bytes.includes("mock-bearer"));
  }
  assert.ok(api.calls.every((call) => call.encrypted));
});

test("permits HTTP only for an explicitly enabled direct literal loopback test", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t, { httpOnly: true });
  await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, allowHttpInTests: false }), code("ENDPOINT"));
  await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, testCa: cert }), code("ENDPOINT"));
  await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, connect: () => assert.fail("unexpected dial") }), code("ENDPOINT"));
  assert.equal(api.calls.length, 0);
  assert.equal((await enrollWarpKeys(stateDir, api.options)).enrolled, true);
  assert.ok(api.calls.every((call) => !call.encrypted));
});

test("accepts the literal IPv6 loopback override with a verified IP certificate", async (t) => {
  const { stateDir } = scratch(t);
  let api;
  try { api = await warpApi(t, { host: "::1" }); }
  catch (error) {
    if (["EAFNOSUPPORT", "EADDRNOTAVAIL"].includes(error.code)) return t.skip("IPv6 loopback unavailable");
    throw error;
  }
  assert.equal((await enrollWarpKeys(stateDir, api.options)).enrolled, true);
  assert.ok(api.calls.every((call) => call.encrypted && call.headers.host === `[::1]:${api.port}`));
});

test("does not follow an authenticated redirect or expose untrusted status details", async (t) => {
  const { stateDir } = scratch(t);
  const sink = await warpApi(t);
  const api = await warpApi(t, { intercept(call, res) {
    if (call.method !== "PATCH") return;
    res.writeHead(307, { Location: `${sink.options.endpoint}/${MARKER}` }).end(MARKER);
    return true;
  } });
  await assert.rejects(enrollWarpKeys(stateDir, api.options), code("REDIRECT"));
  assert.equal(api.calls.length, 2);
  assert.match(api.calls[1].headers.authorization, /^Bearer /);
  assert.deepEqual(sink.calls, []);
  const failed = await warpApi(t, { intercept(_call, res) {
    res.writeHead(429, MARKER, { "Retry-After": "999999" }).end(MARKER);
    return true;
  } });
  await assert.rejects(enrollWarpKeys(stateDir, failed.options), (error) => code("HTTP")(error) && /429/.test(error.message));
  assert.equal(failed.calls.length, 1);
  assert.equal(readWarpStatus(stateDir).enrolled, false);
});

test("bounds headers, declared and streaming body sizes, and checks the actual API response schema", async (t) => {
  const variants = [
    ["declared length", "SIZE", (res) => res.writeHead(200, { "Content-Length": String(128 * 1024) }).flushHeaders()],
    ["streamed length", "SIZE", (res) => { res.write(MARKER); res.end("x".repeat(128 * 1024)); }],
    ["oversized headers", "NETWORK", (res) => res.writeHead(200, { "X-Testing": "x".repeat(20 * 1024) }).end()],
    ["compression", "RESPONSE", (res) => res.writeHead(200, { "Content-Encoding": "gzip" }).end(MARKER)],
    ["not JSON", "RESPONSE", (res) => res.end(MARKER)],
    ["error envelope", "RESPONSE", (res) => res.end(JSON.stringify({ success: false, errors: [{ message: MARKER }] }))],
    ["invalid UTF-8", "RESPONSE", (res) => res.end(Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x32, 0x7d]))],
    ["missing fields", "RESPONSE", (res) => res.end(JSON.stringify({ id: "mock" }))]
  ];
  for (const [description, reason, action] of variants) await t.test(description, async (t) => {
    const { stateDir } = scratch(t);
    const api = await warpApi(t, { intercept(_call, res) { action(res); return true; } });
    await assert.rejects(enrollWarpKeys(stateDir, api.options), code(reason));
    assert.equal(readWarpStatus(stateDir).enrolled, false);
  });
  const invalid = [
    (data) => { data.id = "../escaped"; },
    (data) => { data.token = `${MARKER}\r\nFake-header: true`; },
    (data) => { data.config.interface.addresses.v4 = "172.16.0.3/33"; },
    (data) => { data.config.interface.addresses.v6 = "fe80::1%eth0"; },
    (data) => { data.config.peers = []; },
    (data) => { data.config.peers[0].public_key = "abcd"; },
    (data) => { data.config.client_id = "bad"; },
    (data) => { data.config.peers[0].endpoint.v4 = "https://invalid.example"; }
  ];
  for (const mutate of invalid) {
    const { stateDir } = scratch(t);
    const api = await warpApi(t, { intercept(_call, _res, reply) { mutate(reply.body); } });
    await assert.rejects(enrollWarpKeys(stateDir, api.options), code("RESPONSE"));
    assert.equal(api.calls.length, 1);
    assert.equal(readWarpStatus(stateDir).enrolled, false);
  }
});

test("enforces one deadline across a slow body or stuck proxy dial, and honors sanitized cancellation", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t, { intercept(_call, res) {
    res.writeHead(200).write('{"id":');
    return true;
  } });
  await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, timeoutMs: 500 }), code("TIMEOUT"));
  assert.equal(api.calls.length, 1);
  let routeSignal, resolveRoute;
  await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, timeoutMs: 30, connect(_url, { signal }) {
    routeSignal = signal;
    return new Promise((resolve) => { resolveRoute = resolve; });
  } }), code("TIMEOUT"));
  assert.ok(routeSignal.aborted);
  const late = new net.Socket();
  const closed = once(late, "close");
  resolveRoute(late);
  await closed;
  assert.ok(late.destroyed);
  const controller = new AbortController();
  await assert.rejects(enrollWarpKeys(stateDir, { ...api.options, signal: controller.signal, connect() {
    controller.abort(new Error(MARKER));
    return new Promise(() => {});
  } }), code("CANCELLED"));
  assert.equal(readWarpStatus(stateDir).state, "missing");
});

test("keeps the old state on partial failure, and a successful rotation changes the staging generation", async (t) => {
  const { stateDir, destination } = scratch(t);
  let fail = false;
  const api = await warpApi(t, { intercept(call, _res, reply) {
    if (fail && call.body?.key_type === "secp256r1") reply.body.id = "unexpected-device";
  } });
  const initial = await enrollWarpKeys(stateDir, api.options);
  const old = fs.readFileSync(join(stateDir, STATE), "utf8");
  fail = true;
  await assert.rejects(enrollWarpKeys(stateDir, api.options), code("RESPONSE"));
  assert.deepEqual(readWarpStatus(stateDir), initial);
  assert.equal(fs.readFileSync(join(stateDir, STATE), "utf8"), old);
  assert.deepEqual(fs.readdirSync(stateDir), [STATE]);
  fail = false;
  const next = await enrollWarpKeys(stateDir, api.options);
  assert.notEqual(next.generation, initial.generation);
  assert.notEqual(next.wireguard.deviceIdPrefix, initial.wireguard.deviceIdPrefix);
  assert.notEqual(next.masque.deviceIdPrefix, initial.masque.deviceIdPrefix);
  assert.deepEqual(readWarpStatus(stateDir), next);
  const dir = destination();
  assert.throws(() => stageWarpConfig(stateDir, dir, { style: "pattng", protocol: "wg", expectedGeneration: initial.generation }), code("CHANGED"));
  assert.deepEqual(fs.readdirSync(dir), []);
  const config = stageWarpConfig(stateDir, dir, { style: "pattng", protocol: "wg", expectedGeneration: next.generation });
  assert.equal(extractToml(config).device_id, "fixtureDevice-5");
});

test("reports missing/corrupt state safely and clears only the owned credentials and abandoned staging files", async (t) => {
  const { stateDir, destination } = scratch(t);
  const dir = destination();
  const missing = { state: "missing", enrolled: false, generation: null, account: null, wireguard: { ready: false, deviceIdPrefix: null,
    ipv4: null, ipv6: null }, masque: { ready: false, deviceIdPrefix: null, ipv4: null, ipv6: null } };
  assert.deepEqual(readWarpStatus(stateDir), missing);
  assert.deepEqual(clearWarpKeys(stateDir), missing);
  assert.ok(!fs.existsSync(stateDir));
  assert.equal(stageWarpConfig(stateDir, dir, { protocol: "wg", style: "pattng", expectedGeneration: null }), join(dir, "aether.toml"));
  assert.deepEqual(fs.readdirSync(dir), []);
  const api = await warpApi(t);
  const status = await enrollWarpKeys(stateDir, api.options);
  const path = join(stateDir, STATE);
  const original = fs.readFileSync(path, "utf8");
  const invalid = { ...missing, state: "invalid" };
  for (const data of [MARKER, "x".repeat(32 * 1024), JSON.stringify({ ...JSON.parse(original), version: 2 }),
    original.replace(/"key_pem":"[^"]+"/, '"key_pem":"-----BEGIN PRIVATE KEY-----\\nAAAA\\n-----END PRIVATE KEY-----\\n"')]) {
    fs.writeFileSync(path, data);
    assert.deepEqual(readWarpStatus(stateDir), invalid);
    assert.throws(() => stageWarpConfig(stateDir, dir, { protocol: "wg", style: "cluvex" }), code("STATE"));
  }
  assert.throws(() => stageWarpConfig(stateDir, dir, { protocol: "injected", style: "cluvex" }), code("CONFIG"));
  assert.throws(() => stageWarpConfig(stateDir, dir, { protocol: "wg", style: "injected" }), code("CONFIG"));
  fs.writeFileSync(path, original);
  assert.throws(() => stageWarpConfig(stateDir, stateDir, { protocol: "wg", style: "cluvex" }), code("STAGE"));
  const temporary = ".warp-keys.json.01234567-0123-0123-0123-0123456789ab.tmp";
  fs.writeFileSync(join(stateDir, temporary), MARKER, { mode: 0o600 });
  fs.writeFileSync(join(stateDir, "keep.txt"), "unrelated");
  assert.deepEqual(clearWarpKeys(stateDir), missing);
  assert.deepEqual(clearWarpKeys(stateDir), missing);
  assert.deepEqual(fs.readdirSync(stateDir), ["keep.txt"]);
  assert.equal(fs.readFileSync(join(stateDir, "keep.txt"), "utf8"), "unrelated");
  assert.throws(() => stageWarpConfig(stateDir, dir, { protocol: "wg", style: "cluvex", expectedGeneration: status.generation }), code("CHANGED"));
  assert.equal(api.calls.length, 5); // Clear/status never call Cloudflare.
});

test("rejects links and public state, and never deletes or follows a clear target directory", async (t) => {
  const { stateDir, root, destination } = scratch(t);
  const api = await warpApi(t);
  const other = destination();
  const sentinel = join(other, STATE);
  fs.writeFileSync(sentinel, MARKER, { mode: 0o600 });
  fs.symlinkSync(other, stateDir, WIN ? "junction" : "dir");
  assert.equal(readWarpStatus(stateDir).state, "invalid");
  await assert.rejects(enrollWarpKeys(stateDir, api.options), code("STATE"));
  assert.throws(() => clearWarpKeys(stateDir), code("STATE"));
  assert.equal(fs.readFileSync(sentinel, "utf8"), MARKER);

  const fresh = join(root, "fresh");
  fs.mkdirSync(fresh, { mode: 0o700 });
  const path = join(fresh, STATE);
  fs.linkSync(sentinel, path);
  assert.equal(readWarpStatus(fresh).state, "invalid");
  await assert.rejects(enrollWarpKeys(fresh, api.options), code("STATE"));
  assert.equal(clearWarpKeys(fresh).state, "missing");
  assert.equal(fs.readFileSync(sentinel, "utf8"), MARKER);
  if (!WIN) {
    fs.symlinkSync(sentinel, path);
    assert.equal(readWarpStatus(fresh).state, "invalid");
    await assert.rejects(enrollWarpKeys(fresh, api.options), code("STATE"));
    clearWarpKeys(fresh);
    assert.equal(fs.readFileSync(sentinel, "utf8"), MARKER);
    fs.chmodSync(fresh, 0o755);
    assert.equal(readWarpStatus(fresh).state, "invalid");
    await assert.rejects(enrollWarpKeys(fresh, api.options), code("STATE"));
    assert.throws(() => stageWarpConfig(join(root, "missing"), fresh, { protocol: "wg", style: "cluvex" }), code("STAGE"));
    fs.chmodSync(fresh, 0o700);
    fs.writeFileSync(path, MARKER, { mode: 0o644 });
    fs.chmodSync(path, 0o644);
    assert.equal(readWarpStatus(fresh).state, "invalid");
    await assert.rejects(enrollWarpKeys(fresh, api.options), code("STATE"));
    assert.equal(clearWarpKeys(fresh).state, "missing");
  }
  fs.mkdirSync(path, { mode: 0o700 });
  fs.writeFileSync(join(path, "keep"), "untouched");
  assert.throws(() => clearWarpKeys(fresh), code("STATE"));
  assert.equal(fs.readFileSync(join(path, "keep"), "utf8"), "untouched");
  assert.deepEqual(api.calls, []);
});

test("will not stage an expiring MASQUE cert or let an in-flight local enrollment undo clear", async (t) => {
  const { stateDir, destination } = scratch(t);
  const api = await warpApi(t);
  const status = await enrollWarpKeys(stateDir, api.options);
  const dateNow = Date.now;
  Date.now = () => dateNow() + 359 * 86_400_000;
  try {
    assert.equal(readWarpStatus(stateDir).enrolled, true);
    assert.equal(readWarpStatus(stateDir).masque.ready, false);
    assert.equal(readWarpStatus(stateDir).wireguard.ready, true);
    assert.throws(() => stageWarpConfig(stateDir, destination(), { protocol: "masque", style: "cluvex" }), code("EXPIRED"));
    const config = stageWarpConfig(stateDir, destination(), { protocol: "wg", style: "cluvex", expectedGeneration: status.generation });
    assert.ok(fs.existsSync(config));
  } finally { Date.now = dateNow; }
  let started;
  const dialing = new Promise((resolve) => { started = resolve; });
  const pending = enrollWarpKeys(stateDir, { ...api.options, connect() { started(); return new Promise(() => {}); } });
  const cancelled = assert.rejects(pending, code("CANCELLED"));
  await dialing;
  await assert.rejects(enrollWarpKeys(stateDir, api.options), code("BUSY"));
  assert.equal(clearWarpKeys(stateDir).state, "missing");
  await cancelled;
  assert.equal(readWarpStatus(stateDir).state, "missing");
});

test("direct enrollment pins one verified keep-alive transport and never duplicates registration", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t, { serverTls: { key: apiKey, cert: apiCert } });
  let secureConnections = 0;
  api.server.on("secureConnection", () => { secureConnections++; });
  const status = await enrollWarpKeys(stateDir, { timeoutMs: 8000, direct: {
    host: "api.cloudflareclient.com", port: api.port, testCa: apiCert, allowHttpInTests: true,
    family: "4", candidates: [{ ip: "127.0.0.1" }], tlsFragmentMode: "off", catalogDoh: false
  } });
  assert.equal(status.enrolled, true);
  assert.deepEqual(callNames(api), [`POST ${REG}`, `PATCH ${REG}/fixtureDevice-1`, `POST ${REG}`,
    `PATCH ${REG}/fixtureDevice-2`, `PATCH ${REG}/fixtureDevice-2`]);
  assert.equal(api.calls.filter(({ method }) => method === "POST").length, 2, "POST /reg must never be duplicated");
  assert.equal(secureConnections, 1, "The probed winning route must be reused for every mutating step");
  assert.ok(api.calls.every((call) => call.encrypted));
});

test("direct enrollment escalates past a silent unfragmented ClientHello DPI drop", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t, { serverTls: { key: apiKey, cert: apiCert } });
  const tap = await startSniDpiTap(t, api.port);
  let secureConnections = 0;
  api.server.on("secureConnection", () => { secureConnections++; });
  const status = await enrollWarpKeys(stateDir, { timeoutMs: 12000, direct: {
    host: "api.cloudflareclient.com", port: tap.port, testCa: apiCert, allowHttpInTests: true,
    family: "4", candidates: [{ ip: "127.0.0.1" }], tlsFragmentMode: "off", probeTimeoutMs: 250, catalogDoh: false
  } });
  assert.equal(status.enrolled, true);
  assert.ok(tap.drops.length >= 1, "The unwrapped ClientHello should have been dropped");
  assert.ok(tap.accepted.length >= 1, "A fragmented ClientHello should have been accepted");
  assert.deepEqual(callNames(api), [`POST ${REG}`, `PATCH ${REG}/fixtureDevice-1`, `POST ${REG}`,
    `PATCH ${REG}/fixtureDevice-2`, `PATCH ${REG}/fixtureDevice-2`]);
  assert.equal(api.calls.filter(({ method }) => method === "POST").length, 2);
  assert.equal(secureConnections, 1, "Only the winning fragmented route reaches the API");
});

test("poisoned system DNS answers are rejected and a pinned DoH resolver completes enrollment", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t, { serverTls: { key: apiKey, cert: apiCert } });
  const dohQueries = [];
  const doh = await listenLocal(https.createServer({ key: apiKey, cert: apiCert }, (req, res) => {
    const url = new URL(req.url, "https://127.0.0.1");
    const type = url.searchParams.get("type") === "AAAA" ? 28 : 1;
    const name = url.searchParams.get("name");
    dohQueries.push({ name, type });
    res.writeHead(200, { "Content-Type": "application/dns-json" }).end(JSON.stringify({
      Status: 0, Question: [{ name, type }],
      Answer: [{ name, type, TTL: 60, data: "127.0.0.1" }]
    }));
  }));
  t.after(doh.close);
  let systemCalls = 0;
  const systemLookup = async () => {
    systemCalls++;
    return [{ address: "10.0.0.66", family: 4 }];
  };
  const direct = {
    host: "api.cloudflareclient.com", port: api.port, testCa: apiCert, allowHttpInTests: true,
    family: "4", tlsFragmentMode: "off", catalogDoh: false, systemLookup,
    upstreamDoh: `https://127.0.0.1:${doh.port}/dns-query`, upstreamDohIp: "127.0.0.1", dohCa: apiCert
  };
  const resolved = await resolveWarpCandidates({ ...direct, timeoutMs: 4000 });
  assert.deepEqual(resolved.map(({ ip, source }) => [ip, source]), [["127.0.0.1", "configured-doh"]]);
  const status = await enrollWarpKeys(stateDir, { timeoutMs: 8000, direct });
  assert.equal(status.enrolled, true);
  assert.equal(systemCalls, 0, "A working configured DoH answer must win before the poisoned OS resolver");
  assert.ok(dohQueries.length >= 1 && dohQueries.every(({ name }) => name === "api.cloudflareclient.com"));
  assert.deepEqual(callNames(api), [`POST ${REG}`, `PATCH ${REG}/fixtureDevice-1`, `POST ${REG}`,
    `PATCH ${REG}/fixtureDevice-2`, `PATCH ${REG}/fixtureDevice-2`]);
  const sinkholed = await resolveWarpCandidates({ host: "api.cloudflareclient.com", family: "4", allowHttpInTests: true,
    catalogDoh: false, timeoutMs: 1000, systemLookup: async () => [{ address: "10.0.0.66", family: 4 }] });
  assert.deepEqual(sinkholed, []);
});

test("candidate resolution interleaves families, deduplicates, and keeps pinned pool answers last", async (t) => {
  const ordered = await resolveWarpCandidates({ family: "auto", allowHttpInTests: true, catalogDoh: false,
    candidates: [{ ip: "127.0.0.1" }, { ip: "127.0.0.1" }, { ip: "::1" }, { ip: "10.0.0.9" }],
    upstreamIp: "104.16.132.229" });
  assert.deepEqual(ordered.map(({ ip }) => ip), ["127.0.0.1", "::1", "104.16.132.229"]);
  assert.equal(ordered.at(-1).pool, true);
  const bogon = await resolveWarpCandidates({ family: "4", allowHttpInTests: false, catalogDoh: false,
    candidates: [{ ip: "127.0.0.1" }], timeoutMs: 1000,
    systemLookup: async () => [{ address: "10.0.0.66", family: 4 }, { address: "192.168.1.2", family: 4 }] });
  assert.deepEqual(bogon, []);
});

test("fallback pool edges that reject the API Host are skipped before any registration", async (t) => {
  const { stateDir } = scratch(t);
  const calls = [];
  const api = await listenLocal(https.createServer({ key: apiKey, cert: apiCert }, (req, res) => {
    calls.push(`${req.method} ${req.url}`);
    res.writeHead(403, { "Content-Type": "application/json" }).end(JSON.stringify({ success: false,
      errors: [{ code: 1003, message: "Forbidden" }] }));
  }));
  t.after(api.close);
  await assert.rejects(enrollWarpKeys(stateDir, { timeoutMs: 6000, direct: {
    host: "api.cloudflareclient.com", port: api.port, testCa: apiCert, allowHttpInTests: true,
    family: "4", candidates: [{ ip: "127.0.0.1", pool: true }], tlsFragmentMode: "off", catalogDoh: false
  } }), code("NETWORK"));
  assert.ok(calls.length >= 1);
  assert.ok(calls.every((call) => call.startsWith("HEAD ")), "Only non-mutating probe requests may run");
  assert.equal(readWarpStatus(stateDir).enrolled, false);
});

test("escalates past coalesced single-packet and unfragmented-record SNI DPI to delayed TCP+record fragmentation", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t, { serverTls: { key: apiKey, cert: apiCert } });
  const tap = await startSniDpiTap(t, api.port, { mode: "tcp-and-record" });
  let secureConnections = 0;
  api.server.on("secureConnection", () => { secureConnections++; });
  const status = await enrollWarpKeys(stateDir, { timeoutMs: 12000, direct: {
    host: "api.cloudflareclient.com", port: tap.port, testCa: apiCert, allowHttpInTests: true,
    family: "4", candidates: [{ ip: "127.0.0.1" }], tlsFragmentMode: "off", probeTimeoutMs: 250, catalogDoh: false
  } });
  assert.equal(status.enrolled, true);
  assert.ok(tap.drops.some((drop) => drop.stage === "tcp"), "Coalesced TCP ClientHello must be dropped first");
  assert.ok(tap.drops.some((drop) => drop.stage === "record"), "TCP-only without record split must also be dropped");
  assert.ok(tap.accepted.length >= 1, "both-compact should pass both TCP and record DPI inspection");
  assert.equal(api.calls.filter(({ method }) => method === "POST").length, 2);
  assert.equal(secureConnections, 1);
});

test("recovers DoH lookup behind SNI DPI via fragmented TLS and preserves user pool candidates beyond non-pool cap", async (t) => {
  const { stateDir } = scratch(t);
  const api = await warpApi(t, { serverTls: { key: apiKey, cert: apiCert } });
  const doh = await listenLocal(https.createServer({ key: apiKey, cert: apiCert }, (req, res) => {
    const url = new URL(req.url, "https://127.0.0.1");
    const type = url.searchParams.get("type") === "AAAA" ? 28 : 1;
    const name = url.searchParams.get("name");
    res.writeHead(200, { "Content-Type": "application/dns-json" }).end(JSON.stringify({
      Status: 0, Question: [{ name, type }],
      Answer: [{ name, type, TTL: 60, data: "127.0.0.1" }]
    }));
  }));
  t.after(doh.close);
  const dohTap = await startSniDpiTap(t, doh.port, { mode: "tcp-and-record" });
  const status = await enrollWarpKeys(stateDir, { timeoutMs: 12000, direct: {
    host: "api.cloudflareclient.com", port: api.port, testCa: apiCert, allowHttpInTests: true,
    family: "4", tlsFragmentMode: "off", catalogDoh: false,
    dohTimeoutMs: 1800, systemLookup: async () => [{ address: "10.0.0.66", family: 4 }],
    upstreamDoh: `https://api.cloudflareclient.com:${dohTap.port}/dns-query`, upstreamDohIp: "127.0.0.1", dohCa: apiCert
  } });
  assert.equal(status.enrolled, true);
  assert.ok(dohTap.drops.length >= 1 && dohTap.accepted.length >= 1);

  const manyNonPool = Array.from({ length: 15 }, (_, index) => ({ ip: `104.16.123.${index + 1}` }));
  const candidates = await resolveWarpCandidates({
    family: "4", allowHttpInTests: true, catalogDoh: false, maxCandidates: 5,
    candidates: manyNonPool, upstreamIps: ["104.16.132.229"]
  });
  assert.ok(candidates.some((item) => item.ip === "104.16.132.229" && item.pool === true));
  assert.equal(candidates.filter((item) => !item.pool).length, 5);
});
