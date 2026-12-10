#!/usr/bin/env node
/**
 * TunnelGosha v1.2.0 — Iran Server Relay Companion for ProxyGosha
 *
 * Zero-dependency Node.js (>= 18.18) HTTPS & WebSocket reverse-tunnel relay
 * with network profiles (video / balanced / mobile), IPv4/IPv6 upstream control,
 * pairing-token installer support, 5-stage Doctor diagnostics, and an optional
 * server-rendered Web Control Panel on a secret path (/<PANEL_KEY>).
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
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { activeOutboundMode, createOutbound, DNS_MODES, launchAether, launchReality, loadOutboundConfig, OUTBOUND_MODES, readProxy, resolveOutbound, TLS_FRAGMENT_MODES } from "./outbound.mjs";
import { AETHER_FIELDS, aetherEnv, buildAetherArgs, inspectAetherCli } from "./outbound-aether.mjs";
import { scanAetherEndpoint } from "./aether-scan.mjs";
import { clearWarpKeys, enrollWarpKeys, readWarpStatus } from "./aether-warp.mjs";
import { OUTBOUND_PANEL_CSS, outboundPanelSettings, renderOutboundPanel } from "./outbound-panel.mjs";
import { parseRealityUrl } from "./outbound-reality.mjs";
import { xrayExecutable } from "./reality-runtime.mjs";
import { createRelayCarrier, HOP_HTTP_UP_LIMIT, hopRoute, loadRelayConfig, MAX_RELAY_MESSAGE, parseRelayPing, parseRelayProtocol, RELAY_TRANSPORTS } from "./relay.mjs";
import { acceptRelayWebSocket, validateRelayWebSocket } from "./relay-websocket.mjs";
import { initLocalCa, readLocalCa, readLocalTls } from "./local-ca.mjs";
import { canScanCloudflare, parseCleanScanOptions, parseScanOptions, scanSelection, startCleanIpScan, startIpScan } from "./scanner.mjs";
import { renderScannerPanel, SCANNER_CSS, scannerParams } from "./scanner-panel.mjs";
import { panelIcon, PANEL_ICON_CSS } from "./panel-icons.mjs";
import { buildSealedRuntime } from "./build-seal.mjs";
import { createUpdater } from "./update.mjs";
import { applySystemUpdate, createUpdateChild, serveUpdateSupervisor } from "./update-control.mjs";

export const VERSION = "1.2.0";
const MAX_BODY_BYTES = 16 * 1024 * 1024 + 65536; // Matches ProxyGosha REQUEST_LIMIT + headroom
const MAX_WS_HEADER_BYTES = 16384;
const RELAY_PING_PATH = "/_tg_relay_ping";
const DEFAULT_TRANSLATED_WS = 256;
const UPDATE_INTERVAL_MS = 30 * 60 * 1000;
const CORE_PATH_FIELDS = ["XRAY_BIN", "XRAY_SOCKS_PORT", "AETHER_BIN", "AETHER_SOCKS_PORT", "AETHER_CLI_STYLE", "AETHER_STATE_DIR"];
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
  return filePath && fs.existsSync(filePath) ? parseEnvText(fs.readFileSync(filePath, "utf8")) : {};
}

function parseEnvText(content) {
  const out = {};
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

function readSystemUpdateEnv(file) {
  // The relay account can replace its .env. A privileged updater must not follow links or read devices.
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || (stat.mode & 0o7777) !== 0o600 || stat.size > 128 * 1024) throw new Error("Invalid installed environment file.");
    const bytes = Buffer.alloc(stat.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const n = fs.readSync(fd, bytes, length, bytes.length - length, length);
      if (!n) break;
      length += n;
    }
    if (length !== stat.size || fs.fstatSync(fd).mtimeMs !== stat.mtimeMs) throw new Error("Installed environment file changed.");
    return parseEnvText(bytes.toString("utf8", 0, length));
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Atomically updates specific KEY=VALUE pairs inside an existing .env file,
 * preserving comments and untouched keys. Deletes keys whose value is "".
 */
export function updateDotEnvFile(filePath, updates) {
  if (!filePath) return false;
  const previous = fs.lstatSync(filePath, { throwIfNoEntry: false });
  if (previous && !previous.isFile()) throw new Error("The environment file must be a regular file.");
  const existing = previous ? fs.readFileSync(filePath, "utf8") : "";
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
  const fd = fs.openSync(tmpPath, "wx", 0o600);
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
  const maxWsOverride = parseInt(String(merged.MAX_WS_CONNS || ""), 10) || 0;
  const maxWsConns = Math.max(16, Math.min(16384, maxWsOverride || profile.maxWsConns));
  const rawTranslatedWs = String(merged.MAX_TRANSLATED_WS ?? "").trim();
  const translatedWsLimit = rawTranslatedWs ? Number(rawTranslatedWs) : DEFAULT_TRANSLATED_WS;
  if ((rawTranslatedWs && !/^\d{1,4}$/.test(rawTranslatedWs)) || translatedWsLimit < 1 || translatedWsLimit > 1024) {
    throw new Error("MAX_TRANSLATED_WS must be an integer between 1 and 1024.");
  }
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
    ...loadRelayConfig(merged, upstreamUrl.protocol === "https:", upstreamFamily),
    profile: profile.id,
    tcpBufferKb,
    tcpBufferOverrideKb: rawBufKb ? tcpBufferKb : 0,
    tcpBufferBytes: tcpBufferKb * 1024,
    proxySecret,
    panelKey,
    envFile: String(merged.ENV_FILE || "").trim(),
    managedSystemd: merged.TUNNELGOSHA_MANAGED_SYSTEMD === "1" || (process.platform === "linux" &&
      path.resolve(String(merged.ENV_FILE || ".env")) === "/etc/tunnelgosha/.env"),
    allowHttpInTests,
    updateCheckRoute: updateCheckRoute(merged),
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
    hasMaxWsOverride: !!maxWsOverride,
    translatedWsLimit,
    maxTranslatedWs: Math.min(maxWsConns, translatedWsLimit),
    quiet
  };
}

function updateCheckRoute(env) {
  const route = String(env.UPDATE_CHECK_ROUTE || "direct").trim().toLowerCase();
  if (route !== "direct" && route !== "outbound") throw new Error("UPDATE_CHECK_ROUTE must be direct or outbound.");
  return route;
}

function configuredUpdater(cfg, options) {
  const connect = cfg?.updateCheckRoute === "outbound" ? async (url, { signal }) => {
    const outbound = createOutbound({ ...cfg, upstreamHost: url.hostname.replace(/^\[|\]$/g, ""),
      upstreamPort: Number(url.port || (url.protocol === "https:" ? 443 : 80)), upstreamIsHttps: false,
      upstreamIp: "", upstreamDnsMode: "system", realityDnsMode: cfg.upstreamDnsMode, tlsFragmentMode: "off" });
    try {
      const socket = await outbound.connect({ signal });
      socket.once("close", () => outbound.destroy());
      return socket;
    } catch (error) {
      outbound.destroy();
      throw error;
    }
  } : undefined;
  return createUpdater({ ...options, currentVersion: VERSION, ...(connect ? { connect } : {}) });
}

function pickActiveDomain(req, config) {
  const rawHost = String(req.headers.host || "").trim().toLowerCase();
  const hostNoPort = rawHost.startsWith("[") ? rawHost : rawHost.replace(/:[0-9]+$/, "").replace(/\.$/, "");
  if (hostNoPort && config.publicDomains.includes(hostNoPort)) {
    return hostNoPort;
  }
  return config.publicDomains[0];
}

// ---- Stateless CSRF for the private Web Panel ----
function issuePanelCsrf(runtime) {
  const exp = Math.floor(Date.now() / 1000) + 7200;
  const nonce = crypto.randomBytes(12).toString("base64url");
  const payload = `${exp}.${nonce}`;
  const mac = runtime.sign("tg-panel-csrf-v2", payload);
  return `${payload}.${mac}`;
}

function verifyPanelCsrf(runtime, token) {
  const match = /^(\d{1,12})\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/.exec(token || "");
  if (!match) return false;
  const [, expStr, nonce, mac] = match;
  if (Number(expStr) < Math.floor(Date.now() / 1000)) return false;
  const expected = runtime.sign("tg-panel-csrf-v2", `${expStr}.${nonce}`);
  return safeEqual(mac, expected);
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
        const body = Buffer.concat(chunks, saved);
        resolve({ status: res.statusCode || 0, headers: res.headers, body, text: body.toString("utf8") });
      });
    });
    req.on("error", () => resolve({ status: 0 }));
    req.end(body);
  });
}

