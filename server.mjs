#!/usr/bin/env node
/**
 * TunnelGosha v1.2.0 — Iran Server Relay Companion for ProxyGosha
 *
 * Zero-dependency Node.js (>= 18.18) HTTPS & WebSocket reverse-tunnel relay
 * with network profiles (video / balanced / mobile), IPv4/IPv6 upstream control,
 * pairing-token installer support, 5-stage Doctor diagnostics, and an optional
 * zero-JS Glassmorphism Web Control Panel on a secret path (/<PANEL_KEY>).
 *
 * Flow:
 *   Telegram Client -> TunnelGosha (Iran VPS, HTTPS :443 via Caddy/Nginx or native TLS)
 *                   -> ProxyGosha (Cloudflare Worker, authenticated via X-TunnelGosha-Auth)
 *                   -> Telegram Data Centers (MTProto Obfuscated2)
 *
 * Security invariants:
 * - Never weakens TLS verification (no rejectUnauthorized: false).
 * - Never logs RELAY_KEY, PANEL_KEY, ?bridge= capabilities, bearer/WS tokens, or client IPs.
 * - Unauthenticated requests to /_tg_relay_ping or wrong panel paths receive ProxyGosha's decoy site.
 * - ProxyGosha admin routes are blocked both here and on ProxyGosha.
 */

import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createOutbound, DNS_MODES, loadOutboundConfig, TLS_FRAGMENT_MODES } from "./outbound.mjs";
import { createRelayCarrier, loadRelayConfig, MAX_RELAY_MESSAGE, parseRelayProtocol, RELAY_TRANSPORTS } from "./relay.mjs";
import { acceptRelayWebSocket, validateRelayWebSocket } from "./relay-websocket.mjs";
import { initLocalCa, readLocalCa, readLocalTls } from "./local-ca.mjs";
import { canScanCloudflare, parseCleanScanOptions, parseScanOptions, scanSelection, startCleanIpScan, startIpScan } from "./scanner.mjs";
import { renderScannerPanel, SCANNER_CSS } from "./scanner-panel.mjs";

export const VERSION = "1.2.0";
const MAX_BODY_BYTES = 16 * 1024 * 1024 + 65536; // Matches ProxyGosha REQUEST_LIMIT + headroom
const MAX_WS_HEADER_BYTES = 16384;
const RELAY_PING_PATH = "/_tg_relay_ping";
const MAX_TRANSLATED_WS = 64;
const FORWARD_PUBLIC_HEADERS = ["accept", "accept-language", "user-agent", "if-none-match", "if-modified-since"];
const FORWARD_CARRIER_HEADERS = ["authorization", "content-type", "content-length", "x-up-seq", "x-down-cursor"];

export const TUNNEL_PROFILES = {
  video: {
    id: "video",
    labelEn: "Video & High-Throughput (512 KB buffer, 5m idle)",
    labelFa: "دانلود فیلم و ترافیک سنگین (بافر ۵۱۲ کیلوبایت، تایم‌اوت ۵ دقیقه)",
    tcpBufferKb: 512,
    wsIdleTimeoutMs: 300000,
    wsKeepAliveMs: 15000,
    wsHandshakeTimeoutMs: 12000,
    requestTimeoutMs: 90000,
    maxWsConns: 2048
  },
  balanced: {
    id: "balanced",
    labelEn: "Balanced (256 KB buffer, 3m idle — default)",
    labelFa: "متعادل (بافر ۲۵۶ کیلوبایت، تایم‌اوت ۳ دقیقه — پیش‌فرض)",
    tcpBufferKb: 256,
    wsIdleTimeoutMs: 180000,
    wsKeepAliveMs: 20000,
    wsHandshakeTimeoutMs: 10000,
    requestTimeoutMs: 60000,
    maxWsConns: 1024
  },
  mobile: {
    id: "mobile",
    labelEn: "Mobile / Irancell & Lossy Links (64 KB buffer, fast keepalive)",
    labelFa: "موبایل، ایرانسل و خطوط با پکت‌لاس (بافر ۶۴ کیلوبایت، KeepAlive سریع)",
    tcpBufferKb: 64,
    wsIdleTimeoutMs: 120000,
    wsKeepAliveMs: 12000,
    wsHandshakeTimeoutMs: 15000,
    requestTimeoutMs: 45000,
    maxWsConns: 1024
  }
};

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host"
]);

function isValidIpv4(v) {
  return /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(v);
}

function isValidIp(v) {
  const s = String(v || "").trim().replace(/^\[|\]$/g, "");
  if (!s) return false;
  if (isValidIpv4(s)) return true;
  return net.isIPv6(s);
}

function isCloudflareIpv4(ip) {
  if (!isValidIpv4(ip)) return false;
  const p = ip.split(".").map(Number);
  if (p[0] === 104 && p[1] >= 16 && p[1] <= 31) return true;
  if (p[0] === 172 && p[1] >= 64 && p[1] <= 71) return true;
  if (p[0] === 188 && p[1] === 114 && p[2] >= 96 && p[2] <= 111) return true;
  if (p[0] === 162 && (p[1] === 158 || p[1] === 159)) return true;
  if (p[0] === 198 && p[1] === 41 && p[2] >= 128) return true;
  if (p[0] === 173 && p[1] === 245 && p[2] >= 48 && p[2] <= 63) return true;
  if (p[0] === 103 && p[1] === 21 && p[2] >= 244 && p[2] <= 247) return true;
  if (p[0] === 103 && p[1] === 22 && p[2] >= 200 && p[2] <= 203) return true;
  if (p[0] === 103 && p[1] === 31 && p[2] >= 4 && p[2] <= 7) return true;
  if (p[0] === 141 && p[1] === 101 && p[2] >= 64 && p[2] <= 127) return true;
  if (p[0] === 190 && p[1] === 93 && p[2] >= 240 && p[2] <= 255) return true;
  return false;
}

function isValidDomain(raw) {
  const s = String(raw || "").trim().toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[:/].*$/, "")
    .replace(/\.$/, "");
  if (!s || s.length > 253 || /^[0-9.]+$/.test(s) || s.includes(":")) return "";
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(s)) return "";
  return s;
}

function isValidSecretKey(raw) {
  const s = String(raw || "").trim();
  return s.length >= 16 && s.length <= 128 && /^[\x21-\x7e]+$/.test(s) && !s.includes("/");
}

function normalizePath(raw, fallback) {
  const s = String(raw || "").trim();
  if (!s) return fallback;
  return s.startsWith("/") ? s : "/" + s;
}

function sanitizeHeaderValue(value) {
  return String(value || "").replace(/[\r\n\u0000]+/g, "").trim();
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ""), "utf8");
  const y = Buffer.from(String(b || ""), "utf8");
  if (x.length !== y.length) {
    crypto.timingSafeEqual(x, x);
    return false;
  }
  return crypto.timingSafeEqual(x, y);
}

function fmtDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

/**
 * Loads a simple .env file into a fresh object (without mutating existing process.env keys).
 */
export function parseDotEnv(filePath) {
  const out = {};
  if (!filePath || !fs.existsSync(filePath)) return out;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) out[key] = val;
  }
  return out;
}

/**
 * Atomically updates specific KEY=VALUE pairs inside an existing .env file,
 * preserving comments and untouched keys. Deletes keys whose value is "".
 */
export function updateDotEnvFile(filePath, updates) {
  if (!filePath) return false;
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const lines = existing ? existing.split(/\r?\n/) : [];
  const handled = new Set();
  const out = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      out.push(rawLine);
      continue;
    }
    const eq = rawLine.indexOf("=");
    const key = rawLine.slice(0, eq).trim();
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      handled.add(key);
      const val = String(updates[key] ?? "").replace(/[\r\n]/g, "").trim();
      if (val !== "") out.push(`${key}=${val}`);
      continue;
    }
    out.push(rawLine);
  }

  for (const [key, rawVal] of Object.entries(updates)) {
    if (handled.has(key)) continue;
    const val = String(rawVal ?? "").replace(/[\r\n]/g, "").trim();
    if (val !== "") out.push(`${key}=${val}`);
  }

  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  const payload = out.join("\n") + "\n";
  const tmpPath = `${filePath}.tmp.${crypto.randomBytes(8).toString("hex")}`;
  const previous = fs.statSync(filePath, { throwIfNoEntry: false });
  const fd = fs.openSync(tmpPath, "wx", previous ? previous.mode & 0o777 : 0o600);
  try {
    try {
      fs.writeFileSync(fd, payload);
      if (previous && process.getuid?.() === 0) fs.fchownSync(fd, previous.uid, previous.gid);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch (_) {}
    throw err;
  }
  return true;
}

/**
 * Decodes and strictly validates a ProxyGosha Tunnel Mode pairing token (base64url JSON).
 */
export function decodePairingToken(rawToken) {
  const token = String(rawToken || "").trim();
  if (!token || token.length > 4096 || !/^[A-Za-z0-9_-]+={0,2}$/.test(token)) {
    throw new Error("Invalid pairing token format.");
  }
  let parsed;
  try {
    const json = Buffer.from(token.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    parsed = JSON.parse(json);
  } catch (_) {
    throw new Error("Could not decode pairing token (corrupted base64url/JSON).");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid pairing token payload.");
  }
  const u = String(parsed.u || "").trim();
  let upUrl;
  try {
    upUrl = new URL(u);
  } catch (_) {
    throw new Error("Pairing token contains invalid UPSTREAM_URL.");
  }
  if (upUrl.protocol !== "https:") {
    throw new Error("Pairing token UPSTREAM_URL must use https://.");
  }
  const k = String(parsed.k || "").trim();
  if (k.length < 16 || k.length > 128 || !/^[\x21-\x7e]+$/.test(k)) {
    throw new Error("Pairing token contains invalid RELAY_KEY.");
  }
  const s = String(parsed.s || "").trim().toLowerCase();
  const secret = /^(?:dd)?[0-9a-f]{32}$/.test(s) ? (s.startsWith("dd") ? s : "dd" + s) : "";

  const domList = String(parsed.d || "").split(/[,\s]+/).map(isValidDomain).filter(Boolean);
  const cleanPath = (v) => {
    const p = String(v || "").trim();
    return p && /^\/[A-Za-z0-9._/-]{1,80}$/.test(p) ? p : "";
  };

  return {
    UPSTREAM_URL: upUrl.origin,
    RELAY_KEY: k,
    PROXY_SECRET: secret,
    PUBLIC_DOMAIN: domList.join(","),
    SESSION_PATH: cleanPath(parsed.sp),
    WS_PATH: cleanPath(parsed.wp),
    UP_PATH: cleanPath(parsed.up),
    DOWN_PATH: cleanPath(parsed.dp)
  };
}

/**
 * Resolves and validates TunnelGosha runtime configuration.
 */
export function loadConfig(envInput = process.env, { allowHttpInTests = false } = {}) {
  const merged = { ...envInput };

  const rawDomains = String(merged.PUBLIC_DOMAIN || "").split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  const publicDomains = [];
  for (const item of rawDomains) {
    const cleaned = isValidDomain(item);
    if (!cleaned) {
      throw new Error(
        "Invalid PUBLIC_DOMAIN. Telegram WEB Proxy rejects raw IP addresses; use a valid domain with an A record pointing to your Iran server IP."
      );
    }
    if (!publicDomains.includes(cleaned)) publicDomains.push(cleaned);
  }
  if (!publicDomains.length) {
    throw new Error("PUBLIC_DOMAIN is required (e.g. PUBLIC_DOMAIN=ir.yourdomain.ir).");
  }

  const rawUpstream = String(merged.UPSTREAM_URL || "").trim();
  if (!rawUpstream) {
    throw new Error("UPSTREAM_URL is required (e.g. UPSTREAM_URL=https://your-proxygosha-domain.com).");
  }
  let upstreamUrl;
  try {
    upstreamUrl = new URL(rawUpstream);
  } catch (_) {
    throw new Error("Invalid UPSTREAM_URL. Include https:// (e.g. https://cf.yourdomain.com).");
  }
  if (upstreamUrl.protocol !== "https:" && !(allowHttpInTests && upstreamUrl.protocol === "http:")) {
    throw new Error("UPSTREAM_URL must use https:// (TLS is required between TunnelGosha and ProxyGosha).");
  }
  if (upstreamUrl.username || upstreamUrl.password) throw new Error("UPSTREAM_URL must not contain credentials.");
  const upstreamPort = upstreamUrl.port
    ? parseInt(upstreamUrl.port, 10)
    : (upstreamUrl.protocol === "https:" ? 443 : 80);

  const relayKey = String(merged.RELAY_KEY || "").trim();
  if (relayKey.length < 16 || relayKey.length > 128 || !/^[\x21-\x7e]+$/.test(relayKey)) {
    throw new Error("RELAY_KEY is required and must be 16-128 printable ASCII characters with no spaces.");
  }

  const upstreamIp = String(merged.UPSTREAM_IP || "").trim().replace(/^\[|\]$/g, "");
  if (upstreamIp && !isValidIp(upstreamIp)) {
    throw new Error("Invalid UPSTREAM_IP. Provide a valid IPv4 or IPv6 address (or leave empty).");
  }

  const rawFamily = String(merged.UPSTREAM_FAMILY || "4").trim().toLowerCase();
  let upstreamFamily = "4";
  if (rawFamily === "4" || rawFamily === "ipv4") upstreamFamily = "4";
  else if (rawFamily === "6" || rawFamily === "ipv6") upstreamFamily = "6";
  else if (rawFamily === "auto" || rawFamily === "0" || rawFamily === "") upstreamFamily = "auto";
  else throw new Error("Invalid UPSTREAM_FAMILY. Use 4, 6, or auto.");

  const rawProfile = String(merged.TUNNEL_PROFILE || "balanced").trim().toLowerCase();
  if (!Object.hasOwn(TUNNEL_PROFILES, rawProfile)) throw new Error("Invalid TUNNEL_PROFILE. Use video, balanced, or mobile.");
  const profile = TUNNEL_PROFILES[rawProfile];

  const rawBufKb = String(merged.TCP_BUFFER_KB || "").trim();
  let tcpBufferKb = profile.tcpBufferKb;
  if (rawBufKb) {
    const parsedKb = parseInt(rawBufKb, 10);
    if (!Number.isInteger(parsedKb) || parsedKb < 16 || parsedKb > 1024) {
      throw new Error("TCP_BUFFER_KB must be an integer between 16 and 1024.");
    }
    tcpBufferKb = parsedKb;
  }

  const rawSecret = String(merged.PROXY_SECRET || "").trim().toLowerCase();
  const proxySecret = /^(?:dd)?[0-9a-f]{32}$/.test(rawSecret)
    ? (rawSecret.startsWith("dd") ? rawSecret : "dd" + rawSecret)
    : "";

  const panelKey = String(merged.PANEL_KEY || "").trim();
  if (panelKey && !isValidSecretKey(panelKey)) {
    throw new Error("PANEL_KEY must be 16-128 printable ASCII characters with no spaces or slashes.");
  }

  const listenHost = String(merged.LISTEN_HOST || "127.0.0.1").trim() || "127.0.0.1";
  const mitmMode = String(merged.MITM_MODE || "vps").trim().toLowerCase();
  if (!["vps", "local"].includes(mitmMode)) throw new Error("MITM_MODE must be vps or local.");
  const localMode = mitmMode === "local";
  if (localMode && (listenHost !== "127.0.0.1" || rawDomains.length !== 1 ||
      rawDomains[0].toLowerCase() !== publicDomains[0] || upstreamUrl.protocol !== "https:" ||
      upstreamUrl.hostname.replace(/\.$/, "") === publicDomains[0])) {
    throw new Error("Local mode requires 127.0.0.1, one exact PUBLIC_DOMAIN, and a distinct HTTPS UPSTREAM_URL.");
  }
  const listenPort = parseInt(String(merged.LISTEN_PORT || (localMode ? "443" : "8080")), 10);
  if (!Number.isInteger(listenPort) || listenPort < 0 || listenPort > 65535) {
    throw new Error("LISTEN_PORT must be an integer between 0 and 65535.");
  }

  const tlsCert = String(merged.TLS_CERT || "").trim();
  const tlsKey = String(merged.TLS_KEY || "").trim();
  if ((tlsCert && !tlsKey) || (!tlsCert && tlsKey)) {
    throw new Error("Both TLS_CERT and TLS_KEY must be provided together to enable direct native HTTPS mode.");
  }
  if (localMode && (tlsCert || tlsKey)) throw new Error("Local mode uses the explicitly initialized local certificate, not TLS_CERT or TLS_KEY.");

  const requestTimeoutMs = Math.max(5000, parseInt(String(merged.REQUEST_TIMEOUT_MS || profile.requestTimeoutMs), 10) || profile.requestTimeoutMs);
  const wsIdleTimeoutMs = Math.max(15000, parseInt(String(merged.WS_IDLE_TIMEOUT_MS || profile.wsIdleTimeoutMs), 10) || profile.wsIdleTimeoutMs);
  const wsKeepAliveMs = Math.max(5000, parseInt(String(merged.WS_KEEPALIVE_MS || profile.wsKeepAliveMs), 10) || profile.wsKeepAliveMs);
  const wsHandshakeTimeoutMs = Math.max(4000, parseInt(String(merged.WS_HANDSHAKE_TIMEOUT_MS || profile.wsHandshakeTimeoutMs), 10) || profile.wsHandshakeTimeoutMs);
  const maxWsConns = Math.max(16, Math.min(16384, parseInt(String(merged.MAX_WS_CONNS || profile.maxWsConns), 10) || profile.maxWsConns));
  const quiet = String(merged.QUIET || "").toLowerCase() === "true" || String(merged.QUIET || "") === "1";

  return {
    publicDomains,
    upstreamUrl,
    upstreamHost: upstreamUrl.hostname.replace(/^\[([^\]]+)\]$/, "$1"),
    upstreamHostHeader: upstreamUrl.host,
    upstreamPort,
    upstreamIsHttps: upstreamUrl.protocol === "https:",
    upstreamIp,
    upstreamFamily,
    ...loadOutboundConfig(merged, { upstreamIp, upstreamFamily }),
    ...loadRelayConfig(merged, upstreamUrl.protocol === "https:"),
    profile: profile.id,
    tcpBufferKb,
    tcpBufferOverrideKb: rawBufKb ? tcpBufferKb : 0,
    tcpBufferBytes: tcpBufferKb * 1024,
    proxySecret,
    panelKey,
    envFile: String(merged.ENV_FILE || "").trim(),
    relayKey,
    listenHost,
    listenPort,
    mitmMode,
    localCaDir: String(merged.LOCAL_CA_DIR || "").trim() || undefined,
    tlsCert,
    tlsKey,
    sessionPath: normalizePath(merged.SESSION_PATH, "/api/v1/session"),
    wsPath: normalizePath(merged.WS_PATH, "/api/v1/ws"),
    upPath: normalizePath(merged.UP_PATH, "/api/v1/up"),
    downPath: normalizePath(merged.DOWN_PATH, "/api/v1/down"),
    requestTimeoutMs,
    wsIdleTimeoutMs,
    wsKeepAliveMs,
    wsHandshakeTimeoutMs,
    maxWsConns,
    quiet
  };
}

