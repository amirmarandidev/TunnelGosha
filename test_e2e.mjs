#!/usr/bin/env node
/**
 * TunnelGosha <-> ProxyGosha Live End-to-End Integration Test Suite
 *
 * Spins up:
 *   1) A real local HTTP/HTTPS + RFC 6455 WebSocket host executing ProxyGosha (worker.js v1.6.0)
 *      with a real AES-256-CTR Obfuscated2 Mock Telegram DC + mock PROXY_DO + mock SETTINGS_KV
 *   2) A real TunnelGosha server (./server.mjs) proxying HTTP, HTTPS long-poll & WebSockets
 *   3) A real TCP/WebSocket Telegram WEB Proxy client verifying every protocol stage live.
 */

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createTunnelServer, loadConfig, parseDotEnv } from "./server.mjs";
import { assertSplitClientHello, listenLocal, startMockDns, startMockProxy, startWireTap } from "./test/loopback.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TLS_FIXTURES = path.join(__dirname, "test", "fixtures");
const TEST_CA = path.join(TLS_FIXTURES, "loopback-ca.pem");
const WORKER_PATH = [
  process.env.PROXYGOSHA_WORKER,
  path.resolve(__dirname, "..", "worker.js"),
  path.resolve(__dirname, "..", "proxygosha", "worker.js")
].find((p) => p && fs.existsSync(p)) || path.resolve(__dirname, "..", "proxygosha", "worker.js");
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

// ---- AES-256-CTR & Obfuscated2 helpers ----
function add128(iv, blocks) {
  const out = new Uint8Array(iv);
  let carry = blocks;
  for (let i = 15; i >= 0 && carry > 0; i--) {
    const sum = out[i] + (carry & 0xff);
    out[i] = sum & 0xff;
    carry = Math.floor(carry / 256) + (sum >> 8);
  }
  return out;
}

async function aesCtrAt(rawKey, iv, pos, data) {
  const key = await crypto.webcrypto.subtle.importKey("raw", rawKey, "AES-CTR", false, ["encrypt"]);
  const block = Math.floor(pos / 16);
  const skip = pos % 16;
  const counter = add128(iv, block);
  if (skip === 0) {
    return new Uint8Array(await crypto.webcrypto.subtle.encrypt({ name: "AES-CTR", counter, length: 64 }, key, data));
  }
  const buf = new Uint8Array(skip + data.length);
  buf.set(data, skip);
  const enc = new Uint8Array(await crypto.webcrypto.subtle.encrypt({ name: "AES-CTR", counter, length: 64 }, key, buf));
  return enc.subarray(skip);
}

function sha256(bytes) {
  return new Uint8Array(crypto.createHash("sha256").update(bytes).digest());
}

function hmacSha256(key, msg) {
  return new Uint8Array(crypto.createHmac("sha256", key).update(msg).digest());
}

function b64u(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function concat(...parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

function makeFrame(type, id, payload = new Uint8Array(0)) {
  const out = new Uint8Array(8 + payload.length);
  out[0] = type;
  out[1] = (id >>> 16) & 0xff;
  out[2] = (id >>> 8) & 0xff;
  out[3] = id & 0xff;
  new DataView(out.buffer).setUint32(4, payload.length, false);
  out.set(payload, 8);
  return out;
}

function parseFrames(buf) {
  const bytes = new Uint8Array(buf);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  let off = 0;
  while (off < bytes.length) {
    const type = bytes[off];
    const id = (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3];
    const size = view.getUint32(off + 4, false);
    out.push({ type, id, payload: bytes.subarray(off + 8, off + 8 + size) });
    off += 8 + size;
  }
  return out;
}

async function buildClientObf2(secretBytes, dcId, plaintext) {
  const header = new Uint8Array(64);
  crypto.randomFillSync(header.subarray(0, 56));
  if (header[0] === 0xef) header[0] = 0x11;
  const encKey = sha256(concat(header.subarray(8, 40), secretBytes));
  const encIv = header.slice(40, 56);
  const rev = new Uint8Array(header.subarray(8, 56)).reverse();
  const decKey = sha256(concat(rev.subarray(0, 32), secretBytes));
  const decIv = rev.slice(32, 48);

  const plainTail = new Uint8Array(8);
  plainTail.set([0xee, 0xee, 0xee, 0xee], 0);
  new DataView(plainTail.buffer).setInt16(4, dcId, true);
  header.set(await aesCtrAt(encKey, encIv, 56, plainTail), 56);

  const cipherPayload = await aesCtrAt(encKey, encIv, 64, plaintext);
  return {
    wire: concat(header, cipherPayload),
    decryptReply: (replyBytes) => aesCtrAt(decKey, decIv, 0, replyBytes)
  };
}

// ---- Minimal RFC 6455 WebSocket Frame Codec (for both local Worker host & test client) ----
function encodeWsFrame(opcode, payload, mask = false) {
  const data = Buffer.from(payload);
  const len = data.length;
  let headerLen = 2 + (mask ? 4 : 0);
  if (len >= 126 && len < 65536) headerLen += 2;
  else if (len >= 65536) headerLen += 8;
  const out = Buffer.alloc(headerLen + len);
  out[0] = 0x80 | (opcode & 0x0f);
  let off = 2;
  if (len < 126) {
    out[1] = (mask ? 0x80 : 0) | len;
  } else if (len < 65536) {
    out[1] = (mask ? 0x80 : 0) | 126;
    out.writeUInt16BE(len, 2);
    off = 4;
  } else {
    out[1] = (mask ? 0x80 : 0) | 127;
    out.writeBigUInt64BE(BigInt(len), 2);
    off = 10;
  }
  if (mask) {
    const m = crypto.randomBytes(4);
    m.copy(out, off);
    off += 4;
    for (let i = 0; i < len; i++) out[off + i] = data[i] ^ m[i & 3];
  } else {
    data.copy(out, off);
  }
  return out;
}

class WsFrameParser {
  constructor(onFrame) {
    this.buf = Buffer.alloc(0);
    this.onFrame = onFrame;
  }
  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 2) {
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        len = Number(this.buf.readBigUInt64BE(2));
        off = 10;
      }
      const need = off + (masked ? 4 : 0) + len;
      if (this.buf.length < need) return;
      let payload = Buffer.from(this.buf.subarray(off + (masked ? 4 : 0), need));
      if (masked) {
        const m = this.buf.subarray(off, off + 4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3];
      }
      this.buf = this.buf.subarray(need);
      this.onFrame(opcode, payload);
    }
  }
}

// ---- Load ProxyGosha worker.js inside a local Cloudflare Workers runtime harness ----
function createMockDcSocket() {
  let recvBuf = new Uint8Array(0);
  let dcReadKey = null, dcReadIv = null, dcWriteKey = null, dcWriteIv = null;
  let readPos = 64, writePos = 0;
  let readController;
  const readable = new ReadableStream({
    start(c) { readController = c; }
  });
  let closed = false;
  let resolveClosed;
  const closedPromise = new Promise((r) => { resolveClosed = r; });

  const writable = new WritableStream({
    async write(chunk) {
      if (closed) return;
      recvBuf = concat(recvBuf, new Uint8Array(chunk));
      if (!dcReadKey && recvBuf.length >= 64) {
        const hdr = recvBuf.subarray(0, 64);
        dcReadKey = hdr.slice(8, 40);
        dcReadIv = hdr.slice(40, 56);
        const rev = new Uint8Array(hdr.subarray(8, 56)).reverse();
        dcWriteKey = rev.slice(0, 32);
        dcWriteIv = rev.slice(32, 48);
        recvBuf = recvBuf.subarray(64);
      }
      if (dcReadKey && recvBuf.length > 0) {
        const chunkIn = recvBuf;
        recvBuf = new Uint8Array(0);
        const plain = await aesCtrAt(dcReadKey, dcReadIv, readPos, chunkIn);
        readPos += chunkIn.length;
        const encBack = await aesCtrAt(dcWriteKey, dcWriteIv, writePos, plain);
        writePos += plain.length;
        if (!closed) readController.enqueue(encBack);
      }
    }
  });

  return {
    opened: Promise.resolve(),
    closed: closedPromise,
    readable,
    writable,
    close: async () => {
      if (closed) return;
      closed = true;
      try { readController.close(); } catch (_) {}
      resolveClosed();
    }
  };
}

class MockSocketSide {
  constructor() {
    this.readyState = 1;
    this.listeners = { message: [], close: [], error: [] };
    this.peer = null;
  }
  accept() {}
  addEventListener(ev, fn) { if (this.listeners[ev]) this.listeners[ev].push(fn); }
  send(data) {
    if (this.readyState !== 1 || !this.peer || this.peer.readyState !== 1) return;
    const ab = data instanceof ArrayBuffer
      ? data.slice(0)
      : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    queueMicrotask(() => {
      if (this.peer.readyState !== 1) return;
      for (const fn of this.peer.listeners.message) fn({ data: ab });
    });
  }
  close(code = 1000, reason = "") {
    if (this.readyState === 3) return;
    this.readyState = 3;
    for (const fn of this.listeners.close) fn({ code, reason });
    if (this.peer && this.peer.readyState !== 3) {
      this.peer.readyState = 3;
      queueMicrotask(() => {
        for (const fn of this.peer.listeners.close) fn({ code, reason });
      });
    }
  }
}

class MockWebSocketPair {
  constructor() {
    const a = new MockSocketSide();
    const b = new MockSocketSide();
    a.peer = b;
    b.peer = a;
    this[0] = a;
    this[1] = b;
  }
}

