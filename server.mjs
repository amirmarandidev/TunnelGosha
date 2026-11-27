#!/usr/bin/env node
/**
 * TunnelGosha v1.1.0 — Iran Server Relay Companion for ProxyGosha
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

export const VERSION = "1.1.0";
const MAX_BODY_BYTES = 16 * 1024 * 1024 + 65536; // Matches ProxyGosha REQUEST_LIMIT + headroom
const MAX_WS_HEADER_BYTES = 16384;
const RELAY_PING_PATH = "/_tg_relay_ping";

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
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  const mode = fs.existsSync(filePath) ? (fs.statSync(filePath).mode & 0o777) : 0o600;
  fs.writeFileSync(tmpPath, payload, { mode });
  fs.renameSync(tmpPath, filePath);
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
export function loadConfig(envInput = process.env) {
  const merged = { ...envInput };
  const allowInsecureUpstream = String(merged.ALLOW_INSECURE_UPSTREAM || "").toLowerCase() === "true"
    || String(merged.ALLOW_INSECURE_UPSTREAM || "") === "1";

  const rawDomains = String(merged.PUBLIC_DOMAIN || "").split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  const publicDomains = [];
  for (const item of rawDomains) {
    const cleaned = isValidDomain(item);
    if (!cleaned) {
      throw new Error(
        `Invalid PUBLIC_DOMAIN "${item}". Telegram WEB Proxy rejects raw IP addresses — use a valid domain (e.g. ir.yourdomain.ir) with an A record pointing to your Iran server IP.`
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
    throw new Error(`Invalid UPSTREAM_URL "${rawUpstream}". Include https:// (e.g. https://cf.yourdomain.com).`);
  }
  if (upstreamUrl.protocol !== "https:" && !(allowInsecureUpstream && upstreamUrl.protocol === "http:")) {
    throw new Error("UPSTREAM_URL must use https:// (TLS is required between TunnelGosha and ProxyGosha).");
  }
  const upstreamPort = upstreamUrl.port
    ? parseInt(upstreamUrl.port, 10)
    : (upstreamUrl.protocol === "https:" ? 443 : 80);

  const relayKey = String(merged.RELAY_KEY || "").trim();
  if (relayKey.length < 16 || relayKey.length > 128 || !/^[\x21-\x7e]+$/.test(relayKey)) {
    throw new Error("RELAY_KEY is required and must be 16-128 printable ASCII characters with no spaces.");
  }

  const upstreamIp = String(merged.UPSTREAM_IP || "").trim().replace(/^\[|\]$/g, "");
  if (upstreamIp && !isValidIp(upstreamIp)) {
    throw new Error(`Invalid UPSTREAM_IP "${upstreamIp}". Provide a valid IPv4 or IPv6 address (or leave empty).`);
  }

  const rawFamily = String(merged.UPSTREAM_FAMILY || "4").trim().toLowerCase();
  let upstreamFamily = "4";
  if (rawFamily === "4" || rawFamily === "ipv4") upstreamFamily = "4";
  else if (rawFamily === "6" || rawFamily === "ipv6") upstreamFamily = "6";
  else if (rawFamily === "auto" || rawFamily === "0" || rawFamily === "") upstreamFamily = "auto";
  else throw new Error(`Invalid UPSTREAM_FAMILY "${rawFamily}". Use 4, 6, or auto.`);

  const rawProfile = String(merged.TUNNEL_PROFILE || "balanced").trim().toLowerCase();
  const profile = TUNNEL_PROFILES[rawProfile] || TUNNEL_PROFILES.balanced;
  if (merged.TUNNEL_PROFILE && !TUNNEL_PROFILES[rawProfile]) {
    throw new Error(`Invalid TUNNEL_PROFILE "${rawProfile}". Use video, balanced, or mobile.`);
  }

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
  const listenPort = parseInt(String(merged.LISTEN_PORT || "8080"), 10);
  if (!Number.isInteger(listenPort) || listenPort < 0 || listenPort > 65535) {
    throw new Error("LISTEN_PORT must be an integer between 0 and 65535.");
  }

  const tlsCert = String(merged.TLS_CERT || "").trim();
  const tlsKey = String(merged.TLS_KEY || "").trim();
  if ((tlsCert && !tlsKey) || (!tlsCert && tlsKey)) {
    throw new Error("Both TLS_CERT and TLS_KEY must be provided together to enable direct native HTTPS mode.");
  }

  const requestTimeoutMs = Math.max(5000, parseInt(String(merged.REQUEST_TIMEOUT_MS || profile.requestTimeoutMs), 10) || profile.requestTimeoutMs);
  const wsIdleTimeoutMs = Math.max(15000, parseInt(String(merged.WS_IDLE_TIMEOUT_MS || profile.wsIdleTimeoutMs), 10) || profile.wsIdleTimeoutMs);
  const wsKeepAliveMs = Math.max(5000, parseInt(String(merged.WS_KEEPALIVE_MS || profile.wsKeepAliveMs), 10) || profile.wsKeepAliveMs);
  const wsHandshakeTimeoutMs = Math.max(4000, parseInt(String(merged.WS_HANDSHAKE_TIMEOUT_MS || profile.wsHandshakeTimeoutMs), 10) || profile.wsHandshakeTimeoutMs);
  const maxWsConns = Math.max(16, Math.min(16384, parseInt(String(merged.MAX_WS_CONNS || profile.maxWsConns), 10) || profile.maxWsConns));
  const quiet = String(merged.QUIET || "").toLowerCase() === "true" || String(merged.QUIET || "") === "1";

  return {
    publicDomains,
    upstreamUrl,
    upstreamHost: upstreamUrl.hostname,
    upstreamHostHeader: upstreamUrl.host,
    upstreamPort,
    upstreamIsHttps: upstreamUrl.protocol === "https:",
    upstreamIp,
    upstreamFamily,
    profile: profile.id,
    tcpBufferKb,
    tcpBufferBytes: tcpBufferKb * 1024,
    proxySecret,
    panelKey,
    envFile: String(merged.ENV_FILE || "").trim(),
    relayKey,
    listenHost,
    listenPort,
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

function makePinnedLookup(ip) {
  const family = ip.includes(":") ? 6 : 4;
  return (_hostname, options, cb) => {
    if (typeof options === "function") {
      options(null, ip, family);
      return;
    }
    if (options && options.all) {
      cb(null, [{ address: ip, family }]);
      return;
    }
    cb(null, ip, family);
  };
}

function buildUpstreamAgent(cfg) {
  const agentOpts = {
    keepAlive: true,
    keepAliveMsecs: cfg.wsKeepAliveMs || 15000,
    maxSockets: 256,
    maxFreeSockets: 32
  };
  if (cfg.upstreamIp) {
    agentOpts.lookup = makePinnedLookup(cfg.upstreamIp);
  } else if (cfg.upstreamFamily === "4" || cfg.upstreamFamily === "6") {
    agentOpts.family = Number(cfg.upstreamFamily);
  }
  return cfg.upstreamIsHttps
    ? new https.Agent({ ...agentOpts, servername: cfg.upstreamHost })
    : new http.Agent(agentOpts);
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
      timeout: timeoutMs,
      headers: { "User-Agent": "TunnelGosha-Doctor/1.1" }
    }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { if (body.length < 2048) body += chunk; });
      res.on("end", () => {
        const m = /^ip=(.+)$/m.exec(body);
        resolve(m ? m[1].trim() : "");
      });
    });
    req.on("timeout", () => { req.destroy(); resolve(""); });
    req.on("error", () => resolve(""));
    req.end();
  });
}

function probeUpstreamBridge(cfg, domain, cap, familyOverride) {
  return new Promise((resolve) => {
    const started = Date.now();
    const transport = cfg.upstreamIsHttps ? https : http;
    const opts = {
      protocol: cfg.upstreamUrl.protocol,
      hostname: cfg.upstreamHost,
      port: cfg.upstreamPort,
      path: `/?bridge=${encodeURIComponent(cap)}`,
      method: "GET",
      timeout: 7000,
      headers: {
        Host: cfg.upstreamHostHeader,
        "X-TunnelGosha-Auth": cfg.relayKey,
        "X-TunnelGosha-Host": domain,
        "User-Agent": "TunnelGosha-Doctor/1.1"
      },
      ...(cfg.upstreamIsHttps ? { servername: cfg.upstreamHost } : {})
    };
    if (cfg.upstreamIp) {
      opts.lookup = makePinnedLookup(cfg.upstreamIp);
    } else if (familyOverride === 4 || familyOverride === 6) {
      opts.family = familyOverride;
    }
    const req = transport.request(opts, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { if (body.length < 32768) body += c; });
      res.on("end", () => {
        const ms = Date.now() - started;
        const boot = body.match(/bootstrap="([^"]+)"/)?.[1] || "";
        const carrier = body.match(/carrierMode="([^"]+)"/)?.[1] || "";
        resolve({ ok: res.statusCode === 200 && !!boot, status: res.statusCode || 0, ms, boot, carrier });
      });
    });
    req.on("timeout", () => { req.destroy(); resolve({ ok: false, status: 0, ms: Date.now() - started, error: "timeout" }); });
    req.on("error", (err) => resolve({ ok: false, status: 0, ms: Date.now() - started, error: err.code || err.message }));
    req.end();
  });
}

function probeUpstreamSession(cfg, domain, bootstrap) {
  return new Promise((resolve) => {
    const started = Date.now();
    const transport = cfg.upstreamIsHttps ? https : http;
    const hello = Buffer.from([0x10, 0, 0, 0, 0, 0, 0, 1, 1]);
    const opts = {
      protocol: cfg.upstreamUrl.protocol,
      hostname: cfg.upstreamHost,
      port: cfg.upstreamPort,
      path: cfg.sessionPath,
      method: "POST",
      timeout: 7000,
      headers: {
        Host: cfg.upstreamHostHeader,
        Authorization: `Bearer ${bootstrap}`,
        "Content-Type": "application/octet-stream",
        "Content-Length": String(hello.length),
        "X-TunnelGosha-Auth": cfg.relayKey,
        "X-TunnelGosha-Host": domain
      },
      ...(cfg.upstreamIsHttps ? { servername: cfg.upstreamHost } : {})
    };
    if (cfg.upstreamIp) opts.lookup = makePinnedLookup(cfg.upstreamIp);
    else if (cfg.upstreamFamily === "4" || cfg.upstreamFamily === "6") opts.family = Number(cfg.upstreamFamily);

    const req = transport.request(opts, (res) => {
      res.resume();
      res.on("end", () => {
        const ms = Date.now() - started;
        const tok = String(res.headers["x-session-token"] || "");
        const carrier = String(res.headers["x-carrier-mode"] || "");
        resolve({ ok: res.statusCode === 200 && !!tok, status: res.statusCode || 0, ms, tok, carrier });
      });
    });
    req.on("timeout", () => { req.destroy(); resolve({ ok: false, status: 0, ms: Date.now() - started, error: "timeout" }); });
    req.on("error", (err) => resolve({ ok: false, status: 0, ms: Date.now() - started, error: err.code || err.message }));
    req.end(hello);
  });
}

function probeUpstreamWs(cfg, domain, sessionToken) {
  return new Promise((resolve) => {
    const started = Date.now();
    const connectHost = cfg.upstreamIp || cfg.upstreamHost;
    const sockOpts = {
      host: connectHost,
      port: cfg.upstreamPort
    };
    if (!cfg.upstreamIp && (cfg.upstreamFamily === "4" || cfg.upstreamFamily === "6")) {
      sockOpts.family = Number(cfg.upstreamFamily);
    }
    const sock = cfg.upstreamIsHttps
      ? tls.connect({ ...sockOpts, servername: cfg.upstreamHost, ALPNProtocols: ["http/1.1"] })
      : net.connect(sockOpts);

    let done = false;
    let buf = Buffer.alloc(0);
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { sock.destroy(); } catch (_) {}
      resolve({ ...res, ms: Date.now() - started });
    };
    const timer = setTimeout(() => finish({ ok: false, error: "timeout" }), 7000);
    sock.on("error", (err) => finish({ ok: false, error: err.code || err.message }));

    const sendReq = () => {
      const wsKey = crypto.randomBytes(16).toString("base64");
      sock.write([
        `GET ${cfg.wsPath} HTTP/1.1`,
        `Host: ${cfg.upstreamHostHeader}`,
        `Upgrade: websocket`,
        `Connection: Upgrade`,
        `Sec-WebSocket-Key: ${wsKey}`,
        `Sec-WebSocket-Version: 13`,
        `Sec-WebSocket-Protocol: tproxy-v1.${sessionToken}`,
        `X-TunnelGosha-Auth: ${cfg.relayKey}`,
        `X-TunnelGosha-Host: ${domain}`,
        "", ""
      ].join("\r\n"));
    };
    if (cfg.upstreamIsHttps) sock.once("secureConnect", sendReq);
    else sock.once("connect", sendReq);

    sock.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const idx = buf.indexOf("\r\n\r\n");
      if (idx === -1) return;
      const line = buf.subarray(0, buf.indexOf("\r\n")).toString("latin1");
      const ok = /^HTTP\/1\.[01]\s+101\b/i.test(line);
      finish({ ok, statusLine: line });
    });
  });
}

export async function runDoctor(cfg, opts = {}) {
  const skipExternalTrace = !!opts.skipExternalTrace;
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
        ? `Resolves to Cloudflare IP (${dnsIps.join(", ")})! Switch DNS to gray cloud (DNS-only).`
        : `Resolves to ${dnsIps.join(", ")} (direct / gray cloud OK)`,
      detailFa: orangeCloud
        ? `به آی‌پی کلودفلر (${dnsIps.join("، ")}) اشاره دارد! حتماً ابر کلودفلر را خاکستری (DNS-only) کنید.`
        : `متصل به ${dnsIps.join("، ")} (مستقیم / ابر خاکستری سالم)`
    });
  } catch (err) {
    checks.push({
      id: "dns",
      ok: false,
      labelEn: `DNS (${domain})`,
      labelFa: `DNS دامنه (${domain})`,
      detailEn: `DNS lookup failed (${err.code || err.message})`,
      detailFa: `خطای DNS (${err.code || err.message})`
    });
  }

  // 2. Outbound IPs toward Cloudflare (helps prevent RELAY_IP IPv4/IPv6 mismatch!)
  let outV4 = "";
  let outV6 = "";
  if (!skipExternalTrace) {
    [outV4, outV6] = await Promise.all([fetchTraceIp(4), fetchTraceIp(6)]);
    checks.push({
      id: "egress_ip",
      ok: !!(outV4 || outV6),
      labelEn: "Outbound IP toward Cloudflare",
      labelFa: "آی‌پی خروجی سمت کلودفلر (برای RELAY_IP)",
      detailEn: `IPv4: ${outV4 || "none"} | IPv6: ${outV6 || "none"} (active mode: ${cfg.upstreamFamily})`,
      detailFa: `IPv4: ${outV4 || "ندارد"} | IPv6: ${outV6 || "ندارد"} (حالت فعال: ${cfg.upstreamFamily})`
    });
  }

  // 3. Stage 2 -> Stage 3 -> Stage 4 live protocol test against upstream ProxyGosha
  if (!cfg.proxySecret) {
    checks.push({
      id: "bridge",
      ok: false,
      labelEn: "Live Bridge / Session / WSS Test",
      labelFa: "تست زنده Bridge / Session / WebSocket",
      detailEn: "Set PROXY_SECRET in .env to run full end-to-end Stage 2–4 verification.",
      detailFa: "برای اجرای تست کامل مراحل ۲ تا ۴، مقدار PROXY_SECRET را در فایل .env تنظیم کنید."
    });
  } else {
    const secBytes = Buffer.from(cfg.proxySecret.replace(/^dd/i, ""), "hex");
    const cap = crypto.createHmac("sha256", Buffer.concat([Buffer.from([0xdd]), secBytes]))
      .update("tdesktop-web-proxy-bridge-v1\n" + domain)
      .digest("base64url");

    const activeFam = cfg.upstreamFamily === "4" ? 4 : (cfg.upstreamFamily === "6" ? 6 : 0);
    const s2 = await probeUpstreamBridge(cfg, domain, cap, activeFam);
    checks.push({
      id: "stage2",
      ok: s2.ok,
      labelEn: "Stage 2: ProxyGosha Bridge Handshake",
      labelFa: "مرحله ۲: هندشیک Bridge با ProxyGosha",
      detailEn: s2.ok
        ? `OK (${s2.ms} ms, carrier=${s2.carrier || "-"})`
        : `FAIL (HTTP ${s2.status || "err"} ${s2.error || "decoy returned — check RELAY_KEY, RELAY_DOMAIN, RELAY_IP, or PROXY_SECRET"})`,
      detailFa: s2.ok
        ? `موفق (${s2.ms} میلی‌ثانیه، حامل=${s2.carrier || "-"})`
        : `ناموفق (وضعیت ${s2.status || "خطا"} — صفحه پوششی برگشت؛ RELAY_KEY، RELAY_DOMAIN، RELAY_IP یا PROXY_SECRET را چک کنید)`
    });

    if (s2.ok) {
      const s3 = await probeUpstreamSession(cfg, domain, s2.boot);
      checks.push({
        id: "stage3",
        ok: s3.ok,
        labelEn: "Stage 3: Session Bootstrap",
        labelFa: "مرحله ۳: ساخت نشست (/api/v1/session)",
        detailEn: s3.ok ? `OK (${s3.ms} ms, carrier=${s3.carrier})` : `FAIL (HTTP ${s3.status || "err"} ${s3.error || ""})`,
        detailFa: s3.ok ? `موفق (${s3.ms} میلی‌ثانیه، حامل=${s3.carrier})` : `ناموفق (${s3.status || "خطا"})`
      });

      if (s3.ok) {
        const s4 = await probeUpstreamWs(cfg, domain, s3.tok);
        checks.push({
          id: "stage4",
          ok: s4.ok,
          labelEn: "Stage 4: WebSocket Upgrade (101)",
          labelFa: "مرحله ۴: اتصال WebSocket (کد 101)",
          detailEn: s4.ok ? `OK (${s4.ms} ms, 101 Switching Protocols)` : `FAIL (${s4.error || s4.statusLine || "rejected"})`,
          detailFa: s4.ok ? `موفق (${s4.ms} میلی‌ثانیه، 101 Switching Protocols)` : `ناموفق (${s4.error || s4.statusLine || "رد شد"})`
        });
      }
    }
  }

  return {
    ok: checks.every((c) => c.ok),
    domain,
    outV4,
    outV6,
    checks
  };
}

// ---- Optional Zero-JS Glassmorphism Web Panel (served ONLY at /<PANEL_KEY>) ----
const PANEL_CSS = `*,*::before,*::after{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;min-height:100vh;font-family:system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif;color:#e6eefb;line-height:1.75;background:radial-gradient(680px circle at 12% 6%,rgba(56,189,248,.22),transparent 58%),radial-gradient(620px circle at 88% 12%,rgba(129,140,248,.24),transparent 58%),radial-gradient(700px circle at 50% 98%,rgba(16,185,129,.16),transparent 60%),linear-gradient(155deg,#040814 0%,#0b132b 48%,#071120 100%)}.shell{padding:14px 14px 40px}main{max-width:860px;margin:0 auto}.topbar{position:sticky;top:10px;z-index:40;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;background:rgba(15,23,42,.72);backdrop-filter:blur(22px) saturate(165%);-webkit-backdrop-filter:blur(22px) saturate(165%);border:1px solid rgba(148,163,184,.22);border-radius:14px;padding:8px 12px;margin-bottom:16px;box-shadow:0 14px 36px rgba(2,6,23,.48)}.nav-group{display:flex;align-items:center;flex-wrap:wrap;gap:6px}.navbtn{display:inline-flex;align-items:center;gap:5px;padding:6px 12px;border-radius:9px;font-size:13px;font-weight:600;text-decoration:none;background:rgba(255,255,255,.08);color:#e2e8f0;border:1px solid rgba(148,163,184,.26);cursor:pointer;user-select:none;transition:background .18s ease,transform .15s ease}.navbtn:hover{background:rgba(56,189,248,.2);border-color:rgba(125,211,252,.45);color:#fff;transform:translateY(-1px)}.navbtn-pri{background:rgba(14,165,233,.22);color:#bae6fd;border-color:rgba(56,189,248,.42)}nav.lang{display:inline-flex;gap:4px;font-size:13px}nav.lang label{cursor:pointer;padding:5px 11px;border-radius:8px;color:#93c5fd;user-select:none}#l-en:checked~.shell nav.lang label[for=l-en],#l-fa:checked~.shell nav.lang label[for=l-fa]{background:rgba(56,189,248,.22);color:#e0f2fe;border:1px solid rgba(56,189,248,.35);font-weight:700}#l-fa:checked~.shell main{direction:rtl;font-family:Tahoma,system-ui,sans-serif}.gcard{background:rgba(15,23,42,.56);backdrop-filter:blur(24px) saturate(175%);-webkit-backdrop-filter:blur(24px) saturate(175%);border:1px solid rgba(148,163,184,.22);border-radius:18px;padding:16px 20px;margin:14px 0;box-shadow:0 20px 50px rgba(2,6,23,.52),inset 0 1px 0 rgba(255,255,255,.12)}.gcard-hero{background:linear-gradient(135deg,rgba(14,165,233,.16),rgba(99,102,241,.16) 55%,rgba(16,185,129,.11));border-color:rgba(125,211,252,.28)}.gcard-ok{background:rgba(6,78,59,.45);border-color:rgba(52,211,153,.4);border-inline-start:4px solid #34d399}.gcard-warn{background:rgba(120,53,15,.44);border-color:rgba(251,191,36,.4);border-inline-start:4px solid #fbbf24}.gtitle{font-size:22px;font-weight:800;margin:0 0 6px;background:linear-gradient(90deg,#f8fafc,#7dd3fc,#c7d2fe);-webkit-background-clip:text;background-clip:text;color:transparent}.gsec{font-size:15px;font-weight:700;color:#f1f5f9;margin:0 0 8px;display:flex;align-items:center;flex-wrap:wrap;gap:6px}.muted{color:#94a3b8;font-size:13px}.gbadge{display:inline-block;font-size:11px;font-weight:600;padding:2px 10px;border-radius:999px;background:rgba(148,163,184,.16);border:1px solid rgba(148,163,184,.28);color:#e2e8f0}.gbadge-ok{background:rgba(16,185,129,.18);border-color:rgba(52,211,153,.45);color:#a7f3d0}.gbadge-cyan{background:rgba(14,165,233,.18);border-color:rgba(56,189,248,.45);color:#bae6fd}.kpi-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0}.kpi{background:rgba(2,6,23,.42);border:1px solid rgba(148,163,184,.18);border-radius:13px;padding:11px 13px}.kpi-lbl{font-size:11.5px;color:#93c5fd;font-weight:600}.kpi-val{font-size:17px;font-weight:800;color:#f8fafc;margin-top:2px;direction:ltr;text-align:start}#l-fa:checked~.shell .kpi-val{text-align:end}.kpi-sub{font-size:11.5px;color:#94a3b8;margin-top:2px}.fgrid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:10px 0}.ffield label{display:block;font-size:13px;font-weight:600;color:#cbd5e1;margin-bottom:4px}.ffield select,.ffield input[type=text],textarea{width:100%;padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(2,6,23,.62);color:#f1f5f9;font-size:13px;font-family:inherit}.ffield input[type=text],textarea,code{direction:ltr;text-align:left;font-family:ui-monospace,Consolas,monospace;font-size:12px}.ffield select option{background:#0f172a;color:#f1f5f9}textarea.one{height:38px;resize:none;user-select:all;-webkit-user-select:all}code{background:rgba(148,163,184,.16);color:#7dd3fc;padding:1px 6px;border-radius:5px}a.btn,button.btn{display:block;width:100%;text-align:center;background:linear-gradient(135deg,#0ea5e9,#6366f1);color:#fff;text-decoration:none;padding:10px 14px;border-radius:11px;margin:7px 0;font-weight:700;border:none;cursor:pointer;font-family:inherit;font-size:14px;box-shadow:0 8px 24px rgba(56,189,248,.24)}a.btn:hover,button.btn:hover{opacity:.95;transform:translateY(-1px)}.tscroll{overflow-x:auto;margin-top:6px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:8px 10px;border-bottom:1px solid rgba(148,163,184,.16);text-align:start;vertical-align:top}.ok{color:#34d399;font-weight:700}.bad{color:#fb7185;font-weight:700}.bottom-nav{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:18px;padding-top:12px;border-top:1px solid rgba(148,163,184,.2)}footer.credit{margin:26px 0 8px;text-align:center;font-size:12px;color:rgba(203,213,225,.6);direction:ltr}@media(max-width:640px){.fgrid{grid-template-columns:1fr}.kpi-grid{grid-template-columns:1fr 1fr}}.fa{display:none}#l-fa:checked~.shell span.fa{display:inline}#l-fa:checked~.shell a.navbtn.fa{display:inline-flex}#l-fa:checked~.shell div.fa,#l-fa:checked~.shell p.fa,#l-fa:checked~.shell form.fa,#l-fa:checked~.shell a.btn.fa{display:block}#l-en:checked~.shell .fa,#l-fa:checked~.shell .en{display:none!important}`;

function bi(en, fa) {
  return `<span class="en">${en}</span><span class="fa">${fa}</span>`;
}

function renderPanelHtml(cfg, stats, startedAt, lang, savedState, doctorResult) {
  const fa = lang === "fa";
  const baseHref = "/" + encodeURIComponent(cfg.panelKey);
  const saveAction = baseHref + "/save";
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

  const headerNav = `<a class="navbtn navbtn-pri en" href="${escapeHtml(baseHref + "?doctor=1")}">&#129658; Run 5-Stage Doctor</a>`
    + `<a class="navbtn navbtn-pri fa" href="${escapeHtml(baseHref + "?doctor=1&lang=fa")}">&#129658; اجرای عیب‌یاب ۵ مرحله‌ای</a>`
    + `<a class="navbtn en" href="${escapeHtml(baseHref)}">&#8635; Refresh</a>`
    + `<a class="navbtn fa" href="${escapeHtml(baseHref + "?lang=fa")}">&#8635; به‌روزرسانی</a>`
    + `<a class="navbtn en" href="/" target="_blank" rel="noopener">&#127760; Decoy Site</a>`
    + `<a class="navbtn fa" href="/" target="_blank" rel="noopener">&#127760; سایت پوششی</a>`;

  const linksCard = cfg.proxySecret
    ? `<div class="gcard"><div class="gsec">${bi("Ready Iran Tunnel Telegram Links", "لینک‌های آماده تلگرام (مسیر سرور ایران)")} <span class="gbadge gbadge-ok">${bi("1-Click Select", "انتخاب با یک کلیک")}</span></div>`
      + cfg.publicDomains.map((dom) => {
        const link = `tg://webproxy?server=${encodeURIComponent(dom)}&secret=${cfg.proxySecret}`;
        return `<div style="margin:10px 0"><div class="muted" style="margin-bottom:4px"><code>${escapeHtml(dom)}</code></div>
<a class="btn en" href="${escapeHtml(link)}">Connect in Telegram via ${escapeHtml(dom)}</a>
<a class="btn fa" href="${escapeHtml(link)}">اتصال در تلگرام از طریق ${escapeHtml(dom)}</a>
<textarea class="one" readonly>${escapeHtml(link)}</textarea></div>`;
      }).join("") + `</div>`
    : `<div class="gcard"><div class="gsec">${bi("Telegram Links", "لینک‌های تلگرام")}</div><p class="muted" style="margin:0">${bi(
      "Set <code>PROXY_SECRET</code> in <code>.env</code> (copied from ProxyGosha Tunnel Mode) to display 1-click Telegram links here.",
      "برای نمایش دکمه اتصال یک‌کلیکه تلگرام، مقدار <code>PROXY_SECRET</code> را از Tunnel Mode پروکسی‌گشا در فایل <code>.env</code> قرار دهید."
    )}</p></div>`;

  const formEn = `<form class="en" method="POST" action="${escapeHtml(saveAction)}">
<input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
<input type="hidden" name="lang" value="en">
<div class="fgrid">
  <div class="ffield">
    <label for="p-prof-en">Network / Media Profile (TUNNEL_PROFILE)</label>
    <select id="p-prof-en" name="tunnel_profile">
      <option value="video"${sel(cfg.profile, "video")}>Video &amp; High-Throughput (512 KB buffer, 5m idle)</option>
      <option value="balanced"${sel(cfg.profile, "balanced")}>Balanced (256 KB buffer, 3m idle — default)</option>
      <option value="mobile"${sel(cfg.profile, "mobile")}>Mobile / Irancell &amp; Lossy Links (64 KB buffer, fast keepalive)</option>
    </select>
  </div>
  <div class="ffield">
    <label for="p-fam-en">Upstream IP Stack to Cloudflare (UPSTREAM_FAMILY)</label>
    <select id="p-fam-en" name="upstream_family">
      <option value="4"${sel(cfg.upstreamFamily, "4")}>IPv4 Only (recommended — avoids RELAY_IP IPv6 mismatches)</option>
      <option value="auto"${sel(cfg.upstreamFamily, "auto")}>Auto (system IPv4 / IPv6)</option>
      <option value="6"${sel(cfg.upstreamFamily, "6")}>IPv6 Only</option>
    </select>
  </div>
  <div class="ffield">
    <label for="p-ip-en">Clean Cloudflare IP Override (UPSTREAM_IP, optional)</label>
    <input type="text" id="p-ip-en" name="upstream_ip" value="${escapeHtml(cfg.upstreamIp)}" placeholder="Leave blank for automatic DNS (e.g. 104.16.x.x)">
  </div>
  <div class="ffield">
    <label for="p-buf-en">Custom Socket Buffer KB (TCP_BUFFER_KB, optional 16–1024)</label>
    <input type="text" id="p-buf-en" name="tcp_buffer_kb" value="" placeholder="Auto from profile (${cfg.tcpBufferKb} KB active)">
  </div>
</div>
<button class="btn" type="submit">Apply Live &amp; Save Settings</button>
</form>`;

  const formFa = `<form class="fa" method="POST" action="${escapeHtml(saveAction)}">
<input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
<input type="hidden" name="lang" value="fa">
<div class="fgrid">
  <div class="ffield">
    <label for="p-prof-fa">پروفایل شبکه و دانلود (TUNNEL_PROFILE)</label>
    <select id="p-prof-fa" name="tunnel_profile">
      <option value="video"${sel(cfg.profile, "video")}>دانلود فیلم و ترافیک سنگین (بافر ۵۱۲ کیلوبایت، تایم‌اوت ۵ دقیقه)</option>
      <option value="balanced"${sel(cfg.profile, "balanced")}>متعادل (بافر ۲۵۶ کیلوبایت، تایم‌اوت ۳ دقیقه — پیش‌فرض)</option>
      <option value="mobile"${sel(cfg.profile, "mobile")}>موبایل، ایرانسل و خطوط با پکت‌لاس (بافر ۶۴ کیلوبایت، KeepAlive سریع)</option>
    </select>
  </div>
  <div class="ffield">
    <label for="p-fam-fa">مسیر ارتباطی به کلودفلر (UPSTREAM_FAMILY)</label>
    <select id="p-fam-fa" name="upstream_family">
      <option value="4"${sel(cfg.upstreamFamily, "4")}>فقط IPv4 (پیشنهادی — جلوگیری از خطای IPv6 در RELAY_IP)</option>
      <option value="auto"${sel(cfg.upstreamFamily, "auto")}>خودکار (IPv4 / IPv6 سیستم)</option>
      <option value="6"${sel(cfg.upstreamFamily, "6")}>فقط IPv6</option>
    </select>
  </div>
  <div class="ffield">
    <label for="p-ip-fa">آی‌پی تمیز کلودفلر (UPSTREAM_IP — اختیاری)</label>
    <input type="text" id="p-ip-fa" name="upstream_ip" value="${escapeHtml(cfg.upstreamIp)}" placeholder="خالی بگذارید برای DNS خودکار (مثلاً 104.16.x.x)">
  </div>
  <div class="ffield">
    <label for="p-buf-fa">بافر دستی سوکت به کیلوبایت (TCP_BUFFER_KB — اختیاری ۱۶ تا ۱۰۲۴)</label>
    <input type="text" id="p-buf-fa" name="tcp_buffer_kb" value="" placeholder="خودکار از پروفایل (فعلی: ${cfg.tcpBufferKb} KB)">
  </div>
</div>
<button class="btn" type="submit">اعمال زنده و ذخیره تنظیمات</button>
</form>`;

  const doctorCard = doctorResult
    ? `<div class="gcard ${doctorResult.ok ? "gcard-ok" : "gcard-warn"}">
  <div class="gsec">${bi("5-Stage Live Doctor Report", "گزارش زنده عیب‌یاب ۵ مرحله‌ای")} <span class="gbadge ${doctorResult.ok ? "gbadge-ok" : ""}">${doctorResult.ok ? bi("ALL PASS", "همه مراحل موفق") : bi("ISSUES FOUND", "نیاز به بررسی")}</span></div>
  <div class="nav-group" style="margin-bottom:8px">
    <a class="navbtn navbtn-pri en" href="${escapeHtml(baseHref + "?doctor=1")}">&#8635; Run Doctor Again</a>
    <a class="navbtn navbtn-pri fa" href="${escapeHtml(baseHref + "?doctor=1&lang=fa")}">&#8635; اجرای مجدد عیب‌یاب</a>
    <a class="navbtn en" href="${escapeHtml(baseHref)}">&#10005; Clear Report</a>
    <a class="navbtn fa" href="${escapeHtml(baseHref + "?lang=fa")}">&#10005; بستن گزارش</a>
  </div>
  <div class="tscroll"><table><tr><th>${bi("Check", "بررسی")}</th><th>${bi("Status", "وضعیت")}</th><th>${bi("Detail", "جزئیات")}</th></tr>
  ${doctorResult.checks.map((c) => `<tr><td>${bi(escapeHtml(c.labelEn), escapeHtml(c.labelFa))}</td><td class="${c.ok ? "ok" : "bad"}">${c.ok ? bi("OK", "موفق") : bi("FAIL", "خطا")}</td><td class="muted">${bi(escapeHtml(c.detailEn), escapeHtml(c.detailFa))}</td></tr>`).join("")}
  </table></div></div>`
    : "";

  return `<!doctype html><html lang="${fa ? "fa" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${fa ? "پنل مدیریت TunnelGosha" : "TunnelGosha Control Panel"}</title><style>${PANEL_CSS}</style></head><body>
<input type="radio" name="l" id="l-en" hidden${fa ? "" : " checked"}><input type="radio" name="l" id="l-fa" hidden${fa ? " checked" : ""}>
<div class="shell" id="top"><main>
<header class="topbar"><div class="nav-group">${headerNav}</div><nav class="lang"><label for="l-en">English</label><label for="l-fa">فارسی</label></nav></header>
<div class="gcard gcard-hero">
  <h1 class="gtitle">${bi("TunnelGosha Control Panel", "پنل مدیریت TunnelGosha (سرور ایران)")}</h1>
  <div style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px">
    <span class="gbadge gbadge-ok">v${escapeHtml(VERSION)}</span>
    <span class="gbadge gbadge-cyan">${bi("Profile: " + escapeHtml(cfg.profile), "پروفایل: " + escapeHtml(cfg.profile))}</span>
    <span class="gbadge">${bi("Upstream: IPv" + escapeHtml(cfg.upstreamFamily === "auto" ? "4/6" : cfg.upstreamFamily), "مسیر کلودفلر: IPv" + escapeHtml(cfg.upstreamFamily === "auto" ? "4/6" : cfg.upstreamFamily))}</span>
    <span class="gbadge">${cfg.tcpBufferKb} KB</span>
  </div>
  <p class="muted" style="margin:0">${bi("Relay domain(s):", "دامنه سرور ایران:")} <code>${escapeHtml(cfg.publicDomains.join(", "))}</code> &rarr; <code>${escapeHtml(cfg.upstreamUrl.origin)}</code></p>
</div>
${banner}
<div class="kpi-grid">
  <div class="kpi"><div class="kpi-lbl">${bi("WebSockets", "اتصال‌های WS")}</div><div class="kpi-val">${stats.activeWs} / ${stats.totalWs}</div><div class="kpi-sub">${bi("active / total", "فعال / کل")}</div></div>
  <div class="kpi"><div class="kpi-lbl">${bi("HTTP Requests", "درخواست‌های HTTP")}</div><div class="kpi-val">${stats.totalHttp}</div><div class="kpi-sub">${bi("errors: " + stats.upstreamErrors, "خطاها: " + stats.upstreamErrors)}</div></div>
  <div class="kpi"><div class="kpi-lbl">${bi("Socket Buffer", "بافر سوکت")}</div><div class="kpi-val">${cfg.tcpBufferKb} KB</div><div class="kpi-sub">${bi("profile: " + escapeHtml(cfg.profile), "پروفایل: " + escapeHtml(cfg.profile))}</div></div>
  <div class="kpi"><div class="kpi-lbl">${bi("Uptime", "مدت فعالیت")}</div><div class="kpi-val">${escapeHtml(fmtDuration((Date.now() - startedAt) / 1000))}</div><div class="kpi-sub">${bi("ws-rejected: " + stats.wsRejected, "WS ردشده: " + stats.wsRejected)}</div></div>
</div>
${doctorCard}
${linksCard}
<div class="gcard">
  <div class="gsec">${bi("Live Performance &amp; Network Tuning", "تنظیمات زنده سرعت، فیلم و شبکه")}</div>
  <p class="muted" style="margin:0 0 8px">${bi(
    "Switch profiles live with zero SSH needed. Use <b>Video</b> for faster media downloads, <b>Mobile</b> for Irancell / lossy links, or pin a clean Cloudflare IP.",
    "بدون نیاز به SSH پروفایل شبکه را زنده تغییر دهید. برای دانلود سریع‌تر فیلم حالت <b>Video</b>، برای ایرانسل حالت <b>Mobile</b>، یا برای مسیر بهتر آی‌پی تمیز کلودفلر وارد کنید."
  )}</p>
  ${formEn}
  ${formFa}
</div>
<div class="bottom-nav">
  <div class="nav-group">${headerNav}</div>
  <a class="navbtn" href="#top">${bi("&uarr; Back to Top", "&uarr; بازگشت به بالا")}</a>
</div>
<footer class="credit">TunnelGosha v${escapeHtml(VERSION)} &middot; Zero-JS Secret Panel &middot; Companion for ProxyGosha</footer>
</main></div></body></html>`;
}

/**
 * Creates a TunnelGosha relay server instance without binding it yet (call server.listen()).
 */