async function probeWorkerPing(cfg, outbound) {
  const started = Date.now();
  const result = await probeHttp(cfg, outbound, { path: RELAY_PING_PATH, readLimit: 4097 });
  const ping = parseRelayPing({ status: result.status, body: Buffer.from(result.text || "") }, started);
  return { status: result.status, ping };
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
      let upgraded = false;
      const fail = () => finish(false, upgraded ? 101 : 0);
      function finish(ok, status) {
        signal.removeEventListener("abort", fail);
        resolve({ ok, status });
      }
      signal.addEventListener("abort", fail, { once: true });
      socket.once("close", fail);
      socket.once("error", fail);
      socket.on("data", (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        if (!upgraded) {
          const end = buf.indexOf("\r\n\r\n");
          if (end === -1 && buf.length <= MAX_WS_HEADER_BYTES) return;
          if (end === -1 || end + 4 > MAX_WS_HEADER_BYTES) return fail();
          const header = buf.toString("latin1", 0, end);
          const status = Number(/^HTTP\/1\.[01] (\d{3})\b/.exec(header)?.[1] || 0);
          const gotAccept = /^Sec-WebSocket-Accept:[ \t]*([^\r\n]+)$/im.exec(header)?.[1].trim();
          if (status !== 101 || gotAccept !== accept) return finish(false, status);
          upgraded = true;
          buf = buf.subarray(end + 4);
          const mask = crypto.randomBytes(4);
          const ping = Buffer.from([5, 0, 0, 0, 0, 0, 0, 0]);
          for (let i = 0; i < ping.length; i++) ping[i] ^= mask[i & 3];
          socket.write(Buffer.concat([Buffer.from([0x82, 0x88]), mask, ping]));
        }
        if (buf.length >= 10) finish(buf.subarray(0, 10).equals(Buffer.from([0x82, 8, 6, 0, 0, 0, 0, 0, 0, 0])), 101);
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

async function probeStages(cfg, outbound, { signal, stopAtHttps = false, relay } = {}) {
  if (!relay && cfg.relayTransport !== "ws") {
    const carrier = createRelayCarrier(cfg);
    try {
      return await probeStages(cfg, outbound, { signal, stopAtHttps, relay: carrier });
    } finally {
      carrier.destroy();
    }
  }
  const checks = [];
  const fullHop = cfg.relayTransport === "hop" && cfg.hopFullProxy;
  const host = cfg.publicDomains[0];
  const probeHop = async (op, fields, body = Buffer.alloc(0)) => {
    try {
      const response = await relay.hopHttp(op, { host, ...fields }, body, signal, 7000);
      return { ...response, text: response.body.toString("utf8") };
    } catch {
      return { status: 0 };
    }
  };
  const cap = crypto.createHmac("sha256", Buffer.from(cfg.proxySecret, "hex"))
    .update("tdesktop-web-proxy-bridge-v1\n" + host).digest("base64url");
  const knownCarrier = (value) => ["websocket", "websocket-lanes", "https"].includes(value) ? value : "";
  const token = (value) => typeof value === "string" && /^[A-Za-z0-9._~-]{1,4096}$/.test(value) ? value : "";
  let started = Date.now();
  const bridge = fullHop ? await probeHop("bridge", { capability: cap }) :
    await probeHttp(cfg, outbound, { path: `/?bridge=${encodeURIComponent(cap)}`, readLimit: 65536, signal });
  const bootstrap = token(bridge.text?.match(/bootstrap="([^"]+)"/)?.[1]);
  const s2 = {
    ok: bridge.status === 200 && !!bootstrap, status: bridge.status, ms: Date.now() - started,
    carrier: knownCarrier(bridge.text?.match(/carrierMode="([^"]+)"/)?.[1])
  };
  checks.push(s2);
  if (!s2.ok) return checks;

  started = Date.now();
  const hello = Buffer.from([0x10, 0, 0, 0, 0, 0, 0, 1, 1]);
  const session = fullHop ? await probeHop("session", { token: bootstrap }, hello) : await probeHttp(cfg, outbound, {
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
    if (fullHop) return await probeHop("session-close", { token: sessionToken });
    // Release the temporary HTTPS session so a range scan does not leave live sessions behind.
    await probeHttp(cfg, outbound, {
      path: cfg.sessionPath, method: "DELETE", headers: { Authorization: `Bearer ${sessionToken}` },
      signal: AbortSignal.timeout(1500)
    }).catch(() => {});
  };
  if (stopAtHttps && ((cfg.relayTransport === "hop" && !fullHop) || (s3.carrier === "https" && cfg.relayTransport === "ws"))) {
    if (s3.carrier === "https") await releaseHttps();
    return checks;
  }

  started = Date.now();
  if (s3.carrier === "https" && (cfg.relayTransport === "ws" || fullHop)) {
    const ping = Buffer.from([5, 0, 0, 0, 0, 0, 0, 0]);
    const auth = { Authorization: `Bearer ${sessionToken}` };
    try {
      const up = fullHop ? await probeHop("https-up", { token: sessionToken, seq: "1" }, ping) : await probeHttp(cfg, outbound, {
        path: cfg.upPath, signal, body: ping,
        headers: { ...auth, "Content-Type": "application/octet-stream", "Content-Length": ping.length, "X-Up-Seq": "1" }
      });
      const ack = up.status === 204 && up.headers?.["x-up-ack"] === "1";
      const down = !ack ? up : fullHop ? await probeHop("https-down", { token: sessionToken, cursor: "0" }) :
        await probeHttp(cfg, outbound, { method: "POST", path: cfg.downPath, signal, readLimit: 9, headers: { ...auth, "X-Down-Cursor": "0" } });
      const pong = ack && down.status === 200 && down.headers?.["x-down-cursor"] === "1" &&
        down.body?.equals(Buffer.from([6, 0, 0, 0, 0, 0, 0, 0]));
      checks.push({ ok: !!pong, testedTransport: fullHop ? "hop (HTTPS client)" : "https", status: down.status, ms: Date.now() - started });
    } finally {
      await releaseHttps();
    }
    return checks;
  }
  let mode;
  if (relay) {
    try {
      mode = await relay.probe(cfg.relayTransport, host, { token: sessionToken, lane: 0 }, signal);
    } finally {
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
  // In full hop mode the origin IP is selected by the forwarder, not this VPS.
  const route = { ...cfg, ...(cfg.relayTransport === "hop" && cfg.hopFullProxy ? { relayTransport: "ws" } : {}),
    upstreamIp: address, upstreamFamily: String(net.isIP(address)) };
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
    OUTBOUND_MODE: cfg.outboundMode,
    UPSTREAM_DNS_MODE: cfg.upstreamDnsMode,
    UPSTREAM_DNS: cfg.upstreamDns.join(","),
    UPSTREAM_DOH: cfg.upstreamDoh?.href || "",
    UPSTREAM_DOH_IP: cfg.upstreamDohIp,
    UPSTREAM_IPS: cfg.upstreamIps.join(","),
    UPSTREAM_PROXY: cfg.upstreamProxy?.value || "",
    UPSTREAM_REALITY_URL: cfg.upstreamRealityUrl,
    UPSTREAM_REALITY_CLEAN_IP: cfg.realityCleanIp,
    XRAY_BIN: cfg.xrayBin,
    XRAY_SOCKS_PORT: cfg.xraySocksPort || "",
    ...aetherEnv(cfg),
    TLS_FRAGMENT_MODE: cfg.tlsFragmentMode,
    TLS_FRAGMENT_LEN: formatRange(cfg.tlsFragmentLen),
    TLS_FRAGMENT_DELAY_MS: formatRange(cfg.tlsFragmentDelayMs)
  };
}

function relayEnv(cfg) {
  return {
    RELAY_TRANSPORT: cfg.relayTransport,
    RELAY_HOP_URL: cfg.relayHopUrl?.href || "",
    RELAY_HOP_IP: cfg.relayHopIp,
    RELAY_HOP_IPS: cfg.relayHopIps.join(","),
    HOP_FULL_PROXY: String(cfg.hopFullProxy)
  };
}

function dpiStrategies(cfg) {
  const direct = { ...cfg, relayTransport: "ws", upstreamIp: "", upstreamDnsMode: "system", outboundMode: "direct", upstreamProxy: null, tlsFragmentMode: "off" };
  const strategies = [];
  const add = (id, labelEn, labelFa, tuning, baseline = direct) => strategies.push({ id, labelEn, labelFa, route: { ...baseline, ...tuning } });
  add("current", "Current layered route", "مسیر لایه‌ای فعلی", {}, cfg);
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
  const pool = cfg.upstreamIps.some((ip) => cfg.upstreamFamily === "auto" || net.isIP(ip) === Number(cfg.upstreamFamily));
  if (pool) {
    add("pool", "Clean IP pool", "مجموعه آی‌پی تمیز", { upstreamDnsMode: "pool" });
  }
  if (cfg.upstreamIp) add("pinned", "Pinned upstream IP", "آی‌پی ثابت بالادست", { upstreamIp: cfg.upstreamIp });
  if (cfg.upstreamProxy) add("proxy", "Configured outbound proxy", "پروکسی خروجی فعلی", { relayTransport: "ws", outboundMode: "proxy" }, cfg);
  if (cfg.upstreamReality) add("reality", "VLESS-Reality + WebSocket", "وب‌سوکت با VLESS-Reality", { relayTransport: "ws", outboundMode: "reality" }, cfg);
  if (cfg.aether && activeOutboundMode(cfg) !== "aether") add("aether", "Aether Core + WebSocket", "وب‌سوکت با Aether Core", { relayTransport: "ws", outboundMode: "aether" }, cfg);
  if (cfg.upstreamIsHttps) {
    if (pool || cfg.upstreamDoh) {
      add("dns-tls", pool ? "Clean IP pool + TLS records" : "DoH + TLS records", pool ? "آی‌پی تمیز با رکورد TLS" : "DoH با رکورد TLS", {
        upstreamDnsMode: pool ? "pool" : "doh", tlsFragmentMode: "tls-record"
      });
    }
    add("h2-mux", "Current route + HTTP/2", "مسیر فعلی با HTTP/2", { relayTransport: "h2-mux" }, cfg);
    add("http-relay", "Current route + HTTP/1.1 relay", "مسیر فعلی با رلهٔ HTTP/1.1", { relayTransport: "http-relay" }, cfg);
    if (cfg.relayHopUrl && cfg.relayTransport !== "hop") add("hop", "Encrypted HTTPS hop", "واسط رمزنگاری‌شدهٔ HTTPS", { relayTransport: "hop" }, cfg);
  }
  return strategies;
}

function dpiUpdates(cfg, id) {
  const route = dpiStrategies(cfg).find((strategy) => strategy.id === id)?.route;
  if (!route) throw new Error("No matching strategy.");
  const settings = outboundEnv(route);
  return {
    UPSTREAM_FAMILY: route.upstreamFamily, UPSTREAM_IP: route.upstreamIp, UPSTREAM_DNS_MODE: route.upstreamDnsMode,
    RELAY_TRANSPORT: route.relayTransport, OUTBOUND_MODE: route.outboundMode,
    UPSTREAM_PROXY: settings.UPSTREAM_PROXY, TLS_FRAGMENT_MODE: settings.TLS_FRAGMENT_MODE,
    TLS_FRAGMENT_LEN: settings.TLS_FRAGMENT_LEN, TLS_FRAGMENT_DELAY_MS: settings.TLS_FRAGMENT_DELAY_MS,
    ...(route.upstreamDnsMode === "custom" ? { UPSTREAM_DNS: settings.UPSTREAM_DNS } : {}),
    ...(route.upstreamDnsMode === "doh" ? { UPSTREAM_DOH: settings.UPSTREAM_DOH, UPSTREAM_DOH_IP: settings.UPSTREAM_DOH_IP } : {}),
    ...(route.upstreamDnsMode === "pool" ? { UPSTREAM_IPS: settings.UPSTREAM_IPS } : {})
  };
}

export async function runAutoDpiTest(cfg) {
  const candidates = dpiStrategies(cfg);
  const strategies = [];
  const test = async ({ id, labelEn, labelFa, route }) => {
    const literalFamily = net.isIP(route.upstreamHost);
    if ((id === "direct4" || id === "direct6") && literalFamily && literalFamily !== Number(route.upstreamFamily)) {
      return { id, labelEn, labelFa, ok: false, status: "Address family unavailable", ms: 0 };
    }
    const started = performance.now();
    const outbound = createOutbound(route);
    const carrier = route.relayTransport !== "ws" ? createRelayCarrier(route) : null;
    let proxyDo = null;
    const result = (ok, status, skipped = false) => ({ id, labelEn, labelFa, ok, status, skipped, proxyDo, ms: Math.round(performance.now() - started) });
    try {
      const mode = route.relayTransport;
      const hop = mode === "hop";
      const ping = hop ? await carrier.discover("hop", route.publicDomains[0]) : (await probeWorkerPing(route, outbound)).ping;
      if (!ping?.ok) return result(false, "Authenticated Worker ping failed");
      proxyDo = ping.proxyDo;
      if (mode !== "auto" && !ping.transports.includes(mode)) return result(false, "Worker does not advertise this carrier", true);
      if (hop && route.hopFullProxy && !ping.hopFullProxy) return result(false, "Worker does not support full hop", true);
      if (cfg.proxySecret) {
        const stages = await probeStages(route, outbound, { relay: carrier });
        const last = stages.at(-1);
        if (!last?.ok || stages.length !== 3) return result(false, `Stage ${stages.length + 1} failed${last?.status ? ` (HTTP ${last.status})` : ""}`);
        return result(true, last.testedTransport === "ws" ? `${cfg.upstreamIsHttps ? "WSS" : "WS"} 101 + PONG` : `${last.testedTransport} ACK / cursor`);
      }
      if (mode === "h2-mux" && !(await carrier.discover(mode, route.publicDomains[0]))?.ok) return result(false, "Verified HTTP/2 unavailable");
      return result(true, `${cfg.upstreamIsHttps ? "Verified TLS + " : ""}authenticated ping only`);
    } catch (_) {
      return result(false, "Route probe failed");
    } finally {
      carrier?.destroy();
      outbound.destroy();
    }
  };
  for (let i = 0; i < candidates.length; i += 4) strategies.push(...await Promise.all(candidates.slice(i, i + 4).map(test)));
  const recommendation = strategies.filter(({ ok }) => ok).sort((a, b) => a.ms - b.ms)[0] ?? null;
  return { protocol: cfg.proxySecret ? "Worker ping / Bridge / Session / Relay" : "Worker ping only (no session tested)", strategies, recommendation };
}

export async function runDoctor(cfg, opts = {}) {
  const domain = cfg.publicDomains[0];
  const hop = cfg.relayTransport === "hop";
  const activeRoute = hop ? hopRoute(cfg) : cfg;
  const mode = activeOutboundMode(cfg);
  const active = createOutbound(activeRoute);
  const worker = hop ? createOutbound(cfg) : active;
  const baselineCfg = { ...cfg, outboundMode: "direct" };
  const baseline = mode === "direct" ? worker : createOutbound(baselineCfg);
  const relay = createRelayCarrier(cfg);
  const dnsMode = activeRoute.upstreamIp ? "pinned" : mode === "aether" ? "Aether SOCKS5h" : activeRoute.upstreamDnsMode;
  const delegated = dnsMode === "Aether SOCKS5h" || (dnsMode === "system" && mode === "proxy" && cfg.upstreamProxy.scheme !== "socks5");
  const tlsMode = cfg.upstreamIsHttps ? cfg.tlsFragmentMode : "off";
  const check = (id, ok, labelEn, labelFa, detailEn, detailFa) => ({ id, ok, labelEn, labelFa, detailEn, detailFa });
  const testOutbound = async () => {
    try {
      const socket = await active.connect();
      socket.destroy();
      return "ok";
    } catch (err) { return err.code || "unavailable"; }
  };
  const local = cfg.mitmMode === "local";
  const checkDomain = async () => {
    if (local || opts.skipExternalTrace) return "skipped";
    try {
      const answers = await dns.promises.lookup(domain, { all: true });
      return answers.some(({ address }) => isCloudflareIpv4(address)) ? "orange" : "ok";
    } catch { return "failed"; }
  };

  try {
    const [resolved, readiness, direct, routed, stages, domainStatus] = await Promise.all([
      delegated ? true : resolveOutbound(activeRoute).then((answers) => answers.length > 0, () => false),
      testOutbound(),
      probeWorkerPing(baselineCfg, baseline),
      hop ? relay.discover("hop", domain) : mode !== "direct" ? probeWorkerPing(cfg, active).then(({ ping }) => ping) : null,
      cfg.proxySecret ? probeStages(cfg, worker, { relay: cfg.relayTransport === "ws" ? null : relay }) : [],
      checkDomain()
    ]);
    const ping = hop || mode !== "direct" ? routed : direct.ping;
    const advertised = ping?.ok ? ping : direct.ping;
    const doCheck = advertised?.ok ? (advertised.proxyDo ? "available" : "not bound") : "unknown";
    const binary = mode === "aether" ? cfg.aetherSocksPort ? " (managed Aether SOCKS5h)" : " (Aether child)" :
      mode === "reality" ? cfg.xraySocksPort ? " (managed Xray SOCKS)" : " (Xray child)" : "";
    const fix = readiness === "ERR_TG_XRAY_MISSING" ? "Set XRAY_BIN to a verified Xray executable." :
      readiness === "ERR_TG_XRAY_ROOT" || readiness === "ERR_TG_AETHER_ROOT" ? "Run TunnelGosha without root." :
      mode === "reality" ? "Check Xray, its SOCKS listener and the configured Reality server." :
      mode === "aether" ? "Check the verified Aether executable or loopback service, and its selected protocol and peer." :
      "Check address selection, outbound connectivity and TLS trust.";
    const [s2, s3, s4] = stages;
    const phase = (s) => s ? (s.ok ? `${s.ms} ms` : `FAIL${s.status ? ` (HTTP ${s.status})` : ""}`) : "not tested";
    const roundTrip = s4?.testedTransport === "ws" ? "WebSocket 101 + application PONG" : "ACK and cursor verified";
    const protocol = `Stage 2 Bridge: ${phase(s2)}; Stage 3 Session Bootstrap: ${phase(s3)}; Stage 4 ${s4?.testedTransport || cfg.relayTransport}: ${phase(s4)}`;
    const skew = ping?.clockOffsetMs;
    const clockBad = ping?.clockOk === false || (Number.isFinite(skew) && Math.abs(skew) > 120000);
    const sanity = [
      domainStatus === "orange" ? "Listener domain appears proxied. Use DNS-only (gray cloud)." :
        domainStatus === "failed" ? "Listener domain DNS did not resolve." : local ? "Local mode: verify the hosts-file entry and client trust." :
          domainStatus === "skipped" ? "Public listener DNS not tested." : "Listener domain resolved.",
      clockBad ? "Worker clock difference exceeds 120 s. Synchronize the TunnelGosha host with NTP." :
        Number.isFinite(skew) ? `Estimated Worker clock offset: ${Math.round(skew / 1000)} s.` : "Worker clock offset unavailable.",
      ping?.ipAllowed === false ? "RELAY_IP denied the hop. Pin the hop's Worker-facing egress, not this VPS." :
        ping?.domainAllowed === false ? "Set Worker RELAY_DOMAIN to the TunnelGosha PUBLIC_DOMAIN." :
          hop && !routed?.ok ? "If the hop cannot authenticate, check RELAY_KEY, RELAY_DOMAIN and the hop egress in RELAY_IP." :
            ping?.ok ? "Worker accepted the relay domain and egress policy on the tested route." : "Check Worker RELAY_KEY, RELAY_DOMAIN, and actual egress against RELAY_IP."
    ];
    if (hop && cfg.hopFullProxy && routed?.ok && !routed.hopFullProxy) sanity.push("Deploy the updated Worker with PROXY_DO to use full hop forwarding.");
    const directRequired = !hop && mode === "direct";
    const aetherDiscovery = mode === "aether" ? (routed?.ok ? " Active Aether route: authenticated ping accepted." : " Active Aether route: authenticated ping unavailable.") : "";
    const checks = [
      check("dns", resolved, "1. DNS / Clean IP", "۱. DNS و آی‌پی تمیز",
        `${hop ? "Hop" : "Worker"} address selection: ${dnsMode}; ${delegated ? "resolved by proxy" : resolved ? "address available" : "no address"}.`,
        `روش انتخاب نشانی ${hop ? "واسط" : "Worker"}: ${dnsMode}؛ ${delegated ? "حل نام در پروکسی" : resolved ? "در دسترس" : "ناموفق"}.`),
      check("outbound", readiness === "ok", "2. Outbound readiness", "۲. آمادگی مسیر خروجی",
        `${mode}${binary}; TLS fragmentation: ${tlsMode}. No native desync or raw kernel capability required. ${readiness === "ok" ? "Connection verified." : fix}`,
        `${mode}${binary}؛ تقسیم TLS: ${tlsMode}. بدون دستکاری بسته یا دسترسی ویژهٔ کرنل. ${readiness === "ok" ? "اتصال تأیید شد." : "پیکربندی و دسترسی مسیر خروجی را بررسی کنید."}`),
      check("worker", !!direct.ping?.ok || (!directRequired && !!routed?.ok), "3. Direct Worker HTTPS / discovery", "۳. دسترسی مستقیم و قابلیت‌های Worker",
        `${direct.ping?.ok ? cfg.upstreamIsHttps ? "TLS verified; authenticated ping accepted." : "HTTP test ping accepted." : direct.status ? `HTTP ${direct.status}; authenticated ping not accepted.` : "Direct Worker connection unavailable."}${aetherDiscovery} PROXY_DO: ${doCheck}${routed?.ok ? " (observed through active route)" : ""}.`,
        `${direct.ping?.ok ? "پاسخ معتبر Worker دریافت شد." : "پاسخ معتبر از مسیر مستقیم دریافت نشد."}${mode === "aether" ? (routed?.ok ? " پاسخ معتبر از مسیر Aether دریافت شد." : " پاسخ معتبر از مسیر Aether دریافت نشد.") : ""} PROXY_DO: ${doCheck}.`),
      check("stage4", !!s4?.ok, "4. Active relay round-trip", "۴. رفت‌وبرگشت رلهٔ فعال",
        cfg.proxySecret ? `${protocol}${s4?.ok ? ` (${roundTrip})` : "."}` : "Set PROXY_SECRET to verify Bridge, Session Bootstrap, and a relay round-trip.",
        cfg.proxySecret ? protocol : "برای آزمایش اتصال، نشست و رفت‌وبرگشت رله، PROXY_SECRET را تنظیم کنید."),
      check("sanity", !clockBad && domainStatus !== "orange" && domainStatus !== "failed" && !!ping?.ok && (!hop || !!routed?.ok),
        "5. Clock, egress and domain", "۵. ساعت، نشانی خروجی و دامنه", sanity.join(" "),
        `${clockBad ? "ساعت سرور را با NTP همگام کنید. اختلاف بیش از ۱۲۰ ثانیه است. " : ""}${ping?.ipAllowed === false ? "در RELAY_IP نشانی خروجی واسط را وارد کنید. " : ""}${domainStatus === "orange" ? "دامنه را روی DNS-only بگذارید. " : ""}${ping?.ok ? "سیاست Worker در مسیر آزموده‌شده پذیرفته شد." : "RELAY_KEY، RELAY_DOMAIN و RELAY_IP را بررسی کنید."}`)
    ];
    return { ok: checks.every((c) => c.ok), domain, relayTransport: cfg.relayTransport, outboundMode: mode, tlsMode, checks };
  } finally {
    relay.destroy();
    active.destroy();
    if (worker !== active) worker.destroy();
    if (baseline !== worker) baseline.destroy();
  }
}

async function testOutboundConnection(cfg, mode, { active = false, signal, maxMs = 195000 } = {}) {
  const started = performance.now();
  const selected = active ? cfg : { ...cfg, outboundMode: mode };
  const actual = activeOutboundMode(selected);
  const result = (ok, tls, reason) => ({ ok, tls, reason, mode: actual, ms: Math.round(performance.now() - started) });
  if ((actual === "reality" && (!cfg.upstreamReality || (!cfg.xraySocksPort && !cfg.xrayBin))) ||
      (actual === "aether" && !cfg.aether) || (actual === "proxy" && !cfg.upstreamProxy)) {
    return result(false, false, "Route is not configured");
  }
  const route = (active || mode === "reality") && cfg.relayTransport === "hop" ? hopRoute(selected) : selected;
  const outbound = createOutbound(route);
  const managed = actual === "reality" ? cfg.xraySocksPort : actual === "aether" && cfg.aetherSocksPort;
  const timeoutMs = Math.min(maxMs, actual === "aether" && !managed ? 195000 : 10000);
  const deadline = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
  try {
    while (!deadline.aborted) {
      try {
        const socket = await outbound.connect({ signal: deadline, timeoutMs });
        const verified = route.upstreamIsHttps && socket.authorized;
        socket.destroy();
        return result(verified || !route.upstreamIsHttps, verified);
      } catch (error) {
        if (!managed || error.code !== "ERR_TG_PROXY_UNREACHABLE") {
          return result(false, false, typeof error.code === "string" && /^[A-Z][A-Z0-9_]{1,63}$/.test(error.code) ? error.code : "Connection failed");
        }
        await delay(150, undefined, { signal: deadline });
      }
    }
  } catch {
  } finally {
    outbound.destroy();
  }
  return result(false, false, "Connection timed out");
}

function outboundPanelPolicy(cfg, mode) {
  let writable = !cfg.envFile;
  if (cfg.envFile) {
    try {
      const file = fs.lstatSync(cfg.envFile, { throwIfNoEntry: false });
      if (!file || (file.isFile() && (file.mode & 0o222))) {
        fs.accessSync(path.dirname(cfg.envFile), fs.constants.W_OK | fs.constants.X_OK);
        if (file) fs.accessSync(cfg.envFile, fs.constants.W_OK);
        writable = true;
      }
    } catch {}
  }
  const managed = mode === "reality" ? cfg.xraySocksPort : mode === "aether" ? cfg.aetherSocksPort : 0;
  return { writable, coreWritable: writable && !!cfg.envFile && !cfg.managedSystemd && process.getuid?.() !== 0,
    profileLocked: !writable || (!!managed && cfg.managedSystemd) };
}

async function probeSocksListener(port, method) {
  const signal = AbortSignal.timeout(350);
  const socket = net.connect({ host: "127.0.0.1", port, signal });
  try {
    await new Promise((resolve, reject) => {
      socket.once("connect", resolve).once("error", reject).once("close", reject);
    });
    return await new Promise((resolve) => {
      let first;
      socket.once("close", () => resolve(false));
      socket.on("data", (chunk) => {
        const second = first === undefined ? chunk[1] : chunk[0];
        first ??= chunk[0];
        if (second !== undefined) resolve(first === 5 && second === method);
      });
      socket.write(Buffer.from([5, 1, method]));
    });
  } catch {
    return false;
  } finally {
    socket.destroy();
  }
}

function executableFile(bin) {
  try {
    const stat = fs.statSync(bin);
    fs.accessSync(bin, fs.constants.X_OK);
    return stat.isFile() && !(stat.mode & 0o6000);
  } catch { return false; }
}

async function outboundPanelView(cfg, mode, details = {}) {
  const draft = details.draft || cfg;
  const view = { mode, readiness: {}, ...outboundPanelPolicy(cfg, mode), ...details };
  const canLaunch = process.getuid?.() !== 0 && process.geteuid?.() !== 0;
  if (mode === "auto" || mode === "reality") {
    const executable = xrayExecutable(draft.xrayBin);
    view.readiness.reality = { executable, configured: !!cfg.upstreamReality,
      ready: !!cfg.upstreamReality && (cfg.xraySocksPort ? await probeSocksListener(cfg.xraySocksPort, 2) : executable && canLaunch) };
    if (!draft.xrayBin && xrayExecutable("/usr/local/bin/xray")) view.binaries = { reality: "/usr/local/bin/xray" };
  }
  if (mode === "auto" || mode === "aether") {
    const executable = executableFile(draft.aetherBin);
    view.readiness.aether = { executable, configured: !!cfg.aether,
      ready: !!cfg.aether && (cfg.aetherSocksPort ? await probeSocksListener(cfg.aetherSocksPort, 0) : executable && canLaunch) };
    if (!draft.aetherBin && executableFile("/usr/local/bin/aether")) view.binaries = { ...view.binaries, aether: "/usr/local/bin/aether" };
    if (mode === "aether") {
      view.warp = readWarpStatus(cfg.aetherStateDir);
      try {
        if (executable && canLaunch && draft.aetherBin === cfg.aetherBin) {
          view.cli = { ...await inspectAetherCli(draft.aetherBin, draft.aetherProfile.cliStyle), detected: true };
        }
        const state = path.join(draft.aetherStateDir, "aether.toml");
        const args = buildAetherArgs(draft.aetherProfile, { port: draft.aetherSocksPort || 1819, configPath: state, cli: view.cli });
        view.command = { text: `aether ${args.map((arg, i) => arg === state ? "<private-state>" : args[i - 1] === "--finalmask" ? "<redacted>" : arg).join(" ")}` };
      } catch (error) {
        view.command = { error: error.code === "ERR_TG_AETHER_CAPABILITY" ? error.message : "Could not inspect the executable or build a compatible argument list." };
      }
    }
  }
  view.readiness.direct = { configured: true, ready: true };
  view.readiness.proxy = { configured: !!cfg.upstreamProxy, ready: !!cfg.upstreamProxy };
  return view;
}

function warpFailureDetail(error) {
  if (error?.code === "ERR_TG_WARP_TIMEOUT") {
    return { en: "The enrollment deadline expired before a verified route completed.",
      fa: "مهلت ثبت‌نام پیش از تکمیل یک مسیر تأییدشده به پایان رسید." };
  }
  if (error?.code === "ERR_TG_WARP_HTTP") {
    if (error.status === 429) {
      return { en: "Cloudflare rate-limited enrollment (HTTP 429); wait before retrying.",
        fa: "کلودفلر ثبت‌نام را محدود کرد (HTTP 429)؛ پیش از تلاش دوباره صبر کنید." };
    }
    const status = Number.isInteger(error.status) ? ` (HTTP ${error.status})` : "";
    return { en: `Cloudflare refused the enrollment request${status}; check the route and credentials.`,
      fa: `کلودفلر درخواست ثبت‌نام را رد کرد${status === "" ? "" : ` (HTTP ${error.status})`}؛ مسیر و اطلاعات ثبت‌نام را بررسی کنید.` };
  }
  if (error?.code === "ERR_TG_WARP_NETWORK") {
    if (error.detail === "dns") {
      return { en: "No trusted resolver returned a usable API address (DNS/DoH resolution failed).",
        fa: "هیچ resolver مورد اعتمادی نشانی قابل‌استفادهٔ API را برنگرداند (حل DNS/DoH ناموفق بود)." };
    }
    const strategy = typeof error.strategy === "string" && /^[a-z0-9:-]{1,32}$/i.test(error.strategy)
      ? ` [${error.strategy}]` : "";
    return { en: `The verified TLS handshake never completed after native anti-DPI escalation${strategy}.`,
      fa: `دست‌دهی TLS تأییدشده پس از ارتقای ضدِفیلتر داخلی کامل نشد${strategy}.` };
  }
  return { en: "Check the registration route or credentials.",
    fa: "مسیر یا اطلاعات ثبت‌نام را بررسی کنید." };
}

function enrollAetherWarp(cfg, { via = "direct", team, teamToken, license }, fixture, signal) {
  if (via !== "direct" && via !== "outbound") throw new Error("Invalid WARP registration route.");
  const fixtureOptions = cfg.allowHttpInTests && fixture ? { ...fixture, allowHttpInTests: true } : {};
  const mode = activeOutboundMode(cfg);
  // Explicit "outbound" stays fail-closed, except when the operator's chosen
  // outbound mode is itself direct; that path uses the same built-in helper.
  if (via === "direct" || mode === "direct") {
    if (cfg.allowHttpInTests && fixture) {
      return enrollWarpKeys(cfg.aetherStateDir, { ...fixtureOptions, team, teamToken, license, signal });
    }
    return enrollWarpKeys(cfg.aetherStateDir, {
      direct: {
        host: "api.cloudflareclient.com",
        family: cfg.upstreamFamily,
        upstreamDns: cfg.upstreamDns,
        upstreamDoh: cfg.upstreamDoh?.href ?? "",
        upstreamDohIp: cfg.upstreamDohIp,
        upstreamIps: cfg.upstreamIps,
        upstreamIp: cfg.upstreamIp,
        tlsFragmentMode: cfg.tlsFragmentMode,
        tlsFragmentLen: cfg.tlsFragmentLen,
        tlsFragmentDelayMs: cfg.tlsFragmentDelayMs,
        tcpBufferBytes: cfg.tcpBufferBytes,
        allowHttpInTests: cfg.allowHttpInTests
      },
      team, teamToken, license, signal
    });
  }
  const connect = async (url, { signal: requestSignal }) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const route = createOutbound({ ...cfg, upstreamHost: host, upstreamPort: Number(url.port || 443), upstreamIsHttps: false,
      upstreamIp: "", upstreamDnsMode: cfg.upstreamDnsMode === "pool" ? "system" : cfg.upstreamDnsMode,
      tlsFragmentMode: cfg.tlsFragmentMode, outboundMode: mode });
    try {
      const socket = await route.connect({ signal: requestSignal });
      socket.once("close", () => route.destroy());
      return socket;
    } catch (error) {
      route.destroy();
      throw error;
    }
  };
  return enrollWarpKeys(cfg.aetherStateDir, { ...fixtureOptions, team, teamToken, license, connect, signal,
    ...(cfg.tlsFragmentMode === "off" ? {} : { antiDpi: { tlsFragmentMode: cfg.tlsFragmentMode,
      tlsFragmentLen: cfg.tlsFragmentLen, tlsFragmentDelayMs: cfg.tlsFragmentDelayMs, tcpBufferBytes: cfg.tcpBufferBytes } }) });
}

// ---- Optional server-rendered Web Panel (served ONLY at /<PANEL_KEY>) ----
const PANEL_FONT_QUERY = "?font=vazirmatn-33.003";
let panelFont;
const PANEL_CSS = `*,*::before,*::after{box-sizing:border-box}html{scroll-behavior:smooth;color-scheme:dark}body{margin:0;min-height:100vh;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Tahoma,sans-serif;color:#e6eefb;line-height:1.7;background:radial-gradient(820px circle at 10% 4%,rgba(56,189,248,.22),transparent 56%),radial-gradient(760px circle at 90% 8%,rgba(129,140,248,.22),transparent 56%),radial-gradient(680px circle at 50% 98%,rgba(16,185,129,.15),transparent 58%),linear-gradient(155deg,#030712 0%,#0b132b 48%,#060e1f 100%);background-attachment:fixed;overflow-x:hidden}.shell{padding:clamp(10px,2.4vw,20px) clamp(10px,2.6vw,18px) 48px}main{max-width:920px;margin:0 auto}.topbar{position:sticky;top:10px;z-index:40;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;background:rgba(12,19,36,.78);backdrop-filter:blur(24px) saturate(170%);-webkit-backdrop-filter:blur(24px) saturate(170%);border:1px solid rgba(148,163,184,.22);border-radius:16px;padding:9px 12px;margin-bottom:18px;box-shadow:0 16px 40px rgba(2,6,23,.52),inset 0 1px 0 rgba(255,255,255,.1)}.nav-group{display:flex;align-items:center;flex-wrap:wrap;gap:7px}.navbtn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:38px;padding:7px 13px;border-radius:10px;font-size:13px;font-weight:600;text-decoration:none;background:rgba(255,255,255,.06);color:#e2e8f0;border:1px solid rgba(148,163,184,.24);cursor:pointer;user-select:none;transition:background .18s ease,border-color .18s ease,box-shadow .18s ease,transform .15s ease}.navbtn:hover{background:rgba(56,189,248,.18);border-color:rgba(125,211,252,.48);color:#fff;transform:translateY(-1px);box-shadow:0 6px 18px rgba(14,165,233,.18)}.navbtn:active{transform:translateY(0)}.navbtn-pri{background:linear-gradient(135deg,rgba(14,165,233,.22),rgba(99,102,241,.22));color:#e0f2fe;border-color:rgba(56,189,248,.42)}.navbtn-pri:hover{background:linear-gradient(135deg,rgba(14,165,233,.34),rgba(99,102,241,.32));border-color:rgba(125,211,252,.65)}nav.lang{display:inline-flex;align-items:center;gap:3px;padding:3px;border-radius:11px;background:rgba(2,6,23,.52);border:1px solid rgba(148,163,184,.2);font-size:12.5px}nav.lang label{cursor:pointer;padding:5px 12px;border-radius:8px;color:#93c5fd;font-weight:600;user-select:none;transition:background .18s,color .18s}#l-en:checked~.shell nav.lang label[for=l-en],#l-fa:checked~.shell nav.lang label[for=l-fa]{background:linear-gradient(135deg,rgba(14,165,233,.32),rgba(99,102,241,.32));color:#f0f9ff;box-shadow:0 2px 10px rgba(56,189,248,.22);font-weight:700}#l-fa:checked~.shell main{direction:rtl;font-family:Tahoma,system-ui,sans-serif}.gcard{background:rgba(14,22,40,.64);backdrop-filter:blur(24px) saturate(175%);-webkit-backdrop-filter:blur(24px) saturate(175%);border:1px solid rgba(148,163,184,.2);border-radius:20px;padding:clamp(15px,2.6vw,22px);margin:15px 0;box-shadow:0 22px 54px rgba(2,6,23,.55),inset 0 1px 0 rgba(255,255,255,.1)}.gcard-hero{background:linear-gradient(135deg,rgba(14,165,233,.16) 0%,rgba(99,102,241,.16) 52%,rgba(16,185,129,.11) 100%),rgba(14,22,40,.72);border-color:rgba(125,211,252,.28)}.gcard-ok{background:rgba(6,78,59,.42);border-color:rgba(52,211,153,.4);border-inline-start:4px solid #34d399}.gcard-warn{background:rgba(120,53,15,.42);border-color:rgba(251,191,36,.42);border-inline-start:4px solid #fbbf24}.gtitle{font-size:clamp(20px,3.2vw,26px);font-weight:800;margin:0 0 8px;letter-spacing:-.02em;background:linear-gradient(90deg,#f8fafc 0%,#7dd3fc 52%,#c7d2fe 100%);-webkit-background-clip:text;background-clip:text;color:transparent}.gsec{font-size:15.5px;font-weight:750;color:#f1f5f9;margin:0 0 10px;display:flex;align-items:center;flex-wrap:wrap;gap:8px}.gsec-sub{margin-top:22px;padding-top:16px;border-top:1px solid rgba(148,163,184,.18)}.muted{color:#94a3b8;font-size:13px}.gbadge{display:inline-flex;align-items:center;font-size:11.5px;font-weight:650;padding:3px 10px;border-radius:999px;background:rgba(148,163,184,.14);border:1px solid rgba(148,163,184,.26);color:#e2e8f0}.gbadge-ok{background:rgba(16,185,129,.18);border-color:rgba(52,211,153,.45);color:#a7f3d0}.gbadge-cyan{background:rgba(14,165,233,.18);border-color:rgba(56,189,248,.45);color:#bae6fd}.hero-route{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px;padding:6px 11px;border-radius:11px;background:rgba(2,6,23,.48);border:1px solid rgba(148,163,184,.18);font-size:12.5px;color:#cbd5e1}.kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px;margin:14px 0}.kpi{background:rgba(10,17,34,.68);backdrop-filter:blur(16px);border:1px solid rgba(148,163,184,.2);border-radius:15px;padding:13px 15px;box-shadow:inset 0 1px 0 rgba(255,255,255,.07);transition:border-color .18s ease,transform .15s ease}.kpi:hover{border-color:rgba(125,211,252,.38);transform:translateY(-1px)}.kpi-lbl{font-size:11.5px;color:#7dd3fc;font-weight:650;letter-spacing:.01em}.kpi-val{font-size:19px;font-weight:800;color:#f8fafc;margin-top:3px;direction:ltr;text-align:start;font-variant-numeric:tabular-nums}#l-fa:checked~.shell .kpi-val{text-align:end}.kpi-sub{font-size:11.5px;color:#94a3b8;margin-top:2px}.fgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px;margin:12px 0;align-items:end}.ffield{min-width:0;display:flex;flex-direction:column}.ffield>label{display:block;font-size:13px;font-weight:650;color:#d6e2f5;margin-bottom:6px;line-height:1.4}.ffield-inline{display:flex;align-items:stretch;gap:8px;min-width:0}.ffield-inline select{flex:1 1 auto;min-width:0}.ffield select,.ffield input[type=text],.ffield input[type=password],textarea{width:100%;min-height:44px;padding:9px 13px;border-radius:11px;border:1px solid rgba(148,163,184,.28);background:rgba(5,10,24,.78);color:#f1f5f9;font-size:13.5px;font-family:inherit;box-shadow:inset 0 1px 2px rgba(0,0,0,.35);transition:border-color .18s ease,box-shadow .18s ease,background-color .18s ease}.ffield select:hover,.ffield input[type=text]:hover,.ffield input[type=password]:hover,textarea:hover{border-color:rgba(148,163,184,.5);background:rgba(8,14,32,.88)}.ffield select:focus,.ffield input[type=text]:focus,.ffield input[type=password]:focus,textarea:focus{outline:none;border-color:#38bdf8;box-shadow:0 0 0 3px rgba(56,189,248,.22),inset 0 1px 2px rgba(0,0,0,.25);background:rgba(7,13,30,.95)}.ffield input[type=text]::placeholder,.ffield input[type=password]::placeholder,textarea::placeholder{color:#64748b;opacity:1}.ffield input[type=text],.ffield input[type=password],textarea,code{direction:ltr;text-align:left;font-family:ui-monospace,Consolas,'SFMono-Regular',monospace;font-size:12.5px}.ffield select{appearance:none;-webkit-appearance:none;cursor:pointer;padding-inline-end:36px;background-image:linear-gradient(45deg,transparent 50%,#7dd3fc 50%),linear-gradient(135deg,#7dd3fc 50%,transparent 50%);background-position:calc(100% - 18px) 50%,calc(100% - 13px) 50%;background-size:5px 5px,5px 5px;background-repeat:no-repeat}#l-fa:checked~.shell .ffield select{background-position:13px 50%,18px 50%}.ffield select option{background:#0f172a;color:#f1f5f9}.ffield-chk{align-self:end}.chk-card{display:flex;align-items:flex-start;gap:11px;min-height:44px;padding:10px 13px;border-radius:11px;border:1px solid rgba(148,163,184,.26);background:rgba(5,10,24,.7);cursor:pointer;transition:border-color .18s ease,background-color .18s ease,box-shadow .18s ease}.chk-card:hover{border-color:rgba(148,163,184,.5);background:rgba(12,20,40,.82)}.chk-card:has(input:checked){border-color:rgba(251,113,133,.58);background:rgba(136,19,55,.24);box-shadow:0 0 0 3px rgba(244,63,94,.14)}.chk-copy{display:flex;flex-direction:column;gap:2px;min-width:0}.chk-title{font-size:13px;font-weight:650;color:#e2e8f0;line-height:1.35}.chk-sub{font-size:12px;color:#94a3b8;line-height:1.45}.chk-inline{display:inline-flex;align-items:center;gap:8px;padding:4px 10px;margin-inline-start:6px;border-radius:9px;border:1px solid rgba(148,163,184,.26);background:rgba(5,10,24,.65);color:#e2e8f0;font-weight:600;cursor:pointer;vertical-align:middle}.chk-card input[type=checkbox],.chk-inline input[type=checkbox]{appearance:none;-webkit-appearance:none;flex:none;width:19px;height:19px;margin:1px 0 0;border-radius:6px;border:1.5px solid rgba(148,163,184,.55);background:rgba(2,6,23,.85);display:inline-grid;place-items:center;cursor:pointer;transition:background .16s ease,border-color .16s ease,box-shadow .16s ease}.chk-card input[type=checkbox]:checked,.chk-inline input[type=checkbox]:checked{background:linear-gradient(135deg,#f43f5e,#fb923c);border-color:#fda4af;box-shadow:0 2px 10px rgba(244,63,94,.32)}.chk-card input[type=checkbox]:checked::after,.chk-inline input[type=checkbox]:checked::after{content:"";width:5px;height:9px;border:solid #fff;border-width:0 2px 2px 0;transform:translateY(-1px) rotate(45deg)}.chk-card input[type=checkbox]:focus-visible,.chk-inline input[type=checkbox]:focus-visible{outline:2px solid #38bdf8;outline-offset:2px}textarea.one{min-height:42px;height:42px;resize:none;user-select:all;-webkit-user-select:all;padding:9px 12px}.link-item{background:rgba(4,9,22,.52);border:1px solid rgba(148,163,184,.18);border-radius:14px;padding:12px 14px;margin:10px 0}.gcard .gcard{margin:0 0 12px;padding:12px 15px;border-radius:13px;box-shadow:none}code{background:rgba(56,189,248,.13);color:#7dd3fc;padding:2px 7px;border-radius:6px;border:1px solid rgba(56,189,248,.18);overflow-wrap:anywhere}a.btn,button.btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:46px;text-align:center;background:linear-gradient(135deg,#0284c7 0%,#3b82f6 50%,#6366f1 100%);color:#fff;text-decoration:none;padding:11px 18px;border-radius:12px;margin:10px 0 4px;font-weight:750;border:1px solid rgba(125,211,252,.35);cursor:pointer;font-family:inherit;font-size:14px;letter-spacing:.01em;box-shadow:0 10px 26px rgba(37,99,235,.32),inset 0 1px 0 rgba(255,255,255,.24);transition:transform .16s ease,box-shadow .18s ease,filter .18s ease}a.btn:hover,button.btn:hover{filter:brightness(1.06);transform:translateY(-1px);box-shadow:0 14px 32px rgba(56,189,248,.38),inset 0 1px 0 rgba(255,255,255,.3)}a.btn:active,button.btn:active{transform:translateY(0)}a.btn:focus-visible,button.btn:focus-visible,.navbtn:focus-visible{outline:2px solid #7dd3fc;outline-offset:2px}.tscroll{overflow-x:auto;-webkit-overflow-scrolling:touch;margin-top:8px;border-radius:12px;border:1px solid rgba(148,163,184,.16);background:rgba(4,9,22,.48)}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:10px 12px;border-bottom:1px solid rgba(148,163,184,.14);text-align:start;vertical-align:middle}thead th,tr:first-child th{background:rgba(30,41,59,.62);color:#cbd5e1;font-weight:700;font-size:12px}tbody tr:last-child td,tr:last-child td{border-bottom:0}.ok{color:#34d399;font-weight:700}.bad{color:#fb7185;font-weight:700}.bottom-nav{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-top:20px;padding-top:14px;border-top:1px solid rgba(148,163,184,.18)}footer.credit{margin:28px 0 8px;text-align:center;font-size:12px;color:rgba(203,213,225,.58);direction:ltr}@media(max-width:740px){.fgrid{grid-template-columns:1fr}.kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.topbar{top:6px;padding:8px 10px}}@media(max-width:460px){.topbar{justify-content:center}.nav-group{justify-content:center;width:100%}.navbtn{flex:1 1 auto;font-size:12.5px;padding:7px 10px}.ffield-inline{flex-wrap:wrap}.ffield-inline .scan-launch{width:100%}.bottom-nav{justify-content:center}}.fa{display:none}#l-fa:checked~.shell span.fa{display:inline}#l-fa:checked~.shell a.navbtn.fa{display:inline-flex}#l-fa:checked~.shell a.btn.fa{display:flex}#l-fa:checked~.shell div.fa,#l-fa:checked~.shell p.fa,#l-fa:checked~.shell form.fa{display:block}#l-en:checked~.shell .fa,#l-fa:checked~.shell .en{display:none!important}`;

function bi(en, fa) {
  return `<span class="en">${en}</span><span class="fa">${fa}</span>`;
}

const PANEL_WORKSPACE_CSS = `
.panel-shell{max-width:1200px;margin-inline:auto}
.panel-mast{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.65rem;margin-block-end:1.1rem;padding:.65rem .2rem}
.panel-brand{font-size:1.1rem;font-weight:800;letter-spacing:.01em;white-space:nowrap}
.panel-brand-tunnel{color:#a5b4fc}
@supports (background-clip:text) or (-webkit-background-clip:text){.panel-brand-tunnel{background:linear-gradient(105deg,#7dd3fc,#c4b5fd);-webkit-background-clip:text;background-clip:text;color:transparent}}
@media(forced-colors:active){.panel-brand-tunnel{background:none;color:CanvasText}}
.panel-workspace{display:grid;grid-template-columns:13.4rem minmax(0,1fr);align-items:start;gap:clamp(.85rem,2.5vw,1.65rem)}
.panel-rail{position:sticky;inset-block-start:.75rem;z-index:3;min-inline-size:0;margin:0;padding:.75rem;max-block-size:calc(100dvh - 1.5rem);overflow:auto;background:linear-gradient(145deg,rgba(31,34,67,.93),rgba(11,21,42,.95))}
.panel-rail nav{display:grid;gap:.25rem;min-inline-size:0}
.panel-rail-title{margin:.2rem .5rem .42rem;color:#bdb1ee;font-size:.75rem;font-weight:750}
.panel-rail hr{border:0;border-block-start:1px solid rgba(148,163,184,.22);margin:.65rem .3rem}
.panel-page-link{display:flex;align-items:center;gap:.55rem;min-block-size:43px;padding:.35rem .55rem;border:1px solid transparent;border-radius:10px;color:#dce6fc;font-size:.86rem;font-weight:650;text-decoration:none;line-height:1.4}
.panel-page-link:hover,.panel-page-link[aria-current=page]{color:#fff;border-color:rgba(196,181,253,.42);background:linear-gradient(125deg,rgba(139,92,246,.23),rgba(56,189,248,.12));text-decoration:none}
.panel-view{max-width:none;inline-size:100%;min-inline-size:0;margin:0}
.panel-page{margin:0;padding:clamp(1rem,3vw,1.65rem);border-radius:22px;background:radial-gradient(ellipse at 0 0,rgba(139,92,246,.16),transparent 60%),rgba(13,23,44,.92)}
.panel-page>header{margin-block-end:1rem;padding-block-end:.78rem;border-block-end:1px solid rgba(148,163,184,.22)}
.panel-page>header p{margin:.26rem 0 0}
.panel-page h1{margin:.15rem 0;font-size:clamp(1.4rem,3vw,2rem);line-height:1.3}
.panel-page-kicker{color:#cec2ff;font-size:.76rem;font-weight:750}
.panel-page .fgrid,.panel-page .ffield{min-inline-size:0}
.panel-page .fgrid textarea{inline-size:100%;resize:vertical;padding:.58rem .7rem;border:1px solid rgba(148,163,184,.3);border-radius:10px;background:#10192f;color:#e6eefb;font:inherit;font-family:ui-monospace,Consolas,monospace}
.panel-page :is(input,select,textarea):disabled{opacity:.55;cursor:not-allowed}
.panel-choices{display:flex;flex-wrap:wrap;gap:.45rem;margin:.45rem 0 .9rem}
.panel-choices .navbtn{min-block-size:44px;text-align:center}
.panel-choices .navbtn[aria-current=true]{border-color:#9986e9;color:#f6f0ff;background:rgba(139,92,246,.27)}
.panel-feedback{margin:0 0 1rem}
.panel-page-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem;margin-block-start:.8rem}
.panel-page-actions .btn{margin:0;min-block-size:44px}
.panel-page-actions .navbtn,.panel-language .navbtn{min-block-size:44px}
.panel-doctor-actions{margin-block-end:8px}
.panel-overview-badges{display:flex;flex-wrap:wrap;gap:6px;margin-block:6px 10px}
.panel-update .panel-page-actions{margin-block-start:.5rem}
.panel-update p{margin:.45rem 0}
.panel-update code{white-space:nowrap}
.credit-wallets{display:grid;gap:.5rem;max-inline-size:34rem;margin:.7rem auto 0;text-align:start}
.credit-wallet{border:1px solid rgba(148,163,184,.25);border-radius:12px;background:rgba(16,25,47,.8);padding:.5rem .65rem}
.credit-wallet label{display:block;color:#e6eefb;font-weight:650}
.credit-wallet-row{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem}
.credit-wallet input{flex:1 1 14rem;min-inline-size:0;inline-size:100%;padding:.36rem .45rem;border:1px solid rgba(148,163,184,.3);border-radius:.4rem;color:#dce6fc;background:#0b132b;font:inherit;font-family:ui-monospace,Consolas,monospace}
.credit-wallet button[hidden]{display:none}
.credit-wallet [role=status]:not(:empty){color:#a7f3d0}
.panel-mobile-menu{display:none}
@media(max-width:45rem){.panel-workspace{grid-template-columns:minmax(0,1fr);gap:.8rem}.panel-rail .panel-desktop-menu{display:none}.panel-mobile-menu{display:block}.panel-mobile-menu summary{padding:.32rem .25rem;min-block-size:38px;cursor:pointer;font-weight:750}.panel-mobile-menu[open] summary{margin-block-end:.5rem}.panel-mobile-menu .panel-links{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.35rem}.panel-mobile-menu .panel-rail-title{margin:.35rem .4rem}.panel-rail{inset-block-start:.35rem;max-block-size:80svh}.panel-page .fgrid{grid-template-columns:minmax(0,1fr)}}
`;

const PANEL_FA_CSS = `
@font-face{font-family:Vazirmatn;src:url("${PANEL_FONT_QUERY}") format("woff2");font-weight:100 900;font-display:swap}
body{--panel-font-fa:Vazirmatn,Tahoma,system-ui,sans-serif}
body,.panel-shell,.clean-ip-preview[dir=rtl],.scan-panel[dir=rtl]{font-family:var(--panel-font-fa)}
button,select{font-family:inherit}
input::placeholder,textarea::placeholder{font-family:var(--panel-font-fa)}
`;

const PANEL_PAGES = {
  overview: { name: ["Overview", "نمای کلی"] },
  network: { name: ["Network", "شبکه"], hint: ["Connection profile, IP version, and buffer.", "پروفایل اتصال، نسخهٔ آی‌پی و اندازهٔ بافر."],
    fields: ["TUNNEL_PROFILE", "UPSTREAM_FAMILY", "TCP_BUFFER_KB"] },
  clean: { name: ["Clean IP", "آی‌پی تمیز"], hint: ["Choose one address or keep a list of working addresses.", "یک آی‌پی ثابت انتخاب کنید یا فهرستی از آی‌پی‌های سالم داشته باشید."],
    fields: ["UPSTREAM_IP", "UPSTREAM_IPS", "UPSTREAM_DNS_MODE", "UPSTREAM_FAMILY"] },
  dns: { name: ["DNS settings", "تنظیمات DNS"], hint: ["Choose a DNS service or use an encrypted preset.", "سرویس DNS خود را انتخاب کنید یا از گزینه‌های رمزگذاری‌شدهٔ آماده استفاده کنید."],
    fields: ["UPSTREAM_DNS_MODE", "UPSTREAM_DNS", "UPSTREAM_DOH", "UPSTREAM_DOH_IP", "UPSTREAM_IP", "UPSTREAM_FAMILY"] },
  fragment: { name: ["TLS fragmentation", "فرگمنت TLS"], hint: ["Control how the first TLS message is split. Certificate verification stays on.", "شیوهٔ تقسیم پیام آغازین TLS را مشخص کنید. بررسی گواهی اتصال روشن می‌ماند."],
    fields: ["TLS_FRAGMENT_MODE", "TLS_FRAGMENT_LEN", "TLS_FRAGMENT_DELAY_MS"] },
  relay: { name: ["Relay", "رله"], hint: ["Choose how the relay connects to ProxyGosha.", "روش اتصال رله به ProxyGosha را انتخاب کنید."],
    fields: ["RELAY_TRANSPORT", "RELAY_HOP_URL", "RELAY_HOP_IP", "RELAY_HOP_IPS", "HOP_FULL_PROXY"] },
  outbound: { name: ["Outbound connection", "مسیر خروجی"], hint: ["Edit or test each route without switching away from the active connection.", "هر مسیر را بدون تغییر اتصال فعال ویرایش یا آزمایش کنید."] }
};

const DOH_PRESETS = {
  cloudflare: { label: "Cloudflare", url: "https://cloudflare-dns.com/dns-query", ip: "1.1.1.1" },
  google: { label: "Google Public DNS", url: "https://dns.google/dns-query", ip: "8.8.8.8" },
  adguard: { label: "AdGuard Unfiltered", labelFa: "AdGuard بدون فیلتر", url: "https://unfiltered.adguard-dns.com/dns-query", ip: "" }
};

function panelParams(section, lang, flags = {}) {
  const query = new URLSearchParams();
  if (section !== "overview") query.set("section", section);
  for (const [key, value] of Object.entries(flags)) query.set(key, value);
  if (lang === "fa" || section === "outbound") query.set("lang", lang);
  return query;
}

function fragmentControls(mode) {
  return { length: mode !== "off", delay: mode === "tcp" || mode === "both" };
}

function renderSettingsFields(cfg, section, lang, { fragment, preset, cleanIpField, outboundView, pageHref, csrf }) {
  const fa = lang === "fa";
  const t = (en, persian) => fa ? persian : en;
  const values = { ...outboundEnv(cfg), ...relayEnv(cfg), TUNNEL_PROFILE: cfg.profile, UPSTREAM_FAMILY: cfg.upstreamFamily, TCP_BUFFER_KB: cfg.tcpBufferOverrideKb || "" };
  const href = (flags) => `?${escapeHtml(panelParams(section, lang, flags))}`;
  const field = (key, title, control) => {
    const name = key.toLowerCase();
    const id = `p-${name}-${lang}`;
    return `<div class="ffield"><label for="${id}">${panelIcon(/PROXY|REALITY_URL|HOP_URL/.test(key) ? "lock" : /DNS|DOH/.test(key) ? "dns" : /BUFFER/.test(key) ? "buffer" : /DELAY/.test(key) ? "clock" : /IP/.test(key) ? "clean" : section)}${title}</label>${control(id, name)}</div>`;
  };
  const select = (key, title, choices, labels) => field(key, title, (id, name) =>
    `<select id="${id}" name="${name}">${choices.map((mode, i) => `<option value="${mode}"${values[key] === mode ? " selected" : ""}>${labels[i]}</option>`).join("")}</select>`);
  const text = (key, title, placeholder, limit, disabled = false) => field(key, title, (id, name) =>
    `<input type="text" spellcheck="false" id="${id}" name="${name}" value="${escapeHtml(values[key])}" placeholder="${placeholder}" maxlength="${limit}" dir="ltr"${disabled ? " disabled" : ""}>`);
  const secret = (key, title, placeholder, limit, disabled = false) => field(key, title, (id, name) =>
    `<input type="password" id="${id}" name="${name}" placeholder="${placeholder}" autocomplete="new-password" maxlength="${limit}" dir="ltr"${disabled ? " disabled" : ""}>`);
  const clear = (name, label) => `<div class="ffield ffield-chk"><label class="chk-inline"><input type="checkbox" name="clear_${name}" value="1"><span>${label}</span></label></div>`;
  const grid = (...fields) => `<div class="fgrid">${fields.join("")}</div>`;
  const note = (text) => `<p class="muted">${text}</p>`;
  const privateHint = t("Leave a saved private address blank to keep it.", "برای نگه داشتن نشانی خصوصی ذخیره‌شده، فیلد را خالی بگذارید.");

  switch (section) {
    case "network":
      return grid(
        select("TUNNEL_PROFILE", t("Connection profile", "پروفایل اتصال"), ["video", "balanced", "mobile"],
          t(["Video and downloads", "Balanced", "Mobile and unstable links"], ["ویدیو و دانلود", "متعادل", "موبایل و اتصال ناپایدار"])),
        select("UPSTREAM_FAMILY", t("IP version", "نسخهٔ آی‌پی"), ["4", "auto", "6"], t(["IPv4 only", "Automatic", "IPv6 only"], ["فقط IPv4", "خودکار", "فقط IPv6"])),
        text("TCP_BUFFER_KB", t("Buffer size (KB, optional)", "اندازهٔ بافر (کیلوبایت، اختیاری)"), t("From the profile", "طبق پروفایل"), 4));
    case "clean":
      return `${grid(cleanIpField(lang), field("UPSTREAM_IPS", t("Clean IP list (up to 32)", "فهرست آی‌پی تمیز (حداکثر ۳۲)"), (id, name) =>
        `<textarea id="${id}" name="${name}" rows="3" maxlength="1536" dir="ltr" spellcheck="false" placeholder="104.16.132.229,104.16.133.229">${escapeHtml(values.UPSTREAM_IPS)}</textarea>`))}
        ${note(t("One address takes priority. Use commas between addresses. “Save and use list” clears the single address and selects the list.", "آی‌پی تکی در اولویت است. نشانی‌ها را با ویرگول جدا کنید. «ذخیره و استفاده از فهرست» آی‌پی تکی را پاک می‌کند و فهرست را فعال می‌کند."))}`;
    case "dns": {
      const active = DOH_PRESETS[preset];
      const hiddenDoh = !active && !!cfg.upstreamDoh?.search;
      if (active) Object.assign(values, { UPSTREAM_DNS_MODE: "doh", UPSTREAM_DOH: active.url, UPSTREAM_DOH_IP: active.ip });
      else if (hiddenDoh) values.UPSTREAM_DOH = "";
      return `<div class="panel-page-kicker">${t("Ready-to-use secure DNS", "گزینه‌های آمادهٔ DNS امن")}</div>
        <div class="panel-choices">${Object.entries(DOH_PRESETS).map(([key, item]) =>
          `<a class="navbtn" href="${href({ preset: key })}"${key === preset ? ' aria-current="true"' : ""}>${fa ? item.labelFa || item.label : item.label}</a>`).join("")}</div>
        ${note(t("Try a preset from the network where TunnelGosha runs. Availability depends on your provider. Selecting a preset does not save it.", "گزینهٔ آماده را از همان شبکه‌ای امتحان کنید که تونل‌گوشا در آن اجرا می‌شود؛ دسترسی به سرویس به شبکه بستگی دارد. انتخاب گزینه به معنی ذخیره نیست."))}
        ${grid(select("UPSTREAM_DNS_MODE", t("Address selection", "روش انتخاب نشانی"), values.UPSTREAM_DNS_MODE === "pool" ? DNS_MODES : DNS_MODES.filter((mode) => mode !== "pool"),
          t(["System DNS", "Custom DNS", "Secure DNS (DoH)", "Clean IP list"], ["DNS سیستم", "DNS سفارشی", "DNS امن (DoH)", "فهرست آی‌پی تمیز"])),
          text("UPSTREAM_DNS", t("Custom DNS addresses (up to 8)", "نشانی‌های DNS سفارشی (حداکثر ۸)"), "178.22.122.100,185.51.200.2", 512),
          text("UPSTREAM_DOH", t("Secure DNS URL", "نشانی DNS امن"), "https://dns.google/dns-query", 2048),
          text("UPSTREAM_DOH_IP", t("Secure DNS IP (optional)", "آی‌پی DNS امن (اختیاری)"), "1.1.1.1", 47),
          hiddenDoh ? clear("upstream_doh", t("Remove saved secure DNS URL", "حذف نشانی ذخیره‌شدهٔ DNS امن")) : "")}
        ${hiddenDoh ? note(privateHint) : ""}
        ${cfg.upstreamIp ? note(t("A single Clean IP takes priority over DNS.", "اگر آی‌پی تمیز تکی تنظیم شده باشد، بر DNS اولویت دارد.")) : ""}`;
    }
    case "fragment": {
      const mode = fragment || cfg.tlsFragmentMode;
      const flags = fragmentControls(mode);
      const labels = t(["Off", "TCP writes", "TLS records", "Both"], ["خاموش", "ارسال قطعه‌ای TCP", "رکوردهای TLS", "هر دو"]);
      return `<div class="panel-page-kicker">${t("ClientHello fragmentation", "فرگمنت ClientHello")}</div>
        <div class="panel-choices" role="group" aria-label="${t("Fragmentation mode", "حالت فرگمنت")}">${TLS_FRAGMENT_MODES.map((choice, i) =>
          `<a class="navbtn" href="${href({ fragment: choice })}"${choice === mode ? ' aria-current="true"' : ""}>${labels[i]}</a>`).join("")}</div>
        <input type="hidden" name="tls_fragment_mode" value="${mode}">
        ${grid(text("TLS_FRAGMENT_LEN", t("Fragment length (bytes)", "طول هر قطعه (بایت)"), "4-12", 7, !flags.length),
          text("TLS_FRAGMENT_DELAY_MS", t("Send delay (ms)", "فاصلهٔ ارسال (میلی‌ثانیه)"), "2-8", 7, !flags.delay))}
        ${note(flags.length ? t("Send delay is used only with TCP writes. Save to apply the selected mode.", "فاصلهٔ ارسال فقط در حالت ارسال قطعه‌ای TCP کاربرد دارد. برای اعمال حالت انتخاب‌شده، ذخیره کنید.") :
          t("Length and delay are inactive while fragmentation is off. Their saved values are kept.", "با خاموش بودن فرگمنت، طول و تأخیر غیرفعال‌اند و مقدار ذخیره‌شده‌شان حفظ می‌شود."))}`;
    }
    case "relay":
      return `${grid(select("RELAY_TRANSPORT", t("Relay method", "روش رله"), RELAY_TRANSPORTS,
        t(["WebSocket", "Automatic", "HTTP/2", "HTTPS relay", "Encrypted hop"], ["وب‌سوکت", "خودکار", "HTTP/2", "رلهٔ HTTPS", "واسط رمزگذاری‌شده"])),
      secret("RELAY_HOP_URL", t("HTTPS hop address", "نشانی HTTPS واسط"), "https://relay.example/path", 2048),
      select("HOP_FULL_PROXY", t("Start sessions", "آغاز نشست"), ["true", "false"], t(["Via hop", "Direct for compatibility"], ["از طریق واسط", "مستقیم برای سازگاری"])),
      text("RELAY_HOP_IP", t("Single hop IP", "آی‌پی ثابت واسط"), "", 47),
      text("RELAY_HOP_IPS", t("Hop address list", "فهرست آی‌پی واسط"), "", 1536),
      clear("relay_hop_url", t("Remove saved hop address", "حذف نشانی ذخیره‌شدهٔ واسط")))}
      ${note(`${cfg.relayHopUrl ? `${privateHint} ` : ""}${t("WebSocket works without a Durable Object; HTTP relay methods require one.", "وب‌سوکت بدون Durable Object کار می‌کند؛ روش‌های HTTP به آن نیاز دارند.")}`)}`;
    case "outbound":
      return renderOutboundPanel(cfg, outboundView, { href: pageHref, lang, csrf, html: escapeHtml });
  }
}

function renderDpiReport(report, csrf) {
  if (!report) return "";
  const winner = report.recommendation;
  return `<div class="gcard ${winner ? "gcard-ok" : "gcard-warn"}">
  <div class="gsec">${panelIcon("compare")}${bi("Auto-DPI Strategy Benchmark", "آزمون روش‌های ضد DPI")}</div>
  <p class="muted">${bi("Live probe:", "بررسی زنده:")} ${escapeHtml(report.protocol)}</p>
   <div class="tscroll"><table><thead><tr><th>${bi("Strategy", "روش")}</th><th>${bi("Status", "وضعیت")}</th><th>PROXY_DO</th><th>${bi("Latency (ms)", "تاخیر (میلی‌ثانیه)")}</th></tr></thead>
   <tbody>${report.strategies.map((row) => `<tr><td>${bi(escapeHtml(row.labelEn), escapeHtml(row.labelFa))}</td><td class="${row.ok ? "ok" : row.skipped ? "muted" : "bad"}">${row.ok ? bi("OK", "موفق") : row.skipped ? bi("SKIP", "آزمایش نشد") : bi("FAIL", "ناموفق")} <code>${escapeHtml(row.status)}</code></td><td>${row.proxyDo == null ? "?" : row.proxyDo ? bi("Yes", "بله") : bi("No", "خیر")}</td><td>${row.ms}</td></tr>`).join("")}</tbody></table></div>
  ${winner ? `<p>${bi("Recommended:", "پیشنهاد:")} <b>${bi(escapeHtml(winner.labelEn), escapeHtml(winner.labelFa))}</b></p>` : `<p>${bi("No strategy passed. Settings have not changed.", "هیچ روشی موفق نشد. تنظیمات تغییر نکرد.")}</p>`}
  ${report.ticket ? ["en", "fa"].map((lang) => `<form class="${lang}" method="POST" action="?save=1">
  <input type="hidden" name="lang" value="${lang}"><input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="dpi_ticket" value="${report.ticket}">
  <p class="muted">${lang === "fa" ? "اعمال مسیر پیشنهادی ممکن است آی‌پی ثابت یا پروکسی فعلی را حذف کند." : "Applying the winning route may clear the current pinned IP or outbound proxy."}</p>
  <button class="btn" type="submit">${lang === "fa" ? "اعمال زنده مسیر پیشنهادی" : "Apply Recommendation Live"}</button></form>`).join("") : ""}
</div>`;
}

const WALLET_COPY_SCRIPT = `(() => {
  const footer = document.querySelector("footer.credit");
  for (const button of footer.querySelectorAll("[data-copy-wallet]")) button.hidden = false;
  footer.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-copy-wallet]");
    if (!button) return;
    const wallet = button.closest(".credit-wallet");
    const input = wallet.querySelector("input");
    const status = wallet.querySelector("[role=status]");
    let copied = false;
    try {
      await navigator.clipboard.writeText(input.value);
      copied = true;
    } catch {
      input.focus();
      input.select();
      input.setSelectionRange(0, input.value.length);
      try { copied = document.execCommand("copy"); } catch {}
    }
    status.textContent = copied ? footer.dataset.copied : footer.dataset.selected;
  });
})();`;

function renderCredit({ credit, wallets }, lang, nonce) {
  const fa = lang === "fa";
  return `<footer class="credit" data-copied="${fa ? "کپی شد!" : "Copied!"}" data-selected="${fa ? "انتخاب شد؛ نشانی را کپی کنید." : "Selected; copy the address manually."}">
    <bdi dir="ltr" lang="en">TunnelGosha v${escapeHtml(VERSION)} &middot; ${escapeHtml(credit)}</bdi>
    ${wallets.length ? `<div class="credit-wallets">${wallets.map(({ label, address }, i) => `<div class="credit-wallet">
      <label for="wallet-${i}"><bdi dir="ltr">${escapeHtml(label)}</bdi></label>
      <div class="credit-wallet-row"><input id="wallet-${i}" type="text" readonly spellcheck="false" dir="ltr" value="${escapeHtml(address)}">
        ${nonce ? `<button class="navbtn" type="button" data-copy-wallet hidden>${fa ? "کپی نشانی" : "Click to Copy"}</button>` : ""}</div>
      ${nonce ? '<span role="status" aria-live="polite"></span>' : ""}</div>`).join("")}</div>${nonce ? `<script nonce="${nonce}">${WALLET_COPY_SCRIPT}</script>` : ""}` : ""}
  </footer>`;
}

function renderUpdateCard(update, csrf, lang) {
  const fa = lang === "fa";
  const t = (en, persian) => fa ? persian : en;
  const { report, pending, unavailable, install, canInstall } = update;
  const newer = report?.updateAvailable;
  const status = pending ? t("Checking GitHub Releases. Reload this page for the result.", "در حال بررسی انتشارهای گیت‌هاب. برای دیدن نتیجه صفحه را تازه کنید.") :
    unavailable ? t("GitHub Releases could not be checked. The relay is unaffected.", "بررسی انتشارهای گیت‌هاب ممکن نبود. رله به کار خود ادامه می‌دهد.") :
    report && !newer ? t("This installation is up to date.", "این نصب به‌روز است.") : "";
  const installMessage = {
    installing: t("Verifying the release. The relay will restart only if verification passes.", "در حال تأیید انتشار. رله فقط پس از تأیید راه‌اندازی مجدد می‌شود."),
    installed: t("The update was installed and the relay health check passed.", "به‌روزرسانی نصب شد و بررسی سلامت رله موفق بود."),
    "no-update": t("No newer release is available.", "انتشار تازه‌تری موجود نیست."),
    "rolled-back": t("The update failed and the previous version was restored.", "به‌روزرسانی ناموفق بود و نسخهٔ پیشین بازیابی شد."),
    failed: t("The update could not be applied. Check the private operator console.", "به‌روزرسانی اعمال نشد. کنسول خصوصی مدیر را بررسی کنید.")
  }[install?.state];
  return `<section class="gcard panel-update${newer ? " gcard-warn" : ""}" aria-labelledby="panel-update-title">
    <div class="gsec" id="panel-update-title">${t("Release updates", "به‌روزرسانی انتشارها")}</div>
    ${newer ? `<p><strong>${t("New release available:", "انتشار تازه در دسترس است:")}</strong> <a dir="ltr" href="${escapeHtml(report.releaseUrl)}" rel="noreferrer noopener">v${escapeHtml(report.latestVersion)}</a></p>` : ""}
    ${canInstall ? "" : `<p>${t("To install an available update on systemd, run in a private terminal:", "برای نصب نسخهٔ تازه در systemd، در ترمینال خصوصی اجرا کنید:")} <code dir="ltr">sudo tunnelgosha update</code></p>`}
    ${status ? `<p class="muted" role="status">${status}</p>` : ""}
    ${installMessage ? `<p role="status">${installMessage}</p>` : ""}
    <form class="panel-page-actions" method="POST" action="?${escapeHtml(panelParams("overview", lang, { update: "1" }))}">
      <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}"><input type="hidden" name="lang" value="${lang}">
      <button class="navbtn" type="submit" name="update_action" value="check">${t("Check for updates", "بررسی به‌روزرسانی‌ها")}</button>
      ${newer && canInstall && install?.state !== "installing" ? `<input type="hidden" name="release_version" value="${escapeHtml(report.latestVersion)}">
        <button class="navbtn navbtn-pri" type="submit" name="update_action" value="install">${t("Install update", "نصب به‌روزرسانی")}</button>` : ""}
      ${pending || install?.state === "installing" ? `<a class="navbtn" href="?${escapeHtml(panelParams("overview", lang))}">${t("Reload status", "تازه‌کردن وضعیت")}</a>` : ""}
    </form></section>`;
}

function renderPanelHtml(cfg, stats, startedAt, lang, savedState, doctorResult, dpiResult, {
  runtime, nonce, update, section = "overview", scanner, formCfg = cfg, scanBack, review, fragment, preset, outboundView
} = {}) {
  const fa = lang === "fa";
  const csrf = issuePanelCsrf(runtime);
  const t = (en, persian) => fa ? persian : en;
  const href = (page, flags, locale = lang) => `?${escapeHtml(panelParams(page, locale, flags))}`;
  const pageHead = `<!doctype html><html lang="${lang}" dir="${fa ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${t("TunnelGosha Control Panel", "پنل مدیریت TunnelGosha")}</title><style nonce="${nonce}">${PANEL_CSS}${SCANNER_CSS}${PANEL_WORKSPACE_CSS}${PANEL_ICON_CSS}${outboundView ? OUTBOUND_PANEL_CSS : ""}${fa ? PANEL_FA_CSS : ""}</style></head>`;
  if (scanner) return `${pageHead}<body>${renderScannerPanel({ ...scanner, lang, csrf })}</body></html>`;

  let banner = "";
  if (savedState === "ok") {
    banner = `<div class="gcard gcard-ok panel-feedback" role="status"><b>${bi("Settings applied live &amp; saved", "تنظیمات به‌صورت زنده اعمال و ذخیره شد")}</b> — ${bi(
      "New profile and upstream parameters are active immediately without disconnecting existing sessions.",
      "پروفایل و تنظیمات جدید همین لحظه بدون قطع نشست‌های فعال اعمال شدند."
    )}</div>`;
  } else if (savedState === "ok_mem") {
    banner = `<div class="gcard gcard-warn panel-feedback" role="status"><b>${bi("Applied live in RAM (env file read-only)", "به‌صورت زنده اعمال شد (فایل .env قابل نوشتن نبود)")}</b> — ${bi(
      "Active immediately until restart. Check /etc/tunnelgosha/.env permissions if you want persistence across restarts.",
      "تا زمان ری‌استارت بعدی فعال است؛ برای ذخیره دائمی دسترسی فایل .env را بررسی کنید."
    )}</div>`;
  } else if (savedState === "csrf" || savedState === "invalid") {
    banner = `<div class="gcard gcard-warn panel-feedback" role="status">${bi(
      "Invalid form input or expired CSRF token. Reload and try again.",
      "ورودی نامعتبر یا توکن فرم منقضی شده است. صفحه را رفرش کنید و دوباره امتحان کنید."
    )}</div>`;
  }

  const cleanIpField = (locale) => {
    const persian = locale === "fa";
    const id = `p-ip-${locale}`;
    const draft = scanBack && locale === lang;
    const action = draft ? scanBack : `?${scannerParams({ tab: "clean", lang: locale })}`;
    return `<div class="ffield clean-ip${draft ? " is-draft" : ""}">
      <div class="clean-ip-label"><label for="${id}">${panelIcon("clean")}${persian ? "آی‌پی تمیز" : "Clean IP"}</label>${draft ? `<span>${persian ? "در انتظار ذخیره" : "Unsaved"}</span>` : ""}</div>
      <div class="clean-ip-row">
        <input type="text" id="${id}" name="upstream_ip" dir="ltr" spellcheck="false" autocomplete="off" value="${escapeHtml(formCfg.upstreamIp)}"
          placeholder="${persian ? "خالی بگذارید تا خودکار انتخاب شود" : "Leave blank for automatic selection"}"${draft ? ` autofocus aria-describedby="${id}-note"` : ""}>
        <a class="scan-launch" href="${escapeHtml(action)}" aria-haspopup="dialog">${draft ? (persian ? "بازگشت به نتایج" : "Back to results") : (persian ? "یافتن آی‌پی" : "Find IP")}</a>
      </div>
      ${draft ? `<p id="${id}-note" class="clean-ip-note" role="status">${persian ? "آی‌پی انتخاب شد. تا ذخیره نکنید، اتصال فعلی تغییر نمی‌کند." : "IP selected. Your connection stays unchanged until you save."}</p>
      <button class="btn clean-ip-save" type="submit">${persian ? "ذخیرهٔ آی‌پی" : "Save Clean IP"}</button>` : ""}
    </div>`;
  };
  if (scanBack) return `${pageHead}<body><main class="clean-ip-preview" dir="${fa ? "rtl" : "ltr"}">
  <section class="gcard clean-ip-card" aria-labelledby="clean-ip-review-title">
    <header><p>${fa ? "اسکنر آی‌پی" : "IP Scanner"}</p><h1 id="clean-ip-review-title">${fa ? "بازبینی آی‌پی انتخاب‌شده" : "Review your selection"}</h1></header>
    <form method="POST" action="${href("clean", { save: "1" })}">
      <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}"><input type="hidden" name="lang" value="${lang}">
      ${cleanIpField(lang)}
    </form>
  </section>
</main></body></html>`;

  const route = cfg.relayTransport === "hop" ? hopRoute(cfg) : cfg;
  const mode = activeOutboundMode(cfg);
  const resolution = route.upstreamIp ? "Pinned IP" : mode === "aether" ? "Aether remote DNS" :
    { system: "System DNS", custom: "Custom DNS", doh: "DoH", pool: "Clean IP pool" }[route.upstreamDnsMode];
  const wire = mode === "reality" ? "Reality" : mode === "aether" ? `Aether Core (${cfg.aether.protocol})` : mode === "proxy" ? cfg.upstreamProxy.scheme.toUpperCase() : "Direct";
  const pathLabels = [resolution, wire, ...(cfg.tlsFragmentMode === "off" ? [] : [`TLS: ${cfg.tlsFragmentMode}`]), cfg.relayTransport.toUpperCase()];
  const pages = Object.entries(PANEL_PAGES);
  const pageName = (page) => PANEL_PAGES[page].name[fa ? 1 : 0];
  const scannerHref = `?${escapeHtml(scannerParams({ tab: section === "clean" ? "clean" : "dns", lang }))}`;
  const menu = `<div class="panel-rail-title">${t("Workspace", "فضای تنظیمات")}</div>
    <div class="panel-links">${pages.map(([page]) => `<a class="panel-page-link" aria-label="${pageName(page)}" href="${href(page)}"${section === page ? ' aria-current="page"' : ""}>
      <span class="panel-nav-icon">${panelIcon(page)}</span><span>${pageName(page)}</span></a>`).join("")}</div>
    <hr><div class="panel-rail-title">${t("Tools", "ابزارها")}</div><div class="panel-links">
      <a class="panel-page-link" aria-label="${t("IP Scanner", "اسکنر آی‌پی")}" href="${scannerHref}" aria-haspopup="dialog"><span class="panel-nav-icon">${panelIcon("search")}</span>${t("IP Scanner", "اسکنر آی‌پی")}</a>
      <a class="panel-page-link" aria-label="${t("Connection Doctor", "عیب‌یاب اتصال")}" href="${href("overview", { doctor: "1" })}"><span class="panel-nav-icon">${panelIcon("doctor")}</span>${t("Connection Doctor", "عیب‌یاب اتصال")}</a>
      <a class="panel-page-link" aria-label="${t("Compare routes", "مقایسهٔ مسیرها")}" href="${href("overview", { autodpi: "1" })}"><span class="panel-nav-icon">${panelIcon("compare")}</span>${t("Compare routes", "مقایسهٔ مسیرها")}</a>
      <a class="panel-page-link" aria-label="${t("Public page", "صفحهٔ عمومی")}" href="/" target="_blank" rel="noopener"><span class="panel-nav-icon">${panelIcon("globe")}</span>${t("Public page", "صفحهٔ عمومی")}</a></div>`;

  const settings = section === "overview" ? "" : `<section class="gcard panel-page" aria-labelledby="panel-title">
    <header><div class="panel-page-kicker">${t("Connection settings", "تنظیمات اتصال")}</div>
      <h1 id="panel-title">${panelIcon(section)}${pageName(section)}</h1><p class="muted">${PANEL_PAGES[section].hint[fa ? 1 : 0]}</p></header>
    ${review ? `<p class="muted" role="status">${t("Selected results are ready to review. Saving replaces the active address selection.", "نتیجه‌های انتخابی آمادهٔ بررسی‌اند. ذخیره، روش انتخاب نشانی فعلی را جایگزین می‌کند.")}</p>` : ""}
    ${outboundView ? renderSettingsFields(cfg, section, lang, { outboundView, pageHref: href, csrf }) : `<form method="POST" action="${href(section, { save: "1", ...(fragment ? { fragment } : {}), ...(preset ? { preset } : {}) })}">
      <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}"><input type="hidden" name="lang" value="${lang}">
      ${review ? ["UPSTREAM_FAMILY", section === "clean" ? "UPSTREAM_DNS_MODE" : "UPSTREAM_IP"].map((key) =>
        `<input type="hidden" name="${key.toLowerCase()}" value="${escapeHtml(review.tuning[key])}">`).join("") : ""}
      ${renderSettingsFields(formCfg, section, lang, { fragment, preset, cleanIpField })}
      <div class="panel-page-actions">
        <button class="btn" type="submit">${panelIcon("save")}${t("Save settings", "ذخیرهٔ تنظیمات")}</button>
        ${section === "clean" && !review ? `<button class="navbtn" type="submit" name="activate_pool" value="1">${panelIcon("list")}${t("Save and use list", "ذخیره و استفاده از فهرست")}</button>` : ""}
        ${review || section === "dns" ? `<a class="navbtn" href="${review ? escapeHtml(review.back) : scannerHref}" aria-haspopup="dialog">${panelIcon("search")}${review ? t("Back to results", "بازگشت به نتایج") : t("Compare DNS services", "مقایسهٔ سرویس‌های DNS")}</a>` : ""}
      </div>
    </form>`}
  </section>`;

  const doctorCard = doctorResult
    ? `<div class="gcard ${doctorResult.ok ? "gcard-ok" : "gcard-warn"}">
  <div class="gsec">${panelIcon("doctor")}${bi("5-Stage Live Doctor Report", "گزارش زنده عیب‌یاب ۵ مرحله‌ای")} <span class="gbadge ${doctorResult.ok ? "gbadge-ok" : ""}">${doctorResult.ok ? bi("ALL PASS", "همه مراحل موفق") : bi("ISSUES FOUND", "نیاز به بررسی")}</span></div>
  <div class="nav-group panel-doctor-actions">
    <a class="navbtn navbtn-pri en" href="?doctor=1">&#8635; Run Doctor Again</a>
    <a class="navbtn navbtn-pri fa" href="?doctor=1&amp;lang=fa">&#8635; اجرای مجدد عیب‌یاب</a>
    <a class="navbtn en" href="?">&#10005; Clear Report</a>
    <a class="navbtn fa" href="?lang=fa">&#10005; بستن گزارش</a>
  </div>
  <div class="tscroll"><table><tr><th>${bi("Check", "بررسی")}</th><th>${bi("Status", "وضعیت")}</th><th>${bi("Detail", "جزئیات")}</th></tr>
  ${doctorResult.checks.map((c) => `<tr><td>${bi(escapeHtml(c.labelEn), escapeHtml(c.labelFa))}</td><td class="${c.ok ? "ok" : "bad"}">${c.ok ? bi("OK", "موفق") : bi("FAIL", "خطا")}</td><td class="muted">${bi(escapeHtml(c.detailEn), escapeHtml(c.detailFa))}</td></tr>`).join("")}
  </table></div></div>`
    : "";

  const overview = section === "overview" ? `<div class="gcard gcard-hero">
  <h1 class="gtitle">${panelIcon("overview")}${bi("TunnelGosha Control Panel", "پنل مدیریت TunnelGosha (سرور ایران)")}</h1>
  <div class="panel-overview-badges">
    <span class="gbadge gbadge-ok">v${escapeHtml(VERSION)}</span>
    <span class="gbadge gbadge-cyan">${bi("Profile: " + escapeHtml(cfg.profile), "پروفایل: " + escapeHtml(cfg.profile))}</span>
    <span class="gbadge">${bi("Upstream: IPv" + escapeHtml(cfg.upstreamFamily === "auto" ? "4/6" : cfg.upstreamFamily), "مسیر کلودفلر: IPv" + escapeHtml(cfg.upstreamFamily === "auto" ? "4/6" : cfg.upstreamFamily))}</span>
    <span class="gbadge">${cfg.tcpBufferKb} KB</span>
    <span class="gbadge">${bi("Active backhaul", "حامل فعال")}: ${stats.activeTransports.join(", ") || bi("none", "هیچ‌کدام")}</span>
    ${mode === "aether" ? `<span class="gbadge gbadge-cyan">${bi("Aether outbound", "خروجی Aether")}: <bdi dir="ltr">${escapeHtml(cfg.aether.protocol)}</bdi></span>` : ""}
    <span class="gbadge">${bi("Native packet engine unavailable", "موتور بستهٔ بومی در دسترس نیست")}</span>
  </div>
  <div class="muted">${bi("Configured route:", "مسیر تنظیم‌شده:")} <b dir="ltr">${escapeHtml(pathLabels.join(" + "))}</b></div>
  <div class="hero-route">${bi("Relay domain(s):", "دامنه سرور ایران:")} <code>${escapeHtml(cfg.publicDomains.join(", "))}</code> <span aria-hidden="true">&rarr;</span> <code>${escapeHtml(cfg.upstreamUrl.origin)}</code></div>
</div>
<div class="kpi-grid">
  <div class="kpi"><div class="kpi-lbl">${panelIcon("relay")}${bi("WebSockets", "اتصال‌های WS")}</div><div class="kpi-val">${stats.activeWs} / ${stats.totalWs}</div><div class="kpi-sub">${bi("active / total", "فعال / کل")}</div></div>
  <div class="kpi"><div class="kpi-lbl">${panelIcon("globe")}${bi("HTTP Requests", "درخواست‌های HTTP")}</div><div class="kpi-val">${stats.totalHttp}</div><div class="kpi-sub">${bi("errors: " + stats.upstreamErrors, "خطاها: " + stats.upstreamErrors)}</div></div>
  <div class="kpi"><div class="kpi-lbl">${panelIcon("buffer")}${bi("Socket Buffer", "بافر سوکت")}</div><div class="kpi-val">${cfg.tcpBufferKb} KB</div><div class="kpi-sub">${bi("profile: " + escapeHtml(cfg.profile), "پروفایل: " + escapeHtml(cfg.profile))}</div></div>
  <div class="kpi"><div class="kpi-lbl">${panelIcon("clock")}${bi("Uptime", "مدت فعالیت")}</div><div class="kpi-val">${escapeHtml(fmtDuration((Date.now() - startedAt) / 1000))}</div><div class="kpi-sub">${bi("ws-rejected: " + stats.wsRejected, "WS ردشده: " + stats.wsRejected)}</div></div>
</div>
${doctorCard}
${renderDpiReport(dpiResult, csrf)}
${doctorResult || dpiResult ? "" : `<div class="gcard"><div class="gsec">${panelIcon("link")}${t("Telegram links", "لینک‌های تلگرام")}</div><p class="muted">${t("Export your Telegram link privately from the CLI.", "لینک تلگرام را به‌صورت خصوصی از خط فرمان دریافت کنید.")}</p></div>`}` : "";

  const languageFlags = outboundView ? { mode: outboundView.mode } : fragment ? { fragment } : preset ? { preset } : {};
  return `${pageHead}<body>
<input type="radio" name="l" id="l-en" hidden${fa ? "" : " checked"}><input type="radio" name="l" id="l-fa" hidden${fa ? " checked" : ""}>
<div class="shell panel-shell">
  <header class="panel-mast"><bdi class="panel-brand" lang="en" dir="ltr"><span class="panel-brand-tunnel">Tunnel</span>Gosha</bdi>
    <nav class="panel-language" aria-label="${t("Language", "زبان")}"><a class="navbtn" href="${href(section, languageFlags, fa ? "en" : "fa")}" lang="${fa ? "en" : "fa"}">${panelIcon("language")}${t("فارسی", "English")}</a></nav>
  </header>
  <div class="panel-workspace">
    <aside class="gcard panel-rail">
      <nav class="panel-desktop-menu" aria-label="${t("Panel sections", "بخش‌های پنل")}">${menu}</nav>
      <details class="panel-mobile-menu"><summary>${panelIcon(section)}${t("Sections", "بخش‌ها")} · ${pageName(section)}</summary>
        <nav aria-label="${t("Panel sections", "بخش‌های پنل")}">${menu}</nav></details>
    </aside>
    <main class="panel-view">${banner}${update && (section === "overview" || (section !== "outbound" && update.report?.updateAvailable)) ? renderUpdateCard(update, csrf, lang) : ""}${overview}${settings}${renderCredit(runtime.footer, lang, outboundView ? null : nonce)}</main>
  </div>
</div></body></html>`;
}

/**
 * Creates a TunnelGosha relay server instance without binding it yet (call server.listen()).
 */
export function createTunnelServer(config, { updateOptions, updateControl, warpFixture, aetherScanFixture } = {}) {
  const panelRuntime = buildSealedRuntime(config.panelKey, config.relayKey);
  const updater = config.panelKey && updateOptions !== false ? configuredUpdater(config, updateOptions) : null;
  const update = { canInstall: !!updateControl };
  let pendingUpdateCheck;
  let lastManualCheck = -Infinity;
  let updateTimer;
  function refreshUpdate(force = false) {
    if (!updater || pendingUpdateCheck || (force && performance.now() - lastManualCheck < 10000)) return;
    if (force) lastManualCheck = performance.now();
    update.pending = true;
    pendingUpdateCheck = updater.check({ force }).then((report) => {
      update.report = report;
      update.unavailable = false;
    }, () => {
      update.report = null;
      update.unavailable = true;
    }).finally(() => {
      update.pending = false;
      pendingUpdateCheck = undefined;
    });
  }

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
  let pendingHopHttp = 0;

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
  const outboundDrafts = new Map();
  let outboundJob;

  const carrierPaths = new Set([
    config.sessionPath,
    config.upPath,
    config.downPath,
    "/api/v1/session",
    "/api/v1/up",
    "/api/v1/down"
  ]);
  const wsPaths = new Set([config.wsPath, "/api/v1/ws"]);

  function prepareSettings(updates, forceProfile = false, allowManagedDraft = false) {
    const current = outboundEnv(config);
    const changes = (keys) => keys.some((key) => Object.hasOwn(updates, key) && String(updates[key]).trim() !== String(current[key]));
    if (!outboundPanelPolicy(config).coreWritable && changes(CORE_PATH_FIELDS)) throw new Error("Use the operator CLI to configure cores.");
    if (config.managedSystemd && config.xraySocksPort && changes(["UPSTREAM_REALITY_URL", "UPSTREAM_REALITY_CLEAN_IP"])) {
      throw new Error("Change managed Reality with the CLI.");
    }
    const values = {
      ...current,
      ...relayEnv(config),
      ENV_FILE: config.envFile,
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
    const route = loadOutboundConfig(values, { upstreamIp, upstreamFamily });
    if (!allowManagedDraft && config.managedSystemd && config.aetherSocksPort &&
        (changes(AETHER_FIELDS) || upstreamFamily !== config.upstreamFamily)) {
      throw new Error("Change managed Aether settings with the CLI.");
    }
    const tcpBufferKb = tcpBufferOverrideKb || prof.tcpBufferKb;
    const maxWsConns = config.hasMaxWsOverride ? config.maxWsConns : prof.maxWsConns;
    return {
      ...config, profile, upstreamFamily, upstreamIp, tcpBufferKb, tcpBufferOverrideKb, tcpBufferBytes: tcpBufferKb * 1024,
      ...route,
      ...loadRelayConfig(values, config.upstreamIsHttps, upstreamFamily),
      ...(forceProfile || profile !== config.profile ? {
        wsIdleTimeoutMs: prof.wsIdleTimeoutMs, wsKeepAliveMs: prof.wsKeepAliveMs,
        wsHandshakeTimeoutMs: prof.wsHandshakeTimeoutMs, requestTimeoutMs: prof.requestTimeoutMs, maxWsConns,
        maxTranslatedWs: Math.min(maxWsConns, config.translatedWsLimit)
      } : {})
    };
  }

  function applySettings(updates, forceProfile = false, requirePersistence = false) {
    const next = prepareSettings(updates, forceProfile);
    const { profile, upstreamFamily, upstreamIp, tcpBufferKb, tcpBufferOverrideKb } = next;
    const replacement = createOutbound(next, { probePool: true });

    let persisted = false;
    if (config.envFile) {
      const normalized = {
        ...outboundEnv(next), TUNNEL_PROFILE: profile, UPSTREAM_FAMILY: upstreamFamily, UPSTREAM_IP: upstreamIp,
        ...relayEnv(next),
        TCP_BUFFER_KB: tcpBufferOverrideKb || ""
      };
      try {
        persisted = updateDotEnvFile(config.envFile, Object.fromEntries(Object.keys(updates).map((key) => [key, updates[key] === "" ? "" : normalized[key]])));
      } catch (_) {}
    }
    if (requirePersistence && config.envFile && !persisted) {
      replacement.destroy();
      throw new Error("Cannot persist outbound settings to the environment file.");
    }
    const oldOutbound = outbound;
    const oldRelay = relay;
    Object.assign(config, next);
    outbound = replacement;
    relay = newRelay(next);
    latestDpi = null;
    outboundDrafts.clear();
    for (const { job } of scans.values()) if (job.state === "running") job.cancel();
    oldOutbound.retire();
    oldRelay.retire();
    log(`live tuning updated: profile=${profile} family=${upstreamFamily} dns=${upstreamIp ? "pinned" : next.upstreamDnsMode} relay=${next.relayTransport} outbound=${activeOutboundMode(next)} persisted=${persisted}`);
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
      const winner = report.recommendation.id;
      const expiresAt = Date.now() + 5 * 60000;
      const ticket = panelRuntime.sign("tg-panel-dpi-v1", `${winner}.${expiresAt}.${crypto.randomBytes(16).toString("base64url")}`);
      latestDpi = { ticket, winner, expiresAt };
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

  function panelHeaders(nonce, walletScript) {
    return {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": `default-src 'none'; script-src ${walletScript ? `'nonce-${nonce}'` : "'none'"}; script-src-attr 'none'; style-src 'nonce-${nonce}'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`
    };
  }

  async function showOutbound(res, mode, lang, details) {
    const nonce = crypto.randomBytes(18).toString("base64url");
    const outboundView = await outboundPanelView(config, mode, details);
    if (res.destroyed) return;
    const html = renderPanelHtml(config, stats, startedAt, lang, "", null, null,
      { runtime: panelRuntime, nonce, section: "outbound", outboundView });
    res.writeHead(200, panelHeaders(nonce, false));
    res.end(html);
  }

  async function handleOutboundAction(res, form, panelMode, lang, redirect) {
    const action = form.get("outbound_action");
    const print = (details) => showOutbound(res, panelMode, lang, details);
    const message = (en, fa, details) => print({ ...details, message: [en, fa] });
    const invalid = () => redirect("invalid", lang);
    const save = (updates) => {
      if (!Object.keys(updates).length) return invalid();
      return redirect(applySettings(updates, false, true) ? "ok" : "ok_mem", lang);
    };
    const remember = (kind, value) => {
      const token = crypto.randomBytes(24).toString("base64url");
      if (outboundDrafts.size >= 16) outboundDrafts.delete(outboundDrafts.keys().next().value);
      outboundDrafts.set(token, { kind, value, expiresAt: Date.now() + 10 * 60000 });
      return token;
    };
    const generation = outbound;
    const policy = outboundPanelPolicy(config, panelMode);
    if (action === "import" && panelMode === "reality") {
      const value = form.get("upstream_reality_url")?.trim();
      const profile = parseRealityUrl(value);
      const draftToken = remember("reality", value);
      return print({ draft: { ...config, upstreamReality: profile, upstreamRealityUrl: value }, imported: true, draftToken });
    }
    if (action === "clear" && ["proxy", "reality", "aether"].includes(panelMode)) {
      if (policy.profileLocked) return invalid();
      const updates = panelMode === "proxy" ? { UPSTREAM_PROXY: "" } : panelMode === "reality" ?
        { UPSTREAM_REALITY_URL: "", UPSTREAM_REALITY_CLEAN_IP: "" } : Object.fromEntries(AETHER_FIELDS
          .filter((key) => key !== "AETHER_STATE_DIR" && (policy.coreWritable || !CORE_PATH_FIELDS.includes(key))).map((key) => [key, ""]));
      if (config.outboundMode === panelMode) updates.OUTBOUND_MODE = panelMode === "aether" && !policy.coreWritable ? "direct" : "auto";
      return save(updates);
    }
    const draftToken = form.get("outbound_draft");
    const entry = draftToken && outboundDrafts.get(draftToken);
    if (draftToken && (!entry || entry.kind !== panelMode || entry.expiresAt <= Date.now())) return invalid();
    const imported = entry && panelMode === "reality" ? parseRealityUrl(entry.value) : undefined;
    const base = entry && panelMode === "proxy" ? { ...config, upstreamProxy: readProxy(entry.value) } : config;
    if ((action === "enroll" || action === "clear-warp") && panelMode !== "aether") return invalid();
    if (action === "clear-warp") {
      if (outboundJob) return message("Another outbound action is running.", "یک عملیات خروجی دیگر در حال اجراست.");
      try {
        clearWarpKeys(config.aetherStateDir);
        return message("Local WARP keys cleared.", "کلیدهای محلی WARP پاک شدند.");
      } catch (error) {
        const code = typeof error.code === "string" && /^ERR_TG_WARP_[A-Z_]{1,32}$/.test(error.code) ? ` (${error.code})` : "";
        return message(`WARP keys could not be cleared. Check the private state directory permissions.${code}`,
          `کلیدهای WARP پاک نشدند. دسترسی پوشهٔ خصوصی وضعیت را بررسی کنید.${code}`);
      }
    }
    const longAction = action === "test" || action === "scan" || action === "enroll" || (action === "activate" && panelMode === "reality");
    if (longAction && outboundJob) return message("Another outbound action is running.", "یک عملیات خروجی دیگر در حال اجراست.");
    const controller = new AbortController();
    const disconnect = () => controller.abort();
    if (longAction) {
      outboundJob = controller;
      res.once("close", disconnect);
    }
    try {
      if (action === "enroll") {
        try {
          const inputs = { via: form.get("warp_via") ?? "direct", team: form.get("warp_team") || undefined,
            teamToken: form.get("warp_team_token") || undefined, license: form.get("warp_license") || undefined };
          await enrollAetherWarp({ ...config }, inputs, warpFixture, controller.signal);
          return await message("WARP registration completed. Neither key nor token is shown.", "ثبت‌نام WARP تکمیل شد. کلید و توکن نمایش داده نمی‌شوند.");
        } catch (error) {
          const code = typeof error.code === "string" && /^ERR_TG_WARP_[A-Z_]{1,32}$/.test(error.code) ? ` (${error.code})` : "";
          const detail = warpFailureDetail(error);
          return await message(`WARP registration failed. ${detail.en}${code}`,
            `ثبت‌نام WARP ناموفق بود. ${detail.fa}${code}`);
        }
      }
      if (action === "scan" || action === "preview") {
        if (panelMode !== "aether") return invalid();
        const updates = outboundPanelSettings(panelMode, form, config, policy);
        const draft = prepareSettings(updates, false, true);
        if (action === "preview") return await print({ draft });
        // Probe only the operator's already configured executable, never a submitted path.
        const scanCfg = { ...draft, aetherBin: config.aetherBin };
        let scan;
        try {
          scan = await scanAetherEndpoint(scanCfg, { signal: controller.signal, fixture: config.allowHttpInTests ? aetherScanFixture : undefined });
        } catch (error) {
          const code = typeof error.code === "string" && /^ERR_TG_AETHER_[A-Z_]{1,32}$/.test(error.code) ? ` (${error.code})` : "";
          return await message(`Endpoint scan failed. Check the configured core and its state directory.${code}`,
            `اسکن مقصد ناموفق بود. هستهٔ تنظیم‌شده و پوشهٔ وضعیت را بررسی کنید.${code}`, { draft });
        }
        if (!scan) return await message("No verified endpoint found. WireGuard requires a working enrolled Aether core to test UDP.",
          "مقصد تأییدشده‌ای یافت نشد. آزمون UDP در WireGuard به هستهٔ فعال و ثبت‌شده نیاز دارد.", { draft });
        const result = prepareSettings({ ...updates, AETHER_PEER: scan.peer }, false, true);
        return await message(scan.evidence === "warp" ? `WARP tunnel verified (${scan.ms} ms). Review the address and port before saving.` :
          `Cloudflare TLS / HTTP/2 ingress verified (${scan.ms} ms). UDP and WARP were not tested. Review before saving.`,
        scan.evidence === "warp" ? `تونل WARP تأیید شد (${scan.ms} ms). نشانی و درگاه را قبل از ذخیره بررسی کنید.` :
          `ورودی TLS / HTTP/2 کلودفلر تأیید شد (${scan.ms} ms). UDP و WARP آزموده نشدند.`, { draft: result });
      }
      if (!["save", "activate", "test", "export"].includes(action)) return invalid();
      if (action === "export" && panelMode !== "reality") return invalid();
      if ((action === "save" && policy.profileLocked) || (action === "activate" && !policy.writable)) return invalid();
      const updates = policy.profileLocked ? {} : outboundPanelSettings(panelMode, form, base, { ...policy, imported });
      if (entry && panelMode === "proxy" && !policy.profileLocked) updates.UPSTREAM_PROXY ??= entry.value;
      if (action === "activate") updates.OUTBOUND_MODE = panelMode;
      const current = { ...outboundEnv(config), UPSTREAM_FAMILY: config.upstreamFamily };
      const draft = Object.entries(updates).some(([key, value]) => String(value).trim() !== String(current[key])) ? prepareSettings(updates) : config;
      if (action === "export") {
        const uri = policy.profileLocked && entry ? entry.value : draft.upstreamRealityUrl;
        if (!uri) return invalid();
        res.writeHead(200, { ...panelHeaders(crypto.randomBytes(18).toString("base64url"), false), "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": 'attachment; filename="reality.vless.txt"' });
        return res.end(`${uri}\n`);
      }
      const showDraft = () => {
        if (panelMode === "reality" && draft.upstreamRealityUrl !== config.upstreamRealityUrl) {
          return { draft, imported: true, draftToken: remember("reality", draft.upstreamRealityUrl) };
        }
        if (panelMode === "proxy" && draft.upstreamProxy?.value && draft.upstreamProxy.value !== config.upstreamProxy?.value) {
          return { draft, draftToken: remember("proxy", draft.upstreamProxy.value) };
        }
        return draft !== config ? { draft } : {};
      };
      if (action === "test" || (action === "activate" && panelMode === "reality")) {
        // Running a draft never grants permission to execute an uncommitted core path.
        if ((panelMode === "aether" && draft.aetherBin !== config.aetherBin) || (panelMode === "reality" && draft.xrayBin !== config.xrayBin)) {
          if (action === "test") return await message("Save the verified core path before testing it.", "قبل از آزمون، مسیر هستهٔ تأییدشده را ذخیره کنید.", showDraft());
          return invalid();
        }
        const report = await testOutboundConnection(draft, panelMode, { active: panelMode === "auto", signal: controller.signal, maxMs: 35000 });
        if (generation !== outbound || res.destroyed) return res.destroyed ? undefined : invalid();
        if (action === "test" || !report.ok) return await print({ ...showDraft(), report });
      }
      if (panelMode === "aether" && draft.aetherBin && !draft.aetherSocksPort && executableFile(draft.aetherBin) &&
          process.getuid?.() !== 0 && process.geteuid?.() !== 0 && policy.writable) {
        const cli = await inspectAetherCli(draft.aetherBin, draft.aetherProfile.cliStyle);
        buildAetherArgs(draft.aetherProfile, { port: 1819, configPath: path.join(draft.aetherStateDir, "aether.toml"), cli });
      }
      if (generation !== outbound || res.destroyed) return res.destroyed ? undefined : invalid();
      return save(updates);
    } finally {
      if (longAction) {
        res.off("close", disconnect);
        outboundJob = undefined;
      }
    }
  }

  function canImportScan(run) {
    return run?.job.state === "done" && run.route === outbound && Date.now() - run.job.finishedAt <= 30 * 60000;
  }

  function activeScanTab() {
    return [...scans].find(([, { job }]) => job.state === "running")?.[0];
  }

  async function handlePanelRequest(req, res, parsed, route, method) {
    if (route === "panel" && parsed.search === PANEL_FONT_QUERY && (method === "GET" || method === "HEAD")) {
      panelFont ??= await fs.promises.readFile(new URL("./vazirmatn.woff2", import.meta.url));
      res.writeHead(200, {
        "Content-Type": "font/woff2",
        "Content-Length": panelFont.length,
        "Cache-Control": "private, max-age=86400",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff"
      });
      return res.end(method === "HEAD" ? undefined : panelFont);
    }
    const lang = parsed.searchParams.get("lang") === "fa" ? "fa" : "en";
    const requestedSection = parsed.searchParams.get("section");
    const section = Object.hasOwn(PANEL_PAGES, requestedSection) ? requestedSection : "overview";
    const requestedMode = parsed.searchParams.get("mode");
    const panelMode = section === "outbound" ? (OUTBOUND_MODES.includes(requestedMode) ? requestedMode : config.outboundMode) : undefined;
    const modeDraft = parsed.searchParams.get("fragment");
    const fragment = section === "fragment" && TLS_FRAGMENT_MODES.includes(modeDraft) ? modeDraft : undefined;
    const presetDraft = parsed.searchParams.get("preset");
    const preset = section === "dns" && Object.hasOwn(DOH_PRESETS, presetDraft) ? presetDraft : undefined;
    const scannerRequested = route === "panel" && parsed.searchParams.get("scanner") === "1";
    const updateRequested = !scannerRequested && route === "panel" && parsed.searchParams.get("update") === "1";
    const scannerTab = parsed.searchParams.get("tab") === "clean" ? "clean" : "dns";
    const poll = parsed.searchParams.get("poll") !== "0";
    const sort = parsed.searchParams.get("sort") === "slow" ? "slow" : "fast";
    const redirect = (saved, redirLang) => {
      const retry = saved === "invalid" || saved === "csrf";
      const qs = scannerRequested ? scannerParams({ tab: scannerTab, poll, sort, lang: redirLang, message: saved }) :
        panelParams(section, redirLang, { ...(retry && fragment ? { fragment } : {}), ...(retry && preset ? { preset } : {}),
          ...(panelMode ? { mode: panelMode } : {}), ...(saved ? { saved } : {}) });
      const base = route === "save" ? (parsed.pathname.endsWith("/") ? "../" : "./") : "";
      res.writeHead(303, {
        Location: `${base}?${qs}`,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer"
      });
      res.end();
    };

    if (method === "POST" && (scannerRequested || updateRequested || route === "save" || parsed.searchParams.get("save") === "1")) {
      const sfs = String(req.headers["sec-fetch-site"] || "").toLowerCase();
      if (sfs === "cross-site") {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }
      const chunks = [];
      let total = 0;
      const limit = 24576;
      req.on("data", (c) => {
        total += c.length;
        if (total <= limit) chunks.push(c);
      });
      req.on("end", async () => {
        if (total > limit) {
          redirect("invalid", lang);
          return;
        }
        const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        const formLang = form.has("lang") ? (form.get("lang") === "fa" ? "fa" : "en") : lang;
        if (!verifyPanelCsrf(panelRuntime, form.get("_csrf"))) {
          redirect("csrf", formLang);
          return;
        }
        try {
          if (updateRequested) {
            const action = form.get("update_action");
            if (action === "check" && updater) {
              refreshUpdate(true);
              return redirect("", formLang);
            }
            const version = form.get("release_version");
            if (action === "install" && update.report?.updateAvailable && version === update.report.latestVersion && updateControl?.requestInstall(version)) {
              return redirect("", formLang);
            }
            return redirect("invalid", formLang);
          }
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
            if (!(scannerTab === "clean" ? ["pin", "pool", "pool-selected"] : ["dns", "doh", "dns-selected"]).includes(kind)) return redirect("invalid", formLang);
            const tuning = scanSelection(run.job, pick, form.getAll("scan_selected"));
            if (!tuning) return redirect(kind === "pool-selected" || kind === "dns-selected" ? "selection" : "invalid", formLang);
            const formCfg = prepareSettings(tuning);
            const back = `?${scannerParams({ tab: scannerTab, poll, sort, lang: formLang })}#${scannerTab === "clean" ? "scan-ips-title" : "scan-resolvers-title"}`;
            const nonce = crypto.randomBytes(18).toString("base64url");
            const html = renderPanelHtml(config, stats, startedAt, formLang, "", null, null, {
              runtime: panelRuntime, nonce, section: scannerTab, formCfg, ...(kind === "pin" ? { scanBack: back } : { review: { tuning, back } })
            });
            res.writeHead(200, panelHeaders(nonce, kind !== "pin" && panelRuntime.footer.wallets.length > 0));
            return res.end(html);
          }
          if (panelMode) return await handleOutboundAction(res, form, panelMode, formLang, redirect);
          let updates = {};
          if (form.has("dpi_ticket")) {
            if (section !== "overview" || !latestDpi || latestDpi.expiresAt <= Date.now() || !safeEqual(latestDpi.ticket, form.get("dpi_ticket"))) {
              throw new Error("Stale benchmark.");
            }
            updates = dpiUpdates(config, latestDpi.winner);
          } else {
            const fields = requestedSection === null ? ["TUNNEL_PROFILE", "UPSTREAM_FAMILY", "UPSTREAM_IP", "TCP_BUFFER_KB", ...Object.keys(relayEnv(config)), ...Object.keys(outboundEnv(config))] :
              PANEL_PAGES[section].fields || [];
            for (const key of fields) {
              if (CORE_PATH_FIELDS.includes(key)) continue;
              const field = key.toLowerCase();
              if (form.has(field)) updates[key] = form.get(field);
            }
            if (section === "clean" && form.get("activate_pool") === "1") {
              updates.UPSTREAM_DNS_MODE = "pool";
              updates.UPSTREAM_IP = "";
            }
            const writeOnly = [["UPSTREAM_PROXY", true], ["UPSTREAM_DOH", !!config.upstreamDoh?.search], ["RELAY_HOP_URL", true], ["UPSTREAM_REALITY_URL", true]];
            for (const [key, hidden] of writeOnly) {
              if (!fields.includes(key)) continue;
              if (form.get(`clear_${key.toLowerCase()}`) === "1") {
                if (updates[key]?.trim()) throw new Error("Conflicting settings.");
                updates[key] = "";
                if (key === "UPSTREAM_DOH") updates.UPSTREAM_DOH_IP = "";
              } else if (hidden && updates[key] === "") {
                delete updates[key];
              }
            }
            if ((Object.hasOwn(updates, "UPSTREAM_REALITY_URL") && updates.UPSTREAM_REALITY_URL !== config.upstreamRealityUrl) ||
                (Object.hasOwn(updates, "UPSTREAM_REALITY_CLEAN_IP") && updates.UPSTREAM_REALITY_CLEAN_IP !== config.realityCleanIp) ||
                (updates.OUTBOUND_MODE && updates.OUTBOUND_MODE !== config.outboundMode)) {
              const next = prepareSettings(updates);
              if (activeOutboundMode(next) === "reality") {
                const generation = outbound;
                if (!(await testOutboundConnection(next, "reality")).ok || generation !== outbound || res.destroyed) throw new Error("Reality probe failed.");
              }
            }
          }
          const flags = fragmentControls((updates.TLS_FRAGMENT_MODE ?? config.tlsFragmentMode).trim().toLowerCase() || "off");
          if (!flags.length) delete updates.TLS_FRAGMENT_LEN;
          if (!flags.delay) delete updates.TLS_FRAGMENT_DELAY_MS;
          if (!Object.keys(updates).length) return redirect("invalid", formLang);
          const persisted = applySettings(updates);
          redirect(persisted ? "ok" : "ok_mem", formLang);
        } catch (_) {
          if (!res.destroyed) redirect("invalid", formLang);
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
      const nonce = crypto.randomBytes(18).toString("base64url");
      const headers = panelHeaders(nonce, !scannerRequested && !panelMode && panelRuntime.footer.wallets.length > 0);
      if (scannerRequested) {
        const run = scans.get(scannerTab);
        if (live && poll && run?.job.state === "running") {
          headers.Refresh = `3; url=?${scannerParams({ tab: scannerTab, sort, lang })}`;
        }
        const scanner = {
          job: run?.job, poll, sort, tab: scannerTab, target: config.upstreamHost, message: parsed.searchParams.get("scan_message"),
          https: config.upstreamIsHttps, proxyActive: activeOutboundMode(config) !== "direct", canImport: canImportScan(run), relayTransport: config.relayTransport,
          tabStates: Object.fromEntries([...scans].map(([tab, { job }]) => [tab, job.state])),
          busyTab: activeScanTab(), cloudflareAllowed: canScanCloudflare(config)
        };
        const html = live ? renderPanelHtml(config, stats, startedAt, lang, "", null, null, { runtime: panelRuntime, nonce, scanner }) : undefined;
        res.writeHead(200, headers);
        return res.end(html);
      }
      const [doctorResult, dpiResult] = await Promise.all([
        live && section === "overview" && parsed.searchParams.get("doctor") === "1" ? runDoctor({ ...config }, { skipExternalTrace: !config.upstreamIsHttps }) : null,
        live && section === "overview" && parsed.searchParams.get("autodpi") === "1" ? benchmarkPanel() : null
      ]);
      const html = live ? renderPanelHtml(config, stats, startedAt, lang, parsed.searchParams.get("saved") || "", doctorResult, dpiResult, {
        runtime: panelRuntime, nonce, update: updater && { ...update, install: updateControl?.status() }, section, fragment, preset,
        outboundView: panelMode ? await outboundPanelView(config, panelMode) : undefined
      }) : undefined;
      res.writeHead(200, headers);
      res.end(html);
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

  async function proxyHopHttp(req, res, method, targetPath, isCarrier, headers, host) {
    const send = (status, body, responseHeaders = {}) => {
      if (res.destroyed) return;
      res.writeHead(status, { ...responseHeaders, "Cache-Control": "no-store" });
      res.end(method === "HEAD" ? undefined : body);
    };
    const fields = { host };
    let op = "public";
    let body = Buffer.alloc(0);
    let limit = 0;
    const query = method === "GET" && targetPath.startsWith("/?") ? new URLSearchParams(targetPath.slice(2)) : null;
    const cap = query?.get("bridge") || "";
    if (cap && [...query.keys()].length === 1 && /^[A-Za-z0-9_-]{43}$/.test(cap)) {
      op = "bridge";
      fields.capability = cap;
    } else if (isCarrier && method !== "GET" && method !== "HEAD") {
      const session = targetPath === config.sessionPath || targetPath === "/api/v1/session";
      const token = /^Bearer ([A-Za-z0-9_-]{64})$/.exec(headers.authorization || "")?.[1];
      if (!token) {
        if (session) {
          req.resume();
          return send(404, "Not Found", { "Content-Type": "text/plain; charset=utf-8" });
        }
        fields.asset = "/";
        fields.head = false;
      } else if (session) {
        op = method === "DELETE" ? "session-close" : "session";
        if (op === "session") limit = 9;
      } else if (targetPath === config.upPath || targetPath === "/api/v1/up") {
        op = "https-up";
        fields.seq = String(headers["x-up-seq"] || "");
        limit = HOP_HTTP_UP_LIMIT;
      } else {
        op = "https-down";
        fields.cursor = String(headers["x-down-cursor"] || "");
      }
      if (token) fields.token = token;
    } else {
      fields.asset = ["/robots.txt", "/favicon.ico"].includes(targetPath) ? targetPath : "/";
      fields.head = method === "HEAD";
    }
    const stop = new AbortController();
    const abort = () => stop.abort();
    res.once("close", abort);
    pendingHopHttp++;
    try {
      if (pendingHopHttp > config.maxTranslatedWs * 2 + 32) {
        req.resume();
        return send(503, "Service Unavailable", { Connection: "close" });
      }
      if (op !== "bridge" && op !== "public") {
        if (limit && String(headers["content-type"]).toLowerCase() !== "application/octet-stream") {
          req.resume();
          return send(404, "Not Found", { "Content-Type": "text/plain; charset=utf-8" });
        }
        if (Number(req.headers["content-length"]) > limit) {
          req.resume();
          return send(413, "Payload Too Large", { Connection: "close" });
        }
        let size = 0;
        const chunks = [];
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > limit) {
            req.resume();
            return send(413, "Payload Too Large", { Connection: "close" });
          }
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks, size);
      } else {
        req.resume();
      }
      const reply = await relay.hopHttp(op, fields, body, stop.signal, config.requestTimeoutMs);
      send(reply.status, reply.body, reply.headers);
    } catch {
      stats.upstreamErrors++;
      send(502, "Bad Gateway", { "Content-Type": "text/plain; charset=utf-8" });
    } finally {
      res.off("close", abort);
      pendingHopHttp--;
    }
  }

  function proxyHttpToUpstream(req, res, overrideMethod, overridePath, isCarrier) {
    stats.totalHttp++;
    const activeDomain = pickActiveDomain(req, config);
    const method = overrideMethod || req.method || "GET";
    const targetPath = overridePath || req.url || "/";
    const headers = buildForwardHeaders(req, activeDomain, isCarrier);
    if (config.relayTransport === "hop" && config.hopFullProxy) {
      void proxyHopHttp(req, res, method, targetPath, isCarrier, headers, activeDomain);
      return;
    }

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

    // Only the authenticated path can render or operate the private panel.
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
        const tlsFragmentMode = config.upstreamIsHttps ? config.tlsFragmentMode : "off";
        const mode = activeOutboundMode(config);
        const payload = JSON.stringify({
          ok: true,
          service: "tunnelgosha",
          version: VERSION,
          domain: activeDomain,
          domains: config.publicDomains,
          profile: config.profile,
          upstreamFamily: config.upstreamFamily,
          dnsMode: config.upstreamIp ? "pinned" : mode === "aether" ? "aether-socks5h" : config.upstreamDnsMode,
          tlsFragmentMode,
          relayTransport: config.relayTransport,
          activeTransports: stats.activeTransports,
          httpRelayTlsMode: tlsFragmentMode,
          nativeDesync: false,
          desyncEngine: tlsFragmentMode === "off" ? "none" : "node-tls",
          desyncStrategy: tlsFragmentMode,
          outboundMode: mode,
          proxyActive: mode === "proxy",
          realityDriver: mode === "reality" ? (config.xraySocksPort ? "managed" : config.xrayBin ? "child" : "unconfigured") : "off",
          aetherDriver: mode === "aether" ? (config.aetherSocksPort ? "managed" : "child") : "off",
          maxTranslatedWs: config.maxTranslatedWs,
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
    const rejectSocket = (status = 404) => {
      stats.wsRejected++;
      try {
        if (!clientSocket.destroyed) {
          const reason = http.STATUS_CODES[status];
          clientSocket.end(`HTTP/1.1 ${status} ${reason}\r\nContent-Type: text/plain\r\nContent-Length: ${reason.length}\r\nConnection: close\r\n\r\n${reason}`);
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
      rejectSocket(400);
      return;
    }

    if (!wsPaths.has(parsed.pathname) || !localAllowed(req)) {
      rejectSocket();
      return;
    }
    if (stats.activeWs + pendingWs >= config.maxWsConns) {
      rejectSocket(503);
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

    const translatedFull = translated.size + pendingTranslated >= config.maxTranslatedWs;
    if (translatedFull && policy !== "ws" && policy !== "auto") return rejectSocket(503);
    if (policy !== "ws" && !translatedFull) {
      const credentials = parseRelayProtocol(wsProto);
      if (!credentials || !validateRelayWebSocket(req, wsProto)) return rejectSocket(400);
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
      if (policy !== "auto") return rejectSocket(503);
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
  if (updater) {
    server.once("listening", () => {
      refreshUpdate();
      updateTimer = setInterval(refreshUpdate, UPDATE_INTERVAL_MS).unref();
    });
    server.once("close", () => clearInterval(updateTimer));
  }

  const shutdown = () => new Promise((resolve) => {
    outboundJob?.abort();
    outboundDrafts.clear();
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

export async function runCli(defaultEnvFile = fileURLToPath(new URL(".env", import.meta.url))) {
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

  const systemUpdate = process.argv.includes("--apply-system-update");
  if (systemUpdate && (process.platform !== "linux" || process.getuid?.() !== 0 || process.geteuid?.() !== 0 ||
      fileURLToPath(import.meta.url) !== "/opt/tunnelgosha/server.mjs")) {
    process.stderr.write("[tunnelgosha] System updates require the installed Linux CLI.\n");
    process.exitCode = 1;
    return;
  }
  const envFile = systemUpdate ? "/etc/tunnelgosha/.env" : process.env.ENV_FILE || defaultEnvFile;
  let mergedEnv;
  try {
    mergedEnv = { ...(systemUpdate ? readSystemUpdateEnv(envFile) : { ...parseDotEnv(envFile), ...process.env }), ENV_FILE: envFile };
    if (process.argv.includes("--local-mitm")) mergedEnv.MITM_MODE = "local";
  } catch {
    process.stderr.write("[tunnelgosha] Cannot read the configured environment file.\n");
    process.exit(1);
  }
  if (process.argv.includes("--check-update") && !systemUpdate) {
    try {
      const route = updateCheckRoute(mergedEnv);
      const cfg = route === "outbound" ? loadConfig(mergedEnv) : undefined;
      const { updateAvailable, latestVersion } = await configuredUpdater(cfg).check();
      process.stdout.write(updateAvailable ? `[tunnelgosha] Update available: v${VERSION} -> v${latestVersion}.\n` : `[tunnelgosha] v${VERSION} is up to date.\n`);
    } catch {
      process.stderr.write("[tunnelgosha] Could not check GitHub Releases. The relay is unaffected.\n");
      process.exitCode = 1;
    }
    return;
  }
  let config;
  try {
    config = loadConfig(mergedEnv);
  } catch (err) {
    process.stderr.write(systemUpdate ? "[tunnelgosha] Cannot validate the installed configuration.\n" : `[tunnelgosha] Configuration error: ${err.message}\n`);
    process.exit(1);
  }

  if (systemUpdate || process.argv.includes("--supervise-updates")) {
    const loopbackHttp = config.mitmMode === "vps" && !config.tlsCert && ["127.0.0.1", "::1"].includes(config.listenHost);
    if (!loopbackHttp || (systemUpdate && (config.listenHost !== "127.0.0.1" || config.listenPort !== 8080))) {
      process.stderr.write("[tunnelgosha] Update activation requires the supported loopback HTTP listener configuration.\n");
      process.exitCode = 1;
      return;
    }
    try {
      const entryFile = fileURLToPath(import.meta.url);
      const options = { currentVersion: VERSION, relayKey: config.relayKey };
      const result = systemUpdate ? await applySystemUpdate(options) : await serveUpdateSupervisor({ ...options, entryFile,
        appDir: path.dirname(entryFile), envFile: path.resolve(config.envFile), listenHost: config.listenHost, listenPort: config.listenPort });
      if (result.ok && result.state === "installed") process.stdout.write(`[tunnelgosha] Installed v${result.version}; relay health verified.\n`);
      else if (result.ok && result.state === "no-update") process.stdout.write("[tunnelgosha] No newer release is available.\n");
      else if (!result.ok) {
        process.stderr.write(result.state === "rolled-back" ? "[tunnelgosha] Update failed; the previous release was restored and verified.\n" :
          `[tunnelgosha] ${systemUpdate ? "Update" : "Update supervisor"} failed${result.code ? ` (${result.code})` : ""}.\n`);
        process.exitCode = 1;
      }
    } catch {
      process.stderr.write("[tunnelgosha] Unable to run update activation in this installation.\n");
      process.exitCode = 1;
    }
    return;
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

  const getWarpKeys = process.argv.includes("--aether-get-warp-keys");
  const clearWarp = process.argv.includes("--aether-clear-warp-keys");
  if (getWarpKeys || clearWarp) {
    try {
      if (getWarpKeys === clearWarp || process.getuid?.() === 0 || process.geteuid?.() === 0) throw new Error();
      if (clearWarp) {
        clearWarpKeys(config.aetherStateDir);
        process.stdout.write("Local WARP keys cleared.\n");
      } else {
        const chunks = [];
        let size = 0;
        if (!process.stdin.isTTY) {
          for await (const chunk of process.stdin) {
            size += chunk.length;
            if (size > 10240) throw new Error();
            chunks.push(chunk);
          }
        }
        const fields = size ? Buffer.concat(chunks).toString("utf8").split("\0") : ["direct", "", "", "", ""];
        if (fields.length !== 5 || fields[4] !== "") throw new Error();
        const [via, team, teamToken, license] = fields;
        await enrollAetherWarp(config, { via, team, teamToken, license });
        process.stdout.write("WARP keys enrolled (MASQUE P-256 and WireGuard X25519).\n");
      }
    } catch (error) {
      const code = typeof error?.code === "string" && /^ERR_TG_WARP_[A-Z_]{1,32}$/.test(error.code) ? ` (${error.code})` : "";
      const detail = code ? `${warpFailureDetail(error).en}${code}` :
        "Run as the relay account and check state permissions, the registration route and credentials.";
      process.stderr.write(`Could not update WARP keys. ${detail}\n`);
      process.exitCode = 1;
    }
    return;
  }

  if (process.argv.includes("--reality-run") || process.argv.includes("--aether-run")) {
    const aether = process.argv.includes("--aether-run");
    const binary = aether ? "Aether" : "Xray";
    if (aether ? !config.aether || !config.aetherBin : !config.upstreamReality || !config.xrayBin) {
      process.stderr.write(`[tunnelgosha] Managed ${binary} requires a configured route and verified executable.\n`);
      process.exit(1);
    }
    if (aether ? !config.aetherSocksPort : !config.xraySocksPort) {
      process.stderr.write(`[tunnelgosha] Managed ${binary} requires ${aether ? "AETHER" : "XRAY"}_SOCKS_PORT.\n`);
      process.exit(1);
    }
    const stopping = new AbortController();
    let runner;
    const stop = () => { stopping.abort(); runner?.stop(); };
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
    try {
      runner = aether ? await launchAether(config, true, { signal: stopping.signal }) : await launchReality(config, true);
      if (stopping.signal.aborted) runner.stop();
      else if (aether && process.platform === "linux" && process.env.NOTIFY_SOCKET) {
        execFileSync("/usr/bin/systemd-notify", ["--ready"], { timeout: 5000, stdio: "ignore", env: { NOTIFY_SOCKET: process.env.NOTIFY_SOCKET } });
      }
      await runner.exited;
      process.exit(stopping.signal.aborted ? 0 : 1);
    } catch {
      runner?.stop();
      if (runner) await runner.exited;
      if (!stopping.signal.aborted) process.stderr.write(`[tunnelgosha] ${binary} did not start. Check its verified executable, endpoint and loopback port.\n`);
      process.exit(stopping.signal.aborted ? 0 : 1);
    }
  }

  if (process.argv.includes("--reality-test") || process.argv.includes("--aether-test")) {
    const aether = process.argv.includes("--aether-test");
    const mode = aether ? "Aether" : "Reality";
    const result = await testOutboundConnection(config, mode.toLowerCase());
    process.stdout.write(result.ok ? `Verified HTTPS over the ${mode} SOCKS route (${result.ms} ms).\n` : `${mode} test failed. Check the verified executable, loopback listener, and outbound connectivity.\n`);
    process.exit(result.ok ? 0 : 1);
  }

  if (process.argv.includes("--reality-status") || process.argv.includes("--aether-status")) {
    const aether = process.argv.includes("--aether-status");
    const executable = aether ? executableFile(config.aetherBin) : xrayExecutable(config.xrayBin);
    process.stdout.write(`${aether ? "Aether Core" : "Reality"}: ${(aether ? config.aether : config.upstreamReality) ? "configured" : "not configured"}; outbound: ${activeOutboundMode(config)}; ` +
      `${aether ? "Aether" : "Xray"}: ${executable ? "executable" : "unavailable"}; driver: ${(aether ? config.aetherSocksPort : config.xraySocksPort) ? "managed loopback" : "app child"}.\n`);
    if (aether) {
      const warp = readWarpStatus(config.aetherStateDir);
      process.stdout.write(`WARP keys: ${warp.enrolled ? "enrolled (MASQUE P-256 and WireGuard X25519)" : warp.state === "invalid" ? "invalid or inaccessible" : "not enrolled"}.\n`);
    }
    process.exit(0);
  }

  if (process.argv.includes("--auto-dpi")) {
    try {
      const report = await runAutoDpiTest(config);
      process.stdout.write(`\n=== TunnelGosha v${VERSION} Auto-DPI Strategy Benchmark (${report.protocol}) ===\n`);
      const row = (name, status, proxyDo, ms) => `${name.padEnd(34)}  ${status.padEnd(50)}  ${proxyDo.padEnd(8)}  ${ms}\n`;
      process.stdout.write(row("Strategy", "Status", "PROXY_DO", "Latency (ms)"));
      for (const strategy of report.strategies) {
        process.stdout.write(row(strategy.labelEn, `${strategy.ok ? "OK" : strategy.skipped ? "SKIP" : "FAIL"}: ${strategy.status}`,
          strategy.proxyDo == null ? "unknown" : strategy.proxyDo ? "yes" : "no", strategy.ms));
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
      process.stdout.write(`Configured backhaul: ${report.relayTransport}. Active outbound: ${report.outboundMode}. TLS fragmentation: ${report.tlsMode}; certificate verification remains enabled.\n`);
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
    const updateControl = createUpdateChild({ onDisconnect: () => onSignal("supervisor disconnect") });
    if (process.argv.includes("--update-child") && !updateControl) {
      process.stderr.write("[tunnelgosha] Update supervisor IPC is unavailable.\n");
      process.exitCode = 1;
      return;
    }
    try {
      instance = createTunnelServer(config, { updateControl });
    } catch (error) {
      process.stderr.write(`[tunnelgosha] ${error.code?.startsWith("ERR_TG_LOCAL_CA_") || error.code === "ERR_TG_BUILD_SEAL" ? error.message : "Cannot initialize the listener."}\n`);
      process.exit(1);
    }
    const { server, shutdown, log } = instance;
    server.once("error", () => {
      process.stderr.write("[tunnelgosha] Cannot bind the configured listener.\n");
      process.exit(1);
    });

    server.listen(config.listenPort, config.listenHost, () => {
      const addr = server.address();
      updateControl?.notifyListening(addr);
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
    async function onSignal(sig) {
      if (stopping) return;
      stopping = true;
      log(`received ${sig}, shutting down gracefully...`);
      await shutdown();
      process.exit(0);
    }
    process.on("SIGINT", () => onSignal("SIGINT"));
    process.on("SIGTERM", () => onSignal("SIGTERM"));
  }
}

// VPS and Docker installs run this module directly from their flat app directory.
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) await runCli();