async function loadWorkerModule() {
  let src = fs.readFileSync(WORKER_PATH, "utf8");
  src = src.replace(/import\s*\{\s*connect\s*\}\s*from\s*["']cloudflare:sockets["'];?/, "");
  src = src.replace(/export\s+class\s+ProxySessionDO/, "class ProxySessionDO");
  src = src.replace(/export\s+default\s+\{/, "const __defaultExport = {");
  src += "\nreturn { default: __defaultExport, ProxySessionDO, STATS, buildRuntime, resolveConfig };\n";
  // Workers expose Web Crypto globally, but Node 18 does not enable that global by default.
  const fn = new Function("connect", "WebSocketPair", "crypto", src);
  const OrigResponse = globalThis.Response;
  globalThis.Response = class CFResponse extends OrigResponse {
    constructor(body, init) {
      if (init && init.status === 101 && init.webSocket) {
        super(null, { status: 200, headers: init.headers });
        Object.defineProperty(this, "status", { value: 101 });
        this.webSocket = init.webSocket;
      } else {
        super(body, init);
      }
    }
  };
  return fn(() => createMockDcSocket(), MockWebSocketPair, crypto.webcrypto);
}

// ---- Start Local HTTP + Real RFC 6455 WebSocket Server hosting ProxyGosha ----
async function startLocalProxyGoshaHost(workerMod, getEnv, getCfConnectingIp, { tls, observe } = {}) {
  const workerSockets = new Set();
  const pendingUpgrades = new Set();
  function capture(req, upgrade) {
    observe?.({
      host: req.headers.host,
      servername: req.socket.servername,
      proxyAuthorization: req.headers["proxy-authorization"],
      upgrade
    });
  }

  const handler = async (req, res) => {
    try {
      capture(req, false);
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      }
      const cfIp = getCfConnectingIp();
      if (cfIp) headers.set("cf-connecting-ip", cfIp);

      const webReq = new Request(`${tls ? "https" : "http"}://127.0.0.1${req.url}`, {
        method: req.method,
        headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : body
      });
      const webRes = await workerMod.default.fetch(webReq, getEnv(), { waitUntil() {} });
      const resHeaders = {};
      webRes.headers.forEach((v, k) => { resHeaders[k] = v; });
      res.writeHead(webRes.status, resHeaders);
      const buf = Buffer.from(await webRes.arrayBuffer());
      res.end(buf);
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  };
  const server = tls ? https.createServer(tls, handler) : http.createServer(handler);

  async function handleUpgrade(req, socket, head) {
    socket.on("error", () => {});
    try {
      capture(req, true);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      }
      const cfIp = getCfConnectingIp();
      if (cfIp) headers.set("cf-connecting-ip", cfIp);

      const webReq = new Request(`${tls ? "https" : "http"}://127.0.0.1${req.url}`, { method: "GET", headers });
      const webRes = await workerMod.default.fetch(webReq, getEnv(), { waitUntil() {} });
      if (webRes.status !== 101 || !webRes.webSocket) {
        socket.end("HTTP/1.1 404 Not Found\r\nContent-Length: 9\r\nConnection: close\r\n\r\nNot Found");
        return;
      }
      const pairClient = webRes.webSocket;
      if (socket.destroyed) {
        pairClient.close(1000, "");
        return;
      }
      workerSockets.add(pairClient);
      socket.once("close", () => pairClient.close(1000, ""));

      const key = String(req.headers["sec-websocket-key"] || "");
      const accept = crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
      const proto = webRes.headers.get("sec-websocket-protocol") || "";
      const respLines = [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        ...(proto ? [`Sec-WebSocket-Protocol: ${proto}`] : []),
        "", ""
      ];
      socket.write(respLines.join("\r\n"));

      pairClient.addEventListener("message", (ev) => {
        if (!socket.destroyed) socket.write(encodeWsFrame(0x2, Buffer.from(ev.data), false));
      });
      pairClient.addEventListener("close", () => {
        workerSockets.delete(pairClient);
        if (!socket.destroyed) {
          try { socket.write(encodeWsFrame(0x8, Buffer.alloc(0), false)); } catch (_) {}
          socket.destroy();
        }
      });

      const parser = new WsFrameParser((opcode, payload) => {
        if (opcode === 0x2) {
          pairClient.send(payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength));
        } else if (opcode === 0x8) {
          pairClient.close(1000, "");
          socket.destroy();
        } else if (opcode === 0x9) {
          socket.write(encodeWsFrame(0xA, payload, false));
        }
      });
      if (head && head.length) parser.push(head);
      socket.on("data", (chunk) => parser.push(chunk));
    } catch (_) {
      try { socket.destroy(); } catch (__) {}
    }
  }
  server.on("upgrade", (req, socket, head) => {
    const pending = handleUpgrade(req, socket, head);
    pendingUpgrades.add(pending);
    void pending.then(() => pendingUpgrades.delete(pending));
  });

  const listener = await listenLocal(server);
  return {
    ...listener,
    async close() {
      await listener.close();
      await Promise.all(pendingUpgrades);
      for (const socket of workerSockets) socket.close(1000, "");
    }
  };
}

// ---- Real RFC 6455 WebSocket Test Client over TCP ----
function openRealWsClient(port, wsPath, protocol, hostHeader) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: "127.0.0.1", port });
    const wsKey = crypto.randomBytes(16).toString("base64");
    const expectedAccept = crypto.createHash("sha1").update(wsKey + WS_GUID).digest("base64");
    let handshakeBuf = Buffer.alloc(0);
    let opened = false;
    const receivedFrames = [];
    const waiters = [];
    const handshakeTimer = setTimeout(() => sock.destroy(new Error("WebSocket handshake timeout")), 10000);

    const parser = new WsFrameParser((opcode, payload) => {
      if (opcode === 0x2) {
        receivedFrames.push(new Uint8Array(payload));
        while (waiters.length) waiters.shift()();
      }
    });

    sock.on("error", (err) => { if (!opened) reject(err); });
    sock.once("close", () => {
      clearTimeout(handshakeTimer);
      if (!opened) reject(new Error("WebSocket closed before 101"));
    });
    sock.once("connect", () => {
      sock.write([
        `GET ${wsPath} HTTP/1.1`,
        `Host: ${hostHeader}`,
        `Upgrade: websocket`,
        `Connection: Upgrade`,
        `Sec-WebSocket-Key: ${wsKey}`,
        `Sec-WebSocket-Version: 13`,
        `Sec-WebSocket-Protocol: ${protocol}`,
        "", ""
      ].join("\r\n"));
    });

    const onData = (chunk) => {
      if (!opened) {
        handshakeBuf = Buffer.concat([handshakeBuf, chunk]);
        const end = handshakeBuf.indexOf("\r\n\r\n");
        if (end === -1) return;
        const hdr = handshakeBuf.subarray(0, end).toString("latin1");
        const rest = handshakeBuf.subarray(end + 4);
        if (!/^HTTP\/1\.1 101 /i.test(hdr)) {
          sock.destroy();
          reject(new Error("Expected 101, got: " + hdr.split("\r\n")[0]));
          return;
        }
        if (!hdr.includes(expectedAccept)) {
          sock.destroy();
          reject(new Error("Sec-WebSocket-Accept mismatch"));
          return;
        }
        opened = true;
        clearTimeout(handshakeTimer);
        if (rest.length) parser.push(rest);
        resolve({
          sendBinary: (u8) => sock.write(encodeWsFrame(0x2, u8, true)),
          nextBinary: async (timeoutMs = 3000) => {
            if (receivedFrames.length) return receivedFrames.shift();
            await new Promise((res, rej) => {
              const t = setTimeout(() => rej(new Error("ws frame timeout")), timeoutMs);
              waiters.push(() => { clearTimeout(t); res(); });
            });
            return receivedFrames.shift();
          },
          close: () => {
            try { sock.write(encodeWsFrame(0x8, Buffer.alloc(0), true)); } catch (_) {}
            sock.destroy();
          }
        });
      } else {
        parser.push(chunk);
      }
    };
    sock.on("data", onData);
  });
}

function httpReq(port, method, reqPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: reqPath, headers, agent: false }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.setTimeout(30000, () => req.destroy(new Error("E2E HTTP request timed out")));
    if (body) req.write(body);
    req.end();
  });
}

async function captureLogs(run) {
  const logs = [];
  const streams = [process.stdout, process.stderr];
  const originals = streams.map((stream) => stream.write);
  for (const stream of streams) {
    stream.write = (chunk, ...args) => {
      logs.push(String(chunk));
      const callback = args.at(-1);
      if (typeof callback === "function") queueMicrotask(callback);
      return true;
    };
  }
  try {
    await run();
  } finally {
    streams.forEach((stream, i) => { stream.write = originals[i]; });
  }
  return logs.join("");
}

function assertNoSecrets(value, secrets, surface) {
  assert.ok(secrets.every((secret) => !value.includes(secret)), `${surface} leaked a secret`);
}