export function createTunnelServer(config) {
  const startedAt = Date.now();
  const stats = {
    activeWs: 0,
    totalHttp: 0,
    totalWs: 0,
    wsRejected: 0,
    upstreamErrors: 0
  };
  const openWsSockets = new Set();

  const log = (msg) => {
    if (!config.quiet) {
      process.stdout.write(`[tunnelgosha] ${new Date().toISOString()} ${msg}\n`);
    }
  };

  let upstreamAgent = buildUpstreamAgent(config);

  const carrierPaths = new Set([
    config.sessionPath,
    config.upPath,
    config.downPath,
    "/api/v1/session",
    "/api/v1/up",
    "/api/v1/down"
  ]);
  const wsPaths = new Set([config.wsPath, "/api/v1/ws"]);

  function applyLiveTuning(nextProfile, nextFamily, nextUpstreamIp, nextBufKb) {
    const prof = TUNNEL_PROFILES[nextProfile] || TUNNEL_PROFILES.balanced;
    config.profile = prof.id;
    config.upstreamFamily = nextFamily;
    config.upstreamIp = nextUpstreamIp;
    config.tcpBufferKb = nextBufKb || prof.tcpBufferKb;
    config.tcpBufferBytes = config.tcpBufferKb * 1024;
    config.wsIdleTimeoutMs = prof.wsIdleTimeoutMs;
    config.wsKeepAliveMs = prof.wsKeepAliveMs;
    config.wsHandshakeTimeoutMs = prof.wsHandshakeTimeoutMs;
    config.requestTimeoutMs = prof.requestTimeoutMs;
    config.maxWsConns = prof.maxWsConns;

    const oldAgent = upstreamAgent;
    upstreamAgent = buildUpstreamAgent(config);
    setTimeout(() => { try { oldAgent.destroy(); } catch (_) {} }, 5000).unref();

    let persisted = false;
    if (config.envFile) {
      try {
        persisted = updateDotEnvFile(config.envFile, {
          TUNNEL_PROFILE: config.profile,
          UPSTREAM_FAMILY: config.upstreamFamily,
          UPSTREAM_IP: config.upstreamIp,
          TCP_BUFFER_KB: nextBufKb ? String(nextBufKb) : ""
        });
      } catch (_) {
        persisted = false;
      }
    }
    log(`live tuning updated: profile=${config.profile} family=${config.upstreamFamily} buf=${config.tcpBufferKb}KB persisted=${persisted}`);
    return persisted;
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
      "Referrer-Policy": allowForm ? "same-origin" : "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action ${allowForm ? "'self'" : "'none'"}; frame-ancestors 'none'`
    };
  }

  async function handlePanelRequest(req, res, parsed, route, method) {
    const lang = parsed.searchParams.get("lang") === "fa" ? "fa" : "en";
    const baseHref = "/" + encodeURIComponent(config.panelKey);
    const redirect = (saved, redirLang) => {
      const qs = new URLSearchParams();
      if (saved) qs.set("saved", saved);
      if (redirLang === "fa") qs.set("lang", "fa");
      res.writeHead(303, {
        Location: baseHref + (qs.toString() ? "?" + qs.toString() : ""),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer"
      });
      res.end();
    };

    if (route === "save" && method === "POST") {
      const sfs = String(req.headers["sec-fetch-site"] || "").toLowerCase();
      if (sfs === "cross-site") {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }
      const chunks = [];
      let total = 0;
      req.on("data", (c) => {
        total += c.length;
        if (total <= 8192) chunks.push(c);
      });
      req.on("end", () => {
        if (total > 8192) {
          redirect("invalid", lang);
          return;
        }
        const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        const formLang = form.get("lang") === "fa" ? "fa" : "en";
        if (!verifyPanelCsrf(config, form.get("_csrf"))) {
          redirect("csrf", formLang);
          return;
        }
        const prof = String(form.get("tunnel_profile") || "balanced").trim().toLowerCase();
        const fam = String(form.get("upstream_family") || "4").trim().toLowerCase();
        const upIp = String(form.get("upstream_ip") || "").trim().replace(/^\[|\]$/g, "");
        const bufRaw = String(form.get("tcp_buffer_kb") || "").trim();

        if (!TUNNEL_PROFILES[prof]) { redirect("invalid", formLang); return; }
        if (fam !== "4" && fam !== "6" && fam !== "auto") { redirect("invalid", formLang); return; }
        if (upIp && !isValidIp(upIp)) { redirect("invalid", formLang); return; }
        let bufKb = 0;
        if (bufRaw) {
          bufKb = parseInt(bufRaw, 10);
          if (!Number.isInteger(bufKb) || bufKb < 16 || bufKb > 1024) { redirect("invalid", formLang); return; }
        }
        const persisted = applyLiveTuning(prof, fam, upIp, bufKb);
        redirect(persisted ? "ok" : "ok_mem", formLang);
      });
      return;
    }

    if (route === "save" && method === "GET") {
      redirect("", lang);
      return;
    }

    if (route === "panel" && (method === "GET" || method === "HEAD")) {
      const wantsDoctor = parsed.searchParams.get("doctor") === "1";
      const doctorResult = wantsDoctor
        ? await runDoctor(config, { skipExternalTrace: !config.upstreamIsHttps })
        : null;
      const html = renderPanelHtml(config, stats, startedAt, lang, parsed.searchParams.get("saved") || "", doctorResult);
      res.writeHead(200, panelHeaders(true));
      res.end(method === "HEAD" ? undefined : html);
      return;
    }

    proxyHttpToUpstream(req, res, "GET", "/", false);
  }

  function buildForwardHeaders(req, activeDomain, isCarrier) {
    const out = {};
    const connHeader = String(req.headers.connection || "").toLowerCase();
    const extraHop = new Set(connHeader.split(",").map((s) => s.trim()).filter(Boolean));

    for (const [k, v] of Object.entries(req.headers)) {
      const lower = k.toLowerCase();
      if (HOP_BY_HOP_HEADERS.has(lower) || extraHop.has(lower)) continue;
      if (lower.startsWith("x-tunnelgosha-") || lower.startsWith("cf-") || lower === "x-forwarded-for" || lower === "x-real-ip") continue;
      if (isCarrier && lower === "cookie") continue;
      if (v !== undefined) out[lower] = v;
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
    const reqOpts = {
      protocol: config.upstreamUrl.protocol,
      hostname: config.upstreamHost,
      port: config.upstreamPort,
      method,
      path: targetPath,
      headers,
      agent: upstreamAgent,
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
      if (!upReq.destroyed) upReq.destroy();
    });
  }

  function handleHttpRequest(req, res) {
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
      proxyHttpToUpstream(req, res, null, null, true);
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      proxyHttpToUpstream(req, res, "GET", "/", false);
      return;
    }

    proxyHttpToUpstream(req, res, null, null, false);
  }

  function handleUpgrade(req, clientSocket, head) {
    const rejectSocket = (statusLine = "HTTP/1.1 404 Not Found") => {
      stats.wsRejected++;
      try {
        if (!clientSocket.destroyed) {
          clientSocket.end(`${statusLine}\r\nContent-Type: text/plain\r\nContent-Length: 9\r\nConnection: close\r\n\r\nNot Found`);
        }
      } catch (_) {}
      try { clientSocket.destroy(); } catch (_) {}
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

    if (!wsPaths.has(parsed.pathname)) {
      rejectSocket();
      return;
    }
    if (stats.activeWs >= config.maxWsConns) {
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
    const connectHost = config.upstreamIp || config.upstreamHost;
    const baseConnectOpts = {
      host: connectHost,
      port: config.upstreamPort,
      highWaterMark: config.tcpBufferBytes
    };
    if (!config.upstreamIp && (config.upstreamFamily === "4" || config.upstreamFamily === "6")) {
      baseConnectOpts.family = Number(config.upstreamFamily);
    }

    const upstreamSocket = config.upstreamIsHttps
      ? tls.connect({
          ...baseConnectOpts,
          servername: config.upstreamHost,
          ALPNProtocols: ["http/1.1"]
        })
      : net.connect(baseConnectOpts);

    clientSocket.setNoDelay(true);
    clientSocket.setKeepAlive(true, config.wsKeepAliveMs);
    upstreamSocket.setNoDelay(true);
    upstreamSocket.setKeepAlive(true, config.wsKeepAliveMs);

    let cleaned = false;
    let counted = false;
    let handshakeDone = false;
    let handshakeBuf = Buffer.alloc(0);

    const handshakeTimer = setTimeout(() => {
      if (!handshakeDone) cleanup();
    }, config.wsHandshakeTimeoutMs);

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(handshakeTimer);
      if (counted) {
        counted = false;
        stats.activeWs = Math.max(0, stats.activeWs - 1);
      }
      openWsSockets.delete(clientSocket);
      openWsSockets.delete(upstreamSocket);
      if (!clientSocket.destroyed) clientSocket.destroy();
      if (!upstreamSocket.destroyed) upstreamSocket.destroy();
    };

    openWsSockets.add(clientSocket);
    openWsSockets.add(upstreamSocket);

    clientSocket.on("close", cleanup);
    upstreamSocket.on("close", cleanup);
    upstreamSocket.on("error", () => {
      stats.upstreamErrors++;
      cleanup();
    });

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

    if (config.upstreamIsHttps) {
      upstreamSocket.once("secureConnect", sendUpgradeRequest);
    } else {
      upstreamSocket.once("connect", sendUpgradeRequest);
    }

    const onHandshakeData = (chunk) => {
      if (cleaned || handshakeDone) return;
      handshakeBuf = Buffer.concat([handshakeBuf, chunk]);
      const headerEnd = handshakeBuf.indexOf("\r\n\r\n");
      if (headerEnd === -1) {
        if (handshakeBuf.length > MAX_WS_HEADER_BYTES) cleanup();
        return;
      }

      handshakeDone = true;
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

      clientSocket.setTimeout(config.wsIdleTimeoutMs, cleanup);
      upstreamSocket.setTimeout(config.wsIdleTimeoutMs, cleanup);

      clientSocket.pipe(upstreamSocket);
      upstreamSocket.pipe(clientSocket);
    };

    upstreamSocket.on("data", onHandshakeData);
  }

  let server;
  if (config.tlsCert && config.tlsKey) {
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
  server.on("upgrade", handleUpgrade);

  const shutdown = () => new Promise((resolve) => {
    for (const sock of Array.from(openWsSockets)) {
      try { sock.destroy(); } catch (_) {}
    }
    openWsSockets.clear();
    upstreamAgent.destroy();
    if (typeof server.closeIdleConnections === "function") server.closeIdleConnections();
    if (typeof server.closeAllConnections === "function") server.closeAllConnections();
    server.close(() => resolve());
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
  const fileVars = parseDotEnv(envFile);
  const mergedEnv = { ...fileVars, ...process.env, ENV_FILE: envFile };

  let config;
  try {
    config = loadConfig(mergedEnv);
  } catch (err) {
    process.stderr.write(`[tunnelgosha] Configuration error: ${err.message}\n`);
    process.exit(1);
  }

  if (process.argv.includes("--check")) {
    process.stdout.write(`[tunnelgosha] Config OK: ${config.publicDomains.join(", ")} -> ${config.upstreamUrl.origin} (profile=${config.profile}, family=IPv${config.upstreamFamily}, buf=${config.tcpBufferKb}KB)\n`);
    process.exit(0);
  }

  if (process.argv.includes("--doctor")) {
    runDoctor(config).then((report) => {
      process.stdout.write(`\n=== TunnelGosha v${VERSION} 5-Stage Doctor (${report.domain}) ===\n`);
      for (const c of report.checks) {
        const icon = c.ok ? "[OK]  " : "[FAIL]";
        process.stdout.write(`${icon} ${c.labelEn}\n       ${c.detailEn}\n`);
      }
      if (report.outV4 || report.outV6) {
        const ips = [report.outV4, report.outV6].filter(Boolean).join(", ");
        process.stdout.write(`\nTip for ProxyGosha RELAY_IP pinning: ${ips}\n`);
      }
      process.stdout.write(`\nOverall: ${report.ok ? "ALL CHECKS PASSED" : "ATTENTION NEEDED"}\n`);
      process.exit(report.ok ? 0 : 1);
    }).catch((err) => {
      process.stderr.write(`[tunnelgosha] Doctor error: ${err.message}\n`);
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
    const instance = createTunnelServer(config);
    const { server, shutdown, log } = instance;

    server.listen(config.listenPort, config.listenHost, () => {
      const addr = server.address();
      const proto = config.tlsCert ? "https" : "http";
      log(`v${VERSION} listening on ${proto}://${addr.address}:${addr.port} (profile=${config.profile}, family=IPv${config.upstreamFamily}, buf=${config.tcpBufferKb}KB)`);
      log(`public domain(s): ${config.publicDomains.join(", ")} -> upstream: ${config.upstreamUrl.origin}${config.upstreamIp ? " (pinned upstream IP active)" : ""}`);
      if (config.panelKey) {
        log("Secret Web Panel enabled at /<PANEL_KEY> (hidden behind decoy for unauthenticated requests).");
      }
      if (!config.tlsCert) {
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