function pickActiveDomain(req, config) {
  const rawHost = String(req.headers.host || "").trim().toLowerCase();
  const hostNoPort = rawHost.startsWith("[") ? rawHost : rawHost.replace(/:[0-9]+$/, "").replace(/\.$/, "");
  if (hostNoPort && config.publicDomains.includes(hostNoPort)) {
    return hostNoPort;
  }
  return config.publicDomains[0];
}

// ---- CSRF helper for optional TunnelGosha Web Panel (zero JS, stateless HMAC) ----
function issuePanelCsrf(cfg) {
  const exp = Math.floor(Date.now() / 1000) + 7200;
  const nonce = crypto.randomBytes(12).toString("base64url");
  const payload = `${exp}.${nonce}`;
  const mac = crypto.createHmac("sha256", `${cfg.panelKey}\0${cfg.relayKey}`)
    .update(`tg-panel-csrf-v1\n${payload}`)
    .digest("base64url");
  return `${payload}.${mac}`;
}

function verifyPanelCsrf(cfg, token) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3) return false;
  const [expStr, nonce, mac] = parts;
  const exp = parseInt(expStr, 10);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = crypto.createHmac("sha256", `${cfg.panelKey}\0${cfg.relayKey}`)
    .update(`tg-panel-csrf-v1\n${expStr}.${nonce}`)
    .digest("base64url");
  return safeEqual(mac, expected);
}

// ---- Live 5-Stage Doctor Diagnostics (used by both `--doctor` CLI and Web Panel `?doctor=1`) ----
function fetchTraceIp(family, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const req = https.request({
      hostname: "www.cloudflare.com",
      port: 443,
      path: "/cdn-cgi/trace",
      method: "GET",
      family,
      signal: AbortSignal.timeout(timeoutMs),
      rejectUnauthorized: true,
      headers: { "User-Agent": `TunnelGosha-Doctor/${VERSION}` }
    }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { if (body.length < 2048) body += chunk; });
      res.on("end", () => {
        const ip = /^ip=(.+)$/m.exec(body)?.[1].trim();
        resolve(net.isIP(ip) === family ? ip : "");
      });
      res.on("error", () => resolve(""));
    });
    req.on("error", () => resolve(""));
    req.end();
  });
}

function probeHttp(cfg, outbound, { path, headers, body, method, relayAuth = true, headersOnly = false, readLimit = 0, signal: scanSignal }) {
  return new Promise((resolve) => {
    const transport = cfg.upstreamIsHttps ? https : http;
    const deadline = AbortSignal.timeout(7000);
    const signal = scanSignal ? AbortSignal.any([scanSignal, deadline]) : deadline;
    const req = transport.request({
      protocol: cfg.upstreamUrl.protocol,
      hostname: cfg.upstreamHost,
      port: cfg.upstreamPort,
      path,
      method: method || (body ? "POST" : "GET"),
      agent: outbound.agent,
      signal,
      tgSignal: signal,
      headers: {
        Host: cfg.upstreamHostHeader,
        ...(relayAuth ? { "X-TunnelGosha-Auth": cfg.relayKey, "X-TunnelGosha-Host": cfg.publicDomains[0] } : {}),
        "User-Agent": `TunnelGosha-Doctor/${VERSION}`,
        ...headers
      }
    }, (res) => {
      res.on("error", () => resolve({ status: 0 }));
      if (headersOnly) {
        resolve({ status: res.statusCode || 0 });
        res.destroy();
        return;
      }
      const chunks = [];
      let saved = 0;
      res.on("data", (chunk) => {
        if (saved >= readLimit) return;
        const part = chunk.subarray(0, readLimit - saved);
        chunks.push(part);
        saved += part.length;
      });
      res.on("end", () => {
        resolve({ status: res.statusCode || 0, headers: res.headers, text: Buffer.concat(chunks, saved).toString("utf8") });
      });
    });
    req.on("error", () => resolve({ status: 0 }));
    req.end(body);
  });
}