async function runAntiDpiCases(workerMod, getEnv, getCfIp, plainUpstream, domain, relayKey, secretHex) {
  const resources = [];
  const use = async (fixture) => {
    const resource = await fixture;
    resources.push(resource.close);
    return resource;
  };
  const host = "pg.test";
  const loopback = "127.0.0.1";
  const tls = {
    cert: fs.readFileSync(path.join(TLS_FIXTURES, "loopback-cert.pem")),
    key: fs.readFileSync(path.join(TLS_FIXTURES, "loopback-key.pem"))
  };
  const observations = [];
  const secret = Buffer.from(secretHex, "hex");
  const cap = b64u(hmacSha256(secret, Buffer.from(`tdesktop-web-proxy-bridge-v1\n${domain}`)));
  const getBridge = (port) => httpReq(port, "GET", `/?bridge=${cap}`, { Host: domain });

  async function session(port) {
    const bridge = await getBridge(port);
    assert.equal(bridge.status, 200, "Worker bridge over new outbound route");
    const bootstrap = /bootstrap="([^"]+)"/.exec(bridge.body.toString())?.[1];
    assert.ok(bootstrap, "Expected live Worker bootstrap token, not decoy");
    const reply = await httpReq(port, "POST", "/api/v1/session", {
      Host: domain,
      Authorization: `Bearer ${bootstrap}`,
      "Content-Type": "application/octet-stream"
    }, Buffer.from([0x10, 0, 0, 0, 0, 0, 0, 1, 1]));
    assert.equal(reply.status, 200, "Worker session POST over new outbound route");
    assert.equal(reply.headers["x-carrier-mode"], "websocket-lanes");
    const token = reply.headers["x-session-token"];
    assert.ok(token?.length > 20);
    return token;
  }

  const openLane = (port, token) => openRealWsClient(port, "/api/v1/ws", `tproxy-lane-v1.${token}.1`, domain);
  async function expectEcho(ws, message) {
    const plain = Buffer.from(message);
    const obf = await buildClientObf2(secret, 2, plain);
    ws.sendBinary(concat(makeFrame(0x01, 1), makeFrame(0x02, 1, obf.wire)));
    let echoed = new Uint8Array(0);
    while (echoed.length < plain.length) {
      for (const frame of parseFrames(await ws.nextBinary(4000))) {
        if (frame.type === 0x02 && frame.id === 1) echoed = concat(echoed, frame.payload);
      }
    }
    assert.equal(Buffer.from(await obf.decryptReply(echoed)).toString(), message);
  }

  async function verifyLive(port, label, token) {
    const ws = await openLane(port, token || await session(port));
    try {
      await expectEcho(ws, `Live Worker Obfuscated2 over ${label}`);
    } finally {
      ws.close();
    }
  }

  async function checkPing(port, dnsMode, tlsFragmentMode, proxyActive, secrets = []) {
    const ping = await httpReq(port, "GET", "/_tg_relay_ping", { Host: domain, "X-TunnelGosha-Auth": relayKey });
    assert.equal(ping.status, 200);
    const body = ping.body.toString();
    const data = JSON.parse(body);
    assert.equal(data.dnsMode, dnsMode);
    assert.equal(data.tlsFragmentMode, tlsFragmentMode);
    assert.equal(data.proxyActive, proxyActive);
    assertNoSecrets(body, [relayKey, secretHex, ...secrets], "Authenticated ping telemetry");
  }

  const closedBeforeUpgrade = /WebSocket closed before 101|ECONNRESET|Expected 101, got: HTTP\/1\.1 502/;

  try {
    const secureUpstream = await use(startLocalProxyGoshaHost(workerMod, getEnv, getCfIp, {
      tls, observe: (request) => observations.push(request)
    }));
    const upstreamUrl = (port = secureUpstream.port, name = host) => `https://${name}:${port}`;
    const baseEnv = {
      PUBLIC_DOMAIN: domain,
      UPSTREAM_URL: upstreamUrl(),
      UPSTREAM_FAMILY: "4",
      RELAY_KEY: relayKey,
      LISTEN_HOST: loopback,
      LISTEN_PORT: "0",
      QUIET: "true"
    };
    async function startRelay(overrides) {
      const tunnel = createTunnelServer(loadConfig({ ...baseEnv, ...overrides }));
      tunnel.server.listen(0, loopback);
      await once(tunnel.server, "listening");
      return use({ ...tunnel, port: tunnel.server.address().port, close: tunnel.shutdown });
    }

    // ---- E2E 14: Real TLS wire records for HTTPS and WSS, including split SNI ----
    {
      let token;
      for (const mode of ["tls-record", "both"]) {
        const tap = await use(startWireTap(secureUpstream.port));
        const relay = await startRelay({
          UPSTREAM_URL: upstreamUrl(tap.port),
          UPSTREAM_IP: loopback,
          TLS_FRAGMENT_MODE: mode,
          TLS_FRAGMENT_LEN: mode === "both" ? "7-9" : "128",
          TLS_FRAGMENT_DELAY_MS: "2-3"
        });
        const start = observations.length;
        token = await session(relay.port);
        const httpDials = tap.connections.length;
        assert.ok(httpDials > 0, "HTTPS must connect through the wire tap");
        await verifyLive(relay.port, mode, token);
        assert.ok(tap.connections.length > httpDials, "WSS must have its own ClientHello");
        for (const connection of tap.connections) assertSplitClientHello(connection, host, mode === "both");
        const seen = observations.slice(start);
        assert.ok(seen.some(({ upgrade }) => upgrade));
        assert.ok(seen.some(({ upgrade }) => !upgrade));
        assert.ok(seen.every((req) => req.host === `${host}:${tap.port}` && req.servername === host), "Original HTTP Host and normal TLS SNI must agree");
      }

      let untrustedRequests = 0;
      const untrusted = await use(startLocalProxyGoshaHost(workerMod, getEnv, getCfIp, {
        tls: { ...tls, cert: fs.readFileSync(path.join(TLS_FIXTURES, "loopback-untrusted.pem")) },
        observe: () => { untrustedRequests++; }
      }));
      const originalOverride = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
      await captureLogs(async () => {
        process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
        try {
          const before = observations.length;
          for (const url of [upstreamUrl(secureUpstream.port, "wrong-name.test"), upstreamUrl(untrusted.port)]) {
            const invalid = await startRelay({ UPSTREAM_URL: url, UPSTREAM_IP: loopback, TLS_FRAGMENT_MODE: "tls-record" });
            assert.equal((await getBridge(invalid.port)).status, 502, "HTTPS must reject an invalid TLS identity even with the process-wide override");
            await assert.rejects(openLane(invalid.port, token), closedBeforeUpgrade);
          }
          assert.equal(observations.length, before, "Hostname mismatch must fail before HTTP or WS bytes");
          assert.equal(untrustedRequests, 0, "Untrusted certificate must fail before HTTP or WS bytes");
        } finally {
          if (originalOverride === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
          else process.env.NODE_TLS_REJECT_UNAUTHORIZED = originalOverride;
        }
      });
      console.log("PASS E2E 14: Verified split SNI wire records for real HTTPS/WSS Obfuscated2 and strict upstream TLS");
    }

    // ---- E2E 15: IP pool failover and isolation of a recovered but cooled IP ----
    {
      let firstReady = false;
      let secondReady = true;
      const firstIp = "127.0.0.2";
      const attempts = [];
      const live = await use(startWireTap(secureUpstream.port, {
        accept: () => { attempts.push(loopback); return secondReady; }
      }));
      // A listening but broken TLS endpoint makes the failed first dial observable.
      await use(startWireTap(secureUpstream.port, {
        host: firstIp, port: live.port,
        accept: () => { attempts.push(firstIp); return firstReady; }
      }));
      const poolEnv = {
        UPSTREAM_URL: upstreamUrl(live.port),
        UPSTREAM_DNS_MODE: "pool",
        UPSTREAM_IPS: `${firstIp},${loopback}`
      };
      const relay = await startRelay(poolEnv);
      const token = await session(relay.port);
      assert.deepEqual(attempts.slice(0, 2), [firstIp, loopback], "Initial pool dial must fail over from the first IP to the second");
      firstReady = true;
      await verifyLive(relay.port, "healthy IP pool route", token);
      const before = attempts.length;
      secondReady = false;
      await assert.rejects(openLane(relay.port, token), closedBeforeUpgrade);
      assert.deepEqual(attempts.slice(before), [loopback], "Cool down the first address even if the second address now fails");
      assert.equal(attempts.filter((ip) => ip === firstIp).length, 1);
      await checkPing(relay.port, "pool", "off", false, [firstIp, loopback]);

      const pinned = await startRelay({ ...poolEnv, UPSTREAM_IP: firstIp });
      await verifyLive(pinned.port, "pin that overrides configured pool");
      assert.equal(attempts.at(-1), firstIp, "Pinned route must reach the recovered first address");
      await checkPing(pinned.port, "pinned", "off", false, [firstIp, loopback]);
      console.log("PASS E2E 15: Clean IP pool live failover, cooldown, and single-IP override verified");
    }

    // ---- E2E 16: TLS-verified DoH bootstrap, custom DNS timeout fallback and cache ----
    {
      const queries = [];
      const doh = await use(listenLocal(https.createServer(tls, (req, res) => {
        const url = new URL(req.url, "https://doh.test");
        queries.push({
          method: req.method, path: url.pathname, servername: req.socket.servername,
          host: req.headers.host, accept: req.headers.accept,
          name: url.searchParams.get("name"), type: url.searchParams.get("type")
        });
        res.writeHead(200, { "Content-Type": "application/dns-json" });
        res.end(JSON.stringify({ Status: 0, Answer: [{ name: `${host}.`, type: 1, TTL: 60, data: loopback }] }));
      })));
      const dohRelay = await startRelay({
        UPSTREAM_DNS_MODE: "doh",
        UPSTREAM_DOH: `https://doh.test:${doh.port}/dns-query`,
        UPSTREAM_DOH_IP: loopback
      });
      await verifyLive(dohRelay.port, "DoH");
      assert.equal(queries.length, 1, "HTTPS and WSS must share the cached DoH response");
      const { type, ...query } = queries[0];
      assert.ok(type === "A" || type === "1", "IPv4 family must request an A record");
      assert.deepEqual(query, {
        method: "GET", path: "/dns-query", servername: "doh.test", host: `doh.test:${doh.port}`,
        accept: "application/dns-json", name: host
      });
      await checkPing(dohRelay.port, "doh", "off", false, [loopback, "doh.test"]);

      const silent = await use(startMockDns({ silent: true }));
      const dns = await use(startMockDns());
      const custom = await startRelay({
        UPSTREAM_DNS_MODE: "custom",
        UPSTREAM_DNS: `${loopback}:${silent.port},${loopback}:${dns.port}`
      });
      await verifyLive(custom.port, "custom DNS fallback");
      assert.ok(silent.queries.some((q) => q.name === host && q.type === 1), "First resolver must receive the A query and time out");
      assert.deepEqual(dns.queries, [{ name: host, type: 1 }], "Use fallback answer once, then reuse it for WSS");
      await checkPing(custom.port, "custom", "off", false, [loopback]);
      console.log("PASS E2E 16: Pinned HTTPS DoH and custom DNS timeout fallback/cache verified end-to-end");
    }

    const proxyUser = "e2e-proxy-user";
    const proxyPassword = "e2e-proxy-pass/@";
    const basic = Buffer.from(`${proxyUser}:${proxyPassword}`).toString("base64");
    const proxySecrets = [proxyUser, proxyPassword, encodeURIComponent(proxyPassword), basic];
    const proxyUrl = (scheme, proxy, password = proxyPassword) => `${scheme}://${proxyUser}:${encodeURIComponent(password)}@${loopback}:${proxy.port}`;
    const socks = await use(startMockProxy("socks5", secureUpstream.port, proxyUser, proxyPassword));
    const connect = await use(startMockProxy("http", secureUpstream.port, proxyUser, proxyPassword));

    // ---- E2E 17: Both authenticated proxy protocols, local/delegated DNS and WSS ----
    {
      const panelKey = "HiddenProxyPanelForE2ETest";
      const deniedPass = "e2e-wrong-proxy-password";
      const secrets = [...proxySecrets, deniedPass, panelKey, relayKey];
      const logs = await captureLogs(async () => {
        const scenarios = [
          { scheme: "socks5", proxy: socks, hostname: "localhost", target: loopback, dns: "system" },
          { scheme: "socks5h", proxy: socks, hostname: host, target: host, dns: "system" },
          { scheme: "http", proxy: connect, hostname: host, target: host, dns: "system" },
          { scheme: "socks5h", proxy: socks, hostname: host, target: loopback, dns: "pool",
            options: { UPSTREAM_DNS_MODE: "pool", UPSTREAM_IPS: loopback, TLS_FRAGMENT_MODE: "tls-record" } },
          { scheme: "http", proxy: connect, hostname: host, target: loopback, dns: "pinned", options: { UPSTREAM_IP: loopback } }
        ];
        for (const { scheme, proxy, hostname, target, dns, options } of scenarios) {
          const before = proxy.requests.length;
          const seenBefore = observations.length;
          const relay = await startRelay({
            UPSTREAM_URL: upstreamUrl(secureUpstream.port, hostname),
            UPSTREAM_PROXY: proxyUrl(scheme, proxy),
            PANEL_KEY: panelKey,
            QUIET: "false",
            ...options
          });
          await verifyLive(relay.port, `${scheme} ${dns}`);
          const requests = proxy.requests.slice(before);
          assert.ok(requests.length >= 2, "Proxy must receive both HTTPS and WSS tunnels");
          for (const request of requests) assert.deepEqual(request, { host: target, port: secureUpstream.port, authorized: true });
          const seen = observations.slice(seenBefore);
          assert.ok(seen.every((req) => req.servername === hostname && req.host === `${hostname}:${secureUpstream.port}`), "Proxy DNS and transport must preserve upstream identity");
          assert.ok(seen.every((req) => !req.proxyAuthorization), "Proxy auth must not be forwarded to upstream");
          const panel = await httpReq(relay.port, "GET", `/${panelKey}`, { Host: domain });
          assert.equal(panel.status, 200);
          assert.ok(panel.body.toString().includes("TunnelGosha Control Panel"));
          assertNoSecrets(panel.body.toString(), secrets, "Authenticated panel HTML");
          await checkPing(relay.port, dns, options?.TLS_FRAGMENT_MODE ?? "off", true, [...secrets, loopback]);
        }

        const denied = await startRelay({ UPSTREAM_PROXY: proxyUrl("http", connect, deniedPass), QUIET: "false" });
        assert.equal((await getBridge(denied.port)).status, 502, "Proxy auth failure must not bypass the proxy");
        assert.equal(connect.requests.at(-1).authorized, false);

        const plain = await use(startMockProxy("http", plainUpstream.port, proxyUser, proxyPassword));
        const relay = await startRelay({
          UPSTREAM_URL: `http://${host}:${plainUpstream.port}`, ALLOW_INSECURE_UPSTREAM: "true",
          UPSTREAM_PROXY: proxyUrl("http", plain), QUIET: "false"
        });
        await verifyLive(relay.port, "opt-in plaintext HTTP via CONNECT");
        assert.ok(plain.requests.length >= 2);
        assert.ok(plain.requests.every((req) => req.host === host && req.port === plainUpstream.port && req.authorized));
      });
      assertNoSecrets(logs, secrets, "Relay logs");
      console.log("PASS E2E 17: Authenticated SOCKS5/SOCKS5h and HTTP CONNECT carry live HTTP(S)/WS without credential leaks");
    }

    // ---- E2E 18: Bilingual control panel, atomic live save and a read-only benchmark ----
    {
      const panelKey = "PrivateAntiDpiPanelKeyForE2E";
      const panelPath = `/${panelKey}`;
      const credentials = [panelKey, relayKey, cap, ...proxySecrets];
      const envDir = fs.mkdtempSync(path.join(os.tmpdir(), "tg-e2e-panel-"));
      resources.push(() => fs.rmSync(envDir, { recursive: true, force: true }));
      const envFile = path.join(envDir, ".env");
      const previous = path.join(envDir, "before-save.env");
      const original = "# Preserve existing unrelated config\nUNRELATED_TEST_SETTING=kept\n";
      const initial = {
        ...baseEnv,
        UPSTREAM_URL: upstreamUrl(secureUpstream.port, "localhost"),
        UPSTREAM_PROXY: proxyUrl("http", connect),
        PROXY_SECRET: "dd" + secretHex,
        PANEL_KEY: panelKey,
        QUIET: "false"
      };
      const originalEnv = original + Object.entries(initial).map(([key, value]) => `${key}=${value}\n`).join("");
      fs.writeFileSync(envFile, originalEnv, { mode: 0o600 });
      // A hard link must continue to contain the original bytes after an atomic replacement.
      fs.linkSync(envFile, previous);
      const logs = await captureLogs(async () => {
        const relay = await startRelay({ ...parseDotEnv(envFile), ENV_FILE: envFile });
        const get = (reqPath) => httpReq(relay.port, "GET", reqPath, { Host: domain });
        const save = (form) => httpReq(relay.port, "POST", `${panelPath}?save=1`, {
          Host: domain, "Content-Type": "application/x-www-form-urlencoded"
        }, new URLSearchParams(form).toString());
        await checkPing(relay.port, "system", "off", true, credentials);
        for (const reqPath of ["/wrong-private-path?autodpi=1", "/_tg_relay_ping"]) {
          const decoy = await get(reqPath);
          assert.equal(decoy.status, 200);
          assert.ok(decoy.body.toString().includes("LUXVEIL"));
          assert.ok(!decoy.body.toString().includes("Auto-DPI Strategy Benchmark"));
          assertNoSecrets(decoy.body.toString(), [...credentials, secretHex], "Unauthenticated decoy");
        }

        const panel = await get(`${panelPath}?lang=fa`);
        assert.equal(panel.status, 200);
        assert.equal(panel.headers["cache-control"], "no-store");
        const csp = panel.headers["content-security-policy"] || "";
        for (const directive of ["default-src 'none'", "style-src 'unsafe-inline'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"]) {
          assert.ok(csp.includes(directive), `Missing panel CSP: ${directive}`);
        }
        const html = panel.body.toString();
        assert.ok(!/<script\b/i.test(html), "Control panel must remain zero JavaScript");
        assertNoSecrets(html, credentials, "Panel settings HTML");
        const forms = [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)].filter((match) => match[2].includes('name="tls_fragment_mode"'));
        assert.equal(forms.length, 2, "Expect one anti-DPI settings form per language");
        for (const lang of ["en", "fa"]) {
          const form = forms.find((match) => /\bclass="([^"]+)"/.exec(match[1])?.[1].split(/\s+/).includes(lang));
          assert.ok(form, `Missing ${lang} form`);
          assert.ok(!/\bclass="([^"]+)"/.exec(form[1])[1].split(/\s+/).includes(lang === "en" ? "fa" : "en"));
          assert.ok(/\bmethod="post"/i.test(form[1]) && /\baction="\?save=1(?:&amp;[^"]*)?"/.test(form[1]), "Save action must be relative and POST-only");
          for (const name of ["tls_fragment_mode", "tls_fragment_len", "tls_fragment_delay_ms", "upstream_dns_mode", "upstream_dns", "upstream_doh", "upstream_doh_ip", "upstream_ips", "upstream_proxy"]) {
            assert.ok(form[2].includes(`name="${name}"`), `Missing ${name} control in ${lang} form`);
          }
          for (const option of form[2].matchAll(/<option\b[^>]*>([\s\S]*?)<\/option>/gi)) {
            assert.ok(!/<[a-z]/i.test(option[1]), "Option labels must be plain text");
          }
        }
        const csrf = /name="_csrf" value="([^"]+)"/.exec(html)?.[1];
        assert.ok(csrf?.length > 20);

        const active = await openLane(relay.port, await session(relay.port));
        try {
          await expectEcho(active, "Active lane before configuration reload");
          const savedSettings = {
            _csrf: csrf, lang: "fa", tunnel_profile: "balanced", upstream_family: "4",
            tls_fragment_mode: "tls-record", tls_fragment_len: "8-16", tls_fragment_delay_ms: "1-2",
            upstream_dns_mode: "pool", upstream_ips: loopback, upstream_proxy: ""
          };
          const rejectedCsrf = await save({ ...savedSettings, _csrf: "invalid" });
          assert.equal(rejectedCsrf.status, 303);
          assert.ok(String(rejectedCsrf.headers.location).includes("saved=csrf"));
          const invalid = await save({ ...savedSettings, tls_fragment_len: "0" });
          assert.equal(invalid.status, 303);
          assert.ok(String(invalid.headers.location).includes("saved=invalid"));
          await checkPing(relay.port, "system", "off", true, credentials);
          assert.ok(fs.readFileSync(envFile, "utf8") === originalEnv, "Rejected saves must not alter .env");

          const saved = await save(savedSettings);
          const savedAt = Date.now();
          assert.equal(saved.status, 303);
          assert.ok(String(saved.headers.location).includes("saved=ok"));
          await checkPing(relay.port, "pool", "tls-record", true, [...credentials, loopback]);
          const text = fs.readFileSync(envFile, "utf8");
          assert.ok(text.startsWith(original), "Keep existing comments and unrelated settings");
          assert.ok(fs.readFileSync(previous, "utf8") === originalEnv, "Save must replace .env atomically, not rewrite the existing file");
          assert.deepEqual(fs.readdirSync(envDir).sort(), [".env", "before-save.env"], "No staging files left behind");
          const values = parseDotEnv(envFile);
          assert.equal(values.UPSTREAM_DNS_MODE, "pool");
          assert.equal(values.UPSTREAM_IPS, loopback);
          assert.equal(values.TLS_FRAGMENT_MODE, "tls-record");
          assert.equal(values.TLS_FRAGMENT_LEN, "8-16");
          assert.equal(values.TLS_FRAGMENT_DELAY_MS, "1-2");
          assert.ok(values.UPSTREAM_PROXY === initial.UPSTREAM_PROXY, "Blank proxy control must preserve the stored proxy");

          const proxyStart = connect.requests.length;
          await verifyLive(relay.port, "new panel route after reload");
          const newDials = connect.requests.slice(proxyStart);
          assert.ok(newDials.length >= 2 && newDials.every((req) => req.host === loopback), "New HTTPS and WSS connections must use the newly configured pool IP");

          const cleanScanner = `${panelPath}?scanner=1&tab=clean`;
          const beforeScanWs = workerMod.STATS.relayWsOpened;
          const scanStart = await httpReq(relay.port, "POST", cleanScanner, {
            Host: domain, "Content-Type": "application/x-www-form-urlencoded"
          }, new URLSearchParams({ _csrf: csrf, scan_action: "start", scan_source: "manual", scan_family: "4", scan_samples: "4" }).toString());
          assert.equal(scanStart.status, 303);
          assert.equal(scanStart.headers.location, "?scanner=1&tab=clean");
          let scanReport = "";
          const scanDeadline = Date.now() + 6000;
          while (Date.now() < scanDeadline) {
            const view = await get(`${cleanScanner}&poll=0`);
            assert.equal(view.status, 200);
            scanReport = view.body.toString();
            if (scanReport.includes('class="scan-badge is-done"')) break;
            await delay(50);
          }
          assert.match(scanReport, /class="scan-badge is-done"/, "Clean IP scan must complete");
          assert.match(scanReport, /<td>WebSocket<\/td>/, "Scanner must verify the real ProxyGosha WSS route, not just TCP or DNS");
          assert.ok(workerMod.STATS.relayWsOpened > beforeScanWs, "Clean IP scan must open a live Worker WebSocket");
          assert.match(scanReport, /name="scan_pick" value="pool"/);
          assertNoSecrets(scanReport, [...credentials, secretHex], "IP Scanner report HTML");
          assert.equal(fs.readFileSync(envFile, "utf8"), text, "Scanning must leave live settings and .env untouched");

          const stages = ["relayBridgeOk", "relaySessionOk", "relayWsOpened"];
          const previousStats = stages.map((name) => workerMod.STATS[name]);
          const benchmark = await get(`${panelPath}?autodpi=1`);
          assert.equal(benchmark.status, 200);
          assert.equal(benchmark.headers["cache-control"], "no-store");
          const report = benchmark.body.toString();
          for (const label of ["Auto-DPI Strategy Benchmark", "Direct IPv4", "Direct IPv6", "Clean IP pool", "Configured outbound proxy", "WSS 101"]) {
            assert.ok(report.includes(label), `Benchmark missing ${label}`);
          }
          for (const [i, name] of stages.entries()) {
            assert.ok(workerMod.STATS[name] > previousStats[i], `Benchmark did not run live Worker ${name}`);
          }
          assertNoSecrets(report, [...credentials, secretHex], "Auto-DPI report HTML");
          await checkPing(relay.port, "pool", "tls-record", true, [...credentials, loopback]);
          assert.ok(fs.readFileSync(envFile, "utf8") === text, "Benchmark GET must not apply any strategy");

          const ticket = /name="dpi_ticket" value="([^"]+)"/.exec(report)?.[1];
          assert.ok(ticket, "A successful benchmark must offer a protected apply action");
          const denied = await save({ _csrf: "invalid", dpi_ticket: ticket });
          assert.ok(String(denied.headers.location).includes("saved=csrf"));
          assert.ok(fs.readFileSync(envFile, "utf8") === text, "Unauthorized apply must leave .env untouched");
          const applied = await save({ _csrf: csrf, dpi_ticket: ticket });
          assert.ok(String(applied.headers.location).includes("saved=ok"));
          const next = parseDotEnv(envFile);
          await checkPing(relay.port, next.UPSTREAM_DNS_MODE, next.TLS_FRAGMENT_MODE, !!next.UPSTREAM_PROXY, credentials);
          await verifyLive(relay.port, "recommended route after apply");
          const replayed = await save({ _csrf: csrf, dpi_ticket: ticket });
          assert.ok(String(replayed.headers.location).includes("saved=invalid"), "A benchmark ticket must not be reusable");

          // Outlast the old five-second agent grace period as well as testing immediate reload.
          await delay(Math.max(0, 5200 - (Date.now() - savedAt)));
          const ping = [0x17, 0x18, 0x19];
          active.sendBinary(makeFrame(0x05, 0, ping));
          const deadline = Date.now() + 3000;
          let pong;
          while (!pong) {
            const remaining = deadline - Date.now();
            assert.ok(remaining > 0, "The original active lane must survive live reload");
            pong = parseFrames(await active.nextBinary(remaining)).find((frame) => frame.type === 0x06 && frame.id === 0);
          }
          assert.deepEqual(Array.from(pong.payload), ping);
        } finally {
          active.close();
        }
      });
      assertNoSecrets(logs, [...credentials, secretHex], "Live reload and benchmark logs");
      console.log("PASS E2E 18: Secure bilingual Anti-DPI live reload, atomic .env update, open WSS, and live benchmark verified");
    }
  } finally {
    for (const close of resources.reverse()) await close();
  }
}

