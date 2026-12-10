#!/usr/bin/env node
/**
 * TunnelGosha <-> ProxyGosha Live End-to-End Integration Test Suite
 *
 * Spins up:
 *   1) A local HTTP/1.1, TLS HTTP/2 and RFC 6455 WebSocket host executing ProxyGosha (worker.js)
 *      in a Node shim, with an AES-256-CTR Obfuscated2 mock DC and mock Worker bindings
 *   2) A real TunnelGosha server (src/server.mjs) proxying HTTP, HTTPS long-poll & WebSockets
 *   3) A real TCP/WebSocket Telegram WEB Proxy client verifying every protocol stage live.
 */

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { createTunnelServer, decodePairingToken, loadConfig as loadProductionConfig, parseDotEnv, runDoctor } from "../src/server.mjs";
import { createHopForwarder } from "../examples/hop-forwarder.mjs";
import { managedRealityProxy } from "../src/reality-runtime.mjs";
import { startMockAetherSocks } from "./fixtures/aether-e2e-socks.mjs";
import { assertSplitClientHello, listenLocal, startMockDns, startMockProxy, startWireTap } from "./helpers/loopback.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = path.resolve(__dirname, "..", "server.mjs");
const TLS_FIXTURES = path.join(__dirname, "fixtures");
const TEST_CA = path.join(TLS_FIXTURES, "loopback-ca.pem");
const SIBLING_WORKER = path.resolve(__dirname, "..", "..", "ProxyGosha", "worker.js");
const WORKER_PATH = [
  process.env.PROXYGOSHA_WORKER,
  path.resolve(__dirname, "..", "..", "worker.js"),
  SIBLING_WORKER,
  path.resolve(__dirname, "..", "..", "proxygosha", "worker.js")
].find((p) => p && fs.existsSync(p)) || SIBLING_WORKER;
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function loadConfig(env) {
  return loadProductionConfig(env, { allowHttpInTests: env.ALLOW_INSECURE_UPSTREAM === "true" });
}
const RELAY_PREFIX = "/_tg_relay/v1";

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
function createMockDcSocket(observeWrite) {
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
        observeWrite?.(Buffer.from(plain));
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

async function loadWorkerModule(observeDcWrite) {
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
  return fn(() => createMockDcSocket(observeDcWrite), MockWebSocketPair, crypto.webcrypto);
}

// ---- Start Local HTTP + Real RFC 6455 WebSocket Server hosting ProxyGosha ----
async function startLocalProxyGoshaHost(workerMod, getEnv, getCfConnectingIp, { tls, h2 = false, observe, interrupt } = {}) {
  const workerSockets = new Set();
  const pendingUpgrades = new Set();
  const connections = new WeakMap();
  let nextConnection = 0;
  function capture(req, upgrade) {
    if (!observe && !interrupt) return;
    const connection = req.stream?.session ?? req.socket;
    if (!connections.has(connection)) connections.set(connection, ++nextConnection);
    const trace = {
      method: req.method,
      path: req.url,
      headers: req.headers,
      host: req.headers.host ?? req.headers[":authority"],
      servername: req.socket.servername,
      httpVersion: req.httpVersion,
      alpn: req.socket.alpnProtocol,
      connection: connections.get(connection),
      streamId: req.stream?.id,
      proxyAuthorization: req.headers["proxy-authorization"],
      upgrade
    };
    observe?.(trace);
    return trace;
  }

  const handler = async (req, res) => {
    try {
      const trace = capture(req, false);
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      if (trace) trace.body = body;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined && !k.startsWith(":")) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      }
      if (!headers.has("host") && req.headers[":authority"]) headers.set("host", req.headers[":authority"]);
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
      const buf = Buffer.from(await webRes.arrayBuffer());
      if (trace) {
        trace.reply = { status: webRes.status, headers: resHeaders, body: buf };
        if (await interrupt?.(trace)) {
          trace.interrupted = true;
          // The Worker has completed the request, but no response bytes reach the client.
          req.socket.destroy();
          return;
        }
      }
      if (!res.destroyed) res.writeHead(webRes.status, resHeaders).end(buf);
    } catch (err) {
      if (!res.destroyed) res.writeHead(500).end(String(err));
    }
  };
  const server = h2 ? http2.createSecureServer({ ...tls, allowHTTP1: true }, handler)
    : tls ? https.createServer(tls, handler) : http.createServer(handler);
  if (h2) server.on("session", (session) => session.on("error", () => {}));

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