async function probeUpstreamWs(cfg, outbound, sessionToken, carrier, scanSignal) {
  const deadline = AbortSignal.timeout(7000);
  const signal = scanSignal ? AbortSignal.any([scanSignal, deadline]) : deadline;
  let socket;
  try {
    socket = await outbound.connect({ signal });
    return await new Promise((resolve) => {
      const wsKey = crypto.randomBytes(16).toString("base64");
      const accept = crypto.createHash("sha1").update(wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
      const protocol = carrier === "websocket-lanes" ? `tproxy-lane-v1.${sessionToken}.1` : `tproxy-v1.${sessionToken}`;
      let buf = Buffer.alloc(0);
      const fail = () => finish(false, 0);
      function finish(ok, status) {
        signal.removeEventListener("abort", fail);
        resolve({ ok, status });
      }
      signal.addEventListener("abort", fail, { once: true });
      socket.once("close", fail);
      socket.once("error", fail);
      socket.on("data", (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        const end = buf.indexOf("\r\n\r\n");
        if (end === -1 && buf.length <= MAX_WS_HEADER_BYTES) return;
        if (end === -1 || end + 4 > MAX_WS_HEADER_BYTES) return fail();
        const header = buf.toString("latin1", 0, end);
        const status = Number(/^HTTP\/1\.[01] (\d{3})\b/.exec(header)?.[1] || 0);
        const gotAccept = /^Sec-WebSocket-Accept:[ \t]*([^\r\n]+)$/im.exec(header)?.[1].trim();
        finish(status === 101 && gotAccept === accept, status);
      });
      if (signal.aborted || socket.destroyed) return fail();
      socket.write([
        `GET ${cfg.wsPath} HTTP/1.1`,
        `Host: ${cfg.upstreamHostHeader}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Key: ${wsKey}`,
        "Sec-WebSocket-Version: 13",
        `Sec-WebSocket-Protocol: ${protocol}`,
        `X-TunnelGosha-Auth: ${cfg.relayKey}`,
        `X-TunnelGosha-Host: ${cfg.publicDomains[0]}`,
        "", ""
      ].join("\r\n"));
      socket.resume();
    });
  } catch (_) {
    return { ok: false, status: 0 };
  } finally {
    socket?.destroy();
  }
}

async function probeStages(cfg, outbound, { signal, stopAtHttps = false } = {}) {
  const checks = [];
  const cap = crypto.createHmac("sha256", Buffer.from(cfg.proxySecret, "hex"))
    .update("tdesktop-web-proxy-bridge-v1\n" + cfg.publicDomains[0]).digest("base64url");
  const knownCarrier = (value) => ["websocket", "websocket-lanes", "https"].includes(value) ? value : "";
  const token = (value) => typeof value === "string" && /^[A-Za-z0-9._~-]{1,4096}$/.test(value) ? value : "";
  let started = Date.now();
  const bridge = await probeHttp(cfg, outbound, { path: `/?bridge=${encodeURIComponent(cap)}`, readLimit: 65536, signal });
  const bootstrap = token(bridge.text?.match(/bootstrap="([^"]+)"/)?.[1]);
  const s2 = {
    ok: bridge.status === 200 && !!bootstrap, status: bridge.status, ms: Date.now() - started,
    carrier: knownCarrier(bridge.text?.match(/carrierMode="([^"]+)"/)?.[1])
  };
  checks.push(s2);
  if (!s2.ok) return checks;

  started = Date.now();
  const hello = Buffer.from([0x10, 0, 0, 0, 0, 0, 0, 1, 1]);
  const session = await probeHttp(cfg, outbound, {
    path: cfg.sessionPath,
    body: hello,
    signal,
    headers: { Authorization: `Bearer ${bootstrap}`, "Content-Type": "application/octet-stream", "Content-Length": hello.length }
  });
  const sessionToken = token(session.headers?.["x-session-token"]);
  const s3 = {
    ok: session.status === 200 && !!sessionToken, status: session.status, ms: Date.now() - started,
    carrier: knownCarrier(session.headers?.["x-carrier-mode"]) || s2.carrier
  };
  checks.push(s3);
  if (!s3.ok) return checks;
  const releaseHttps = async () => {
    // Release the temporary HTTPS session so a range scan does not leave live sessions behind.
    await probeHttp(cfg, outbound, {
      path: cfg.sessionPath, method: "DELETE", headers: { Authorization: `Bearer ${sessionToken}` },
      signal: AbortSignal.timeout(1500)
    }).catch(() => {});
  };
  if (stopAtHttps && (cfg.relayTransport === "hop" || (s3.carrier === "https" && cfg.relayTransport === "ws"))) {
    if (s3.carrier === "https") await releaseHttps();
    return checks;
  }

  started = Date.now();
  let mode;
  if (cfg.relayTransport !== "ws") {
    const relay = createRelayCarrier(cfg);
    try {
      mode = await relay.probe(cfg.relayTransport, cfg.publicDomains[0], { token: sessionToken, lane: 0 }, signal);
    } finally {
      relay.destroy();
      if (s3.carrier === "https") await releaseHttps();
    }
  }
  if (mode || !["ws", "auto"].includes(cfg.relayTransport)) {
    checks.push({ ok: !!mode, testedTransport: mode || cfg.relayTransport, ms: Date.now() - started });
  } else {
    const s4 = await probeUpstreamWs(cfg, outbound, sessionToken, s3.carrier, signal);
    checks.push({ ...s4, testedTransport: "ws", ms: Date.now() - started });
  }
  return checks;
}

async function verifyScanIp(cfg, address, signal, requireHttpsReply = false) {
  const route = { ...cfg, upstreamIp: address, upstreamFamily: String(net.isIP(address)) };
  const outbound = createOutbound(route);
  try {
    if (!cfg.proxySecret) {
      if (requireHttpsReply) {
        const options = { path: route.upstreamUrl.pathname, relayAuth: false, signal };
        let { status } = await probeHttp(route, outbound, { ...options, method: "HEAD" });
        if (status === 405 || status === 501) {
          ({ status } = await probeHttp(route, outbound, { ...options, method: "GET", headersOnly: true }));
        }
        return status >= 200 && status < 400 ? "https" : null;
      }
      const socket = await outbound.connect({ signal });
      socket.destroy();
      return "tls";
    }
    const stages = await probeStages(route, outbound, { signal, stopAtHttps: true });
    if (!stages.every(({ ok }) => ok)) return null;
    if (stages.length === 3) return stages[2].testedTransport === "ws" ? "websocket" : stages[2].testedTransport;
    if (stages.length === 2 && route.relayTransport === "hop") return "bootstrap";
    return stages[1]?.carrier === "https" ? "https" : null;
  } finally {
    outbound.destroy();
  }
}

function formatRange([min, max]) {
  return min === max ? String(min) : `${min}-${max}`;
}

function outboundEnv(cfg) {
  return {
    UPSTREAM_DNS_MODE: cfg.upstreamDnsMode,
    UPSTREAM_DNS: cfg.upstreamDns.join(","),
    UPSTREAM_DOH: cfg.upstreamDoh?.href || "",
    UPSTREAM_DOH_IP: cfg.upstreamDohIp,
    UPSTREAM_IPS: cfg.upstreamIps.join(","),
    UPSTREAM_PROXY: cfg.upstreamProxy?.value || "",
    TLS_FRAGMENT_MODE: cfg.tlsFragmentMode,
    TLS_FRAGMENT_LEN: formatRange(cfg.tlsFragmentLen),
    TLS_FRAGMENT_DELAY_MS: formatRange(cfg.tlsFragmentDelayMs)
  };
}

function dpiStrategies(cfg) {
  const direct = { ...cfg, relayTransport: "ws", upstreamIp: "", upstreamDnsMode: "system", upstreamProxy: null, tlsFragmentMode: "off" };
  const strategies = [];
  const add = (id, labelEn, labelFa, tuning, baseline = direct) => strategies.push({ id, labelEn, labelFa, route: { ...baseline, ...tuning } });
  add("direct4", "Direct IPv4", "اتصال مستقیم IPv4", { upstreamFamily: "4" });
  add("direct6", "Direct IPv6", "اتصال مستقیم IPv6", { upstreamFamily: "6" });
  if (cfg.upstreamIsHttps) {
    add("tls-record", "Direct + TLS record split", "اتصال مستقیم + تقسیم رکورد TLS", {
      tlsFragmentMode: "tls-record", tlsFragmentLen: [8, 16], tlsFragmentDelayMs: [2, 5]
    });
    add("both", "Direct + TLS record / TCP split", "اتصال مستقیم + تقسیم TLS و TCP", {
      tlsFragmentMode: "both", tlsFragmentLen: [4, 10], tlsFragmentDelayMs: [3, 8]
    });
  }
  if (cfg.upstreamDns.length) add("custom", "Custom DNS", "DNS سفارشی", { upstreamDnsMode: "custom" });
  if (cfg.upstreamDoh) add("doh", "DNS over HTTPS", "DNS روی HTTPS", { upstreamDnsMode: "doh" });
  if (cfg.upstreamIps.some((ip) => cfg.upstreamFamily === "auto" || net.isIP(ip) === Number(cfg.upstreamFamily))) {
    add("pool", "Clean IP pool", "مجموعه آی‌پی تمیز", { upstreamDnsMode: "pool" });
  }
  if (cfg.upstreamIp) add("pinned", "Pinned upstream IP", "آی‌پی ثابت بالادست", { upstreamIp: cfg.upstreamIp });
  if (cfg.upstreamProxy) add("proxy", "Configured outbound proxy", "پروکسی خروجی فعلی", { relayTransport: "ws" }, cfg);
  if (cfg.upstreamIsHttps && cfg.proxySecret) {
    const pool = cfg.upstreamIps.some((ip) => cfg.upstreamFamily === "auto" || net.isIP(ip) === Number(cfg.upstreamFamily));
    add("h2-mux", pool ? "HTTP/2 + IP pool" : "HTTP/2 + system DNS", pool ? "HTTP/2 با مجموعهٔ آی‌پی" : "HTTP/2 با DNS سیستم",
      { relayTransport: "h2-mux", upstreamDnsMode: pool ? "pool" : "system" });
    add("http-relay", cfg.upstreamDoh ? "HTTP/1.1 relay + DoH" : "HTTP/1.1 relay + system DNS",
      cfg.upstreamDoh ? "رلهٔ HTTP/1.1 با DoH" : "رلهٔ HTTP/1.1 با DNS سیستم",
      { relayTransport: "http-relay", upstreamDnsMode: cfg.upstreamDoh ? "doh" : "system" });
    if (cfg.relayHopUrl) add("hop", "Encrypted HTTPS hop", "واسط رمزنگاری‌شدهٔ HTTPS", { relayTransport: "hop" }, cfg);
  }
  return strategies;
}

function dpiUpdates(cfg, id) {
  const route = dpiStrategies(cfg).find((strategy) => strategy.id === id)?.route;
  if (!route) throw new Error("No matching strategy.");
  const settings = outboundEnv(route);
  return {
    UPSTREAM_FAMILY: route.upstreamFamily, UPSTREAM_IP: route.upstreamIp, UPSTREAM_DNS_MODE: route.upstreamDnsMode,
    RELAY_TRANSPORT: route.relayTransport,
    UPSTREAM_PROXY: settings.UPSTREAM_PROXY, TLS_FRAGMENT_MODE: settings.TLS_FRAGMENT_MODE,
    TLS_FRAGMENT_LEN: settings.TLS_FRAGMENT_LEN, TLS_FRAGMENT_DELAY_MS: settings.TLS_FRAGMENT_DELAY_MS,
    ...(route.upstreamDnsMode === "custom" ? { UPSTREAM_DNS: settings.UPSTREAM_DNS } : {}),
    ...(route.upstreamDnsMode === "doh" ? { UPSTREAM_DOH: settings.UPSTREAM_DOH, UPSTREAM_DOH_IP: settings.UPSTREAM_DOH_IP } : {}),
    ...(route.upstreamDnsMode === "pool" ? { UPSTREAM_IPS: settings.UPSTREAM_IPS } : {})
  };
}

export async function runAutoDpiTest(cfg) {
  const protocol = cfg.upstreamIsHttps ? "TLS" : "TCP";
  const strategies = await Promise.all(dpiStrategies(cfg).map(async ({ id, labelEn, labelFa, route }) => {
    const literalFamily = net.isIP(route.upstreamHost);
    if ((id === "direct4" || id === "direct6") && literalFamily && literalFamily !== Number(route.upstreamFamily)) {
      return { id, labelEn, labelFa, ok: false, status: "Address family unavailable", ms: 0 };
    }
    const started = performance.now();
    const outbound = createOutbound(route);
    let ok = false;
    let status = `${protocol} connection failed`;
    try {
      if (cfg.proxySecret) {
        const stages = await probeStages(route, outbound);
        const last = stages.at(-1);
        ok = stages.length === 3 && last.ok;
        status = ok ? (last.testedTransport === "ws" ? `${cfg.upstreamIsHttps ? "WSS" : "WS"} 101` : `${last.testedTransport} ACK / cursor`) :
          `Stage ${stages.length + 1} failed${last.status ? ` (HTTP ${last.status})` : ""}`;
      } else {
        const socket = await outbound.connect();
        socket.destroy();
        ok = true;
        status = cfg.upstreamIsHttps ? "TLS verified" : "TCP reachable (HTTP test mode)";
      }
    } catch (_) {
      // Never include raw errors (DNS, proxy, TLS, or HTTP details) in the report.
    } finally {
      outbound.destroy();
    }
    return { id, labelEn, labelFa, ok, status, ms: Math.round(performance.now() - started) };
  }));
  const recommendation = strategies.filter(({ ok }) => ok).sort((a, b) => a.ms - b.ms)[0] ?? null;
  return { protocol: cfg.proxySecret ? "Bridge / Session / Relay" : protocol, strategies, recommendation };
}

export async function runDoctor(cfg, opts = {}) {
  const skipExternalTrace = !!opts.skipExternalTrace || cfg.mitmMode === "local";
  const domain = cfg.publicDomains[0];
  const checks = [];

  // 1. DNS & Cloudflare Orange-Cloud Detection
  let dnsIps = [];
  let orangeCloud = false;
  try {
    const records = await dns.promises.lookup(domain, { all: true });
    dnsIps = records.map((r) => r.address);
    orangeCloud = dnsIps.some(isCloudflareIpv4);
    checks.push({
      id: "dns",
      ok: dnsIps.length > 0 && !orangeCloud,
      labelEn: `DNS (${domain})`,
      labelFa: `DNS دامنه (${domain})`,
      detailEn: orangeCloud
        ? "Resolves to Cloudflare. Switch DNS to gray cloud (DNS-only)."
        : "Resolves outside the detected Cloudflare ranges.",
      detailFa: orangeCloud
        ? "به کلودفلر اشاره دارد. ابر را خاکستری (DNS-only) کنید."
        : "نشانی خارج از محدوده‌های شناسایی‌شدهٔ کلودفلر است."
    });
  } catch {
    checks.push({
      id: "dns",
      ok: false,
      labelEn: `DNS (${domain})`,
      labelFa: `DNS دامنه (${domain})`,
      detailEn: "DNS lookup failed.",
      detailFa: "جستجوی DNS ناموفق بود."
    });
  }

  // 2. Outbound IPs toward Cloudflare (helps prevent RELAY_IP IPv4/IPv6 mismatch!)
  if (!skipExternalTrace) {
    const [outV4, outV6] = await Promise.all([fetchTraceIp(4), fetchTraceIp(6)]);
    checks.push({
      id: "egress_ip",
      ok: !!(outV4 || outV6),
      labelEn: "Outbound IP toward Cloudflare",
      labelFa: "آی‌پی خروجی سمت کلودفلر (برای RELAY_IP)",
      detailEn: `IPv4: ${outV4 ? "reachable" : "unavailable"} | IPv6: ${outV6 ? "reachable" : "unavailable"}`,
      detailFa: `IPv4: ${outV4 ? "در دسترس" : "ناموجود"} | IPv6: ${outV6 ? "در دسترس" : "ناموجود"}`
    });
  }

  // 3. Stage 2 -> Stage 3 -> Stage 4 live protocol test against upstream ProxyGosha
  if (!cfg.proxySecret) {
    if (cfg.relayTransport !== "ws") {
      const relay = createRelayCarrier(cfg);
      const modes = cfg.relayTransport === "auto" ? ["h2-mux", "http-relay"] : [cfg.relayTransport];
      const advertised = (await Promise.all(modes.map(async (mode) => await relay.capabilities(mode, domain) ? mode : null))).filter(Boolean);
      relay.destroy();
      checks.push({
        id: "relay-capabilities", ok: advertised.length > 0,
        labelEn: "Relay capability check", labelFa: "بررسی قابلیت رله",
        detailEn: advertised.length ? `Advertised: ${advertised.join(", ")}; no session tested.` : "No supported HTTP carrier reported.",
        detailFa: advertised.length ? `قابلیت‌ها: ${advertised.join("، ")}؛ نشستی آزمایش نشد.` : "حامل HTTP پشتیبانی‌شده‌ای گزارش نشد."
      });
    }
    checks.push({
      id: "bridge",
      ok: false,
      labelEn: "Live Bridge / Session / Relay Test",
      labelFa: "تست زندهٔ صفحهٔ اتصال، نشست و رله",
      detailEn: "Set PROXY_SECRET in .env to run full end-to-end Stage 2–4 verification.",
      detailFa: "برای اجرای تست کامل مراحل ۲ تا ۴، مقدار PROXY_SECRET را در فایل .env تنظیم کنید."
    });
  } else {
    const outbound = createOutbound(cfg);
    let stages;
    try {
      stages = await probeStages(cfg, outbound);
    } finally {
      outbound.destroy();
    }
    const [s2, s3, s4] = stages;
    checks.push({
      id: "stage2",
      ok: s2.ok,
      labelEn: "Stage 2: ProxyGosha Bridge Handshake",
      labelFa: "مرحله ۲: هندشیک Bridge با ProxyGosha",
      detailEn: s2.ok
        ? `OK (${s2.ms} ms, carrier=${s2.carrier || "-"})`
        : `FAIL (${s2.status ? `HTTP ${s2.status}; check RELAY_KEY, RELAY_DOMAIN, RELAY_IP, or PROXY_SECRET` : "upstream unavailable; run Auto-DPI"})`,
      detailFa: s2.ok
        ? `موفق (${s2.ms} میلی‌ثانیه، حامل=${s2.carrier || "-"})`
        : `ناموفق (وضعیت ${s2.status || "خطا"} — صفحه پوششی برگشت؛ RELAY_KEY، RELAY_DOMAIN، RELAY_IP یا PROXY_SECRET را چک کنید)`
    });

    if (s3) {
      checks.push({
        id: "stage3",
        ok: s3.ok,
        labelEn: "Stage 3: Session Bootstrap",
        labelFa: "مرحله ۳: ساخت نشست (/api/v1/session)",
        detailEn: s3.ok ? `OK (${s3.ms} ms, carrier=${s3.carrier})` : `FAIL (HTTP ${s3.status || "err"})`,
        detailFa: s3.ok ? `موفق (${s3.ms} میلی‌ثانیه، حامل=${s3.carrier})` : `ناموفق (${s3.status || "خطا"})`
      });

      if (s4) {
        const ws = s4.testedTransport === "ws";
        checks.push({
          id: "stage4",
          ok: s4.ok,
          labelEn: ws ? "Stage 4: WebSocket Upgrade (101)" : `Stage 4: Relay (${s4.testedTransport})`,
          labelFa: ws ? "مرحله ۴: اتصال WebSocket (کد 101)" : `مرحله ۴: رله (${s4.testedTransport})`,
          detailEn: s4.ok ? `OK (${s4.ms} ms, ${ws ? "101 Switching Protocols" : "ACK and cursor verified"})` : `FAIL (${s4.status ? `HTTP ${s4.status}` : "rejected or unavailable"})`,
          detailFa: s4.ok ? `موفق (${s4.ms} میلی‌ثانیه، ${ws ? "101 Switching Protocols" : "تأیید شمارهٔ ارسال و دریافت"})` : `ناموفق (${s4.status ? `HTTP ${s4.status}` : "رد شد"})`
        });
      }
    }
  }

  return {
    ok: checks.every((c) => c.ok),
    domain,
    relayTransport: cfg.relayTransport,
    legacyTlsMode: cfg.upstreamIsHttps ? cfg.tlsFragmentMode : "off",
    checks
  };
}

// ---- Optional Zero-JS Glassmorphism Web Panel (served ONLY at /<PANEL_KEY>) ----
const PANEL_CSS = `*,*::before,*::after{box-sizing:border-box}html{scroll-behavior:smooth;color-scheme:dark}body{margin:0;min-height:100vh;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Tahoma,sans-serif;color:#e6eefb;line-height:1.7;background:radial-gradient(820px circle at 10% 4%,rgba(56,189,248,.22),transparent 56%),radial-gradient(760px circle at 90% 8%,rgba(129,140,248,.22),transparent 56%),radial-gradient(680px circle at 50% 98%,rgba(16,185,129,.15),transparent 58%),linear-gradient(155deg,#030712 0%,#0b132b 48%,#060e1f 100%);background-attachment:fixed;overflow-x:hidden}.shell{padding:clamp(10px,2.4vw,20px) clamp(10px,2.6vw,18px) 48px}main{max-width:920px;margin:0 auto}.topbar{position:sticky;top:10px;z-index:40;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;background:rgba(12,19,36,.78);backdrop-filter:blur(24px) saturate(170%);-webkit-backdrop-filter:blur(24px) saturate(170%);border:1px solid rgba(148,163,184,.22);border-radius:16px;padding:9px 12px;margin-bottom:18px;box-shadow:0 16px 40px rgba(2,6,23,.52),inset 0 1px 0 rgba(255,255,255,.1)}.nav-group{display:flex;align-items:center;flex-wrap:wrap;gap:7px}.navbtn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:38px;padding:7px 13px;border-radius:10px;font-size:13px;font-weight:600;text-decoration:none;background:rgba(255,255,255,.06);color:#e2e8f0;border:1px solid rgba(148,163,184,.24);cursor:pointer;user-select:none;transition:background .18s ease,border-color .18s ease,box-shadow .18s ease,transform .15s ease}.navbtn:hover{background:rgba(56,189,248,.18);border-color:rgba(125,211,252,.48);color:#fff;transform:translateY(-1px);box-shadow:0 6px 18px rgba(14,165,233,.18)}.navbtn:active{transform:translateY(0)}.navbtn-pri{background:linear-gradient(135deg,rgba(14,165,233,.22),rgba(99,102,241,.22));color:#e0f2fe;border-color:rgba(56,189,248,.42)}.navbtn-pri:hover{background:linear-gradient(135deg,rgba(14,165,233,.34),rgba(99,102,241,.32));border-color:rgba(125,211,252,.65)}nav.lang{display:inline-flex;align-items:center;gap:3px;padding:3px;border-radius:11px;background:rgba(2,6,23,.52);border:1px solid rgba(148,163,184,.2);font-size:12.5px}nav.lang label{cursor:pointer;padding:5px 12px;border-radius:8px;color:#93c5fd;font-weight:600;user-select:none;transition:background .18s,color .18s}#l-en:checked~.shell nav.lang label[for=l-en],#l-fa:checked~.shell nav.lang label[for=l-fa]{background:linear-gradient(135deg,rgba(14,165,233,.32),rgba(99,102,241,.32));color:#f0f9ff;box-shadow:0 2px 10px rgba(56,189,248,.22);font-weight:700}#l-fa:checked~.shell main{direction:rtl;font-family:Tahoma,system-ui,sans-serif}.gcard{background:rgba(14,22,40,.64);backdrop-filter:blur(24px) saturate(175%);-webkit-backdrop-filter:blur(24px) saturate(175%);border:1px solid rgba(148,163,184,.2);border-radius:20px;padding:clamp(15px,2.6vw,22px);margin:15px 0;box-shadow:0 22px 54px rgba(2,6,23,.55),inset 0 1px 0 rgba(255,255,255,.1)}.gcard-hero{background:linear-gradient(135deg,rgba(14,165,233,.16) 0%,rgba(99,102,241,.16) 52%,rgba(16,185,129,.11) 100%),rgba(14,22,40,.72);border-color:rgba(125,211,252,.28)}.gcard-ok{background:rgba(6,78,59,.42);border-color:rgba(52,211,153,.4);border-inline-start:4px solid #34d399}.gcard-warn{background:rgba(120,53,15,.42);border-color:rgba(251,191,36,.42);border-inline-start:4px solid #fbbf24}.gtitle{font-size:clamp(20px,3.2vw,26px);font-weight:800;margin:0 0 8px;letter-spacing:-.02em;background:linear-gradient(90deg,#f8fafc 0%,#7dd3fc 52%,#c7d2fe 100%);-webkit-background-clip:text;background-clip:text;color:transparent}.gsec{font-size:15.5px;font-weight:750;color:#f1f5f9;margin:0 0 10px;display:flex;align-items:center;flex-wrap:wrap;gap:8px}.gsec-sub{margin-top:22px;padding-top:16px;border-top:1px solid rgba(148,163,184,.18)}.muted{color:#94a3b8;font-size:13px}.gbadge{display:inline-flex;align-items:center;font-size:11.5px;font-weight:650;padding:3px 10px;border-radius:999px;background:rgba(148,163,184,.14);border:1px solid rgba(148,163,184,.26);color:#e2e8f0}.gbadge-ok{background:rgba(16,185,129,.18);border-color:rgba(52,211,153,.45);color:#a7f3d0}.gbadge-cyan{background:rgba(14,165,233,.18);border-color:rgba(56,189,248,.45);color:#bae6fd}.hero-route{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px;padding:6px 11px;border-radius:11px;background:rgba(2,6,23,.48);border:1px solid rgba(148,163,184,.18);font-size:12.5px;color:#cbd5e1}.kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px;margin:14px 0}.kpi{background:rgba(10,17,34,.68);backdrop-filter:blur(16px);border:1px solid rgba(148,163,184,.2);border-radius:15px;padding:13px 15px;box-shadow:inset 0 1px 0 rgba(255,255,255,.07);transition:border-color .18s ease,transform .15s ease}.kpi:hover{border-color:rgba(125,211,252,.38);transform:translateY(-1px)}.kpi-lbl{font-size:11.5px;color:#7dd3fc;font-weight:650;letter-spacing:.01em}.kpi-val{font-size:19px;font-weight:800;color:#f8fafc;margin-top:3px;direction:ltr;text-align:start;font-variant-numeric:tabular-nums}#l-fa:checked~.shell .kpi-val{text-align:end}.kpi-sub{font-size:11.5px;color:#94a3b8;margin-top:2px}.fgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px;margin:12px 0;align-items:end}.ffield{min-width:0;display:flex;flex-direction:column}.ffield>label{display:block;font-size:13px;font-weight:650;color:#d6e2f5;margin-bottom:6px;line-height:1.4}.ffield-inline{display:flex;align-items:stretch;gap:8px;min-width:0}.ffield-inline select{flex:1 1 auto;min-width:0}.ffield select,.ffield input[type=text],.ffield input[type=password],textarea{width:100%;min-height:44px;padding:9px 13px;border-radius:11px;border:1px solid rgba(148,163,184,.28);background:rgba(5,10,24,.78);color:#f1f5f9;font-size:13.5px;font-family:inherit;box-shadow:inset 0 1px 2px rgba(0,0,0,.35);transition:border-color .18s ease,box-shadow .18s ease,background-color .18s ease}.ffield select:hover,.ffield input[type=text]:hover,.ffield input[type=password]:hover,textarea:hover{border-color:rgba(148,163,184,.5);background:rgba(8,14,32,.88)}.ffield select:focus,.ffield input[type=text]:focus,.ffield input[type=password]:focus,textarea:focus{outline:none;border-color:#38bdf8;box-shadow:0 0 0 3px rgba(56,189,248,.22),inset 0 1px 2px rgba(0,0,0,.25);background:rgba(7,13,30,.95)}.ffield input[type=text]::placeholder,.ffield input[type=password]::placeholder,textarea::placeholder{color:#64748b;opacity:1}.ffield input[type=text],.ffield input[type=password],textarea,code{direction:ltr;text-align:left;font-family:ui-monospace,Consolas,'SFMono-Regular',monospace;font-size:12.5px}.ffield select{appearance:none;-webkit-appearance:none;cursor:pointer;padding-inline-end:36px;background-image:linear-gradient(45deg,transparent 50%,#7dd3fc 50%),linear-gradient(135deg,#7dd3fc 50%,transparent 50%);background-position:calc(100% - 18px) 50%,calc(100% - 13px) 50%;background-size:5px 5px,5px 5px;background-repeat:no-repeat}#l-fa:checked~.shell .ffield select{background-position:13px 50%,18px 50%}.ffield select option{background:#0f172a;color:#f1f5f9}.ffield-chk{align-self:end}.chk-card{display:flex;align-items:flex-start;gap:11px;min-height:44px;padding:10px 13px;border-radius:11px;border:1px solid rgba(148,163,184,.26);background:rgba(5,10,24,.7);cursor:pointer;transition:border-color .18s ease,background-color .18s ease,box-shadow .18s ease}.chk-card:hover{border-color:rgba(148,163,184,.5);background:rgba(12,20,40,.82)}.chk-card:has(input:checked){border-color:rgba(251,113,133,.58);background:rgba(136,19,55,.24);box-shadow:0 0 0 3px rgba(244,63,94,.14)}.chk-copy{display:flex;flex-direction:column;gap:2px;min-width:0}.chk-title{font-size:13px;font-weight:650;color:#e2e8f0;line-height:1.35}.chk-sub{font-size:12px;color:#94a3b8;line-height:1.45}.chk-inline{display:inline-flex;align-items:center;gap:8px;padding:4px 10px;margin-inline-start:6px;border-radius:9px;border:1px solid rgba(148,163,184,.26);background:rgba(5,10,24,.65);color:#e2e8f0;font-weight:600;cursor:pointer;vertical-align:middle}.chk-card input[type=checkbox],.chk-inline input[type=checkbox]{appearance:none;-webkit-appearance:none;flex:none;width:19px;height:19px;margin:1px 0 0;border-radius:6px;border:1.5px solid rgba(148,163,184,.55);background:rgba(2,6,23,.85);display:inline-grid;place-items:center;cursor:pointer;transition:background .16s ease,border-color .16s ease,box-shadow .16s ease}.chk-card input[type=checkbox]:checked,.chk-inline input[type=checkbox]:checked{background:linear-gradient(135deg,#f43f5e,#fb923c);border-color:#fda4af;box-shadow:0 2px 10px rgba(244,63,94,.32)}.chk-card input[type=checkbox]:checked::after,.chk-inline input[type=checkbox]:checked::after{content:"";width:5px;height:9px;border:solid #fff;border-width:0 2px 2px 0;transform:translateY(-1px) rotate(45deg)}.chk-card input[type=checkbox]:focus-visible,.chk-inline input[type=checkbox]:focus-visible{outline:2px solid #38bdf8;outline-offset:2px}textarea.one{min-height:42px;height:42px;resize:none;user-select:all;-webkit-user-select:all;padding:9px 12px}.link-item{background:rgba(4,9,22,.52);border:1px solid rgba(148,163,184,.18);border-radius:14px;padding:12px 14px;margin:10px 0}.gcard .gcard{margin:0 0 12px;padding:12px 15px;border-radius:13px;box-shadow:none}code{background:rgba(56,189,248,.13);color:#7dd3fc;padding:2px 7px;border-radius:6px;border:1px solid rgba(56,189,248,.18);overflow-wrap:anywhere}a.btn,button.btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:46px;text-align:center;background:linear-gradient(135deg,#0284c7 0%,#3b82f6 50%,#6366f1 100%);color:#fff;text-decoration:none;padding:11px 18px;border-radius:12px;margin:10px 0 4px;font-weight:750;border:1px solid rgba(125,211,252,.35);cursor:pointer;font-family:inherit;font-size:14px;letter-spacing:.01em;box-shadow:0 10px 26px rgba(37,99,235,.32),inset 0 1px 0 rgba(255,255,255,.24);transition:transform .16s ease,box-shadow .18s ease,filter .18s ease}a.btn:hover,button.btn:hover{filter:brightness(1.06);transform:translateY(-1px);box-shadow:0 14px 32px rgba(56,189,248,.38),inset 0 1px 0 rgba(255,255,255,.3)}a.btn:active,button.btn:active{transform:translateY(0)}a.btn:focus-visible,button.btn:focus-visible,.navbtn:focus-visible{outline:2px solid #7dd3fc;outline-offset:2px}.tscroll{overflow-x:auto;-webkit-overflow-scrolling:touch;margin-top:8px;border-radius:12px;border:1px solid rgba(148,163,184,.16);background:rgba(4,9,22,.48)}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:10px 12px;border-bottom:1px solid rgba(148,163,184,.14);text-align:start;vertical-align:middle}thead th,tr:first-child th{background:rgba(30,41,59,.62);color:#cbd5e1;font-weight:700;font-size:12px}tbody tr:last-child td,tr:last-child td{border-bottom:0}.ok{color:#34d399;font-weight:700}.bad{color:#fb7185;font-weight:700}.bottom-nav{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-top:20px;padding-top:14px;border-top:1px solid rgba(148,163,184,.18)}footer.credit{margin:28px 0 8px;text-align:center;font-size:12px;color:rgba(203,213,225,.58);direction:ltr}@media(max-width:740px){.fgrid{grid-template-columns:1fr}.kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.topbar{top:6px;padding:8px 10px}}@media(max-width:460px){.topbar{justify-content:center}.nav-group{justify-content:center;width:100%}.navbtn{flex:1 1 auto;font-size:12.5px;padding:7px 10px}.ffield-inline{flex-wrap:wrap}.ffield-inline .scan-launch{width:100%}.bottom-nav{justify-content:center}}.fa{display:none}#l-fa:checked~.shell span.fa{display:inline}#l-fa:checked~.shell a.navbtn.fa{display:inline-flex}#l-fa:checked~.shell a.btn.fa{display:flex}#l-fa:checked~.shell div.fa,#l-fa:checked~.shell p.fa,#l-fa:checked~.shell form.fa{display:block}#l-en:checked~.shell .fa,#l-fa:checked~.shell .en{display:none!important}`;

function bi(en, fa) {
  return `<span class="en">${en}</span><span class="fa">${fa}</span>`;
}

function renderAntiDpiFields(cfg, lang) {
  const fa = lang === "fa";
  const values = { ...outboundEnv(cfg), RELAY_TRANSPORT: cfg.relayTransport };
  const field = (key, title, control) => {
    const name = key.toLowerCase();
    const id = `p-${name}-${lang}`;
    return `<div class="ffield"><label for="${id}">${title} (${key})</label>${control(id, name)}</div>`;
  };
  const select = (key, title, modes, labels) => field(key, title, (id, name) => {
    const selHtml = `<select id="${id}" name="${name}">${modes.map((mode, i) => `<option value="${mode}"${values[key] === mode ? " selected" : ""}>${labels[i]}</option>`).join("")}</select>`;
    if (key === "UPSTREAM_DNS_MODE") {
      return `<div class="ffield-inline">${selHtml}<a class="scan-launch" href="?scanner=1${fa ? "&amp;lang=fa" : ""}" aria-haspopup="dialog">IP Scanner</a></div>`;
    }
    return selHtml;
  });
  const text = (key, title, placeholder, limit, value = values[key]) => field(key, title, (id, name) =>
    `<input type="text" spellcheck="false" id="${id}" name="${name}" value="${escapeHtml(value)}" placeholder="${placeholder}" maxlength="${limit}" dir="ltr">`);
  const hiddenDoh = !!cfg.upstreamDoh?.search;
  const transportLabels = fa ? ["وب‌سوکت", "خودکار", "چندجریانی HTTP/2", "رلهٔ HTTP/1.1", "واسط رمزنگاری‌شده"]
    : ["WebSocket", "Auto", "HTTP/2 multiplexing", "HTTP/1.1 relay", "Encrypted hop"];
  return `<div class="gsec gsec-sub">${fa ? "حامل بالادست" : "Upstream Transport"}</div>
<div class="fgrid">
  ${select("RELAY_TRANSPORT", fa ? "روش اتصال رله" : "Relay transport", RELAY_TRANSPORTS, transportLabels)}
  ${field("RELAY_HOP_URL", fa ? "نشانی HTTPS واسط" : "HTTPS hop endpoint", (id, name) =>
    `<input type="password" id="${id}" name="${name}" autocomplete="new-password" maxlength="2048" dir="ltr" placeholder="https://relay.example/path">`)}
  <div class="ffield ffield-chk"><label class="chk-inline"><input type="checkbox" name="clear_relay_hop_url" value="1"><span>${fa ? "حذف واسط HTTPS" : "Remove HTTPS hop"}</span></label></div>
</div>
<p class="muted">${cfg.relayHopUrl ? (fa ? "واسط تنظیم شده است؛ برای حفظ آن فیلد را خالی بگذارید." : "Hop configured; leave the field blank to keep it.") : (fa ? "واسط تنظیم نشده است." : "No hop configured.")}
  ${fa ? "حامل‌های HTTP به PROXY_DO نیاز دارند و از TLS عادی استفاده می‌کنند." : "HTTP carriers require PROXY_DO and use standard verified TLS."}</p>
<div class="gsec gsec-sub">${fa ? "تنظیمات ضد DPI و DNS" : "Anti-DPI &amp; DNS Settings"}</div>
<div class="fgrid">
  ${select("TLS_FRAGMENT_MODE", fa ? "تقسیم ClientHello" : "ClientHello fragmentation", TLS_FRAGMENT_MODES,
    fa ? ["خاموش", "نوشتن قطعه‌ای TCP", "تقسیم رکورد TLS", "هر دو"] : ["Off", "TCP writes", "TLS records", "Both"])}
  ${text("TLS_FRAGMENT_LEN", fa ? "اندازه قطعه (بایت)" : "Fragment length (bytes)", "4-12", 7)}
  ${text("TLS_FRAGMENT_DELAY_MS", fa ? "فاصله ارسال TCP (میلی‌ثانیه)" : "Delay between TCP writes (ms)", "2-8", 7)}
  ${select("UPSTREAM_DNS_MODE", fa ? "روش DNS بالادست" : "Upstream DNS mode", DNS_MODES,
    fa ? ["سیستم", "سفارشی / SmartDNS", "DNS روی HTTPS", "مجموعه آی‌پی تمیز"] : ["System", "Custom / SmartDNS", "DNS over HTTPS", "Clean IP pool"])}
  ${text("UPSTREAM_DNS", fa ? "سرورهای DNS سفارشی" : "Custom DNS servers", "178.22.122.100,185.51.200.2", 512)}
  ${text("UPSTREAM_DOH", fa ? "آدرس DoH" : "DoH endpoint", "https://dns.google/resolve", 2048, hiddenDoh ? "" : values.UPSTREAM_DOH)}
  ${text("UPSTREAM_DOH_IP", fa ? "آی‌پی ثابت DoH (اختیاری)" : "DoH endpoint IP (optional)", "1.1.1.1", 47)}
  ${text("UPSTREAM_IPS", fa ? "فهرست آی‌پی تمیز (حداکثر ۳۲)" : "Clean IP list (up to 32)", "104.16.132.229,104.16.133.229", 1536)}
  ${field("UPSTREAM_PROXY", fa ? "پروکسی خروجی" : "Outbound proxy", (id, name) =>
    `<input type="password" id="${id}" name="${name}" placeholder="socks5h://127.0.0.1:1080" autocomplete="new-password" maxlength="2048" dir="ltr">`)}
  <div class="ffield ffield-chk"><label class="chk-card"><input type="checkbox" name="clear_upstream_proxy" value="1"><span class="chk-copy"><span class="chk-title">${fa ? "حذف پروکسی خروجی" : "Remove outbound proxy"}</span><span class="chk-sub">${cfg.upstreamProxy ? (fa ? "پروکسی فعال است. برای حفظ آن، فیلد کنار را خالی بگذارید." : "Proxy active. Leave the field blank to keep it.") : (fa ? "پروکسی تنظیم نشده است." : "No proxy configured.")}</span></span></label></div>
</div>
<p class="muted" style="margin:6px 0 4px">${fa ? "آی‌پی ثابت UPSTREAM_IP بر روش DNS اولویت دارد. بررسی گواهی TLS همیشه فعال است." : "A pinned UPSTREAM_IP takes precedence over DNS mode. TLS certificate verification stays on."}</p>
${hiddenDoh ? `<p class="muted" style="margin:4px 0">${fa ? "آدرس DoH حاوی پارامتر خصوصی است؛ برای حفظ آن فیلد را خالی بگذارید." : "The DoH URL has private query parameters. Leave that field blank to keep it."} <label class="chk-inline"><input type="checkbox" name="clear_upstream_doh" value="1"><span>${fa ? "حذف آدرس DoH" : "Remove DoH endpoint"}</span></label></p>` : ""}`;
}

function renderDpiReport(report, csrf) {
  if (!report) return "";
  const winner = report.recommendation;
  return `<div class="gcard ${winner ? "gcard-ok" : "gcard-warn"}">
  <div class="gsec">${bi("Auto-DPI Strategy Benchmark", "آزمون روش‌های ضد DPI")}</div>
  <p class="muted">${bi("Live probe:", "بررسی زنده:")} ${escapeHtml(report.protocol)}</p>
  <div class="tscroll"><table><thead><tr><th>${bi("Strategy", "روش")}</th><th>${bi("Status", "وضعیت")}</th><th>${bi("Latency (ms)", "تاخیر (میلی‌ثانیه)")}</th></tr></thead>
  <tbody>${report.strategies.map((row) => `<tr><td>${bi(escapeHtml(row.labelEn), escapeHtml(row.labelFa))}</td><td class="${row.ok ? "ok" : "bad"}">${row.ok ? bi("OK", "موفق") : bi("FAIL", "ناموفق")} <code>${escapeHtml(row.status)}</code></td><td>${row.ms}</td></tr>`).join("")}</tbody></table></div>
  ${winner ? `<p>${bi("Recommended:", "پیشنهاد:")} <b>${bi(escapeHtml(winner.labelEn), escapeHtml(winner.labelFa))}</b></p>` : `<p>${bi("No strategy passed. Settings have not changed.", "هیچ روشی موفق نشد. تنظیمات تغییر نکرد.")}</p>`}
  ${report.ticket ? ["en", "fa"].map((lang) => `<form class="${lang}" method="POST" action="?save=1">
  <input type="hidden" name="lang" value="${lang}"><input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="dpi_ticket" value="${report.ticket}">
  <p class="muted">${lang === "fa" ? "اعمال مسیر پیشنهادی ممکن است آی‌پی ثابت یا پروکسی فعلی را حذف کند." : "Applying the winning route may clear the current pinned IP or outbound proxy."}</p>
  <button class="btn" type="submit">${lang === "fa" ? "اعمال زنده مسیر پیشنهادی" : "Apply Recommendation Live"}</button></form>`).join("") : ""}
</div>`;
}

function renderPanelHtml(cfg, stats, startedAt, lang, savedState, doctorResult, dpiResult, { scanner, formCfg = cfg } = {}) {
  const fa = lang === "fa";
  const csrf = issuePanelCsrf(cfg);
  const sel = (a, b) => (a === b ? " selected" : "");

  let banner = "";
  if (savedState === "ok") {
    banner = `<div class="gcard gcard-ok"><b>${bi("Settings applied live &amp; saved", "تنظیمات به‌صورت زنده اعمال و ذخیره شد")}</b> — ${bi(
      "New profile and upstream parameters are active immediately without disconnecting existing sessions.",
      "پروفایل و تنظیمات جدید همین لحظه بدون قطع نشست‌های فعال اعمال شدند."
    )}</div>`;
  } else if (savedState === "ok_mem") {
    banner = `<div class="gcard gcard-warn"><b>${bi("Applied live in RAM (env file read-only)", "به‌صورت زنده اعمال شد (فایل .env قابل نوشتن نبود)")}</b> — ${bi(
      "Active immediately until restart. Check /etc/tunnelgosha/.env permissions if you want persistence across restarts.",
      "تا زمان ری‌استارت بعدی فعال است؛ برای ذخیره دائمی دسترسی فایل .env را بررسی کنید."
    )}</div>`;
  } else if (savedState === "csrf" || savedState === "invalid") {
    banner = `<div class="gcard gcard-warn">${bi(
      "Invalid form input or expired CSRF token. Reload and try again.",
      "ورودی نامعتبر یا توکن فرم منقضی شده است. صفحه را رفرش کنید و دوباره امتحان کنید."
    )}</div>`;
  }

  const headerNav = `<a class="navbtn navbtn-pri en" href="?doctor=1">&#129658; Run 5-Stage Doctor</a>`
    + `<a class="navbtn navbtn-pri fa" href="?doctor=1&amp;lang=fa">&#129658; اجرای عیب‌یاب ۵ مرحله‌ای</a>`
    + `<a class="navbtn navbtn-pri en" href="?autodpi=1">Run Auto-DPI</a>`
    + `<a class="navbtn navbtn-pri fa" href="?autodpi=1&amp;lang=fa">آزمون ضد DPI</a>`
    + `<a class="navbtn en" href="?">&#8635; Refresh</a>`
    + `<a class="navbtn fa" href="?lang=fa">&#8635; به‌روزرسانی</a>`
    + `<a class="navbtn en" href="/" target="_blank" rel="noopener">&#127760; Decoy Site</a>`
    + `<a class="navbtn fa" href="/" target="_blank" rel="noopener">&#127760; سایت پوششی</a>`;

  const linksCard = doctorResult || dpiResult || scanner || savedState === "scan_import" ? "" :
    `<div class="gcard"><div class="gsec">${bi("Telegram Links", "لینک‌های تلگرام")}</div><p class="muted" style="margin:0">${bi(
      "The panel does not display secrets. Use the operator CLI to export your Telegram link privately.",
      "پنل سکرت‌ها را نمایش نمی‌دهد. برای دریافت خصوصی لینک تلگرام از خط فرمان استفاده کنید."
    )}</p></div>`;

  const formEn = `<form class="en" method="POST" action="?save=1">
<input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
<input type="hidden" name="lang" value="en">
<div class="fgrid">
  <div class="ffield">
    <label for="p-prof-en">Network / Media Profile (TUNNEL_PROFILE)</label>
    <select id="p-prof-en" name="tunnel_profile">
      <option value="video"${sel(formCfg.profile, "video")}>Video &amp; High-Throughput (512 KB buffer, 5m idle)</option>
      <option value="balanced"${sel(formCfg.profile, "balanced")}>Balanced (256 KB buffer, 3m idle — default)</option>
      <option value="mobile"${sel(formCfg.profile, "mobile")}>Mobile / Irancell &amp; Lossy Links (64 KB buffer, fast keepalive)</option>
    </select>
  </div>
  <div class="ffield">
    <label for="p-fam-en">Upstream IP Family (UPSTREAM_FAMILY)</label>
    <select id="p-fam-en" name="upstream_family">
      <option value="4"${sel(formCfg.upstreamFamily, "4")}>IPv4 Only (recommended — avoids RELAY_IP IPv6 mismatches)</option>
      <option value="auto"${sel(formCfg.upstreamFamily, "auto")}>Auto (system IPv4 / IPv6)</option>
      <option value="6"${sel(formCfg.upstreamFamily, "6")}>IPv6 Only</option>
    </select>
  </div>
  <div class="ffield">
    <label for="p-ip-en">Pinned Upstream IP (UPSTREAM_IP, optional)</label>
    <input type="text" id="p-ip-en" name="upstream_ip" value="${escapeHtml(formCfg.upstreamIp)}" placeholder="Leave blank for DNS or an IP pool">
  </div>
  <div class="ffield">
    <label for="p-buf-en">Custom Socket Buffer KB (TCP_BUFFER_KB, optional 16–1024)</label>
    <input type="text" id="p-buf-en" name="tcp_buffer_kb" value="${formCfg.tcpBufferOverrideKb || ""}" placeholder="Auto from profile (${cfg.tcpBufferKb} KB active)">
  </div>
</div>
${renderAntiDpiFields(formCfg, "en")}
<button class="btn" type="submit">Apply Live &amp; Save Settings</button>
</form>`;

  const formFa = `<form class="fa" method="POST" action="?save=1">
<input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
<input type="hidden" name="lang" value="fa">
<div class="fgrid">
  <div class="ffield">
    <label for="p-prof-fa">پروفایل شبکه و دانلود (TUNNEL_PROFILE)</label>
    <select id="p-prof-fa" name="tunnel_profile">
      <option value="video"${sel(formCfg.profile, "video")}>دانلود فیلم و ترافیک سنگین (بافر ۵۱۲ کیلوبایت، تایم‌اوت ۵ دقیقه)</option>
      <option value="balanced"${sel(formCfg.profile, "balanced")}>متعادل (بافر ۲۵۶ کیلوبایت، تایم‌اوت ۳ دقیقه — پیش‌فرض)</option>
      <option value="mobile"${sel(formCfg.profile, "mobile")}>موبایل، ایرانسل و خطوط با پکت‌لاس (بافر ۶۴ کیلوبایت، KeepAlive سریع)</option>
    </select>
  </div>
  <div class="ffield">
    <label for="p-fam-fa">خانوادهٔ IP بالادست (UPSTREAM_FAMILY)</label>
    <select id="p-fam-fa" name="upstream_family">
      <option value="4"${sel(formCfg.upstreamFamily, "4")}>فقط IPv4 (پیشنهادی — جلوگیری از خطای IPv6 در RELAY_IP)</option>
      <option value="auto"${sel(formCfg.upstreamFamily, "auto")}>خودکار (IPv4 / IPv6 سیستم)</option>
      <option value="6"${sel(formCfg.upstreamFamily, "6")}>فقط IPv6</option>
    </select>
  </div>
  <div class="ffield">
    <label for="p-ip-fa">آی‌پی ثابت بالادست (UPSTREAM_IP، اختیاری)</label>
    <input type="text" id="p-ip-fa" name="upstream_ip" value="${escapeHtml(formCfg.upstreamIp)}" placeholder="برای استفاده از DNS یا فهرست آی‌پی خالی بگذارید">
  </div>
  <div class="ffield">
    <label for="p-buf-fa">بافر دستی سوکت به کیلوبایت (TCP_BUFFER_KB — اختیاری ۱۶ تا ۱۰۲۴)</label>
    <input type="text" id="p-buf-fa" name="tcp_buffer_kb" value="${formCfg.tcpBufferOverrideKb || ""}" placeholder="خودکار از پروفایل (فعلی: ${cfg.tcpBufferKb} KB)">
  </div>
</div>
${renderAntiDpiFields(formCfg, "fa")}
<button class="btn" type="submit">اعمال زنده و ذخیره تنظیمات</button>
</form>`;

  const doctorCard = doctorResult
    ? `<div class="gcard ${doctorResult.ok ? "gcard-ok" : "gcard-warn"}">
  <div class="gsec">${bi("5-Stage Live Doctor Report", "گزارش زنده عیب‌یاب ۵ مرحله‌ای")} <span class="gbadge ${doctorResult.ok ? "gbadge-ok" : ""}">${doctorResult.ok ? bi("ALL PASS", "همه مراحل موفق") : bi("ISSUES FOUND", "نیاز به بررسی")}</span></div>
  <div class="nav-group" style="margin-bottom:8px">
    <a class="navbtn navbtn-pri en" href="?doctor=1">&#8635; Run Doctor Again</a>
    <a class="navbtn navbtn-pri fa" href="?doctor=1&amp;lang=fa">&#8635; اجرای مجدد عیب‌یاب</a>
    <a class="navbtn en" href="?">&#10005; Clear Report</a>
    <a class="navbtn fa" href="?lang=fa">&#10005; بستن گزارش</a>
  </div>
  <div class="tscroll"><table><tr><th>${bi("Check", "بررسی")}</th><th>${bi("Status", "وضعیت")}</th><th>${bi("Detail", "جزئیات")}</th></tr>
  ${doctorResult.checks.map((c) => `<tr><td>${bi(escapeHtml(c.labelEn), escapeHtml(c.labelFa))}</td><td class="${c.ok ? "ok" : "bad"}">${c.ok ? bi("OK", "موفق") : bi("FAIL", "خطا")}</td><td class="muted">${bi(escapeHtml(c.detailEn), escapeHtml(c.detailFa))}</td></tr>`).join("")}
  </table></div></div>`
    : "";

  return `<!doctype html><html lang="${fa ? "fa" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${fa ? "پنل مدیریت TunnelGosha" : "TunnelGosha Control Panel"}</title><style>${PANEL_CSS}${SCANNER_CSS}</style></head><body>
<input type="radio" name="l" id="l-en" hidden${fa ? "" : " checked"}><input type="radio" name="l" id="l-fa" hidden${fa ? " checked" : ""}>
<div class="shell" id="top"${scanner ? " inert" : ""}><main>
<header class="topbar"><div class="nav-group">${headerNav}</div><nav class="lang"><label for="l-en">English</label><label for="l-fa">فارسی</label></nav></header>
<div class="gcard gcard-hero">
  <h1 class="gtitle">${bi("TunnelGosha Control Panel", "پنل مدیریت TunnelGosha (سرور ایران)")}</h1>
  <div style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px">
    <span class="gbadge gbadge-ok">v${escapeHtml(VERSION)}</span>
    <span class="gbadge gbadge-cyan">${bi("Profile: " + escapeHtml(cfg.profile), "پروفایل: " + escapeHtml(cfg.profile))}</span>
    <span class="gbadge">${bi("Upstream: IPv" + escapeHtml(cfg.upstreamFamily === "auto" ? "4/6" : cfg.upstreamFamily), "مسیر کلودفلر: IPv" + escapeHtml(cfg.upstreamFamily === "auto" ? "4/6" : cfg.upstreamFamily))}</span>
    <span class="gbadge">${cfg.tcpBufferKb} KB</span>
    <span class="gbadge">DNS: ${cfg.upstreamIp ? "pinned" : cfg.upstreamDnsMode}</span>
    <span class="gbadge">${bi("Legacy TLS", "TLS مسیر قبلی")}: ${cfg.upstreamIsHttps ? cfg.tlsFragmentMode : "off"}</span>
    <span class="gbadge">${bi("Relay policy", "سیاست رله")}: ${cfg.relayTransport}</span>
    <span class="gbadge">${bi("Active backhaul", "حامل فعال")}: ${stats.activeTransports.join(", ") || bi("none", "هیچ‌کدام")}</span>
    <span class="gbadge">${bi("Native packet engine unavailable", "موتور بستهٔ بومی در دسترس نیست")}</span>
  </div>
  <div class="hero-route">${bi("Relay domain(s):", "دامنه سرور ایران:")} <code>${escapeHtml(cfg.publicDomains.join(", "))}</code> <span aria-hidden="true">&rarr;</span> <code>${escapeHtml(cfg.upstreamUrl.origin)}</code></div>
</div>
${banner}
<div class="kpi-grid">
  <div class="kpi"><div class="kpi-lbl">${bi("WebSockets", "اتصال‌های WS")}</div><div class="kpi-val">${stats.activeWs} / ${stats.totalWs}</div><div class="kpi-sub">${bi("active / total", "فعال / کل")}</div></div>
  <div class="kpi"><div class="kpi-lbl">${bi("HTTP Requests", "درخواست‌های HTTP")}</div><div class="kpi-val">${stats.totalHttp}</div><div class="kpi-sub">${bi("errors: " + stats.upstreamErrors, "خطاها: " + stats.upstreamErrors)}</div></div>
  <div class="kpi"><div class="kpi-lbl">${bi("Socket Buffer", "بافر سوکت")}</div><div class="kpi-val">${cfg.tcpBufferKb} KB</div><div class="kpi-sub">${bi("profile: " + escapeHtml(cfg.profile), "پروفایل: " + escapeHtml(cfg.profile))}</div></div>
  <div class="kpi"><div class="kpi-lbl">${bi("Uptime", "مدت فعالیت")}</div><div class="kpi-val">${escapeHtml(fmtDuration((Date.now() - startedAt) / 1000))}</div><div class="kpi-sub">${bi("ws-rejected: " + stats.wsRejected, "WS ردشده: " + stats.wsRejected)}</div></div>
</div>
${doctorCard}
${renderDpiReport(dpiResult, csrf)}
${linksCard}
<div class="gcard" id="dns-settings">
  <div class="gsec">${bi("Live Performance &amp; Network Tuning", "تنظیمات زنده سرعت، فیلم و شبکه")}</div>
  ${savedState === "scan_import" ? `<p class="gcard gcard-ok" role="status">${bi(
    "Verified results were copied into this form only. Review the DNS mode, IP family and pin, then save to activate them.",
    "نتایج تأییدشده فقط در این فرم قرار گرفتند. روش DNS، خانوادهٔ IP و آی‌پی ثابت را بررسی کنید؛ برای فعال شدن، فرم را ذخیره کنید."
  )}</p>` : ""}
  <p class="muted" style="margin:0 0 8px">${bi(
    "Switch profiles live with zero SSH needed. Use <b>Video</b> for faster media downloads, <b>Mobile</b> for Irancell / lossy links, or pin a clean Cloudflare IP.",
    "بدون نیاز به SSH پروفایل شبکه را زنده تغییر دهید. برای دانلود سریع‌تر فیلم حالت <b>Video</b>، برای ایرانسل حالت <b>Mobile</b>، یا برای مسیر بهتر آی‌پی تمیز کلودفلر وارد کنید."
  )}</p>
  ${scanner ? "" : formEn + "\n" + formFa}
</div>
<div class="bottom-nav">
  <div class="nav-group">${headerNav}</div>
  <a class="navbtn" href="#top">${bi("&uarr; Back to Top", "&uarr; بازگشت به بالا")}</a>
</div>
<footer class="credit">TunnelGosha v${escapeHtml(VERSION)} &middot; Zero-JS Secret Panel &middot; Companion for ProxyGosha</footer>
</main></div>${scanner ? renderScannerPanel({ ...scanner, lang, csrf }) : ""}</body></html>`;
}

/**
 * Creates a TunnelGosha relay server instance without binding it yet (call server.listen()).
 */
export function createTunnelServer(config) {
  const startedAt = Date.now();
  const translated = new Set();
  const stats = {
    activeWs: 0,
    totalHttp: 0,
    totalWs: 0,
    wsRejected: 0,
    upstreamErrors: 0,
    get activeTransports() {
      const active = new Set([...translated].map((bridge) => bridge.mode));
      if (stats.activeWs > translated.size) active.add("ws");
      return [...active].sort();
    }
  };
  const openWsSockets = new Set();
  let pendingWs = 0;
  let pendingTranslated = 0;

  const log = (msg) => {
    if (!config.quiet) {
      process.stdout.write(`[tunnelgosha] ${new Date().toISOString()} ${msg}\n`);
    }
  };

  let outbound = createOutbound({ ...config }, { probePool: true });
  const relayGenerations = new Set();
  function newRelay(route) {
    const instance = createRelayCarrier({ ...route }, () => relayGenerations.delete(instance));
    relayGenerations.add(instance);
    return instance;
  }
  let relay = newRelay(config);
  let dpiRun;
  let latestDpi;
  const scans = new Map();

  const carrierPaths = new Set([
    config.sessionPath,
    config.upPath,
    config.downPath,
    "/api/v1/session",
    "/api/v1/up",
    "/api/v1/down"
  ]);
  const wsPaths = new Set([config.wsPath, "/api/v1/ws"]);

  function prepareSettings(updates, forceProfile = false) {
    const values = {
      ...outboundEnv(config),
      RELAY_TRANSPORT: config.relayTransport,
      RELAY_HOP_URL: config.relayHopUrl?.href || "",
      TUNNEL_PROFILE: config.profile,
      UPSTREAM_FAMILY: config.upstreamFamily,
      UPSTREAM_IP: config.upstreamIp,
      TCP_BUFFER_KB: config.tcpBufferOverrideKb ? String(config.tcpBufferOverrideKb) : "",
      ...updates
    };
    const profile = values.TUNNEL_PROFILE.trim().toLowerCase();
    const upstreamFamily = values.UPSTREAM_FAMILY.trim().toLowerCase();
    const upstreamIp = values.UPSTREAM_IP.trim().replace(/^\[|\]$/g, "");
    const bufRaw = values.TCP_BUFFER_KB.trim();
    const tcpBufferOverrideKb = Number(bufRaw);
    if (!Object.hasOwn(TUNNEL_PROFILES, profile) || !["4", "6", "auto"].includes(upstreamFamily) ||
        (upstreamIp && !isValidIp(upstreamIp)) || (bufRaw && (!/^\d{1,4}$/.test(bufRaw) || tcpBufferOverrideKb < 16 || tcpBufferOverrideKb > 1024))) {
      throw new Error("Invalid tuning settings.");
    }
    const prof = TUNNEL_PROFILES[profile];
    const tcpBufferKb = tcpBufferOverrideKb || prof.tcpBufferKb;
    return {
      ...config, profile, upstreamFamily, upstreamIp, tcpBufferKb, tcpBufferOverrideKb, tcpBufferBytes: tcpBufferKb * 1024,
      ...loadOutboundConfig(values, { upstreamIp, upstreamFamily }),
      ...loadRelayConfig(values, config.upstreamIsHttps),
      ...(forceProfile || profile !== config.profile ? {
        wsIdleTimeoutMs: prof.wsIdleTimeoutMs, wsKeepAliveMs: prof.wsKeepAliveMs,
        wsHandshakeTimeoutMs: prof.wsHandshakeTimeoutMs, requestTimeoutMs: prof.requestTimeoutMs, maxWsConns: prof.maxWsConns
      } : {})
    };
  }

  function applySettings(updates, forceProfile = false) {
    const next = prepareSettings(updates, forceProfile);
    const { profile, upstreamFamily, upstreamIp, tcpBufferKb, tcpBufferOverrideKb } = next;
    const replacement = createOutbound(next, { probePool: true });

    let persisted = false;
    if (config.envFile) {
      const normalized = {
        ...outboundEnv(next), TUNNEL_PROFILE: profile, UPSTREAM_FAMILY: upstreamFamily, UPSTREAM_IP: upstreamIp,
        RELAY_TRANSPORT: next.relayTransport, RELAY_HOP_URL: next.relayHopUrl?.href || "",
        TCP_BUFFER_KB: tcpBufferOverrideKb || ""
      };
      try {
        persisted = updateDotEnvFile(config.envFile, Object.fromEntries(Object.keys(updates).map((key) => [key, normalized[key]])));
      } catch (_) {}
    }
    const oldOutbound = outbound;
    const oldRelay = relay;
    Object.assign(config, next);
    outbound = replacement;
    relay = newRelay(next);
    latestDpi = null;
    for (const { job } of scans.values()) if (job.state === "running") job.cancel();
    oldOutbound.retire();
    oldRelay.retire();
    log(`live tuning updated: profile=${profile} family=${upstreamFamily} dns=${upstreamIp ? "pinned" : next.upstreamDnsMode} relay=${next.relayTransport} proxy=${!!next.upstreamProxy} persisted=${persisted}`);
    return persisted;
  }

  function applyLiveTuning(nextProfile, nextFamily, nextUpstreamIp, nextBufKb) {
    return applySettings({
      TUNNEL_PROFILE: Object.hasOwn(TUNNEL_PROFILES, nextProfile) ? nextProfile : "balanced",
      UPSTREAM_FAMILY: String(nextFamily),
      UPSTREAM_IP: nextUpstreamIp || "",
      TCP_BUFFER_KB: nextBufKb ? String(nextBufKb) : ""
    }, true);
  }

  function benchmarkPanel() {
    const route = outbound;
    if (dpiRun?.route === route) return dpiRun.promise;
    const promise = runAutoDpiTest({ ...config }).then((report) => {
      if (outbound !== route || !report.recommendation) return report;
      const ticket = crypto.randomBytes(16).toString("base64url");
      latestDpi = { ticket, winner: report.recommendation.id, expiresAt: Date.now() + 5 * 60000 };
      return { ...report, ticket };
    }).finally(() => { if (dpiRun?.promise === promise) dpiRun = null; });
    dpiRun = { route, promise };
    return promise;
  }

  function matchPanelRoute(pathname) {
    if (!config.panelKey) return null;
    let decoded = "";
    try { decoded = decodeURIComponent(pathname.slice(1)); } catch (_) { return null; }
    if (decoded.endsWith("/")) decoded = decoded.slice(0, -1);
    if (decoded && safeEqual(decoded, config.panelKey)) return "panel";
    if (decoded && safeEqual(decoded, `${config.panelKey}/save`)) return "save";
    return null;
  }

  function panelHeaders(allowForm) {
    return {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action ${allowForm ? "'self'" : "'none'"}; frame-ancestors 'none'`
    };
  }

  function canImportScan(run) {
    return run?.job.state === "done" && run.route === outbound && Date.now() - run.job.finishedAt <= 30 * 60000;
  }

  function activeScanTab() {
    return [...scans].find(([, { job }]) => job.state === "running")?.[0];
  }

  async function handlePanelRequest(req, res, parsed, route, method) {
    const lang = parsed.searchParams.get("lang") === "fa" ? "fa" : "en";
    const scannerRequested = route === "panel" && parsed.searchParams.get("scanner") === "1";
    const scannerTab = parsed.searchParams.get("tab") === "clean" ? "clean" : "dns";
    const redirect = (saved, redirLang) => {
      const qs = new URLSearchParams();
      if (scannerRequested) {
        qs.set("scanner", "1");
        if (scannerTab === "clean") qs.set("tab", "clean");
        if (parsed.searchParams.get("poll") === "0") qs.set("poll", "0");
      }
      if (saved) qs.set(scannerRequested ? "scan_message" : "saved", saved);
      if (redirLang === "fa") qs.set("lang", "fa");
      const base = route === "save" ? (parsed.pathname.endsWith("/") ? "../" : "./") : "";
      res.writeHead(303, {
        Location: `${base}?${qs}`,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer"
      });
      res.end();
    };

    if (method === "POST" && (scannerRequested || route === "save" || parsed.searchParams.get("save") === "1")) {
      const sfs = String(req.headers["sec-fetch-site"] || "").toLowerCase();
      if (sfs === "cross-site") {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }
      const chunks = [];
      let total = 0;
      const limit = scannerRequested ? 24576 : 8192;
      req.on("data", (c) => {
        total += c.length;
        if (total <= limit) chunks.push(c);
      });
      req.on("end", () => {
        if (total > limit) {
          redirect("invalid", lang);
          return;
        }
        const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        const formLang = form.get("lang") === "fa" ? "fa" : "en";
        if (!verifyPanelCsrf(config, form.get("_csrf"))) {
          redirect("csrf", formLang);
          return;
        }
        try {
          if (scannerRequested) {
            const action = form.get("scan_action");
            if (action === "start") {
              if (activeScanTab()) return redirect("busy", formLang);
              const snapshot = { ...config };
              const clean = scannerTab === "clean";
              const options = clean ? parseCleanScanOptions(form) : parseScanOptions(form);
              if (!clean && options.ips.length) return redirect("invalid", formLang);
              const start = clean ? startCleanIpScan : startIpScan;
              const job = start(snapshot, options, (address, signal) => verifyScanIp(snapshot, address, signal, clean));
              scans.set(scannerTab, { job, route: outbound });
              return redirect("", formLang);
            }
            const run = scans.get(scannerTab);
            if (!run || !safeEqual(run.job.id, form.get("scan_job"))) return redirect("expired", formLang);
            if (action === "cancel" && run.job.state === "running") {
              run.job.cancel();
              return redirect("", formLang);
            }
            if (action !== "import") return redirect("invalid", formLang);
            if (!canImportScan(run)) return redirect("expired", formLang);
            const pick = form.get("scan_pick") || "";
            const kind = pick.split(":", 1)[0];
            if (scannerTab === "clean" ? kind !== "pool" : !["dns", "doh"].includes(kind)) return redirect("invalid", formLang);
            const tuning = scanSelection(run.job, pick);
            if (!tuning) return redirect("invalid", formLang);
            const formCfg = prepareSettings(tuning);
            const html = renderPanelHtml(config, stats, startedAt, formLang, "scan_import", null, null, { formCfg });
            res.writeHead(200, panelHeaders(true));
            return res.end(html);
          }
          let updates = {};
          if (form.has("dpi_ticket")) {
            if (!latestDpi || latestDpi.expiresAt <= Date.now() || !safeEqual(latestDpi.ticket, form.get("dpi_ticket"))) {
              throw new Error("Stale benchmark.");
            }
            updates = dpiUpdates(config, latestDpi.winner);
          } else {
            const fields = ["TUNNEL_PROFILE", "UPSTREAM_FAMILY", "UPSTREAM_IP", "TCP_BUFFER_KB", "RELAY_TRANSPORT", "RELAY_HOP_URL", ...Object.keys(outboundEnv(config))];
            for (const key of fields) {
              const field = key.toLowerCase();
              if (form.has(field)) updates[key] = form.get(field);
            }
            const writeOnly = [["UPSTREAM_PROXY", true], ["UPSTREAM_DOH", !!config.upstreamDoh?.search], ["RELAY_HOP_URL", true]];
            for (const [key, hidden] of writeOnly) {
              if (form.get(`clear_${key.toLowerCase()}`) === "1") {
                if (updates[key]?.trim()) throw new Error("Conflicting settings.");
                updates[key] = "";
              } else if (hidden && updates[key] === "") {
                delete updates[key];
              }
            }
          }
          const persisted = applySettings(updates);
          redirect(persisted ? "ok" : "ok_mem", formLang);
        } catch (_) {
          redirect("invalid", formLang);
        }
      });
      return;
    }

    if (route === "save" && method === "GET") {
      redirect("", lang);
      return;
    }

    if (route === "panel" && (method === "GET" || method === "HEAD")) {
      const live = method === "GET";
      const headers = panelHeaders(true);
      if (scannerRequested) {
        const poll = parsed.searchParams.get("poll") !== "0";
        const run = scans.get(scannerTab);
        if (live && poll && run?.job.state === "running") {
          headers.Refresh = `3; url=?scanner=1${scannerTab === "clean" ? "&tab=clean" : ""}${lang === "fa" ? "&lang=fa" : ""}`;
        }
        const scanner = {
          job: run?.job, poll, tab: scannerTab, target: config.upstreamHost, message: parsed.searchParams.get("scan_message"),
          https: config.upstreamIsHttps, proxyActive: !!config.upstreamProxy, canImport: canImportScan(run), relayTransport: config.relayTransport,
          tabStates: Object.fromEntries([...scans].map(([tab, { job }]) => [tab, job.state])),
          busyTab: activeScanTab(), cloudflareAllowed: canScanCloudflare(config)
        };
        const html = live ? renderPanelHtml(config, stats, startedAt, lang, "", null, null, { scanner }) : undefined;
        res.writeHead(200, headers);
        return res.end(html);
      }
      const [doctorResult, dpiResult] = await Promise.all([
        live && parsed.searchParams.get("doctor") === "1" ? runDoctor({ ...config }, { skipExternalTrace: !config.upstreamIsHttps }) : null,
        live && parsed.searchParams.get("autodpi") === "1" ? benchmarkPanel() : null
      ]);
      const html = renderPanelHtml(config, stats, startedAt, lang, parsed.searchParams.get("saved") || "", doctorResult, dpiResult);
      res.writeHead(200, headers);
      res.end(method === "HEAD" ? undefined : html);
      return;
    }

    proxyHttpToUpstream(req, res, "GET", "/", false);
  }

  function buildForwardHeaders(req, activeDomain, isCarrier) {
    const out = {};
    const connHeader = String(req.headers.connection || "").toLowerCase();
    const extraHop = new Set(connHeader.split(",").map((s) => s.trim()).filter(Boolean));

    const names = isCarrier ? [...FORWARD_PUBLIC_HEADERS, ...FORWARD_CARRIER_HEADERS] : FORWARD_PUBLIC_HEADERS;
    for (const name of names) {
      if (!extraHop.has(name) && req.headers[name] !== undefined) out[name] = req.headers[name];
    }

    out.host = config.upstreamHostHeader;
    out["x-tunnelgosha-auth"] = config.relayKey;
    out["x-tunnelgosha-host"] = activeDomain;
    return out;
  }

  function proxyHttpToUpstream(req, res, overrideMethod, overridePath, isCarrier) {
    stats.totalHttp++;
    const activeDomain = pickActiveDomain(req, config);
    const method = overrideMethod || req.method || "GET";
    const targetPath = overridePath || req.url || "/";
    const headers = buildForwardHeaders(req, activeDomain, isCarrier);

    if (overrideMethod && (overrideMethod === "GET" || overrideMethod === "HEAD")) {
      delete headers["content-length"];
      delete headers["content-type"];
    }

    const declaredLen = parseInt(String(headers["content-length"] || ""), 10);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_BODY_BYTES) {
      res.writeHead(413, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      res.end("Payload Too Large");
      return;
    }

    const transport = config.upstreamIsHttps ? https : http;
    const dial = new AbortController();
    const reqOpts = {
      protocol: config.upstreamUrl.protocol,
      hostname: config.upstreamHost,
      port: config.upstreamPort,
      method,
      path: targetPath,
      headers,
      agent: outbound.agent,
      tgSignal: dial.signal,
      timeout: config.requestTimeoutMs,
      ...(config.upstreamIsHttps ? { servername: config.upstreamHost } : {})
    };

    let finished = false;
    const upReq = transport.request(reqOpts, (upRes) => {
      if (finished) {
        upRes.resume();
        return;
      }
      const resHeaders = {};
      const upConn = String(upRes.headers.connection || "").toLowerCase();
      const upHop = new Set(upConn.split(",").map((s) => s.trim()).filter(Boolean));
      for (const [k, v] of Object.entries(upRes.headers)) {
        const lower = k.toLowerCase();
        if (HOP_BY_HOP_HEADERS.has(lower) || upHop.has(lower)) continue;
        if (v !== undefined) resHeaders[k] = v;
      }
      res.writeHead(upRes.statusCode || 502, resHeaders);
      if (typeof res.flushHeaders === "function") res.flushHeaders();
      upRes.pipe(res);
      upRes.on("end", () => { finished = true; });
      upRes.on("error", () => {
        finished = true;
        if (!res.writableEnded) res.destroy();
      });
    });

    upReq.on("timeout", () => {
      dial.abort();
      upReq.destroy(new Error("upstream timeout"));
    });

    upReq.on("error", () => {
      stats.upstreamErrors++;
      if (!finished) {
        finished = true;
        if (!res.headersSent) {
          res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
          res.end("Bad Gateway");
        } else if (!res.writableEnded) {
          res.destroy();
        }
      }
    });

    res.on("close", () => {
      if (!finished && !res.writableEnded) {
        finished = true;
        dial.abort();
        upReq.destroy();
      }
    });

    if (method === "GET" || method === "HEAD" || overrideMethod) {
      req.resume();
      upReq.end();
      return;
    }

    let streamedBytes = 0;
    req.on("data", (chunk) => {
      streamedBytes += chunk.length;
      if (streamedBytes > MAX_BODY_BYTES) {
        dial.abort();
        upReq.destroy(new Error("body limit exceeded"));
        req.destroy();
        return;
      }
      if (!upReq.write(chunk)) {
        req.pause();
        upReq.once("drain", () => req.resume());
      }
    });
    req.on("end", () => {
      if (!upReq.destroyed) upReq.end();
    });
    req.on("error", () => {
      dial.abort();
      if (!upReq.destroyed) upReq.destroy();
    });
  }

  function localAllowed(req) {
    if (config.mitmMode !== "local") return true;
    const name = config.publicDomains[0];
    const host = /^([^:]+)(?::\d{1,5})?$/.exec(req.headers.host || "")?.[1];
    return req.headersDistinct?.host?.length === 1 && host?.toLowerCase() === name && req.socket.servername?.toLowerCase() === name;
  }

  function handleHttpRequest(req, res) {
    if (!localAllowed(req)) {
      res.writeHead(421, { "Cache-Control": "no-store" });
      res.end();
      return;
    }
    let parsed;
    try {
      parsed = new URL(req.url || "/", "http://localhost");
    } catch (_) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad Request");
      return;
    }

    const pathname = parsed.pathname;
    const method = (req.method || "GET").toUpperCase();

    // Optional secret-path Glassmorphism Web Panel (/<PANEL_KEY>) — zero fingerprint for anyone else!
    const panelRoute = matchPanelRoute(pathname);
    if (panelRoute) {
      handlePanelRequest(req, res, parsed, panelRoute, method).catch(() => {
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Internal Error");
        }
      });
      return;
    }

    // Authenticated health probe from ProxyGosha (/status?probe=relay) or operator CLI.
    if (pathname === RELAY_PING_PATH) {
      const providedAuth = String(req.headers["x-tunnelgosha-auth"] || "").trim();
      if ((method === "GET" || method === "HEAD") && providedAuth && safeEqual(providedAuth, config.relayKey)) {
        const activeDomain = pickActiveDomain(req, config);
        const payload = JSON.stringify({
          ok: true,
          service: "tunnelgosha",
          version: VERSION,
          domain: activeDomain,
          domains: config.publicDomains,
          profile: config.profile,
          upstreamFamily: config.upstreamFamily,
          dnsMode: config.upstreamIp ? "pinned" : config.upstreamDnsMode,
          tlsFragmentMode: config.upstreamIsHttps ? config.tlsFragmentMode : "off",
          relayTransport: config.relayTransport,
          activeTransports: stats.activeTransports,
          httpRelayTlsMode: "standard",
          nativeDesync: false,
          proxyActive: !!config.upstreamProxy,
          tcpBufferKb: config.tcpBufferKb,
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
          activeWs: stats.activeWs,
          totalHttp: stats.totalHttp,
          totalWs: stats.totalWs
        });
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex"
        });
        res.end(method === "HEAD" ? undefined : payload);
        return;
      }
      proxyHttpToUpstream(req, res, method === "HEAD" ? "HEAD" : "GET", "/", false);
      return;
    }

    const isCarrier = carrierPaths.has(pathname);
    if (isCarrier) {
      const isSession = pathname === config.sessionPath || pathname === "/api/v1/session";
      const allowed = method === "POST" || method === "GET" || method === "HEAD" || (isSession && method === "DELETE");
      if (!allowed) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        res.end("Not Found");
        return;
      }
      proxyHttpToUpstream(req, res, null, pathname, true);
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      proxyHttpToUpstream(req, res, "GET", "/", false);
      return;
    }

    // Forward only public paths and the bridge query; never upstream admin URLs or caller-supplied relay routes.
    if (pathname === "/" && [...parsed.searchParams.keys()].every((key) => key === "bridge")) {
      proxyHttpToUpstream(req, res, method, "/" + parsed.search, false);
    } else {
      const publicAsset = pathname === "/robots.txt" || pathname === "/favicon.ico";
      proxyHttpToUpstream(req, res, method, publicAsset ? pathname : "/", false);
    }
  }

  async function handleUpgrade(req, clientSocket, head) {
    const rejectSocket = (statusLine = "HTTP/1.1 404 Not Found") => {
      stats.wsRejected++;
      try {
        if (!clientSocket.destroyed) {
          clientSocket.end(`${statusLine}\r\nContent-Type: text/plain\r\nContent-Length: 9\r\nConnection: close\r\n\r\nNot Found`);
        }
      } catch (_) {}
    };

    clientSocket.on("error", () => {
      try { clientSocket.destroy(); } catch (_) {}
    });

    let parsed;
    try {
      parsed = new URL(req.url || "/", "http://localhost");
    } catch (_) {
      rejectSocket("HTTP/1.1 400 Bad Request");
      return;
    }

    if (!wsPaths.has(parsed.pathname) || !localAllowed(req)) {
      rejectSocket();
      return;
    }
    if (stats.activeWs + pendingWs >= config.maxWsConns) {
      rejectSocket("HTTP/1.1 503 Service Unavailable");
      return;
    }

    const upgradeHdr = String(req.headers.upgrade || "").toLowerCase();
    const wsKey = sanitizeHeaderValue(req.headers["sec-websocket-key"]);
    const wsVer = sanitizeHeaderValue(req.headers["sec-websocket-version"] || "13");
    const wsProto = sanitizeHeaderValue(req.headers["sec-websocket-protocol"]);

    if (upgradeHdr !== "websocket" || !wsKey || !wsProto || req.headers.authorization) {
      rejectSocket();
      return;
    }

    const activeDomain = pickActiveDomain(req, config);
    const { wsHandshakeTimeoutMs, wsIdleTimeoutMs, wsKeepAliveMs } = config;
    const policy = config.relayTransport;
    const dial = new AbortController();
    clientSocket.pause();
    clientSocket.setNoDelay(true);
    clientSocket.setKeepAlive(true, wsKeepAliveMs);

    if (policy !== "ws") {
      const credentials = parseRelayProtocol(wsProto);
      if (!credentials || !validateRelayWebSocket(req, wsProto)) return rejectSocket("HTTP/1.1 400 Bad Request");
      if (translated.size + pendingTranslated >= MAX_TRANSLATED_WS) return rejectSocket("HTTP/1.1 503 Service Unavailable");
      const cancel = () => dial.abort();
      openWsSockets.add(clientSocket);
      clientSocket.once("close", cancel);
      pendingWs++;
      pendingTranslated++;
      let bridge;
      try {
        const deadline = AbortSignal.any([dial.signal, AbortSignal.timeout(wsHandshakeTimeoutMs)]);
        bridge = await relay.open({ ...credentials, host: activeDomain }, deadline);
      } catch {
        if (!clientSocket.destroyed) stats.upstreamErrors++;
      } finally {
        pendingWs--;
        pendingTranslated--;
        clientSocket.off("close", cancel);
      }
      if (bridge && !clientSocket.destroyed) {
        translated.add(bridge);
        stats.activeWs++;
        stats.totalWs++;
        const websocket = acceptRelayWebSocket(req, clientSocket, head, wsProto, {
          idleMs: wsIdleTimeoutMs,
          maxMessageBytes: MAX_RELAY_MESSAGE,
          onMessage: (message) => bridge.send(message),
          onClose: () => {
            translated.delete(bridge);
            stats.activeWs--;
            return bridge.close();
          }
        });
        clientSocket.once("close", () => openWsSockets.delete(clientSocket));
        (async () => {
          try {
            while (!websocket.closed) await bridge.poll((message) => websocket.send(message));
          } catch {
            if (!websocket.closed) {
              stats.upstreamErrors++;
              websocket.close(1012);
            }
          }
        })();
        return;
      }
      openWsSockets.delete(clientSocket);
      if (bridge) void bridge.close();
      if (clientSocket.destroyed) return;
      if (policy !== "auto") return rejectSocket("HTTP/1.1 503 Service Unavailable");
    }

    let upstreamSocket;
    let cleaned = false;
    let counted = false;
    let handshakeDone = false;
    let handshakeBuf = Buffer.alloc(0);
    pendingWs++;

    const handshakeTimer = setTimeout(() => cleanup(), wsHandshakeTimeoutMs);

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(handshakeTimer);
      dial.abort();
      if (!handshakeDone) pendingWs--;
      if (counted) {
        counted = false;
        stats.activeWs = Math.max(0, stats.activeWs - 1);
      }
      openWsSockets.delete(clientSocket);
      openWsSockets.delete(upstreamSocket);
      if (!clientSocket.destroyed) clientSocket.destroy();
      upstreamSocket?.destroy();
    };

    openWsSockets.add(clientSocket);

    clientSocket.once("close", cleanup);

    const sendUpgradeRequest = () => {
      if (cleaned) return;
      const lines = [
        `GET ${parsed.pathname} HTTP/1.1`,
        `Host: ${config.upstreamHostHeader}`,
        `Upgrade: websocket`,
        `Connection: Upgrade`,
        `Sec-WebSocket-Key: ${wsKey}`,
        `Sec-WebSocket-Version: ${wsVer}`,
        `Sec-WebSocket-Protocol: ${wsProto}`,
        `X-TunnelGosha-Auth: ${config.relayKey}`,
        `X-TunnelGosha-Host: ${activeDomain}`
      ];
      const ua = sanitizeHeaderValue(req.headers["user-agent"]);
      if (ua) lines.push(`User-Agent: ${ua}`);
      const origin = sanitizeHeaderValue(req.headers.origin);
      if (origin) lines.push(`Origin: ${origin}`);
      lines.push("", "");
      upstreamSocket.write(lines.join("\r\n"));
    };

    const onHandshakeData = (chunk) => {
      if (cleaned || handshakeDone) return;
      handshakeBuf = Buffer.concat([handshakeBuf, chunk]);
      const headerEnd = handshakeBuf.indexOf("\r\n\r\n");
      if (headerEnd === -1) {
        if (handshakeBuf.length > MAX_WS_HEADER_BYTES) cleanup();
        return;
      }
      if (headerEnd + 4 > MAX_WS_HEADER_BYTES) return cleanup();

      handshakeDone = true;
      pendingWs--;
      clearTimeout(handshakeTimer);
      upstreamSocket.off("data", onHandshakeData);

      const headerBlock = handshakeBuf.subarray(0, headerEnd + 4);
      const remainder = handshakeBuf.subarray(headerEnd + 4);
      const statusLine = headerBlock.toString("latin1", 0, headerBlock.indexOf("\r\n"));
      const is101 = /^HTTP\/1\.[01]\s+101\b/i.test(statusLine);

      clientSocket.write(headerBlock);
      if (remainder.length > 0) clientSocket.write(remainder);

      if (!is101) {
        stats.wsRejected++;
        upstreamSocket.pipe(clientSocket);
        return;
      }

      counted = true;
      stats.activeWs++;
      stats.totalWs++;

      if (head && head.length > 0) {
        upstreamSocket.write(head);
      }

      clientSocket.setTimeout(wsIdleTimeoutMs, cleanup);
      upstreamSocket.setTimeout(wsIdleTimeoutMs, cleanup);

      clientSocket.pipe(upstreamSocket);
      upstreamSocket.pipe(clientSocket);
    };

    outbound.connect({ signal: dial.signal, timeoutMs: wsHandshakeTimeoutMs }).then((socket) => {
      if (cleaned) return socket.destroy();
      upstreamSocket = socket;
      openWsSockets.add(socket);
      socket.once("close", cleanup);
      socket.on("error", () => {
        stats.upstreamErrors++;
        cleanup();
      });
      socket.on("data", onHandshakeData);
      sendUpgradeRequest();
      socket.resume();
    }).catch(() => {
      if (!cleaned) stats.upstreamErrors++;
      cleanup();
    });
  }

  let server;
  if (config.mitmMode === "local") {
    const name = config.publicDomains[0];
    const minVersion = "TLSv1.2";
    const context = tls.createSecureContext({ ...readLocalTls(name, config.localCaDir), minVersion });
    server = https.createServer({
      minVersion,
      SNICallback(servername, done) {
        if (servername.toLowerCase() === name) done(null, context);
        else done(new Error("Unexpected TLS hostname"));
      }
    }, handleHttpRequest);
  } else if (config.tlsCert && config.tlsKey) {
    server = https.createServer(
      {
        cert: fs.readFileSync(config.tlsCert),
        key: fs.readFileSync(config.tlsKey),
        minVersion: "TLSv1.2"
      },
      handleHttpRequest
    );
  } else {
    server = http.createServer(handleHttpRequest);
  }

  server.keepAliveTimeout = 65000;
  server.headersTimeout = 70000;
  server.on("upgrade", (req, socket, head) => { void handleUpgrade(req, socket, head).catch(() => socket.destroy()); });

  const shutdown = () => new Promise((resolve) => {
    const jobs = [...scans.values()].map(({ job }) => job);
    for (const job of jobs) if (job.state === "running") job.cancel();
    for (const sock of Array.from(openWsSockets)) {
      try { sock.destroy(); } catch (_) {}
    }
    openWsSockets.clear();
    for (const generation of relayGenerations) generation.destroy();
    outbound.destroy();
    if (typeof server.closeIdleConnections === "function") server.closeIdleConnections();
    if (typeof server.closeAllConnections === "function") server.closeAllConnections();
    server.close(() => resolve(Promise.all(jobs.map((job) => job.done))));
  });

  return { server, config, stats, shutdown, log, applyLiveTuning };
}

// Direct CLI entrypoint
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  // Pairing token decoder (runs before loadConfig since .env may not exist yet!)
  const decodeArg = process.argv.find((a) => a.startsWith("--decode-pair="));
  if (decodeArg) {
    try {
      const decoded = decodePairingToken(decodeArg.slice("--decode-pair=".length));
      if (process.argv.includes("--json")) {
        process.stdout.write(JSON.stringify(decoded) + "\n");
      } else {
        for (const [k, v] of Object.entries(decoded)) {
          if (v) process.stdout.write(`${k}=${v}\n`);
        }
      }
      process.exit(0);
    } catch (err) {
      process.stderr.write(`[tunnelgosha] Pairing error: ${err.message}\n`);
      process.exit(1);
    }
  }

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const envFile = process.env.ENV_FILE || path.join(__dirname, ".env");
  let mergedEnv;
  try {
    mergedEnv = { ...parseDotEnv(envFile), ...process.env, ENV_FILE: envFile };
    if (process.argv.includes("--local-mitm")) mergedEnv.MITM_MODE = "local";
  } catch {
    process.stderr.write("[tunnelgosha] Cannot read the configured environment file.\n");
    process.exit(1);
  }
  let config;
  try {
    config = loadConfig(mergedEnv);
  } catch (err) {
    process.stderr.write(`[tunnelgosha] Configuration error: ${err.message}\n`);
    process.exit(1);
  }

  const caInit = process.argv.includes("--ca-init");
  const caPrint = process.argv.includes("--ca-print");
  if (caInit || caPrint) {
    if (config.mitmMode !== "local" || (caInit && caPrint)) {
      process.stderr.write("[tunnelgosha] Select local mode and exactly one CA action.\n");
      process.exit(1);
    }
    try {
      const domain = config.publicDomains[0];
      if (caInit) {
        initLocalCa(domain, config.localCaDir);
        process.stdout.write("[tunnelgosha] Local TLS certificate initialized. No trust settings changed.\n");
      } else {
        process.stdout.write(readLocalCa(domain, config.localCaDir));
      }
      process.exit(0);
    } catch (err) {
      process.stderr.write(`[tunnelgosha] ${err.message}\n`);
      process.exit(1);
    }
  }

  if (process.argv.includes("--check")) {
    process.stdout.write(`[tunnelgosha] Config OK: ${config.publicDomains.join(", ")} -> ${config.upstreamUrl.origin} (profile=${config.profile}, family=IPv${config.upstreamFamily}, buf=${config.tcpBufferKb}KB)\n`);
    process.exit(0);
  }

  if (process.argv.includes("--auto-dpi")) {
    try {
      const report = await runAutoDpiTest(config);
      process.stdout.write(`\n=== TunnelGosha v${VERSION} Auto-DPI Strategy Benchmark (${report.protocol}) ===\n`);
      const row = (name, status, ms) => `${name.padEnd(34)}  ${status.padEnd(37)}  ${ms}\n`;
      process.stdout.write(row("Strategy", "Status", "Latency (ms)"));
      for (const strategy of report.strategies) {
        process.stdout.write(row(strategy.labelEn, `${strategy.ok ? "OK" : "FAIL"}: ${strategy.status}`, strategy.ms));
      }
      if (!report.recommendation) {
        process.stdout.write("\nNo strategy passed. Settings were not changed.\n");
        process.exitCode = 1;
      } else {
        process.stdout.write(`\nRecommended: ${report.recommendation.labelEn} (${report.recommendation.ms} ms)\n`);
        if (process.argv.includes("--apply")) {
          updateDotEnvFile(config.envFile, dpiUpdates(config, report.recommendation.id));
          process.stdout.write("Saved the winning route to .env. Restart TunnelGosha to load it, or apply live from the Web Panel.\n");
        }
      }
    } catch (_) {
      process.stderr.write("[tunnelgosha] Auto-DPI could not complete or save the selected route. Check the environment file and its permissions.\n");
      process.exitCode = 1;
    }
  } else if (process.argv.includes("--doctor")) {
    runDoctor(config).then((report) => {
      process.stdout.write(`\n=== TunnelGosha v${VERSION} 5-Stage Doctor (${report.domain}) ===\n`);
      process.stdout.write(`Configured backhaul: ${report.relayTransport}. Native packet engine: unavailable.\n`);
      process.stdout.write(`Legacy TLS mode: ${report.legacyTlsMode}. Translated carriers use standard TLS.\n`);
      for (const c of report.checks) {
        const icon = c.ok ? "[OK]  " : "[FAIL]";
        process.stdout.write(`${icon} ${c.labelEn}\n       ${c.detailEn}\n`);
      }
      process.stdout.write(`\nOverall: ${report.ok ? "ALL CHECKS PASSED" : "ATTENTION NEEDED"}\n`);
      process.stdout.write("Compare outbound routes with --auto-dpi (read-only unless --apply is specified).\n");
      process.exit(report.ok ? 0 : 1);
    }).catch(() => {
      process.stderr.write("[tunnelgosha] Doctor could not complete its checks.\n");
      process.exit(1);
    });
  } else if (process.argv.includes("--print-link")) {
    if (!config.proxySecret) {
      process.stderr.write("[tunnelgosha] Set PROXY_SECRET in .env (copy from ProxyGosha -> Tunnel Mode) to print ready tg://webproxy links.\n");
      process.exit(1);
    }
    for (const dom of config.publicDomains) {
      process.stdout.write(`tg://webproxy?server=${encodeURIComponent(dom)}&secret=${config.proxySecret}\n`);
    }
    process.exit(0);
  } else {
    let instance;
    try {
      instance = createTunnelServer(config);
    } catch (error) {
      process.stderr.write(`[tunnelgosha] ${error.code?.startsWith("ERR_TG_LOCAL_CA_") ? error.message : "Cannot initialize listener TLS."}\n`);
      process.exit(1);
    }
    const { server, shutdown, log } = instance;
    server.once("error", () => {
      process.stderr.write("[tunnelgosha] Cannot bind the configured listener.\n");
      process.exit(1);
    });

    server.listen(config.listenPort, config.listenHost, () => {
      const addr = server.address();
      const proto = config.tlsCert || config.mitmMode === "local" ? "https" : "http";
      log(`v${VERSION} ${proto.toUpperCase()} listener ready on port ${addr.port} (mode=${config.mitmMode}, profile=${config.profile}, relay=${config.relayTransport})`);
      if (config.panelKey) {
        log("Secret Web Panel enabled at /<PANEL_KEY> (hidden behind decoy for unauthenticated requests).");
      }
      if (proto === "http") {
        log("HTTP mode active — place Caddy or Nginx with valid HTTPS TLS on :443 in front of this listener.");
      }
    });

    let stopping = false;
    const onSignal = async (sig) => {
      if (stopping) return;
      stopping = true;
      log(`received ${sig}, shutting down gracefully...`);
      await shutdown();
      process.exit(0);
    };
    process.on("SIGINT", () => onSignal("SIGINT"));
    process.on("SIGTERM", () => onSignal("SIGTERM"));
  }
}