async function runTests() {
  const workerMod = await loadWorkerModule();
  const SECRET_HEX = "0123456789abcdef0123456789abcdef";
  const SECRET_BYTES = new Uint8Array(Buffer.from(SECRET_HEX, "hex"));
  const ADMIN_KEY = "supersecretadminkey2026";
  const RELAY_KEY = "tunnelgosha-shared-key-9876543210";
  const IRAN_IP = "185.120.45.67";
  const IRAN_DOMAIN = "ir.shop.ir";
  const IRAN_DOMAIN_2 = "ir2.shop.ir";

  // Mock PROXY_DO namespace
  const doInstances = new Map();
  let currentEnv;
  const mockDo = {
    idFromName: (name) => name,
    get: (id) => {
      if (!doInstances.has(id)) doInstances.set(id, new workerMod.ProxySessionDO({ storage: { setAlarm: async () => {}, deleteAlarm: async () => {} } }, currentEnv));
      return doInstances.get(id);
    }
  };
  const kvStore = new Map();
  const mockKv = {
    get: async (k, type) => {
      const v = kvStore.get(k);
      return v === undefined ? null : (type === "json" ? JSON.parse(v) : v);
    },
    put: async (k, v) => { kvStore.set(k, v); },
    delete: async (k) => { kvStore.delete(k); }
  };

  currentEnv = {
    SECRET: SECRET_HEX,
    ADMIN_KEY,
    HOSTNAME: "cf.example.org", // Notice: IRAN_DOMAIN is NOT in HOSTNAME — proves relay allowlist works independently!
    RELAY_KEY,
    RELAY_DOMAIN: `${IRAN_DOMAIN}, ${IRAN_DOMAIN_2}`,
    RELAY_IP: IRAN_IP,
    PROXY_DO: mockDo,
    SETTINGS_KV: mockKv
  };
  let simulatedCfIp = IRAN_IP;

  const pgHost = await startLocalProxyGoshaHost(workerMod, () => currentEnv, () => simulatedCfIp);

  // Start REAL TunnelGosha server
  const tgCfg = loadConfig({
    PUBLIC_DOMAIN: `${IRAN_DOMAIN},${IRAN_DOMAIN_2}`,
    UPSTREAM_URL: `http://127.0.0.1:${pgHost.port}`,
    ALLOW_INSECURE_UPSTREAM: "true",
    RELAY_KEY,
    LISTEN_HOST: "127.0.0.1",
    LISTEN_PORT: "0",
    QUIET: "true"
  });
  const tg = createTunnelServer(tgCfg);
  await new Promise((r) => tg.server.listen(0, "127.0.0.1", r));
  const tgPort = tg.server.address().port;

  // Start a SECOND TunnelGosha with WRONG RELAY_KEY for negative auth testing
  const badTgCfg = loadConfig({
    PUBLIC_DOMAIN: IRAN_DOMAIN,
    UPSTREAM_URL: `http://127.0.0.1:${pgHost.port}`,
    ALLOW_INSECURE_UPSTREAM: "true",
    RELAY_KEY: "wrong-relay-key-0000000000000000",
    LISTEN_HOST: "127.0.0.1",
    LISTEN_PORT: "0",
    QUIET: "true"
  });
  const badTg = createTunnelServer(badTgCfg);
  await new Promise((r) => badTg.server.listen(0, "127.0.0.1", r));
  const badTgPort = badTg.server.address().port;

  try {
    // ---- E2E 1: Decoy & Zero-Fingerprint Ping ----
    {
      const rRoot = await httpReq(tgPort, "GET", "/", { Host: IRAN_DOMAIN });
      assert.equal(rRoot.status, 200);
      assert.ok(rRoot.body.toString().includes("LUXVEIL"), "GET / must return LUXVEIL decoy");

      const rPingUnauth = await httpReq(tgPort, "GET", "/_tg_relay_ping", { Host: IRAN_DOMAIN });
      assert.equal(rPingUnauth.status, 200);
      assert.ok(rPingUnauth.body.toString().includes("LUXVEIL"), "Unauthenticated /_tg_relay_ping must return decoy (zero fingerprint)");

      const rPingWrong = await httpReq(tgPort, "GET", "/_tg_relay_ping", { Host: IRAN_DOMAIN, "X-TunnelGosha-Auth": "wrong-key-1234567890" });
      assert.equal(rPingWrong.status, 200);
      assert.ok(rPingWrong.body.toString().includes("LUXVEIL"), "Wrong-key /_tg_relay_ping must return decoy");
      console.log("PASS E2E 1: Public decoy & zero-fingerprint /_tg_relay_ping verified");
    }

    // ---- E2E 2: Authenticated Health Probe ----
    {
      const rPing = await httpReq(tgPort, "GET", "/_tg_relay_ping", { Host: IRAN_DOMAIN, "X-TunnelGosha-Auth": RELAY_KEY });
      assert.equal(rPing.status, 200);
      const j = JSON.parse(rPing.body.toString());
      assert.equal(j.ok, true);
      assert.equal(j.service, "tunnelgosha");
      assert.equal(j.domain, IRAN_DOMAIN);
      console.log("PASS E2E 2: Authenticated /_tg_relay_ping health JSON verified");
    }

    // ---- E2E 3: Admin Route Isolation ----
    {
      const rPanel = await httpReq(tgPort, "GET", "/" + ADMIN_KEY, { Host: IRAN_DOMAIN });
      assert.equal(rPanel.status, 200);
      assert.ok(rPanel.body.toString().includes("LUXVEIL"), "Admin panel must NEVER be reachable via TunnelGosha");
      assert.ok(!rPanel.body.toString().includes("Proxy panel"));

      const rStatus = await httpReq(tgPort, "GET", "/" + ADMIN_KEY + "/status", { Host: IRAN_DOMAIN });
      assert.equal(rStatus.status, 200);
      assert.ok(rStatus.body.toString().includes("LUXVEIL"), "Admin /status must NEVER be reachable via TunnelGosha");

      const rSettingsPost = await httpReq(tgPort, "POST", "/" + ADMIN_KEY + "/settings", {
        Host: IRAN_DOMAIN,
        "Content-Type": "application/x-www-form-urlencoded"
      }, "carrier=websocket");
      assert.equal(rSettingsPost.status, 200);
      assert.ok(rSettingsPost.body.toString().includes("LUXVEIL"), "Admin POST /settings must be blocked via TunnelGosha");
      assert.equal(kvStore.size, 0, "KV must remain untouched");
      console.log("PASS E2E 3: Strict admin route isolation across TunnelGosha verified");
    }

    // ---- E2E 4: Full Live Telegram WEB Proxy (websocket-lanes + Obfuscated2) ----
    {
      const bridgeCap = b64u(hmacSha256(SECRET_BYTES, Buffer.from("tdesktop-web-proxy-bridge-v1\n" + IRAN_DOMAIN)));
      const rBridge = await httpReq(tgPort, "GET", "/?bridge=" + bridgeCap, { Host: IRAN_DOMAIN });
      assert.equal(rBridge.status, 200);
      const html = rBridge.body.toString();
      assert.ok(html.includes(`"https://${IRAN_DOMAIN}/"`), "Bridge relayBase must point to Iran domain");
      assert.ok(String(rBridge.headers["content-security-policy"]).includes(`wss://${IRAN_DOMAIN}`), "CSP must allow Iran domain wss://");
      const bootMatch = /bootstrap="([^"]+)"/.exec(html);
      assert.ok(bootMatch, "Bootstrap token must be embedded");
      const bootstrap = bootMatch[1];

      const hello = Buffer.from([0x10, 0, 0, 0, 0, 0, 0, 1, 1]);
      const rSess = await httpReq(tgPort, "POST", "/api/v1/session", {
        Host: IRAN_DOMAIN,
        Authorization: "Bearer " + bootstrap,
        "Content-Type": "application/octet-stream"
      }, hello);
      assert.equal(rSess.status, 200);
      assert.equal(rSess.headers["x-carrier-mode"], "websocket-lanes");
      const sessionToken = String(rSess.headers["x-session-token"] || "");
      assert.ok(sessionToken.length > 20);

      // Real RFC 6455 WebSocket upgrade through TunnelGosha -> ProxyGosha -> Mock DC!
      const ws = await openRealWsClient(tgPort, "/api/v1/ws", `tproxy-lane-v1.${sessionToken}.1`, IRAN_DOMAIN);
      const msgText = "Salam! Live Obfuscated2 via TunnelGosha -> ProxyGosha -> DC2!";
      const plain = new TextEncoder().encode(msgText);
      const obf = await buildClientObf2(SECRET_BYTES, 2, plain);

      ws.sendBinary(concat(makeFrame(0x01, 1), makeFrame(0x02, 1, obf.wire)));

      let echoed = new Uint8Array(0);
      while (echoed.length < plain.length) {
        const rawBatch = await ws.nextBinary(4000);
        for (const f of parseFrames(rawBatch)) {
          if (f.type === 0x02 && f.id === 1) echoed = concat(echoed, f.payload);
        }
      }
      const decrypted = new TextDecoder().decode(await obf.decryptReply(echoed));
      assert.equal(decrypted, msgText, "Decrypted echo from Mock DC through TunnelGosha must match byte-for-byte!");
      ws.close();
      assert.ok(workerMod.STATS.relayBridgeOk >= 1);
      assert.ok(workerMod.STATS.relaySessionOk >= 1);
      assert.ok(workerMod.STATS.relayWsOpened >= 1);
      console.log("PASS E2E 4: Full live websocket-lanes + Obfuscated2 tunnel verified byte-for-byte");
    }

    // ---- E2E 5: Per-Operator Profile (mobile-mux single WebSocket + PING/PONG) ----
    {
      const profSecret = sha256(concat(Buffer.from("proxygosha-profile-secret-v1\n"), SECRET_BYTES, Buffer.from("\nmobile-mux"))).subarray(0, 16);
      const bridgeCap = b64u(hmacSha256(profSecret, Buffer.from("tdesktop-web-proxy-bridge-v1\n" + IRAN_DOMAIN)));
      const rBridge = await httpReq(tgPort, "GET", "/?bridge=" + bridgeCap, { Host: IRAN_DOMAIN });
      assert.equal(rBridge.status, 200);
      const html = rBridge.body.toString();
      assert.ok(html.includes('carrierMode="websocket"'), "mobile-mux profile must force single websocket");
      assert.ok(html.includes("wsBatchLimit=32768"), "mobile-mux profile must apply 32 KiB low-upload chunks");
      const bootstrap = /bootstrap="([^"]+)"/.exec(html)[1];

      const hello = Buffer.from([0x10, 0, 0, 0, 0, 0, 0, 1, 1]);
      const rSess = await httpReq(tgPort, "POST", "/api/v1/session", {
        Host: IRAN_DOMAIN,
        Authorization: "Bearer " + bootstrap,
        "Content-Type": "application/octet-stream"
      }, hello);
      assert.equal(rSess.status, 200);
      assert.equal(rSess.headers["x-carrier-mode"], "websocket");
      const sessionToken = String(rSess.headers["x-session-token"]);

      const ws = await openRealWsClient(tgPort, "/api/v1/ws", `tproxy-v1.${sessionToken}`, IRAN_DOMAIN);
      // Verify PING (0x05) -> PONG (0x06) through TunnelGosha
      const pingPayload = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
      ws.sendBinary(makeFrame(0x05, 0, pingPayload));
      const pongRaw = await ws.nextBinary(3000);
      const pongFrames = parseFrames(pongRaw);
      assert.equal(pongFrames[0].type, 0x06);
      assert.deepEqual(Array.from(pongFrames[0].payload), [0xde, 0xad, 0xbe, 0xef]);

      // Verify Obf2 stream using mobile-mux profile secret
      const msg = "Mobile-Mux via Iran VPS works!";
      const plain = new TextEncoder().encode(msg);
      const obf = await buildClientObf2(profSecret, 4, plain);
      ws.sendBinary(concat(makeFrame(0x01, 7), makeFrame(0x02, 7, obf.wire)));
      let echoed = new Uint8Array(0);
      while (echoed.length < plain.length) {
        const batch = await ws.nextBinary(4000);
        for (const f of parseFrames(batch)) {
          if (f.type === 0x02 && f.id === 7) echoed = concat(echoed, f.payload);
        }
      }
      assert.equal(new TextDecoder().decode(await obf.decryptReply(echoed)), msg);
      ws.close();
      console.log("PASS E2E 5: Per-Operator mobile-mux profile (single WS + PING/PONG + Obf2) verified");
    }

    // ---- E2E 6: Full CARRIER=https (PROXY_DO) Long-Polling through TunnelGosha ----
    {
      const profSecret = sha256(concat(Buffer.from("proxygosha-profile-secret-v1\n"), SECRET_BYTES, Buffer.from("\nhttps-do"))).subarray(0, 16);
      const bridgeCap = b64u(hmacSha256(profSecret, Buffer.from("tdesktop-web-proxy-bridge-v1\n" + IRAN_DOMAIN)));
      const rBridge = await httpReq(tgPort, "GET", "/?bridge=" + bridgeCap, { Host: IRAN_DOMAIN });
      assert.equal(rBridge.status, 200);
      const bootstrap = /bootstrap="([^"]+)"/.exec(rBridge.body.toString())[1];

      const hello = Buffer.from([0x10, 0, 0, 0, 0, 0, 0, 1, 1]);
      const rSess = await httpReq(tgPort, "POST", "/api/v1/session", {
        Host: IRAN_DOMAIN,
        Authorization: "Bearer " + bootstrap,
        "Content-Type": "application/octet-stream"
      }, hello);
      assert.equal(rSess.status, 200);
      assert.equal(rSess.headers["x-carrier-mode"], "https");
      const sessionToken = String(rSess.headers["x-session-token"]);

      const msg = "HTTPS long-poll through TunnelGosha + PROXY_DO!";
      const plain = new TextEncoder().encode(msg);
      const obf = await buildClientObf2(profSecret, 1, plain);

      const rUp = await httpReq(tgPort, "POST", "/api/v1/up", {
        Host: IRAN_DOMAIN,
        Authorization: "Bearer " + sessionToken,
        "Content-Type": "application/octet-stream",
        "X-Up-Seq": "1"
      }, Buffer.from(concat(makeFrame(0x01, 1), makeFrame(0x02, 1, obf.wire))));
      assert.equal(rUp.status, 204);
      assert.equal(rUp.headers["x-up-ack"], "1");

      let cursor = "0";
      let echoed = new Uint8Array(0);
      for (let tries = 0; tries < 5 && echoed.length < plain.length; tries++) {
        const rDown = await httpReq(tgPort, "POST", "/api/v1/down", {
          Host: IRAN_DOMAIN,
          Authorization: "Bearer " + sessionToken,
          "X-Down-Cursor": cursor
        });
        assert.equal(rDown.status, 200);
        cursor = String(rDown.headers["x-down-cursor"]);
        for (const f of parseFrames(rDown.body)) {
          if (f.type === 0x02 && f.id === 1) echoed = concat(echoed, f.payload);
        }
      }
      assert.equal(new TextDecoder().decode(await obf.decryptReply(echoed)), msg);

      const rDel = await httpReq(tgPort, "DELETE", "/api/v1/session", {
        Host: IRAN_DOMAIN,
        Authorization: "Bearer " + sessionToken
      });
      assert.equal(rDel.status, 204);
      assert.ok(workerMod.STATS.relayHttpsOk >= 2);
      console.log("PASS E2E 6: CARRIER=https (PROXY_DO) long-polling through TunnelGosha verified");
    }

    // ---- E2E 7: Wrong RELAY_KEY Rejected Cleanly (Returns Decoy, Never 401/403) ----
    {
      const prevRejects = workerMod.STATS.relayAuthRejects;
      const bridgeCap = b64u(hmacSha256(SECRET_BYTES, Buffer.from("tdesktop-web-proxy-bridge-v1\n" + IRAN_DOMAIN)));
      const rBad = await httpReq(badTgPort, "GET", "/?bridge=" + bridgeCap, { Host: IRAN_DOMAIN });
      assert.equal(rBad.status, 200);
      assert.ok(rBad.body.toString().includes("LUXVEIL"), "Wrong RELAY_KEY must receive decoy, never bridge");
      assert.equal(workerMod.STATS.relayAuthRejects, prevRejects + 1);
      console.log("PASS E2E 7: Mismatched RELAY_KEY rejected cleanly with decoy & counter incremented");
    }

    // ---- E2E 8: RELAY_IP (CF-Connecting-IP) Pinning Enforcement ----
    {
      const prevRejects = workerMod.STATS.relayAuthRejects;
      const bridgeCap = b64u(hmacSha256(SECRET_BYTES, Buffer.from("tdesktop-web-proxy-bridge-v1\n" + IRAN_DOMAIN)));
      simulatedCfIp = "203.0.113.99"; // Unauthorized IP even with valid RELAY_KEY!
      const rBlocked = await httpReq(tgPort, "GET", "/?bridge=" + bridgeCap, { Host: IRAN_DOMAIN });
      assert.equal(rBlocked.status, 200);
      assert.ok(rBlocked.body.toString().includes("LUXVEIL"), "Wrong source IP must be blocked even with valid RELAY_KEY");
      assert.equal(workerMod.STATS.relayAuthRejects, prevRejects + 1);

      simulatedCfIp = IRAN_IP; // Restore allowed Iran VPS IP
      const rAllowed = await httpReq(tgPort, "GET", "/?bridge=" + bridgeCap, { Host: IRAN_DOMAIN });
      assert.equal(rAllowed.status, 200);
      assert.ok(rAllowed.body.toString().includes(`"https://${IRAN_DOMAIN}/"`), "Allowed RELAY_IP must succeed");
      console.log("PASS E2E 8: RELAY_IP (CF-Connecting-IP) pinning allow/block verified");
    }

    // ---- E2E 9: Multi-Domain PUBLIC_DOMAIN & Host Spoofing Guard ----
    {
      const cap2 = b64u(hmacSha256(SECRET_BYTES, Buffer.from("tdesktop-web-proxy-bridge-v1\n" + IRAN_DOMAIN_2)));
      const r2 = await httpReq(tgPort, "GET", "/?bridge=" + cap2, { Host: IRAN_DOMAIN_2 });
      assert.equal(r2.status, 200);
      assert.ok(r2.body.toString().includes(`"https://${IRAN_DOMAIN_2}/"`), "Second configured Iran domain must match");

      const evilCap = b64u(hmacSha256(SECRET_BYTES, Buffer.from("tdesktop-web-proxy-bridge-v1\nevil.attacker.com")));
      const rEvil = await httpReq(tgPort, "GET", "/?bridge=" + evilCap, { Host: "evil.attacker.com" });
      assert.equal(rEvil.status, 200);
      assert.ok(rEvil.body.toString().includes("LUXVEIL"), "Unlisted Host must never be accepted");
      console.log("PASS E2E 9: Multi-domain allowlist & untrusted Host spoofing guard verified");
    }

    // ---- E2E 10: loadConfig Strict Validation ----
    {
      assert.throws(() => loadConfig({ PUBLIC_DOMAIN: "185.120.45.67", UPSTREAM_URL: "https://cf.example.com", RELAY_KEY }), /raw IP/i);
      assert.throws(() => loadConfig({ PUBLIC_DOMAIN: "ir.shop.ir", UPSTREAM_URL: "http://cf.example.com", RELAY_KEY }), /https:\/\//i);
      assert.throws(() => loadConfig({ PUBLIC_DOMAIN: "ir.shop.ir", UPSTREAM_URL: "https://cf.example.com", RELAY_KEY: "short" }), /16-128/);
      console.log("PASS E2E 10: TunnelGosha config validation guardrails verified");
    }

    // ---- E2E 11: Zero-Config Mode (ONLY ADMIN_KEY on ProxyGosha) + --print-link CLI ----
    {
      const prevEnv = currentEnv;
      currentEnv = { ADMIN_KEY }; // ZERO RELAY_KEY, ZERO RELAY_DOMAIN, ZERO KV!
      const rtZero = await workerMod.buildRuntime(workerMod.resolveConfig(currentEnv));
      assert.equal(rtZero.relayKeyDerived, true);
      assert.equal(rtZero.relayEnabled, true);

      const zeroDomain = "ir.zero.ir";
      const zeroTgCfg = loadConfig({
        PUBLIC_DOMAIN: zeroDomain,
        UPSTREAM_URL: `http://127.0.0.1:${pgHost.port}`,
        ALLOW_INSECURE_UPSTREAM: "true",
        RELAY_KEY: rtZero.relayKey,
        LISTEN_HOST: "127.0.0.1",
        LISTEN_PORT: "0",
        QUIET: "true"
      });
      const zeroTg = createTunnelServer(zeroTgCfg);
      await new Promise((r) => zeroTg.server.listen(0, "127.0.0.1", r));
      try {
        const zPort = zeroTg.server.address().port;
        const cap = b64u(hmacSha256(rtZero.base, Buffer.from("tdesktop-web-proxy-bridge-v1\n" + zeroDomain)));
        const rBridge = await httpReq(zPort, "GET", "/?bridge=" + cap, { Host: zeroDomain });
        assert.equal(rBridge.status, 200);
        const html = rBridge.body.toString();
        assert.ok(html.includes(`"https://${zeroDomain}/"`), "Zero-config auto-derived RELAY_KEY must authenticate live!");
        const bootstrap = /bootstrap="([^"]+)"/.exec(html)[1];
        const rSess = await httpReq(zPort, "POST", "/api/v1/session", {
          Host: zeroDomain,
          Authorization: "Bearer " + bootstrap,
          "Content-Type": "application/octet-stream"
        }, Buffer.from([0x10, 0, 0, 0, 0, 0, 0, 1, 1]));
        assert.equal(rSess.status, 200);
        const ws = await openRealWsClient(zPort, "/api/v1/ws", `tproxy-lane-v1.${rSess.headers["x-session-token"]}.1`, zeroDomain);
        const msg = "Zero-config Tunnel Mode works out of the box!";
        const plain = new TextEncoder().encode(msg);
        const obf = await buildClientObf2(rtZero.base, 2, plain);
        ws.sendBinary(concat(makeFrame(0x01, 1), makeFrame(0x02, 1, obf.wire)));
        let echoed = new Uint8Array(0);
        while (echoed.length < plain.length) {
          for (const f of parseFrames(await ws.nextBinary(4000))) {
            if (f.type === 0x02 && f.id === 1) echoed = concat(echoed, f.payload);
          }
        }
        assert.equal(new TextDecoder().decode(await obf.decryptReply(echoed)), msg);
        ws.close();

        // Verify --print-link CLI helper
        const cliOut = execFileSync(process.execPath, [path.join(__dirname, "server.mjs"), "--print-link"], {
          env: {
            ...process.env,
            PUBLIC_DOMAIN: zeroDomain,
            UPSTREAM_URL: "https://cf.example.com",
            RELAY_KEY: rtZero.relayKey,
            PROXY_SECRET: "dd" + Buffer.from(rtZero.base).toString("hex")
          },
          encoding: "utf8"
        }).trim();
        assert.equal(cliOut, `tg://webproxy?server=${zeroDomain}&secret=dd${Buffer.from(rtZero.base).toString("hex")}`);
        console.log("PASS E2E 11: Zero-Config auto-derived RELAY_KEY live WS tunnel & --print-link CLI verified");
      } finally {
        await zeroTg.shutdown();
        currentEnv = prevEnv;
      }
    }

    // ---- E2E 12: Network Profiles (video/balanced/mobile), UPSTREAM_FAMILY, TCP_BUFFER_KB & --decode-pair CLI ----
    {
      const videoCfg = loadConfig({
        PUBLIC_DOMAIN: IRAN_DOMAIN,
        UPSTREAM_URL: "https://cf.example.org",
        RELAY_KEY,
        TUNNEL_PROFILE: "video",
        UPSTREAM_FAMILY: "4"
      });
      assert.equal(videoCfg.profile, "video");
      assert.equal(videoCfg.tcpBufferKb, 512);
      assert.equal(videoCfg.wsIdleTimeoutMs, 300000);
      assert.equal(videoCfg.upstreamFamily, "4");

      const mobCfg = loadConfig({
        PUBLIC_DOMAIN: IRAN_DOMAIN,
        UPSTREAM_URL: "https://cf.example.org",
        RELAY_KEY,
        TUNNEL_PROFILE: "mobile",
        UPSTREAM_FAMILY: "auto",
        TCP_BUFFER_KB: "128"
      });
      assert.equal(mobCfg.profile, "mobile");
      assert.equal(mobCfg.tcpBufferKb, 128);
      assert.equal(mobCfg.upstreamFamily, "auto");
      assert.throws(() => loadConfig({ PUBLIC_DOMAIN: IRAN_DOMAIN, UPSTREAM_URL: "https://cf.example.org", RELAY_KEY, TUNNEL_PROFILE: "bogus" }), /TUNNEL_PROFILE/);
      assert.throws(() => loadConfig({ PUBLIC_DOMAIN: IRAN_DOMAIN, UPSTREAM_URL: "https://cf.example.org", RELAY_KEY, UPSTREAM_FAMILY: "9" }), /UPSTREAM_FAMILY/);

      const sampleToken = Buffer.from(JSON.stringify({
        u: "https://pg.example.ir",
        k: RELAY_KEY,
        s: "dd" + SECRET_HEX,
        d: IRAN_DOMAIN
      })).toString("base64url");
      const decodedOut = execFileSync(process.execPath, [path.join(__dirname, "server.mjs"), `--decode-pair=${sampleToken}`, "--json"], { encoding: "utf8" }).trim();
      const decoded = JSON.parse(decodedOut);
      assert.equal(decoded.UPSTREAM_URL, "https://pg.example.ir");
      assert.equal(decoded.RELAY_KEY, RELAY_KEY);
      assert.equal(decoded.PROXY_SECRET, "dd" + SECRET_HEX);
      assert.equal(decoded.PUBLIC_DOMAIN, IRAN_DOMAIN);
      console.log("PASS E2E 12: Network profiles (video/balanced/mobile), UPSTREAM_FAMILY & --decode-pair CLI verified");
    }

    // ---- E2E 13: Secret-Path Glassmorphism Web Panel (/<PANEL_KEY>), CSRF, Live Hot-Reload + .env Persistence & Doctor ----
    {
      const tmpEnvPath = path.join(__dirname, `.tmp_e2e_panel_${process.pid}.env`);
      const panelKey = "MyPrivateTunnelPanelKey2026";
      fs.writeFileSync(tmpEnvPath, [
        `PUBLIC_DOMAIN=${IRAN_DOMAIN}`,
        `UPSTREAM_URL=http://127.0.0.1:${pgHost.port}`,
        `RELAY_KEY=${RELAY_KEY}`,
        `PROXY_SECRET=dd${SECRET_HEX}`,
        `PANEL_KEY=${panelKey}`,
        `TUNNEL_PROFILE=balanced`,
        `UPSTREAM_FAMILY=4`
      ].join("\n") + "\n");

      const panelCfg = loadConfig({
        PUBLIC_DOMAIN: IRAN_DOMAIN,
        UPSTREAM_URL: `http://127.0.0.1:${pgHost.port}`,
        ALLOW_INSECURE_UPSTREAM: "true",
        RELAY_KEY,
        PROXY_SECRET: "dd" + SECRET_HEX,
        PANEL_KEY: panelKey,
        ENV_FILE: tmpEnvPath,
        LISTEN_HOST: "127.0.0.1",
        LISTEN_PORT: "0",
        QUIET: "true"
      });
      const panelTg = createTunnelServer(panelCfg);
      await new Promise((r) => panelTg.server.listen(0, "127.0.0.1", r));
      try {
        const pPort = panelTg.server.address().port;

        // Wrong path falls through to decoy (zero fingerprint)
        const wrongPanel = await httpReq(pPort, "GET", "/wrongpanelkey123456", { Host: IRAN_DOMAIN });
        assert.equal(wrongPanel.status, 200);
        assert.ok(wrongPanel.body.toString().includes("LUXVEIL"), "Wrong panel path must serve decoy");

        // Secret path renders bilingual zero-JS Glassmorphism panel
        const rPanel = await httpReq(pPort, "GET", `/${panelKey}?lang=fa`, { Host: IRAN_DOMAIN });
        assert.equal(rPanel.status, 200);
        assert.ok(String(rPanel.headers["content-security-policy"]).includes("default-src 'none'"));
        const html = rPanel.body.toString();
        assert.ok(html.includes("TunnelGosha Control Panel") && html.includes("پنل مدیریت TunnelGosha"));
        assert.ok(html.includes(`tg://webproxy?server=${IRAN_DOMAIN}&amp;secret=dd${SECRET_HEX}`));
        assert.ok(!html.includes(RELAY_KEY), "Web Panel HTML must never leak RELAY_KEY");
        const csrf = html.match(/name="_csrf" value="([^"]+)"/)?.[1];
        assert.ok(csrf && csrf.length > 20, "CSRF token must be present");

        // Reject invalid CSRF
        const badPost = await httpReq(pPort, "POST", `/${panelKey}/save`, {
          Host: IRAN_DOMAIN,
          "Content-Type": "application/x-www-form-urlencoded"
        }, new URLSearchParams({ _csrf: "bad.token.sig", tunnel_profile: "video", upstream_family: "4" }).toString());
        assert.equal(badPost.status, 303);
        assert.ok(String(badPost.headers.location).includes("saved=csrf"));
        assert.equal(panelCfg.profile, "balanced");

        // Valid live save switches profile to video + persists to .env atomically!
        const okPost = await httpReq(pPort, "POST", `/${panelKey}/save`, {
          Host: IRAN_DOMAIN,
          "Content-Type": "application/x-www-form-urlencoded"
        }, new URLSearchParams({ _csrf: csrf, lang: "fa", tunnel_profile: "video", upstream_family: "auto", tcp_buffer_kb: "512" }).toString());
        assert.equal(okPost.status, 303);
        assert.ok(String(okPost.headers.location).includes("saved=ok") && String(okPost.headers.location).includes("lang=fa"));
        assert.equal(panelCfg.profile, "video");
        assert.equal(panelCfg.upstreamFamily, "auto");
        assert.equal(panelCfg.tcpBufferKb, 512);
        const savedEnv = fs.readFileSync(tmpEnvPath, "utf8");
        assert.ok(savedEnv.includes("TUNNEL_PROFILE=video") && savedEnv.includes("UPSTREAM_FAMILY=auto") && savedEnv.includes("TCP_BUFFER_KB=512"));

        // Live in-panel ?doctor=1 runs Stage 2/3/4 cleanly with zero key leak!
        const docRes = await httpReq(pPort, "GET", `/${panelKey}?doctor=1`, { Host: IRAN_DOMAIN });
        assert.equal(docRes.status, 200);
        const docHtml = docRes.body.toString();
        assert.ok(docHtml.includes("5-Stage Live Doctor Report"));
        assert.ok(docHtml.includes("Stage 4: WebSocket Upgrade (101)") && docHtml.includes("101 Switching Protocols"));
        assert.ok(!docHtml.includes(RELAY_KEY), "Doctor report must NEVER leak RELAY_KEY");
        console.log("PASS E2E 13: Secret Web Panel (/<PANEL_KEY>), CSRF, live tuning persistence & 5-Stage Doctor verified");
      } finally {
        await panelTg.shutdown();
        try { fs.unlinkSync(tmpEnvPath); } catch (_) {}
      }
    }

    await runAntiDpiCases(workerMod, () => currentEnv, () => simulatedCfIp, pgHost, IRAN_DOMAIN, RELAY_KEY, SECRET_HEX);
  } finally {
    await tg.shutdown();
    await badTg.shutdown();
    await pgHost.close();
    for (const instance of doInstances.values()) instance.session?.dispose();
  }
  assert.equal(workerMod.STATS.sessionsActive, 0, "All live Worker sessions must close at teardown");
  console.log("\nALL DONE: 18/18 TunnelGosha <-> ProxyGosha live end-to-end tests passed.");
}

async function runWithTestCa() {
  // Node reads the extra trust store at process startup, including on Node 18.
  if (process.env.NODE_EXTRA_CA_CERTS === TEST_CA) return runTests();
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
    env: { ...process.env, NODE_EXTRA_CA_CERTS: TEST_CA },
    stdio: "inherit"
  });
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
}

try {
  await runWithTestCa();
} catch (err) {
  console.error("E2E TEST FAILED:", err);
  process.exitCode = 1;
}