// ---- Real RFC 6455 WebSocket Test Client over TCP or TLS ----
function openRealWsClient(port, wsPath, protocol, hostHeader, tlsOptions) {
  return new Promise((resolve, reject) => {
    const options = { host: "127.0.0.1", port, ...tlsOptions };
    const sock = tlsOptions ? tls.connect(options) : net.connect(options);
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
      while (waiters.length) waiters.shift()();
    });
    sock.once(tlsOptions ? "secureConnect" : "connect", () => {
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
        const selectedProtocol = /^Sec-WebSocket-Protocol:\s*([^\r\n]+)$/im.exec(hdr)?.[1].trim();
        if (selectedProtocol !== protocol) {
          sock.destroy();
          reject(new Error("Sec-WebSocket-Protocol mismatch"));
          return;
        }
        opened = true;
        clearTimeout(handshakeTimer);
        if (rest.length) parser.push(rest);
        resolve({
          sendBinary: (u8) => sock.write(encodeWsFrame(0x2, u8, true)),
          nextBinary: async (timeoutMs = 3000) => {
            if (receivedFrames.length) return receivedFrames.shift();
            if (sock.destroyed) throw new Error("WebSocket closed before next binary frame");
            await new Promise((res, rej) => {
              const wake = () => { clearTimeout(t); res(); };
              const t = setTimeout(() => {
                const index = waiters.indexOf(wake);
                if (index !== -1) waiters.splice(index, 1);
                rej(new Error("ws frame timeout"));
              }, timeoutMs);
              waiters.push(wake);
            });
            if (!receivedFrames.length) throw new Error("WebSocket closed before next binary frame");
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

function httpReq(port, method, reqPath, headers = {}, body = null, tlsOptions) {
  return new Promise((resolve, reject) => {
    const transport = tlsOptions ? https : http;
    const req = transport.request({ host: "127.0.0.1", port, method, path: reqPath, headers, agent: false, ...tlsOptions }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.on("upgrade", (_res, socket) => {
      socket.destroy();
      reject(new Error("Unexpected HTTP protocol upgrade"));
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
      const tunnel = createTunnelServer(loadConfig({ ...baseEnv, ...overrides }), { updateOptions: false });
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
        TLS_FRAGMENT_DELAY_MS: "3-6",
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

        const panel = await get(`${panelPath}?section=fragment&lang=fa`);
        assert.equal(panel.status, 200);
        assert.equal(panel.headers["cache-control"], "no-store");
        const csp = panel.headers["content-security-policy"] || "";
        for (const directive of ["default-src 'none'", "script-src-attr 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"]) {
          assert.ok(csp.includes(directive), `Missing panel CSP: ${directive}`);
        }
        const html = panel.body.toString();
        const nonce = /(?:^|;\s*)script-src 'nonce-([A-Za-z0-9_-]{24})'(?:;|$)/.exec(csp)?.[1];
        assert.ok(nonce);
        assert.match(csp, new RegExp(`(?:^|;\\s*)style-src 'nonce-${nonce}'(?:;|$)`));
        assert.doesNotMatch(csp, /unsafe-inline|script-src-elem/);
        assert.deepEqual([...html.matchAll(/<script\b[^>]*>/gi)].map(([tag]) => tag), [`<script nonce="${nonce}">`]);
        assert.match(html, /navigator\.clipboard\.writeText/);
        assertNoSecrets(html, credentials, "Panel settings HTML");
        for (const lang of ["en", "fa"]) {
          const page = lang === "fa" ? html : (await get(`${panelPath}?section=fragment`)).body.toString();
          assert.match(page, new RegExp(`<html lang="${lang}" dir="${lang === "fa" ? "rtl" : "ltr"}">`));
          const forms = [...page.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)];
          assert.equal(forms.length, 1, "Only the active settings section should render a form");
          const [, attrs, fields] = forms[0];
          assert.match(attrs, /method="POST" action="\?section=fragment&amp;save=1(?:&amp;lang=fa)?"/);
          assert.match(fields, /name="tls_fragment_mode" value="off"/);
          for (const name of ["tls_fragment_len", "tls_fragment_delay_ms"]) assert.match(fields, new RegExp(`name="${name}"[^>]* disabled>`));
          assert.doesNotMatch(fields, /name="upstream_(?:dns|doh|ips|proxy)/);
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
          assert.equal(values.TLS_FRAGMENT_DELAY_MS, "3-6", "TLS-record-only mode must preserve the inactive TCP delay");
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
          assert.match(scanReport, /class="scan-evidence">WebSocket<\/small>/, "Scanner must verify the real ProxyGosha WSS route, not just TCP or DNS");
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

async function waitForRelay(check, description) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(10);
  }
  assert.fail(description);
}

async function readRelayEcho(ws, id, length) {
  let echoed = Buffer.alloc(0);
  const deadline = Date.now() + 6000;
  while (echoed.length < length) {
    const remaining = deadline - Date.now();
    assert.ok(remaining > 0, "Expected a complete relay echo");
    for (const frame of parseFrames(await ws.nextBinary(remaining))) {
      if (frame.id !== id) continue;
      assert.notEqual(frame.type, 0x03, "The DC stream closed before completing its echo");
      if (frame.type === 0x02) echoed = Buffer.concat([echoed, frame.payload]);
    }
  }
  assert.equal(echoed.length, length, "Unexpected duplicate or extra bytes in the relay echo");
  return echoed;
}

async function expectHttpsEcho(request, token, secret, plain) {
  const auth = { Authorization: `Bearer ${token}` };
  const obf = await buildClientObf2(secret, 1, plain);
  const batch = Buffer.from(concat(makeFrame(0x01, 1), makeFrame(0x02, 1, obf.wire)));
  const up = await request("POST", "/api/v1/up", {
    ...auth, "Content-Type": "application/octet-stream", "X-Up-Seq": "1"
  }, batch);
  assert.equal(up.status, 204);
  assert.equal(up.headers["x-up-ack"], "1");

  let echoed = new Uint8Array(0);
  for (let poll = 0; poll < 5 && echoed.length < plain.length; poll++) {
    const down = await request("POST", "/api/v1/down", { ...auth, "X-Down-Cursor": String(poll) });
    assert.equal(down.status, 200);
    assert.equal(down.headers["x-down-cursor"], String(poll + 1));
    for (const frame of parseFrames(down.body)) {
      if (frame.id !== 1) continue;
      assert.notEqual(frame.type, 0x03, "The DC stream closed before completing its HTTPS echo");
      if (frame.type === 0x02) echoed = concat(echoed, frame.payload);
    }
  }
  assert.equal(echoed.length, plain.length, "The HTTPS relay must return the complete ciphertext exactly once");
  assert.ok(Buffer.from(await obf.decryptReply(echoed)).equals(plain), "Decrypted HTTPS echo must match byte-for-byte");
  assert.equal((await request("DELETE", "/api/v1/session", auth)).status, 204);
}

async function runRelayTransportCases(workerMod, env, getCfIp, domain, dcWrites, doInstances) {
  const resources = [];
  const loopback = "127.0.0.1";
  const upstreamName = "pg.test";
  const relayKey = env.RELAY_KEY;
  const secret = Buffer.from(env.SECRET, "hex");
  const profileSecret = (profile) => sha256(concat(Buffer.from("proxygosha-profile-secret-v1\n"), secret, Buffer.from(`\n${profile}`))).subarray(0, 16);
  const muxSecret = profileSecret("mobile-mux");
  const sensitive = [relayKey, env.SECRET, env.ADMIN_KEY];
  const certificates = {
    cert: fs.readFileSync(path.join(TLS_FIXTURES, "loopback-cert.pem")),
    key: fs.readFileSync(path.join(TLS_FIXTURES, "loopback-key.pem"))
  };
  const workerAuth = { "X-TunnelGosha-Auth": relayKey, "X-TunnelGosha-Host": domain };

  async function upstream({ workerEnv = env, ...options } = {}) {
    const requests = [];
    const host = await startLocalProxyGoshaHost(workerMod, () => workerEnv, getCfIp, {
      tls: certificates, ...options, observe: (request) => requests.push(request)
    });
    resources.push(host.close);
    return { ...host, requests };
  }

  function tunnelEnv(host, overrides) {
    return {
      PUBLIC_DOMAIN: domain, RELAY_KEY: relayKey, LISTEN_HOST: loopback, LISTEN_PORT: "0", QUIET: "true",
      UPSTREAM_URL: `https://${upstreamName}:${host.port}`, UPSTREAM_IP: loopback, ...overrides
    };
  }

  async function startTunnel(host, overrides, clientTls) {
    const tunnel = createTunnelServer(loadConfig(tunnelEnv(host, overrides)), { updateOptions: false });
    tunnel.server.listen(0, loopback);
    resources.push(tunnel.shutdown);
    await once(tunnel.server, "listening");
    const port = tunnel.server.address().port;
    return {
      port,
      request: (method, reqPath, headers, body) => httpReq(port, method, reqPath, { Host: domain, ...headers }, body, clientTls),
      async open(token, lane) {
        const protocol = lane ? `tproxy-lane-v1.${token}.${lane}` : `tproxy-v1.${token}`;
        const ws = await openRealWsClient(port, "/api/v1/ws", protocol, domain, clientTls);
        resources.push(ws.close);
        return ws;
      }
    };
  }

  async function testPanelRoute(tunnel, panelKey, mode, fields, secrets, verdict = /Verified TLS/) {
    const url = `/${panelKey}?section=outbound&mode=${mode}`;
    const page = await tunnel.request("GET", `${url}&lang=en`);
    assert.equal(page.status, 200);
    const html = page.body.toString();
    assert.match(html, /Managed SOCKS/);
    assert.match(html, /name="outbound_action" value="test"/);
    assertNoSecrets(html, secrets, `${mode} settings HTML`);
    const csrf = /name="_csrf" value="([^"]+)"/.exec(html)?.[1];
    assert.ok(csrf);
    const tested = await tunnel.request("POST", `${url}&save=1&lang=en`, { "Content-Type": "application/x-www-form-urlencoded" },
      new URLSearchParams({ _csrf: csrf, lang: "en", outbound_action: "test", ...fields }).toString());
    assert.equal(tested.status, 200);
    assert.equal(tested.headers["cache-control"], "no-store");
    const result = tested.body.toString();
    assert.match(result, /Outbound test result/);
    assert.match(result, verdict);
    assertNoSecrets(result, secrets, `${mode} test result HTML`);
  }

  function workerRequest(host, method, reqPath, headers, body) {
    return httpReq(host.port, method, reqPath, headers, body, { servername: upstreamName, rejectUnauthorized: true });
  }

  async function session(tunnel, { proxySecret = secret, carrier = "websocket-lanes" } = {}) {
    const cap = b64u(hmacSha256(proxySecret, Buffer.from(`tdesktop-web-proxy-bridge-v1\n${domain}`)));
    const bridge = await tunnel.request("GET", `/?bridge=${cap}`);
    assert.equal(bridge.status, 200, "Bridge bootstrap must return the live Worker page");
    const bootstrap = /bootstrap="([^"]+)"/.exec(bridge.body.toString())?.[1];
    assert.ok(bootstrap, "Expected a bridge bootstrap token");
    const res = await tunnel.request("POST", "/api/v1/session", {
      "Content-Type": "application/octet-stream", Authorization: `Bearer ${bootstrap}`
    }, Buffer.from([0x10, 0, 0, 0, 0, 0, 0, 1, 1]));
    assert.equal(res.status, 200);
    assert.equal(res.headers["x-carrier-mode"], carrier);
    const token = res.headers["x-session-token"];
    assert.ok(token?.length > 20);
    return { token, secrets: [cap, bootstrap, token] };
  }

  async function checkHealth(tunnel, policy, transports, secrets = []) {
    const reply = await tunnel.request("GET", "/_tg_relay_ping", { "X-TunnelGosha-Auth": relayKey });
    assert.equal(reply.status, 200);
    assert.equal(reply.headers["cache-control"], "no-store");
    const body = reply.body.toString();
    assertNoSecrets(body, [...sensitive, ...secrets], "Tunnel relay health");
    const health = JSON.parse(body);
    assert.equal(health.relayTransport, policy);
    assert.deepEqual(health.activeTransports, transports);
  }

  async function expectEcho(ws, message, id = 1, proxySecret = secret) {
    const plain = Buffer.concat([Buffer.from(message), Buffer.from([0, 255, 128])]);
    const obf = await buildClientObf2(proxySecret, 2, plain);
    const batch = Buffer.from(concat(makeFrame(0x01, id), makeFrame(0x02, id, obf.wire)));
    ws.sendBinary(batch);
    const echo = await readRelayEcho(ws, id, plain.length);
    assert.ok(Buffer.from(await obf.decryptReply(echo)).equals(plain), "Decrypted DC echo must match byte-for-byte");
    return { batch, echo, wire: Buffer.from(obf.wire) };
  }

  const requestsFor = (host, op) => host.requests.filter(({ path: route }) => route === `${RELAY_PREFIX}/${op}`);
  const channelOf = ({ headers }) => headers["x-relay-channel"];
  const rejectedUpgrade = /WebSocket closed before 101|ECONNRESET|Expected 101, got: HTTP\/1\.1 [45]\d\d/;
  async function fragmentedRoute(host) {
    const tap = await startWireTap(host.port);
    resources.push(tap.close);
    return {
      tap,
      settings: { UPSTREAM_URL: `https://${upstreamName}:${tap.port}`, TLS_FRAGMENT_MODE: "tls-record", TLS_FRAGMENT_LEN: "128" }
    };
  }

  try {
    // ---- E2E 19: Standard HTTP/2 multiplexing with real mux and lane upgrades ----
    const h2Upstream = await upstream({ h2: true });
    const discovery = await workerRequest(h2Upstream, "GET", "/_tg_relay_ping", workerAuth);
    assert.equal(discovery.status, 200);
    assert.match(discovery.headers["content-type"] || "", /^application\/json\b/, "Expected authenticated Worker discovery, not a decoy");
    const discoveryBody = discovery.body.toString();
    const capabilities = JSON.parse(discoveryBody);
    assert.equal(capabilities.relayProtocol, 1);
    assert.deepEqual([...capabilities.transports].sort(), ["h2-mux", "hop", "http-relay", "ws"]);
    assertNoSecrets(discoveryBody, sensitive, "Worker discovery");
    assert.throws(() => loadProductionConfig(tunnelEnv(h2Upstream, {
      ALLOW_INSECURE_UPSTREAM: "true", UPSTREAM_URL: `http://${loopback}:${h2Upstream.port}`
    })), /UPSTREAM_URL must use https/);
    for (const auth of [{}, { ...workerAuth, "X-TunnelGosha-Auth": "wrong-relay-key-for-test" }]) {
      const denied = await workerRequest(h2Upstream, "GET", "/_tg_relay_ping", auth);
      assert.ok(!String(denied.headers["content-type"]).includes("application/json"), "Unauthenticated health must not advertise capabilities");
      assertNoSecrets(denied.body.toString(), sensitive, "Unauthenticated Worker ping");
    }
    const { tap: h2Tap, settings: h2Route } = await fragmentedRoute(h2Upstream);
    const h2Tunnel = await startTunnel(h2Upstream, { ...h2Route, RELAY_TRANSPORT: "h2-mux" });
    const doctor = await runDoctor(loadConfig(tunnelEnv(h2Upstream, {
      RELAY_TRANSPORT: "h2-mux", PROXY_SECRET: "dd" + Buffer.from(secret).toString("hex")
    })), { skipExternalTrace: true });
    assert.equal(doctor.checks.find(({ id }) => id === "stage4")?.detailEn.includes("ACK and cursor verified"), true);
    const firstH2Request = h2Upstream.requests.length;
    const laneSession = await session(h2Tunnel);
    const muxSession = await session(h2Tunnel, { proxySecret: muxSecret, carrier: "websocket" });
    const h2Secrets = [...laneSession.secrets, ...muxSession.secrets];
    const [lane, mux] = await Promise.all([h2Tunnel.open(laneSession.token, 3), h2Tunnel.open(muxSession.token, 0)]);
    const pendingPolls = await waitForRelay(() => {
      const pending = h2Upstream.requests.slice(firstH2Request).filter(({ path: route, reply }) => route === `${RELAY_PREFIX}/down` && !reply);
      return new Set(pending.map(channelOf)).size === 2 && pending;
    }, "Two H2 channels must have overlapping down polls before uploading");
    await Promise.all([expectEcho(lane, "h2-lane-binary", 3), expectEcho(mux, "h2-mux-binary", 7, muxSecret)]);
    await checkHealth(h2Tunnel, "h2-mux", ["h2-mux"], h2Secrets);
    const multiplexed = [...pendingPolls, ...h2Upstream.requests.slice(firstH2Request).filter(({ path: route }) => route === `${RELAY_PREFIX}/up`)];
    assert.ok(multiplexed.length >= 4);
    assert.ok(multiplexed.every(({ alpn, servername, streamId }) => alpn === "h2" && servername === upstreamName && streamId > 0));
    assert.equal(new Set(multiplexed.map(({ connection }) => connection)).size, 1, "Live relay requests must share one H2 TLS connection");
    assert.equal(new Set(multiplexed.map(({ streamId }) => streamId)).size, multiplexed.length, "Each request needs a distinct HTTP/2 stream");
    assert.ok(h2Tap.connections.length > 0, "H2 relay traffic must pass through the TLS wire tap");
    for (const connection of h2Tap.connections) assertSplitClientHello(connection, upstreamName, false);
    const finishedSessions = (method) => h2Upstream.requests.slice(firstH2Request)
      .filter(({ path: route, method: verb }) => route === `${RELAY_PREFIX}/session` && verb === method);
    const opens = finishedSessions("POST");
    assert.deepEqual(opens.map(({ headers }) => headers["x-relay-lane"]).sort(), ["0", "3"]);
    assert.ok(opens.every(({ reply }) => reply?.status === 204));
    assert.ok(!h2Upstream.requests.some(({ upgrade }) => upgrade), "Translated clients must not upgrade at the Worker");
    lane.close();
    mux.close();
    await waitForRelay(() => finishedSessions("DELETE").filter(({ reply }) => reply?.status === 204).length === 2,
      "Closing both WebSockets must release their Worker relay sessions");
    console.log("PASS E2E 19: Live mux/lane echoes share one verified HTTP/2 TLS connection with split ClientHello records and no upstream upgrade");

    // ---- E2E 20: HTTP/1.1 retries of processed requests whose responses were lost ----
    let lostAck = false;
    let lostDownload = false;
    const h1Upstream = await upstream({ interrupt: ({ path: route, reply }) => {
      if (!lostAck && route === `${RELAY_PREFIX}/up` && reply.status === 204) return (lostAck = true);
      if (!lostDownload && route === `${RELAY_PREFIX}/down` && reply.status === 200 &&
          parseFrames(reply.body).some(({ type }) => type === 0x02)) return (lostDownload = true);
      return false;
    } });
    const { tap: h1Tap, settings: h1Route } = await fragmentedRoute(h1Upstream);
    const h1Tunnel = await startTunnel(h1Upstream, { ...h1Route, RELAY_TRANSPORT: "http-relay" });
    const h1Session = await session(h1Tunnel);
    const knownDos = new Set(doInstances.keys());
    const httpLane = await h1Tunnel.open(h1Session.token, 1);
    const first = Buffer.from("first ordered bytes\x00\xff", "latin1");
    const second = Buffer.from("next ordered bytes\x80\x00", "latin1");
    const plaintext = Buffer.concat([first, second]);
    const obf = await buildClientObf2(secret, 2, plaintext);
    const firstBatch = Buffer.from(concat(makeFrame(0x01, 1), makeFrame(0x02, 1, obf.wire.subarray(0, 64 + first.length))));
    const secondBatch = Buffer.from(makeFrame(0x02, 1, obf.wire.subarray(64 + first.length)));
    const dcStart = dcWrites.length;
    httpLane.sendBinary(firstBatch);
    const firstEcho = await readRelayEcho(httpLane, 1, first.length);
    httpLane.sendBinary(secondBatch);
    const secondEcho = await readRelayEcho(httpLane, 1, second.length);
    assert.ok(Buffer.from(await obf.decryptReply(concat(firstEcho, secondEcho))).equals(plaintext));
    assert.ok(Buffer.concat(dcWrites.slice(dcStart)).equals(plaintext), "The DC must receive each plaintext byte exactly once");
    const uploads = await waitForRelay(() => {
      const requests = requestsFor(h1Upstream, "up");
      return requests.length >= 3 && requests.every(({ reply }) => reply) && requests;
    }, "Both upload sequences must be acknowledged");
    assert.deepEqual(uploads.map(({ headers }) => headers["x-up-seq"]), ["1", "1", "2"]);
    assert.ok(uploads.every(({ reply }) => reply.status === 204));
    assert.deepEqual(uploads.map(({ reply }) => reply.headers["x-up-ack"]), ["1", "1", "2"]);
    assert.ok(uploads.every(({ httpVersion }) => httpVersion === "1.1"));
    assert.ok(uploads[0].interrupted && !uploads[1].interrupted);
    assert.notEqual(uploads[0].connection, uploads[1].connection, "Lost ACK must be retried on a new TLS connection");
    assert.ok(uploads[0].body.equals(firstBatch) && uploads[1].body.equals(firstBatch) && uploads[2].body.equals(secondBatch));
    const downloads = requestsFor(h1Upstream, "down");
    const lost = downloads.findIndex(({ interrupted }) => interrupted);
    assert.ok(lost >= 0, "The test must interrupt an actual down response carrying data");
    const [dropped, replay, next] = downloads.slice(lost, lost + 3);
    const cursor = dropped.headers["x-down-cursor"];
    const nextCursor = String(Number(cursor) + 1);
    assert.equal(replay?.headers["x-down-cursor"], cursor);
    assert.equal(next?.headers["x-down-cursor"], nextCursor);
    assert.equal(dropped.reply.headers["x-down-cursor"], nextCursor);
    assert.equal(replay.reply.headers["x-down-cursor"], nextCursor);
    assert.notEqual(dropped.connection, replay.connection);
    assert.ok(dropped.reply.body.equals(replay.reply.body), "Lost down response must replay byte-for-byte");
    await checkHealth(h1Tunnel, "http-relay", ["http-relay"], h1Session.secrets);
    assert.ok(!h1Upstream.requests.some(({ upgrade }) => upgrade));
    assert.ok(h1Tap.connections.length > 1, "Initial and replacement HTTP/1.1 TLS connections must pass through the wire tap");
    for (const connection of h1Tap.connections) assertSplitClientHello(connection, upstreamName, false);

    const openedIds = [...doInstances.keys()].filter((id) => !knownDos.has(id));
    assert.equal(openedIds.length, 1, "Retries must reuse the original DO");
    const retryHeaders = {
      ...workerAuth, "Content-Type": "application/octet-stream", Authorization: `Bearer ${h1Session.token}`,
      "X-Relay-Channel": channelOf(uploads[0]), "X-Relay-Lane": "1", "X-Up-Seq": "2"
    };
    for (const invalidAuth of [{ "X-TunnelGosha-Auth": "wrong-relay-key-for-test" }, { Authorization: "Bearer invalid-test-session" }]) {
      const rejected = await workerRequest(h1Upstream, "POST", `${RELAY_PREFIX}/up`, { ...retryHeaders, ...invalidAuth }, secondBatch);
      assert.equal(rejected.status, 404, "A translated upload requires both the relay key and the bearer token");
    }
    const internalRoute = await h1Tunnel.request("POST", `${RELAY_PREFIX}/session`);
    assert.match(internalRoute.body.toString(), /LUXVEIL/, "The backhaul routes must not be exposed by the public Tunnel listener");
    doInstances.get(openedIds[0]).session.dispose();
    doInstances.delete(openedIds[0]); // Keep durable storage while dropping only in-memory relay state.
    assert.equal((await workerRequest(h1Upstream, "POST", `${RELAY_PREFIX}/session`, retryHeaders)).status, 404,
      "A restarted DO must not reopen the same channel with new sequence state");
    assert.equal((await workerRequest(h1Upstream, "POST", `${RELAY_PREFIX}/up`, retryHeaders, secondBatch)).status, 404);
    assert.equal((await workerRequest(h1Upstream, "POST", `${RELAY_PREFIX}/down`, { ...retryHeaders, "X-Down-Cursor": cursor })).status, 404);
    httpLane.close();
    assert.ok(Buffer.concat(dcWrites.slice(dcStart)).equals(plaintext), "A retry cannot deliver data after DO eviction");
    console.log("PASS E2E 20: HTTP/1.1 retries use verified TLS with split ClientHello records, without duplicate DC bytes or replay after eviction");

    // ---- E2E 21: Fallbacks without HTTP/2 or a DO, and strict verified TLS ----
    let lostH2Ack = false;
    const switching = await upstream({ h2: true, interrupt: ({ path: route, alpn, reply }) => {
      if (!lostH2Ack && alpn === "h2" && route === `${RELAY_PREFIX}/up` && reply.status === 204) return (lostH2Ack = true);
      return false;
    } });
    const switchingTunnel = await startTunnel(switching, { RELAY_TRANSPORT: "auto" });
    const switchingLane = await switchingTunnel.open((await session(switchingTunnel)).token, 1);
    await checkHealth(switchingTunnel, "auto", ["h2-mux"]);
    await expectEcho(switchingLane, "auto switched transport with the same live DO");
    const retried = await waitForRelay(() => {
      const uploads = requestsFor(switching, "up");
      return uploads.length === 2 && uploads.every(({ reply }) => reply?.status === 204) && uploads;
    }, "An interrupted H2 upload must retry over HTTP/1.1");
    assert.equal(retried[1].httpVersion, "1.1");
    assert.equal(channelOf(retried[0]), channelOf(retried[1]));
    assert.ok(retried[0].body.equals(retried[1].body));
    await waitForRelay(async () => {
      const response = await switchingTunnel.request("GET", "/_tg_relay_ping", { "X-TunnelGosha-Auth": relayKey });
      return JSON.parse(response.body.toString()).activeTransports.includes("http-relay");
    }, "Relay health must reflect successful failover");
    switchingLane.close();

    const beforeFallback = h1Upstream.requests.length;
    const h1Auto = await startTunnel(h1Upstream, { RELAY_TRANSPORT: "auto" });
    const h1Fallback = await h1Auto.open((await session(h1Auto)).token, 1);
    await expectEcho(h1Fallback, "auto h1 fallback bytes");
    await checkHealth(h1Auto, "auto", ["http-relay"]);
    h1Fallback.close();
    const h1Requests = h1Upstream.requests.slice(beforeFallback);
    assert.ok(h1Requests.some(({ path: route, httpVersion, reply }) => route === `${RELAY_PREFIX}/up` && httpVersion === "1.1" && reply?.status === 204));
    assert.ok(!h1Requests.some(({ upgrade }) => upgrade));

    const stateless = await upstream({ h2: true, workerEnv: { ...env, PROXY_DO: undefined } });
    const noDoPing = await workerRequest(stateless, "GET", "/_tg_relay_ping", workerAuth);
    assert.equal(noDoPing.status, 200);
    assert.deepEqual(JSON.parse(noDoPing.body.toString()).transports, ["ws"]);
    const startStateless = stateless.requests.length;
    const wsAuto = await startTunnel(stateless, { RELAY_TRANSPORT: "auto" });
    for (let client = 1; client <= 3; client++) {
      const wsFallback = await wsAuto.open((await session(wsAuto)).token, 1);
      await expectEcho(wsFallback, `stateless auto websocket fallback ${client}`);
      await checkHealth(wsAuto, "auto", ["ws"]);
      wsFallback.close();
      assert.equal(requestsFor(stateless, "session").length, 1, "One no-DO response must suppress both translated transports and later session opens");
    }
    const [firstAttempt] = requestsFor(stateless, "session");
    assert.equal(firstAttempt.method, "POST");
    assert.equal(firstAttempt.alpn, "h2");
    assert.equal(firstAttempt.reply?.status, 404);
    assert.equal(firstAttempt.reply.headers["x-relay-unavailable"], "no-do");
    assert.ok(firstAttempt.headers["x-tunnelgosha-auth"] === relayKey && firstAttempt.headers["x-tunnelgosha-host"] === domain,
      "The no-DO response must come from an authenticated Worker request");
    const statelessRequests = stateless.requests.slice(startStateless);
    assert.equal(statelessRequests.filter(({ upgrade, path: route }) => upgrade && route === "/api/v1/ws").length, 3);
    assert.ok(!statelessRequests.some(({ path: route }) => route === "/_tg_relay_ping"), "The no-DO marker must not need a discovery request");
    const unauthenticatedOpen = await workerRequest(stateless, "POST", `${RELAY_PREFIX}/session`);
    assert.equal(unauthenticatedOpen.status, 404);
    assert.equal(unauthenticatedOpen.headers["x-relay-unavailable"], undefined, "Do not advertise the missing binding to unauthenticated clients");
    const explicit = await startTunnel(stateless, { RELAY_TRANSPORT: "http-relay" });
    const explicitSession = await session(explicit);
    const noUpgrade = stateless.requests.length;
    await assert.rejects(explicit.open(explicitSession.token, 1), rejectedUpgrade);
    assert.ok(!stateless.requests.slice(noUpgrade).some(({ upgrade }) => upgrade), "Explicit relay modes must not silently fall back to WebSocket");
    const wsDefault = await startTunnel(stateless);
    const defaultLane = await wsDefault.open((await session(wsDefault)).token, 1);
    await expectEcho(defaultLane, "default websocket relay bytes");
    await checkHealth(wsDefault, "ws", ["ws"]);
    defaultLane.close();

    const limited = await startTunnel(h2Upstream, { RELAY_TRANSPORT: "h2-mux", MAX_TRANSLATED_WS: "1" });
    const { token: limitedToken } = await session(limited);
    const occupied = await limited.open(limitedToken, 1);
    const beforeOverflow = requestsFor(h2Upstream, "session").length;
    const overflow = await limited.request("GET", "/api/v1/ws", {
      Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"),
      "Sec-WebSocket-Version": "13", "Sec-WebSocket-Protocol": `tproxy-lane-v1.${limitedToken}.2`
    });
    assert.equal(overflow.status, 503);
    assert.equal(Number(overflow.headers["content-length"]), overflow.body.length);
    assert.ok(overflow.body.equals(Buffer.from("Service Unavailable")), "Translated limit must return a complete 503 body");
    assert.equal(requestsFor(h2Upstream, "session").length, beforeOverflow, "A rejected overflow must not open a Worker relay session");
    assert.ok(!h2Upstream.requests.some(({ upgrade }) => upgrade), "A saturated explicit relay must not fall back to an upgrade");
    occupied.close();
    await waitForRelay(() => requestsFor(h2Upstream, "session").slice(beforeOverflow)
      .some(({ method, reply }) => method === "DELETE" && reply?.status === 204), "Closing the occupied lane must release its relay session");
    const replacement = await limited.open(limitedToken, 2);
    const beforeReplacementClose = requestsFor(h2Upstream, "session").length;
    replacement.close();
    await waitForRelay(() => requestsFor(h2Upstream, "session").slice(beforeReplacementClose)
      .some(({ method, reply }) => method === "DELETE" && reply?.status === 204), "Replacement lane cleanup must finish before TLS rejection checks");

    const untrusted = await upstream({ h2: true, tls: { ...certificates, cert: fs.readFileSync(path.join(TLS_FIXTURES, "loopback-untrusted.pem")) } });
    for (const [badHost, name] of [[h2Upstream, "wrong-name.test"], [untrusted, upstreamName]]) {
      const before = badHost.requests.length;
      const invalid = await startTunnel(badHost, { RELAY_TRANSPORT: "h2-mux", UPSTREAM_URL: `https://${name}:${badHost.port}` });
      assert.equal((await invalid.request("GET", `/?bridge=${laneSession.secrets[0]}`)).status, 502);
      await assert.rejects(invalid.open(laneSession.token, 3), rejectedUpgrade);
      assert.equal(badHost.requests.length, before, "Invalid TLS identity must fail before any Worker HTTP or WS request");
    }
    console.log("PASS E2E 21: Auto caches the stateless WSS fallback, explicit translated capacity returns a full 503, and invalid TLS never reaches the Worker");

    // ---- E2E 22: The fixed HTTPS hop seals bootstrap, carrier traffic and decoys by default ----
    const hopWorker = await upstream();
    const hopRequests = [];
    const envelopePath = `${RELAY_PREFIX}/envelope`;
    const isHopForward = ({ method, path: route, upgrade, servername }) =>
      method === "POST" && route === envelopePath && !upgrade && servername === upstreamName;
    const hopName = "doh.test";
    const hopPath = "/fixed-relay?test=private-hop-endpoint-marker";
    const hop = await listenLocal(https.createServer(certificates, async (req, res) => {
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = Buffer.concat(chunks);
        hopRequests.push({ method: req.method, path: req.url, servername: req.socket.servername, headers: req.headers, body });
        if (req.method !== "POST" || req.url !== hopPath) return res.writeHead(404).end();
        const reply = await workerRequest(hopWorker, "POST", envelopePath, {
          "Content-Type": "application/octet-stream", "Content-Length": body.length
        }, body);
        if (!res.destroyed) res.writeHead(reply.status, {
          "Content-Type": reply.headers["content-type"], "Content-Length": reply.body.length
        }).end(reply.body);
      } catch {
        if (!res.destroyed) res.writeHead(502).end();
      }
    }));
    resources.push(hop.close);
    const panelKey = "PrivateRelayTransportPanelForE2ETest";
    const hopMessage = "private hop binary payload marker";
    const hopSecrets = [...sensitive, hopMessage, "private-hop-endpoint-marker", panelKey];
    const hopSettings = {
      RELAY_TRANSPORT: "hop", RELAY_HOP_URL: `https://${hopName}:${hop.port}${hopPath}`, RELAY_HOP_IP: loopback,
      // The forwarder uses upstreamName, so a direct Worker request has a different TLS identity.
      UPSTREAM_URL: `https://localhost:${hopWorker.port}`, UPSTREAM_IP: "", UPSTREAM_FAMILY: "4",
      PROXY_SECRET: `dd${env.SECRET}`, QUIET: "false"
    };
    const logs = await captureLogs(async () => {
      const hopTunnel = await startTunnel(hopWorker, { ...hopSettings, PANEL_KEY: panelKey });
      const hopSession = await session(hopTunnel);
      hopSecrets.push(...hopSession.secrets);
      assert.equal(hopRequests.length, 2, "The bridge and session bootstrap must each go through the pinned hop");
      assert.equal(hopWorker.requests.length, 2);
      assert.ok(hopWorker.requests.every(isHopForward), "The Worker must receive Stage 2/3 only as envelopes forwarded by the hop");
      for (const decoyPath of ["/_tg_relay_ping", `/${env.ADMIN_KEY}/status`]) {
        const decoy = await hopTunnel.request("GET", decoyPath);
        assert.equal(decoy.status, 200);
        assertNoSecrets(decoy.body.toString(), hopSecrets, "Full-hop decoy");
        assert.ok(decoy.body.includes("LUXVEIL"), "Unauthenticated health and Worker admin paths must only serve the public decoy");
      }
      assert.equal(hopRequests.length, 4, "Public decoys must also use the hop by default");

      const beforeStage4 = hopWorker.requests.length;
      const ws = await hopTunnel.open(hopSession.token, 1);
      const { batch, echo, wire } = await expectEcho(ws, hopMessage);
      await checkHealth(hopTunnel, "hop", ["hop"], hopSecrets);
      const stage4 = hopWorker.requests.slice(beforeStage4).filter((request) => isHopForward(request) && request.reply?.status === 200);
      assert.ok(stage4.length >= 3, "Stage 4 open, upload and downlink must transit the hop");
      const tampered = Buffer.from(stage4[0].body);
      tampered[tampered.length - 1] ^= 1;
      assert.equal((await httpReq(hop.port, "POST", hopPath, {
        "Content-Type": "application/octet-stream"
      }, tampered, { servername: hopName, rejectUnauthorized: true })).status, 404, "Modified authenticated envelopes must fail closed");
      const panel = await hopTunnel.request("GET", `/${panelKey}?section=relay`);
      assert.equal(panel.status, 200);
      assert.equal(panel.headers["cache-control"], "no-store");
      assertNoSecrets(panel.body.toString(), hopSecrets, "Tunnel relay panel");
      assertNoSecrets(String(panel.headers["content-security-policy"]), hopSecrets, "Tunnel relay panel CSP");
      assert.match(panel.headers["content-security-policy"], /default-src 'none'.*form-action 'self'.*frame-ancestors 'none'/);
      assert.ok(panel.body.includes('name="relay_transport"'), "The secured panel must show the relay transport setting");
      const denied = await hopTunnel.request("POST", `/${panelKey}?save=1`, {
        "Content-Type": "application/x-www-form-urlencoded"
      }, "_csrf=invalid&relay_transport=ws");
      assert.equal(denied.status, 303);
      assert.match(denied.headers.location, /saved=csrf/);
      await checkHealth(hopTunnel, "hop", ["hop"], hopSecrets);

      const csrf = /name="_csrf" value="([^"]+)"/.exec(panel.body.toString())?.[1];
      assert.ok(csrf);
      const saved = await hopTunnel.request("POST", `/${panelKey}?section=relay&save=1`, {}, new URLSearchParams({
        _csrf: csrf, relay_transport: "http-relay", relay_hop_url: ""
      }).toString());
      assert.equal(saved.status, 303);
      assert.match(saved.headers.location, /saved=ok_mem/);
      const ping = Buffer.from([19, 54, 3]);
      ws.sendBinary(makeFrame(0x05, 0, ping));
      const pong = await waitForRelay(async () => parseFrames(await ws.nextBinary()).find(({ type }) => type === 0x06),
        "A translated WebSocket must still work after its old route is retired");
      assert.ok(Buffer.from(pong.payload).equals(ping));
      await checkHealth(hopTunnel, "http-relay", ["hop"], hopSecrets);
      ws.close();
      assert.ok(hopWorker.requests.every(isHopForward), "Default hop mode must not send direct HTTP requests or upgrades to the Worker");

      const beforeLegacy = hopWorker.requests.length;
      const legacy = await startTunnel(hopWorker, { ...hopSettings, HOP_FULL_PROXY: "false" });
      const legacySession = await session(legacy);
      hopSecrets.push(...legacySession.secrets);
      const directLegacy = () => hopWorker.requests.slice(beforeLegacy).filter((request) => !isHopForward(request));
      const [legacyBridge, legacyBootstrap] = directLegacy();
      assert.ok(legacyBridge?.method === "GET" && legacyBridge.path.startsWith("/?bridge="), "Legacy hop must fetch the bridge directly");
      assert.ok(legacyBootstrap?.method === "POST" && legacyBootstrap.path === "/api/v1/session", "Legacy hop must open the client session directly");
      const legacyWs = await legacy.open(legacySession.token, 1);
      await expectEcho(legacyWs, "legacy hop still seals Stage 4");
      await checkHealth(legacy, "hop", ["hop"], hopSecrets);
      legacyWs.close();
      assert.equal(directLegacy().length, 2, "Legacy hop must still seal Stage 4, not upgrade at the Worker");

      const privateFields = [...hopSecrets, domain, "/?bridge=", "/api/v1/session"];
      const privateHeader = /^(authorization|proxy-authorization|cookie|set-cookie|x-session-token|x-carrier-mode)$|^x-(tunnelgosha|relay|up|down)-/;
      for (const request of hopRequests) {
        assert.equal(request.method, "POST");
        assert.ok(request.path === hopPath, "The fixed hop endpoint must not vary across relay operations");
        assert.equal(request.servername, hopName, "The pinned hop must preserve its TLS identity");
        assert.equal(request.headers["content-type"], "application/octet-stream");
        assert.ok(!Object.keys(request.headers).some((name) => privateHeader.test(name)), "Private metadata must not appear in hop request headers");
        assertNoSecrets(JSON.stringify(request.headers), privateFields, "Hop request headers");
      }
      for (const forwarded of requestsFor(hopWorker, "envelope").filter(({ reply }) => reply?.status === 200)) {
        assert.ok(hopRequests.some(({ body }) => body.equals(forwarded.body)), "Hop must forward the opaque body unchanged");
        assert.equal(forwarded.reply.headers["content-type"], "application/octet-stream");
        assert.ok(!Object.keys(forwarded.reply.headers).some((name) => privateHeader.test(name)), "Private metadata must not appear in hop reply headers");
        assertNoSecrets(JSON.stringify(forwarded.reply.headers), privateFields, "Hop reply headers");
        for (const bytes of [forwarded.body, forwarded.reply.body]) {
          assertNoSecrets(bytes.toString("latin1"), privateFields, "Hop envelope");
          assert.ok(!bytes.includes(batch) && !bytes.includes(wire) && !bytes.includes(echo), "The hop must not see raw relay payload bytes");
        }
      }
    });
    assertNoSecrets(logs, hopSecrets, "Tunnel relay logs");
    console.log("PASS E2E 22: The pinned HTTPS hop seals bootstrap and Stage 4 by default, preserves decoys and panel security, and supports direct legacy bootstrap");

    async function referenceHop(worker) {
      const app = await listenLocal(createHopForwarder({ HOP_WORKER_URL: `https://${upstreamName}:${worker.port}`, UPSTREAM_IP: loopback }));
      resources.push(app.close);
      const edge = await listenLocal(https.createServer(certificates, (req, res) => {
        const forward = http.request({ host: loopback, port: app.port, method: req.method, path: req.url, headers: req.headers }, (reply) => {
          res.writeHead(reply.statusCode, reply.headers);
          reply.pipe(res);
        });
        forward.once("error", () => { if (!res.headersSent) res.writeHead(502).end(); });
        res.once("close", () => forward.destroy());
        req.pipe(forward);
      }));
      resources.push(edge.close);
      return { ...hopSettings, RELAY_HOP_URL: `https://${hopName}:${edge.port}/envelope`,
        UPSTREAM_URL: `https://wrong-name.test:${worker.port}`, UPSTREAM_IP: loopback, QUIET: "true" };
    }
    const classicWorker = await upstream({ workerEnv: { ...env, CARRIER: "https" } });
    const classicHop = await referenceHop(classicWorker);
    const classicDoctor = await runDoctor(loadConfig(tunnelEnv(classicWorker, classicHop)), { skipExternalTrace: true });
    assert.equal(classicDoctor.ok, true, "The reference hop must support full HTTPS sessions when direct Worker TLS fails");
    assert.match(classicDoctor.checks.find(({ id }) => id === "worker").detailEn, /Direct Worker connection unavailable.*PROXY_DO: available/);
    assert.match(classicDoctor.checks.find(({ id }) => id === "stage4").detailEn, /hop \(HTTPS client\).*ACK and cursor verified/);
    assert.ok(classicWorker.requests.length >= 6 && classicWorker.requests.every(isHopForward));
    const deniedWorker = await upstream({ workerEnv: { ...env, RELAY_IP: "192.0.2.243" } });
    const deniedDoctor = await runDoctor(loadConfig(tunnelEnv(deniedWorker, await referenceHop(deniedWorker))), { skipExternalTrace: true });
    assert.equal(deniedDoctor.ok, false);
    assert.match(deniedDoctor.checks.find(({ id }) => id === "sanity").detailEn, /RELAY_IP denied the hop.*Worker-facing egress/);
    assertNoSecrets(JSON.stringify(deniedDoctor), [...hopSecrets, "192.0.2.243"], "Hop Doctor diagnostics");

    const hopKey = crypto.createHash("sha256").update("tunnelgosha-relay-v1\0").update(relayKey).digest();
    async function staleEnvelope(op, fields = {}) {
      const nonce = crypto.randomBytes(12);
      const seal = crypto.createCipheriv("aes-256-gcm", hopKey, nonce).setAAD(Buffer.from("tunnelgosha-relay-v1:request"));
      const meta = Buffer.from(JSON.stringify({ op, host: domain, ts: Date.now() - 121000, ...fields }));
      const size = Buffer.alloc(2);
      size.writeUInt16BE(meta.length);
      const wire = Buffer.concat([nonce, seal.update(Buffer.concat([size, meta])), seal.final(), seal.getAuthTag()]);
      const reply = await workerRequest(classicWorker, "POST", envelopePath, { "Content-Type": "application/octet-stream" }, wire);
      if (reply.status !== 200) return { status: reply.status };
      const decode = crypto.createDecipheriv("aes-256-gcm", hopKey, reply.body.subarray(0, 12))
        .setAAD(Buffer.concat([Buffer.from("tunnelgosha-relay-v1:response:"), nonce])).setAuthTag(reply.body.subarray(-16));
      const decrypted = Buffer.concat([decode.update(reply.body.subarray(12, -16)), decode.final()]);
      const end = 2 + decrypted.readUInt16BE();
      return { status: JSON.parse(decrypted.toString("utf8", 2, end)).status, ping: JSON.parse(decrypted.toString("utf8", end)) };
    }
    const stalePing = await staleEnvelope("ping");
    assert.equal(stalePing.status, 403);
    assert.equal(stalePing.ping.clockOk, false);
    assert.equal((await staleEnvelope("public", { asset: "/", head: false })).status, 404);
    console.log("PASS reference hop: classic HTTPS forwarding, no direct Worker access, sealed egress and clock diagnostics");

    const uuid = "2205e433-16aa-4c16-b540-ec46862004f7";
    const pbk = Buffer.alloc(32, 8).toString("base64url");
    const sid = "31ee515415964a20";
    const realityUri = `vless://${uuid}@reality.test:443?encryption=none&security=reality&sni=server.test&fp=chrome&pbk=${pbk}&sid=${sid}&type=tcp`;
    const realitySettings = {
      UPSTREAM_REALITY_URL: realityUri, UPSTREAM_REALITY_CLEAN_IP: "192.0.2.31", OUTBOUND_MODE: "reality",
      UPSTREAM_DNS_MODE: "pool", UPSTREAM_IP: "", UPSTREAM_IPS: "127.0.0.9", TLS_FRAGMENT_MODE: "tls-record", PANEL_KEY: panelKey,
      PROXY_SECRET: `dd${env.SECRET}`, TUNNELGOSHA_MANAGED_SYSTEMD: "1"
    };
    const socksCredentials = managedRealityProxy(loadConfig(tunnelEnv(stateless, realitySettings)));
    const realitySocks = await startMockProxy("socks5", stateless.port, socksCredentials.user, socksCredentials.password);
    resources.push(realitySocks.close);
    const realityTunnel = await startTunnel(stateless, { ...realitySettings, XRAY_SOCKS_PORT: String(realitySocks.port) });
    const realityWs = await realityTunnel.open((await session(realityTunnel)).token, 1);
    await expectEcho(realityWs, "Reality SOCKS fixture, stateless Worker");
    assert.ok(realitySocks.requests.length >= 2 && realitySocks.requests.every(({ host, port }) => host === "127.0.0.9" && port === stateless.port));
    const realityPanel = await realityTunnel.request("GET", `/${panelKey}`);
    assert.ok(realityPanel.body.includes("Clean IP pool + Reality + TLS: tls-record + WS"));
    const realitySecrets = [uuid, pbk, sid, realityUri, socksCredentials.user, socksCredentials.password, ...hopSecrets];
    assertNoSecrets(realityPanel.body.toString(), realitySecrets, "Reality panel HTML");
    const realityDials = realitySocks.requests.length;
    const realityHttp = stateless.requests.length;
    await testPanelRoute(realityTunnel, panelKey, "reality", { reality_network: "grpc", reality_host: "not-applied.test",
      upstream_reality_clean_ip: "192.0.2.254", xray_socks_port: "1" }, realitySecrets);
    assert.ok(realitySocks.requests.length > realityDials, "Panel Reality test must use the saved port-only SOCKS service");
    for (const dial of realitySocks.requests.slice(realityDials)) assert.deepEqual(dial, { host: "127.0.0.9", port: stateless.port, authorized: true });
    assert.equal(stateless.requests.length, realityHttp, "A verified Reality route test must not send Worker requests");
    const realityHealth = JSON.parse((await realityTunnel.request("GET", "/_tg_relay_ping", workerAuth)).body);
    assert.equal(realityHealth.realityDriver, "managed");
    assertNoSecrets(JSON.stringify(realityHealth), [uuid, pbk, sid, socksCredentials.password], "Reality health");
    realityWs.close();
    console.log("PASS Reality routing: authenticated loopback SOCKS to verified WSS and panel TLS test (Xray mocked)");

    // ---- Aether: HTTPS long polling and native WSS must both use loopback SOCKS5h ----
    {
      const worker = await upstream();
      let directDials = 0;
      const direct = await listenLocal(net.createServer((socket) => {
        directDials++;
        socket.destroy();
      }));
      resources.push(direct.close);
      const socks = await startMockAetherSocks(worker.port, direct.port);
      resources.push(socks.close);
      const name = "localhost";
      const settings = {
        UPSTREAM_URL: `https://${name}:${direct.port}`, UPSTREAM_IP: "", UPSTREAM_FAMILY: "4",
        UPSTREAM_DNS_MODE: "pool", UPSTREAM_IPS: loopback,
        OUTBOUND_MODE: "aether", AETHER_SOCKS_PORT: String(socks.port), AETHER_PEER: "192.0.2.81:2408",
        RELAY_TRANSPORT: "ws", PROXY_SECRET: `dd${env.SECRET}`, PANEL_KEY: panelKey, TUNNELGOSHA_MANAGED_SYSTEMD: "1"
      };
      let previousDial = 0;
      function checkSocksDials(host = name) {
        const dials = socks.requests.slice(previousDial);
        assert.ok(dials.length > 0, "This phase must issue a new Aether SOCKS CONNECT");
        for (const dial of dials) assert.deepEqual(dial, { atyp: 3, host, port: direct.port });
        previousDial = socks.requests.length;
      }

      const tunnel = await startTunnel(worker, settings);
      const httpsSecret = profileSecret("https-do");
      const httpsSession = await session(tunnel, { proxySecret: httpsSecret, carrier: "https" });
      const httpsPlain = Buffer.from("Aether long-poll Obfuscated2\x00\xff\x80", "latin1");
      const dcStart = dcWrites.length;
      await expectHttpsEcho(tunnel.request, httpsSession.token, httpsSecret, httpsPlain);
      assert.ok(Buffer.concat(dcWrites.slice(dcStart)).equals(httpsPlain));
      assert.ok(worker.requests.some(({ path: route }) => route === "/api/v1/up"));
      assert.ok(worker.requests.some(({ path: route }) => route === "/api/v1/down"));
      assert.ok(worker.requests.every(({ upgrade }) => !upgrade), "The HTTPS carrier must use long polling, not an upgrade");
      checkSocksDials();

      const wsSession = await session(tunnel);
      const wsStart = worker.requests.length;
      const beforeUpgrade = socks.requests.length;
      const ws = await tunnel.open(wsSession.token, 1);
      await expectEcho(ws, "Aether WSS Obfuscated2");
      ws.close();
      assert.ok(socks.requests.length > beforeUpgrade, "The WSS upgrade must establish its own SOCKS tunnel");
      checkSocksDials();
      assert.ok(worker.requests.slice(wsStart).some(({ upgrade, path: route }) => upgrade && route === "/api/v1/ws"));
      assert.equal(directDials, 0, "Neither HTTPS nor WSS may dial the direct listener");
      assert.ok(worker.requests.every((request) => request.host === `${name}:${direct.port}` && request.servername === name &&
        request.headers["x-tunnelgosha-auth"] === relayKey && request.headers["x-tunnelgosha-host"] === domain && !request.proxyAuthorization),
        "Aether must preserve verified TLS SNI, upstream Host and relay authentication");
      const beforePanelTest = worker.requests.length;
      await testPanelRoute(tunnel, panelKey, "aether", { aether_protocol: "wg", aether_socks_port: "1" }, hopSecrets);
      checkSocksDials();
      assert.equal(worker.requests.length, beforePanelTest, "A verified Aether route test must not send Worker requests");
      assert.equal(directDials, 0, "Aether panel test must use the saved port-only SOCKS service");

      const wrongName = "wrong-name.test";
      const invalid = await startTunnel(worker, { ...settings, UPSTREAM_URL: `https://${wrongName}:${direct.port}` });
      const beforeInvalid = worker.requests.length;
      assert.equal((await invalid.request("GET", `/?bridge=${wsSession.secrets[0]}`)).status, 502,
        "Aether HTTPS must reject a mismatched certificate hostname");
      checkSocksDials(wrongName);
      await assert.rejects(invalid.open(wsSession.token, 1), rejectedUpgrade);
      checkSocksDials(wrongName);
      await testPanelRoute(invalid, panelKey, "aether", {}, hopSecrets, /Route test failed[\s\S]*ERR_TLS_CERT_ALTNAME_INVALID/);
      checkSocksDials(wrongName);
      assert.equal(worker.requests.length, beforeInvalid, "Aether must reject invalid TLS before sending HTTP or WebSocket requests");
      assert.equal(directDials, 0, "Aether TLS verification failure must not fall back to a direct dial");

      const beforeDoctor = worker.requests.length;
      const doctor = await runDoctor(loadConfig(tunnelEnv(worker, settings)), { skipExternalTrace: true });
      assert.equal(doctor.ok, true, "Doctor should succeed when the active Aether route works but direct TLS fails");
      assert.match(doctor.checks.find(({ id }) => id === "outbound")?.detailEn, /aether/i);
      assert.match(doctor.checks.find(({ id }) => id === "worker")?.detailEn, /Direct Worker connection unavailable/);
      assert.match(doctor.checks.find(({ id }) => id === "stage4")?.detailEn, /WebSocket 101 \+ application PONG/);
      const doctorRequests = worker.requests.slice(beforeDoctor);
      const doctorPing = doctorRequests.find(({ path: route }) => route === "/_tg_relay_ping");
      assert.equal(doctorPing?.reply?.status, 200, "Doctor's active-route Worker ping must succeed");
      assert.equal(JSON.parse(doctorPing.reply.body.toString()).ok, true);
      assert.ok(doctorRequests.some(({ path: route, upgrade }) => upgrade && route === "/api/v1/ws"));
      assert.ok(directDials > 0, "Doctor must attempt the independent direct baseline");
      checkSocksDials();
      console.log("PASS Aether routing: HTTPS and WSS echoes via loopback SOCKS5h, verified panel Test, TLS rejection, and direct vs active Doctor");
    }

    // ---- E2E 23: Opt-in local TLS with a per-test CA and exact hostname ----
    const opensslEnv = { ...process.env };
    const gitOpenSsl = "C:\\Program Files\\Git\\usr\\bin\\openssl.exe";
    if (process.platform === "win32" && fs.existsSync(gitOpenSsl)) {
      const pathKey = Object.keys(opensslEnv).find((name) => /^path$/i.test(name)) ?? "Path";
      opensslEnv[pathKey] = `${path.dirname(gitOpenSsl)}${path.delimiter}${opensslEnv[pathKey] ?? ""}`;
    }
    try {
      execFileSync("openssl", ["version"], { env: opensslEnv, stdio: "ignore", timeout: 5000 });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      console.log("SKIP E2E 23: OpenSSL not installed for isolated local CA initialization");
      return;
    }
    const tmpCa = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "tg-e2e-local-ca-"));
    resources.push(() => fs.rmSync(tmpCa, { recursive: true, force: true }));
    const caDir = path.join(tmpCa, "ca");
    const localEnv = { MITM_MODE: "local", LOCAL_CA_DIR: caDir, RELAY_TRANSPORT: "http-relay" };
    for (const override of [{ PUBLIC_DOMAIN: `${domain},other.test` }, { LISTEN_HOST: "0.0.0.0" }]) {
      assert.throws(() => loadConfig(tunnelEnv(h1Upstream, { ...localEnv, ...override })), /requires.*127\.0\.0\.1.*one exact PUBLIC_DOMAIN/);
    }
    assert.throws(() => createTunnelServer(loadConfig(tunnelEnv(h1Upstream, localEnv))), /not been initialized/);
    assert.ok(!fs.existsSync(caDir), "Creating the local TLS server must not implicitly create a CA");
    const cliEnv = { ...opensslEnv, ...tunnelEnv(h1Upstream, localEnv) };
    const caCommand = (action) => execFileSync(process.execPath,
      [SERVER_ENTRY, "--local-mitm", action], { env: cliEnv, encoding: "utf8", timeout: 45000 });
    assert.match(caCommand("--ca-init"), /No trust settings changed/);
    const ca = caCommand("--ca-print");
    assert.match(ca, /^-----BEGIN CERTIFICATE-----/);
    assert.doesNotMatch(ca, /PRIVATE KEY/);
    const localTls = { ca, servername: domain, rejectUnauthorized: true };
    const local = await startTunnel(h1Upstream, localEnv, localTls);
    await assert.rejects(httpReq(local.port, "GET", "/", { Host: domain }, null, { ...localTls, ca: undefined }),
      { code: /UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT_LOCALLY/ });
    await assert.rejects(httpReq(local.port, "GET", "/", { Host: "other.test" }, null, { ...localTls, servername: "other.test" }),
      { code: /^ERR_(?:SSL|TLS)_|^ECONNRESET$/ });
    assert.equal((await httpReq(local.port, "GET", "/", { Host: "other.test" }, null, localTls)).status, 421);
    const localWs = await local.open((await session(local)).token, 1);
    await expectEcho(localWs, "local CA trusted WSS bytes");
    await checkHealth(local, "http-relay", ["http-relay"]);
    localWs.close();
    console.log("PASS E2E 23: Explicit local CA initialization, loopback and hostname scope, untrusted TLS rejection, and trusted WSS Obfuscated2 echo");
  } finally {
    for (const close of resources.reverse()) await close();
  }
}

async function runTests() {
  const dcWrites = [];
  const workerMod = await loadWorkerModule((bytes) => dcWrites.push(bytes));
  const SECRET_HEX = "0123456789abcdef0123456789abcdef";
  const SECRET_BYTES = new Uint8Array(Buffer.from(SECRET_HEX, "hex"));
  const ADMIN_KEY = "supersecretadminkey2026";
  const RELAY_KEY = "tunnelgosha-shared-key-9876543210";
  const IRAN_IP = "185.120.45.67";
  const IRAN_DOMAIN = "ir.shop.ir";
  const IRAN_DOMAIN_2 = "ir2.shop.ir";

  // Mock PROXY_DO namespace
  const doInstances = new Map();
  const doStorage = new Map();
  let currentEnv;
  const mockDo = {
    idFromName: (name) => name,
    get: (id) => {
      if (!doInstances.has(id)) {
        if (!doStorage.has(id)) doStorage.set(id, new Map());
        const data = doStorage.get(id);
        const storage = {
          get: async (key) => structuredClone(data.get(key)),
          put: async (key, value) => { data.set(key, structuredClone(value)); },
          delete: async (key) => data.delete(key),
          setAlarm: async () => {}, deleteAlarm: async () => {}
        };
        doInstances.set(id, new workerMod.ProxySessionDO({ storage, blockConcurrencyWhile: (run) => run() }, currentEnv));
      }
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

      const request = (method, route, headers, body) => httpReq(tgPort, method, route, { Host: IRAN_DOMAIN, ...headers }, body);
      await expectHttpsEcho(request, sessionToken, profSecret, Buffer.from("HTTPS long-poll through TunnelGosha + PROXY_DO!"));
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
        const cliOut = execFileSync(process.execPath, [SERVER_ENTRY, "--print-link"], {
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
      const decodedOut = execFileSync(process.execPath, [SERVER_ENTRY, `--decode-pair=${sampleToken}`, "--json"], { encoding: "utf8" }).trim();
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
        const rPanel = await httpReq(pPort, "GET", `/${panelKey}?section=network&lang=fa`, { Host: IRAN_DOMAIN });
        assert.equal(rPanel.status, 200);
        assert.ok(String(rPanel.headers["content-security-policy"]).includes("default-src 'none'"));
        const html = rPanel.body.toString();
        assert.ok(html.includes("پنل مدیریت TunnelGosha") && html.includes('name="tunnel_profile"'));
        assertNoSecrets(html, [SECRET_HEX, RELAY_KEY, panelKey], "Web panel HTML");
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
        assert.ok(docHtml.includes("4. Active relay round-trip") && docHtml.includes("WebSocket 101 + application PONG"));
        assert.ok(!docHtml.includes(RELAY_KEY), "Doctor report must NEVER leak RELAY_KEY");
        console.log("PASS E2E 13: Secret Web Panel (/<PANEL_KEY>), CSRF, live tuning persistence & 5-Stage Doctor verified");
      } finally {
        await panelTg.shutdown();
        try { fs.unlinkSync(tmpEnvPath); } catch (_) {}
      }
    }

    await runAntiDpiCases(workerMod, () => currentEnv, () => simulatedCfIp, pgHost, IRAN_DOMAIN, RELAY_KEY, SECRET_HEX);
    currentEnv = { ...currentEnv, SETTINGS_KV: undefined };
    await runRelayTransportCases(workerMod, currentEnv, () => simulatedCfIp, IRAN_DOMAIN, dcWrites, doInstances);
    assert.equal(kvStore.size, 0, "Relay traffic must not need or write Worker SETTINGS_KV");

    // ---- E2E 24: Worker panel redaction, nonce CSP, and deliberate private exports ----
    const adminOrigin = "https://pg.test";
    const adminUrl = `${adminOrigin}/${ADMIN_KEY}`;
    const workerPanel = (suffix = "", init) => workerMod.default.fetch(new Request(adminUrl + suffix, init), currentEnv);
    const admin = await workerPanel();
    assert.equal(admin.status, 200);
    const html = await admin.text();
    const csp = admin.headers.get("Content-Security-Policy");
    const nonce = /script-src\s+'nonce-([^']+)'/.exec(csp || "")?.[1];
    assert.ok(nonce && html.includes(`nonce="${nonce}"`));
    assert.match(csp, /frame-ancestors 'none'/);
    assertNoSecrets(html, [ADMIN_KEY, RELAY_KEY, SECRET_HEX, IRAN_IP], "ProxyGosha admin HTML");
    const status = await workerPanel("?view=status");
    assert.equal(status.status, 200);
    assertNoSecrets(await status.text(), [ADMIN_KEY, RELAY_KEY, SECRET_HEX, IRAN_IP], "ProxyGosha status HTML");
    const setCookie = admin.headers.get("Set-Cookie") || "";
    const cookie = setCookie.split(";", 1)[0];
    assert.match(cookie, /^__Host-pg-panel=/);
    for (const attr of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/"]) assert.ok(setCookie.includes(attr));
    const download = (format, headers) => workerPanel("?action=export", {
      method: "POST", headers, body: new URLSearchParams({ format })
    });
    for (const headers of [
      { Origin: adminOrigin }, { Origin: "https://other.test", Cookie: cookie },
      { Origin: adminOrigin, Cookie: cookie, "X-TunnelGosha-Auth": RELAY_KEY, "X-TunnelGosha-Host": IRAN_DOMAIN }
    ]) {
      const denied = await download("env", headers);
      assert.equal(denied.headers.get("Content-Disposition"), null);
      assertNoSecrets(await denied.text(), [ADMIN_KEY, RELAY_KEY, SECRET_HEX, IRAN_IP], "Denied ProxyGosha export");
    }
    const cookieProof = { Origin: adminOrigin, Cookie: cookie };
    const exports = await Promise.all(["env", "pair", "links"].map((format) => download(format, cookieProof)));
    for (const result of exports) {
      assert.equal(result.status, 200);
      assert.match(result.headers.get("Content-Type"), /^text\/plain\b/);
      assert.match(result.headers.get("Content-Disposition"), /^attachment\b/);
      assert.equal(result.headers.get("Cache-Control"), "no-store");
    }
    const [envText, pairText, linksText] = await Promise.all(exports.map((response) => response.text()));
    assert.ok(envText.includes(`RELAY_KEY=${RELAY_KEY}`));
    const pair = decodePairingToken(/--pair=([A-Za-z0-9_-]+)/.exec(pairText)?.[1]);
    assert.equal(pair.RELAY_KEY === RELAY_KEY, true);
    assert.ok(linksText.includes("tg://webproxy?server="));
    console.log("PASS E2E 24: Worker panel nonce CSP and secret redaction, CSRF-protected explicit exports, and no relay access to exports");
  } finally {
    await tg.shutdown();
    await badTg.shutdown();
    await pgHost.close();
    for (const instance of doInstances.values()) instance.session?.dispose();
  }
  assert.equal(workerMod.STATS.sessionsActive, 0, "All live Worker sessions must close at teardown");
  console.log("\nALL DONE: TunnelGosha <-> ProxyGosha loopback end-to-end suite passed.");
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
