import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, randomUUID, sign, X509Certificate } from "node:crypto";
import dns from "node:dns";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { connect as tcpConnect, isIP, Socket } from "node:net";
import { dirname, isAbsolute, join, resolve } from "node:path";
import tls from "node:tls";
import { CATALOG, publicIp } from "./scanner.mjs";
import { createAntiDpiSocket, lookupDoh } from "./outbound.mjs";

// CluvexStudio/Aether v2.4.0 and patterniha/Aether d58f9d5: account.rs and consts.rs.
const API_ORIGIN = "https://api.cloudflareclient.com";
const API_HOST = "api.cloudflareclient.com";
const REG = "/v0a4471/reg";
const TIMEOUT_MS = 45_000;
const DIRECT_DOH_TIMEOUT_MS = 2600;
const DIRECT_MAX_CANDIDATES = 12;
const COMPACT_ECDH_CURVE = "X25519:prime256v1:secp384r1";
const UNREACHABLE_CODES = new Set(["ENETUNREACH", "EHOSTUNREACH", "EADDRNOTAVAIL", "ENODEV", "ERR_TG_DOH_HTTP", "ERR_TG_DOH_RESPONSE"]);
const MAX_BODY = 64 * 1024;
const MAX_STATE = 24 * 1024;
const CERT_LIFETIME = 365 * 86_400;
const CERT_RENEW_MARGIN = 7 * 86_400;
const STATE_FILE = "warp-keys.json";
const STATE_VERSION = 1;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const STATE_TEMP = /^\.warp-keys\.json\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp$/;
const WINDOWS = process.platform === "win32";
const LSTAT = { throwIfNoEntry: false };
const active = new Map();
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const unixNow = () => Math.floor(Date.now() / 1000);
const activeKey = (directory) => WINDOWS ? directory.toLowerCase() : directory;

const messages = {
  INPUT: "Invalid WARP enrollment options.",
  TEAM_TOKEN: "Supply a fresh WARP enrollment JWT from the team's Cloudflare Access /warp sign-in.",
  ENDPOINT: "WARP API overrides are only allowed for literal loopback test endpoints.",
  STATE: "WARP credential storage is invalid or unsafe.",
  STAGE: "Could not stage WARP credentials in the private runtime directory.",
  CONFIG: "Unsupported WARP config protocol or engine style.",
  CHANGED: "WARP credentials changed before staging.",
  EXPIRED: "MASQUE credentials need renewal. Enroll fresh WARP keys.",
  SCOPE: "Zero Trust enrollment does not supply separate identities for multi-hop modes.",
  BUSY: "WARP enrollment is already in progress.",
  CANCELLED: "WARP enrollment was cancelled.",
  TIMEOUT: "WARP enrollment timed out.",
  NETWORK: "Could not establish a verified connection to the WARP API.",
  REDIRECT: "The WARP API returned a redirect; it was not followed.",
  RESPONSE: "The WARP API returned an invalid response.",
  SIZE: "The WARP API response exceeded the size limit.",
  LICENSE: "Cloudflare did not confirm the WARP+ license.",
  TEAM: "Cloudflare did not confirm Zero Trust enrollment.",
  CRYPTO: "Could not generate WARP keys."
};

class WarpError extends Error {
  constructor(reason, message = messages[reason]) {
    super(message);
    this.code = `ERR_TG_WARP_${reason}`;
  }
}

function requireWarp(condition, reason) {
  if (!condition) throw new WarpError(reason);
}

function localPath(value) {
  requireWarp(typeof value === "string" && !/[\x00-\x1f]/.test(value) && isAbsolute(value) &&
    (!WINDOWS || /^[a-z]:[\\/][^:]*$/i.test(value)), "STATE");
  const path = resolve(value);
  requireWarp(dirname(path) !== path, "STATE");
  return path;
}

function checkDirectory(path, create = false, privateDir = true) {
  const parent = dirname(path);
  if (parent !== path && !checkDirectory(parent, false, false)) return false;
  let stat = fs.lstatSync(path, LSTAT);
  if (!stat && create) {
    try { fs.mkdirSync(path, { mode: 0o700 }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
    stat = fs.lstatSync(path);
  }
  if (!stat) return false;
  requireWarp(stat.isDirectory(), "STATE");
  // On Windows POSIX modes are unavailable; the local directory inherits its parent ACL.
  if (!WINDOWS) {
    const uid = process.geteuid();
    requireWarp(privateDir ? stat.uid === uid && (stat.mode & 0o077) === 0 :
      (stat.uid === uid || stat.uid === 0) && ((stat.mode & 0o022) === 0 || (stat.mode & 0o1000) !== 0), "STATE");
  }
  return true;
}

function checkStateFile(stat) {
  requireWarp(stat.isFile() && stat.nlink === 1 &&
    (WINDOWS || (stat.mode & 0o7777) === 0o600 && stat.uid === process.geteuid()), "STATE");
}

function writePrivate(directory, name, contents) {
  const temporary = join(directory, `.${name}.${randomUUID()}.tmp`);
  const fd = fs.openSync(temporary, "wx", 0o600);
  try {
    try {
      if (!WINDOWS) fs.fchmodSync(fd, 0o600);
      fs.writeFileSync(fd, contents, "utf8");
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(temporary, join(directory, name));
  } catch (error) {
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  }
}

const deviceId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const bearer = (value) => typeof value === "string" && value.length <= 4096 && /^[A-Za-z0-9._~+/-]+=*$/.test(value);
const configText = (value) => typeof value === "string" && value.length <= 512 && !/[\x00-\x1f\x7f\p{Cs}]/u.test(value);
function base64(value, bytes) {
  if (typeof value !== "string" || value.length !== 4 * Math.ceil(bytes / 3)) return false;
  const data = Buffer.from(value, "base64");
  return data.length === bytes && data.toString("base64") === value;
}
const plainIp = (value, version) => typeof value === "string" && !value.includes("%") && isIP(value) === version;

function validIdentity(value, masque) {
  return object(value) && deviceId(value.device_id) && bearer(value.access_token) &&
    plainIp(value.ipv4, 4) && value.ipv4 !== "0.0.0.0" && (value.ipv6 === "" || plainIp(value.ipv6, 6)) &&
    base64(value.wg_private_key, 32) && base64(value.wg_peer_public_key, 32) && base64(value.client_id, 3) &&
    configText(value.organization) && configText(value.gateway_proxy) &&
    (value.assigned_endpoint === "" || plainIp(value.assigned_endpoint, 4)) &&
    (!masque || (Number.isSafeInteger(value.cert_issued_at) && value.cert_issued_at > 0 &&
      typeof value.cert_pem === "string" && /^-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]+-----END CERTIFICATE-----\n$/.test(value.cert_pem) &&
      typeof value.key_pem === "string" && /^-----BEGIN PRIVATE KEY-----\n[A-Za-z0-9+/=\n]+-----END PRIVATE KEY-----\n$/.test(value.key_pem)));
}

function checkMasqueCertificate(identity) {
  const cert = new X509Certificate(identity.cert_pem);
  requireWarp(cert.publicKey.asymmetricKeyDetails?.namedCurve === "prime256v1" &&
    cert.checkPrivateKey(createPrivateKey(identity.key_pem)) && cert.verify(cert.publicKey) &&
    Date.parse(cert.validFrom) === identity.cert_issued_at * 1000 &&
    Date.parse(cert.validTo) === (identity.cert_issued_at + CERT_LIFETIME) * 1000, "STATE");
}

function loadState(directory) {
  try {
    if (!checkDirectory(directory)) return null;
    const file = join(directory, STATE_FILE);
    const before = fs.lstatSync(file, LSTAT);
    if (!before) return null;
    checkStateFile(before);
    let fd;
    try { fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)); }
    catch (error) { if (error.code === "ENOENT") return null; throw error; }
    try {
      const stat = fs.fstatSync(fd);
      checkStateFile(stat);
      requireWarp((!WINDOWS || (stat.dev === before.dev && stat.ino === before.ino)) && stat.size > 0 && stat.size <= MAX_STATE, "STATE");
      const buffer = Buffer.alloc(stat.size + 1);
      let size = 0;
      while (size < buffer.length) {
        const bytes = fs.readSync(fd, buffer, size, buffer.length - size, null);
        if (!bytes) break;
        size += bytes;
      }
      requireWarp(size === stat.size, "STATE");
      const state = JSON.parse(buffer.toString("utf8", 0, size));
      requireWarp(state?.version === STATE_VERSION && typeof state.generation === "string" && UUID.test(state.generation) &&
        ["warp", "warp-plus", "team"].includes(state.account) && validIdentity(state.wireguard, false) && validIdentity(state.masque, true) &&
        state.wireguard.device_id !== state.masque.device_id, "STATE");
      checkMasqueCertificate(state.masque);
      return state;
    } finally { fs.closeSync(fd); }
  } catch { throw new WarpError("STATE"); }
}

function masqueReady(identity) {
  const age = unixNow() - identity.cert_issued_at;
  return age >= 0 && age < CERT_LIFETIME - CERT_RENEW_MARGIN;
}

function statusOf(state, invalid = false) {
  const identityStatus = (identity, ready) => ({ ready,
    // A local reference correlates rotation without exposing any substring of the device ID.
    deviceIdPrefix: identity ? createHash("sha256").update(identity.device_id).digest("hex").slice(0, 8) : null,
    ipv4: identity?.ipv4 || null, ipv6: identity?.ipv6 || null });
  return { state: invalid ? "invalid" : state ? "enrolled" : "missing", enrolled: Boolean(state),
    generation: state?.generation ?? null, account: state?.account ?? null,
    wireguard: identityStatus(state?.wireguard, Boolean(state)), masque: identityStatus(state?.masque, Boolean(state && masqueReady(state.masque))) };
}

export function readWarpStatus(stateDir) {
  try { return statusOf(loadState(localPath(stateDir))); }
  catch { return statusOf(null, true); }
}

export function clearWarpKeys(stateDir) {
  const directory = localPath(stateDir);
  try {
    active.get(activeKey(directory))?.abort(new WarpError("CANCELLED"));
    if (checkDirectory(directory)) {
      for (const name of [STATE_FILE, ...fs.readdirSync(directory).filter((item) => STATE_TEMP.test(item))]) {
        try { fs.unlinkSync(join(directory, name)); }
        catch (error) { if (error.code !== "ENOENT") throw error; }
      }
    }
    return statusOf(null);
  } catch { throw new WarpError("STATE"); }
}

export function stageWarpConfig(stateDir, destination, { protocol, style, expectedGeneration, runtimeEnv } = {}) {
  requireWarp((runtimeEnv === undefined || object(runtimeEnv)) && ["cluvex", "pattng"].includes(style) &&
    ["wg", "gool-classic", "masque", "masque-h2", "gool", "mim"].includes(protocol), "CONFIG");
  const statePath = localPath(stateDir);
  const state = loadState(statePath);
  requireWarp(expectedGeneration === undefined || expectedGeneration === (state?.generation ?? null), "CHANGED");
  requireWarp(state?.account !== "team" || ["wg", "masque", "masque-h2"].includes(protocol), "SCOPE");
  const wireguard = protocol === "wg" || protocol === "gool-classic";
  const identity = wireguard ? state?.wireguard : state?.masque;
  if (identity && !wireguard) requireWarp(masqueReady(identity), "EXPIRED");
  try {
    const directory = localPath(destination);
    requireWarp(directory !== statePath && checkDirectory(directory), "STAGE");
    // Both cores read the same flat PersistedIdentity (config.rs); PattN's AetherPaths.cs chooses a separate WG base.
    const base = identity && wireguard && style === "pattng" ? "aether-wg.toml" : "aether.toml";
    if (identity) {
      const fields = ["device_id", "access_token", "ipv4", "ipv6", "wg_private_key", "wg_peer_public_key",
        "client_id", "organization", "gateway_proxy", "assigned_endpoint", ...(!wireguard ? ["cert_pem", "key_pem", "cert_issued_at"] : [])];
      writePrivate(directory, wireguard ? base : "aether-masque.toml",
        fields.map((field) => `${field} = ${JSON.stringify(identity[field])}\n`).join(""));
      // Both engines try this profile endpoint before scanning, without a second team sign-in or profile refresh.
      if (runtimeEnv && state.account === "team" && identity.assigned_endpoint) {
        runtimeEnv.AETHER_TEAM_ENDPOINT = `${identity.assigned_endpoint}:${wireguard ? 2408 : 443}`;
      }
    }
    return join(directory, base);
  } catch { throw new WarpError("STAGE"); }
}

function apiTarget(endpoint, testCa, allowed, connect) {
  if (endpoint === undefined && testCa === undefined) return new URL(API_ORIGIN);
  requireWarp(allowed === true && typeof endpoint === "string" &&
    /^https?:\/\/(?:127\.0\.0\.1|\[::1\])(?::[1-9][0-9]{0,4})?\/?$/.test(endpoint), "ENDPOINT");
  try {
    const url = new URL(endpoint);
    requireWarp(url.protocol === "https:" || (!connect && testCa === undefined), "ENDPOINT");
    requireWarp(testCa === undefined || ((typeof testCa === "string" || Buffer.isBuffer(testCa)) &&
      testCa.length > 0 && testCa.length <= MAX_BODY), "ENDPOINT");
    return url;
  } catch { throw new WarpError("ENDPOINT"); }
}

function familyList(family) {
  if (family === 6 || family === "6" || family === "ipv6") return [6];
  if (family === 4 || family === "4" || family === "ipv4") return [4];
  return [4, 6];
}

function loopbackIp(value) {
  const version = isIP(value);
  if (version === 4) return value.split(".")[0] === "127";
  return version === 6 && value === "::1";
}

function usableCandidate(ip, allowHttpInTests) {
  if (!isIP(ip)) return false;
  if (publicIp(ip)) return true;
  // Test fixtures may use loopback, but a private/bogon sinkhole answer must
  // still be rejected even when test endpoints are explicitly enabled.
  return allowHttpInTests === true && loopbackIp(ip);
}

function interleave(buckets) {
  const merged = [];
  const seen = new Set();
  const width = Math.max(0, ...buckets.map((bucket) => bucket.length));
  for (let index = 0; index < width; index++) {
    for (const bucket of buckets) {
      const item = bucket[index];
      if (!item || seen.has(item.ip)) continue;
      seen.add(item.ip);
      merged.push(item);
    }
  }
  return merged;
}

function familyInterleave(items) {
  return interleave([items.filter((item) => isIP(item.ip) === 4), items.filter((item) => isIP(item.ip) === 6)]);
}

function timeoutSignal(signal, ms) {
  const timeout = AbortSignal.timeout(Math.max(1, ms));
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function raceSignal(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then((value) => {
      signal.removeEventListener("abort", abort);
      resolve(value);
    }, (error) => {
      signal.removeEventListener("abort", abort);
      reject(error);
    });
    if (signal.aborted) abort();
  });
}

async function customAnswers(server, host, family, signal) {
  const resolver = new dns.promises.Resolver({ timeout: 1500, tries: 1 });
  resolver.setServers([server]);
  const records = await raceSignal(family === 4 ? resolver.resolve4(host, { ttl: true }) : resolver.resolve6(host, { ttl: true }), signal);
  return records.map((record) => record.address);
}

async function systemAnswers(host, family, options, signal) {
  const lookup = options.systemLookup || ((name, settings) => dns.promises.lookup(name, settings));
  const answers = await raceSignal(Promise.resolve().then(() => lookup(host, { all: true, family })), signal);
  return Array.isArray(answers) ? answers.map((answer) => typeof answer === "string" ? answer : answer?.address).filter(Boolean) : [];
}

async function dohAnswers(url, pin, host, family, options, signal) {
  const endpoint = url instanceof URL ? url : new URL(String(url));
  const literal = endpoint.hostname.replace(/^\[|\]$/g, "");
  const rawPin = pin || (isIP(literal) ? literal : "");
  const totalMs = options.dohTimeoutMs || DIRECT_DOH_TIMEOUT_MS;
  const plainMs = rawPin ? Math.min(totalMs, 1200) : totalMs;
  const base = { upstreamHost: host, upstreamDoh: endpoint.href, upstreamDohIp: rawPin,
    ...(options.dohCa === undefined ? {} : { dohCa: options.dohCa }) };
  try {
    const answers = await lookupDoh(base, family, timeoutSignal(signal, plainMs));
    return answers.map((answer) => answer.address).filter(Boolean);
  } catch (error) {
    if (signal?.aborted || !rawPin || UNREACHABLE_CODES.has(error?.code)) throw error;
    // A stalled/reset plaintext DoH ClientHello is the same DPI symptom as the
    // WARP API; retry the same pinned resolver with compact fragmented TLS.
    const answers = await lookupDoh({ ...base, tlsFragmentMode: "both", tlsFragmentLen: [14, 24], tlsFragmentDelayMs: [1, 2],
      ecdhCurve: COMPACT_ECDH_CURVE, tcpBufferBytes: options.tcpBufferBytes || 64 * 1024 },
    family, timeoutSignal(signal, totalMs));
    return answers.map((answer) => answer.address).filter(Boolean);
  }
}

function resolveTask(task, url, pin, host, family, options, signal, add) {
  return dohAnswers(url, pin, host, family, options, signal)
    .then((addresses) => { for (const ip of addresses) add(ip, task); }, () => {});
}

async function waitCatalogWave(tasks, hasAnswers, signal) {
  let grace = null;
  const pending = tasks.map((task) => task.then(() => {
    if (!grace && hasAnswers()) grace = setTimeout(() => done(), 250);
  }));
  let finish;
  const done = () => finish?.();
  try {
    await Promise.race([
      Promise.all(pending),
      new Promise((resolve) => {
        finish = resolve;
        if (signal?.aborted) resolve();
        else signal?.addEventListener("abort", resolve, { once: true });
      })
    ]);
  } finally {
    if (grace) clearTimeout(grace);
    signal?.removeEventListener("abort", done);
  }
}

/**
 * Resolves api.cloudflareclient.com without trusting the local OS resolver.
 * Configured DNS/DoH wins, then built-in public DoH catalog resolvers, then
 * system DNS, and finally user-pinned Cloudflare pool candidates.
 */
export async function resolveWarpCandidates(options = {}) {
  const host = typeof options.host === "string" && options.host ? options.host : API_HOST;
  const families = familyList(options.family);
  const allow = options.allowHttpInTests === true;
  const signal = options.signal;
  const deadline = timeoutSignal(signal, options.timeoutMs || 9000);
  const buckets = { fixture: [], configuredDoh: [], configuredDns: [], catalog: [], system: [], pool: [] };
  const add = (bucket, ip, source, extra) => {
    if (!usableCandidate(ip, allow) || !families.includes(isIP(ip))) return;
    bucket.push({ ip, source, ...extra });
  };

  if (Array.isArray(options.candidates)) {
    for (const item of options.candidates.slice(0, 32)) {
      const ip = typeof item === "string" ? item : item?.ip;
      add(buckets.fixture, ip, "fixture", item?.pool ? { pool: true } : {});
    }
  }

  const configured = [];
  if (options.upstreamDoh) {
    for (const family of families) configured.push(dohAnswers(options.upstreamDoh, options.upstreamDohIp, host, family, options, deadline)
      .then((addresses) => { for (const ip of addresses) add(buckets.configuredDoh, ip, "configured-doh"); }, () => {}));
  }
  for (const server of (Array.isArray(options.upstreamDns) ? options.upstreamDns.slice(0, 8) : [])) {
    for (const family of families) configured.push(customAnswers(server, host, family, deadline)
      .then((addresses) => { for (const ip of addresses) add(buckets.configuredDns, ip, "configured-dns"); }, () => {}));
  }
  await Promise.all(configured);
  const resolved = () => buckets.fixture.length || buckets.configuredDoh.length || buckets.configuredDns.length;

  if (!resolved() && options.catalogDoh !== false) {
    deadline.throwIfAborted();
    // Query IPv4-pinned resolvers first (including AAAA when auto) so broken
    // IPv6 host routing never stalls Wave 1; fall back to IPv6 pins only after.
    const pinFamilies = families.includes(4) && families.includes(6) ? [4, 6] : families;
    const tasks = [];
    for (const pinFamily of pinFamilies) {
      for (const [provider, , url, pins] of CATALOG) {
        if (!url) continue;
        const pin = String(pins || "").split(/\s+/).find((value) => isIP(value) === pinFamily);
        if (!pin) continue;
        const source = `doh:${provider.toLowerCase().replace(/\s+/g, "-")}`;
        for (const queryFamily of families) {
          tasks.push(() => resolveTask(source, url, pin, host, queryFamily, options, deadline, (ip, src) => add(buckets.catalog, ip, src)));
        }
      }
    }
    for (let index = 0; index < tasks.length; index += 4) {
      await waitCatalogWave(tasks.slice(index, index + 4).map((run) => run()), () => buckets.catalog.length > 0, deadline);
      if (deadline.aborted || buckets.catalog.length) break;
    }
  }

  if (!resolved() && !buckets.catalog.length) {
    try {
      for (const family of families) {
        for (const ip of await systemAnswers(host, family, options, deadline)) add(buckets.system, ip, "system-dns");
      }
    } catch { /* System DNS is only the lowest-priority fallback. */ }
  }

  for (const ip of (Array.isArray(options.upstreamIps) ? options.upstreamIps.slice(0, 32) : [])) add(buckets.pool, ip, "pool", { pool: true });
  if (options.upstreamIp) add(buckets.pool, options.upstreamIp, "pool", { pool: true });

  // Configured answers beat catalog answers, which beat the OS resolver; within
  // each source IPv4 and IPv6 alternate so a dead IPv6 route cannot starve v4.
  const limit = options.maxCandidates || DIRECT_MAX_CANDIDATES;
  const nonPool = [];
  const pool = [];
  const seen = new Set();
  for (const bucket of [buckets.fixture, buckets.configuredDoh, buckets.configuredDns, buckets.catalog, buckets.system]) {
    for (const item of familyInterleave(bucket)) {
      if (seen.has(item.ip)) continue;
      seen.add(item.ip);
      nonPool.push(item);
    }
  }
  for (const item of familyInterleave(buckets.pool)) {
    if (seen.has(item.ip)) continue;
    seen.add(item.ip);
    pool.push(item);
  }
  return [...nonPool.slice(0, limit), ...pool.slice(0, limit)];
}

function directStrategies(options) {
  const configured = typeof options.tlsFragmentMode === "string" ? options.tlsFragmentMode : "off";
  const configuredAntiDpi = { tlsFragmentMode: configured, tlsFragmentLen: options.tlsFragmentLen || [4, 12],
    tlsFragmentDelayMs: options.tlsFragmentDelayMs || [2, 8] };
  const strategies = [
    { label: `configured:${configured}`,
      timeoutMs: configured === "both" ? Math.max(options.probeTimeoutMs || 0, 3500) : (options.probeTimeoutMs || 2000),
      antiDpi: configuredAntiDpi },
    { label: "tls-record", timeoutMs: 2500,
      antiDpi: { tlsFragmentMode: "tls-record", tlsFragmentLen: [8, 16], tlsFragmentDelayMs: [2, 8] } },
    { label: "tcp-sni", timeoutMs: 3000, ecdhCurve: COMPACT_ECDH_CURVE,
      antiDpi: { tlsFragmentMode: "tcp", tlsFragmentLen: [16, 32], tlsFragmentDelayMs: [1, 3] } },
    { label: "both-compact", timeoutMs: 3500, ecdhCurve: COMPACT_ECDH_CURVE,
      antiDpi: { tlsFragmentMode: "both", tlsFragmentLen: [14, 24], tlsFragmentDelayMs: [1, 2] } },
    { label: "both-wide", timeoutMs: 4000,
      antiDpi: { tlsFragmentMode: "both", tlsFragmentLen: [32, 64], tlsFragmentDelayMs: [1, 2] } }
  ];
  return strategies.filter((item, index) => index === 0 ||
    item.antiDpi.tlsFragmentMode !== configuredAntiDpi.tlsFragmentMode ||
    JSON.stringify(item.antiDpi.tlsFragmentLen) !== JSON.stringify(configuredAntiDpi.tlsFragmentLen) ||
    JSON.stringify(item.antiDpi.tlsFragmentDelayMs) !== JSON.stringify(configuredAntiDpi.tlsFragmentDelayMs));
}

function connectTcp(host, port, family, signal) {
  return new Promise((resolve, reject) => {
    const raw = tcpConnect({ host, port, ...(family ? { family } : {}) });
    const finish = (error) => {
      raw.off("connect", ready).off("error", failed).off("close", closed);
      signal.removeEventListener("abort", aborted);
      if (error) {
        raw.destroy();
        reject(error);
      } else resolve(raw);
    };
    const ready = () => finish();
    const failed = (error) => finish(error);
    const closed = () => finish(Object.assign(new Error("socket closed"), { code: "ERR_TG_SOCKET_CLOSED" }));
    const aborted = () => finish(signal.reason);
    raw.once("connect", ready).once("error", failed).once("close", closed);
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) aborted();
  });
}

function tlsProbe(raw, host, options, signal, ecdhCurve) {
  return new Promise((resolve, reject) => {
    const secure = tls.connect({
      socket: raw,
      ...(isIP(host) ? {} : { servername: host }),
      rejectUnauthorized: true,
      ...(ecdhCurve ? { ecdhCurve } : {}),
      ...(options.testCa === undefined ? {} : { ca: options.testCa }),
      ALPNProtocols: ["http/1.1"],
      minVersion: "TLSv1.2"
    });
    const finish = (error) => {
      secure.off("secureConnect", ready).off("error", failed).off("close", closed);
      signal?.removeEventListener("abort", aborted);
      if (error) {
        secure.destroy();
        reject(error);
      } else resolve(secure);
    };
    const ready = () => finish();
    const failed = (error) => finish(error);
    const closed = () => finish(Object.assign(new Error("tls closed"), { code: "ERR_TG_SOCKET_CLOSED" }));
    const aborted = () => finish(signal.reason || new Error("tls aborted"));
    secure.once("secureConnect", ready).once("error", failed).once("close", closed);
    signal?.addEventListener("abort", aborted, { once: true });
    if (signal?.aborted) aborted();
  });
}

function validateEndpoint(secure, host, signal) {
  return new Promise((resolve) => {
    let settled = false;
    let request = null;
    const probeAgent = new https.Agent({ keepAlive: false, maxSockets: 1 });
    probeAgent.createConnection = () => secure;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", aborted);
      secure.off("error", fail).off("close", fail);
      if (!value) request?.destroy();
      resolve(value);
    };
    const fail = () => finish(false);
    const aborted = () => finish(false);
    signal?.addEventListener("abort", aborted, { once: true });
    secure.once("error", fail).once("close", fail);
    request = https.request({ method: "HEAD", path: "/", host, servername: host, agent: probeAgent,
      headers: { Host: host, "User-Agent": "WARP for Android", Connection: "close" } }, (response) => {
      const code = response.statusCode || 0;
      const accepted = code !== 403 && !(code >= 300 && code < 400);
      if (!accepted) {
        response.resume();
        return finish(false);
      }
      response.on("data", () => {});
      response.once("end", () => finish(accepted));
      response.once("aborted", fail);
      response.once("error", fail);
    });
    request.once("error", fail);
    request.end();
    if (signal?.aborted) aborted();
  });
}

async function dialDirect(candidate, strategy, options, signal) {
  const host = options.host || API_HOST;
  const port = options.port || 443;
  const family = isIP(candidate.ip);
  const raw = await connectTcp(candidate.ip, port, family, signal);
  raw.setNoDelay(true).setKeepAlive(true, 15000);
  const antiDpi = strategy.antiDpi.tlsFragmentMode === "off" ? null : createAntiDpiSocket(raw, {
    ...strategy.antiDpi, tcpBufferBytes: options.tcpBufferBytes || 64 * 1024, upstreamHost: host
  });
  const wire = antiDpi || raw;
  if (signal.aborted) {
    raw.destroy();
    throw signal.reason;
  }
  const secure = await tlsProbe(wire, host, options, signal, strategy.ecdhCurve);
  if (!candidate.pool) return { socket: secure, validated: false };
  const verified = await validateEndpoint(secure, host, signal);
  if (!verified) {
    secure.destroy();
    throw Object.assign(new Error("Cloudflare endpoint validation failed"), { code: "ERR_TG_WARP_POOL_REJECTED" });
  }
  // A validated fallback edge is pinned but not retained: it answered a HEAD
  // probe, so re-dial it cleanly for the first mutating enrollment request.
  secure.destroy();
  return { socket: null, validated: true };
}

async function raceCandidates(batch, strategy, options, signal) {
  const controller = new AbortController();
  const combined = AbortSignal.any([signal, controller.signal]);
  return new Promise((resolve) => {
    let pending = batch.length;
    let settled = false;
    for (const candidate of batch) {
      const attempt = timeoutSignal(combined, strategy.timeoutMs);
      dialDirect(candidate, strategy, options, attempt).then((result) => {
        if (settled) {
          result.socket?.destroy();
          return;
        }
        settled = true;
        controller.abort();
        resolve({ ...result, candidate });
      }, () => {
        if (settled) return;
        pending--;
        if (!pending) {
          settled = true;
          resolve(null);
        }
      });
    }
  });
}

/**
 * Builds a verified, pinned HTTPS agent for the WARP API. The non-mutating
 * probe ladder runs first; every subsequent mutating request reuses the same
 * winning route and the same keep-alive socket when the server allows it.
 */
export function createWarpDirectTransport(options = {}) {
  const settings = { ...options, host: options.host || API_HOST, port: options.port || 443 };
  const strategies = directStrategies(settings);
  let candidateList = [];
  let pinned = null;
  let ready = null;
  let prepared = null;
  let closed = false;
  const agent = new https.Agent({ keepAlive: true, keepAliveMsecs: 15000, maxSockets: 1, maxFreeSockets: 1 });

  async function prepare(signal) {
    if (prepared) return prepared;
    prepared = (async () => {
      let candidates;
      try {
        candidates = await resolveWarpCandidates({ ...settings, signal });
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        throw Object.assign(new WarpError("NETWORK"), { detail: "dns" });
      }
      if (!candidates.length) throw Object.assign(new WarpError("NETWORK"), { detail: "dns" });
      candidateList = candidates;
      const nonPool = candidates.filter((candidate) => !candidate.pool);
      const pool = candidates.filter((candidate) => candidate.pool);
      let lastStrategy = strategies[0];
      for (const strategy of strategies) {
        if (!nonPool.length) break;
        lastStrategy = strategy;
        signal?.throwIfAborted();
        for (let index = 0; index < nonPool.length; index += 2) {
          signal?.throwIfAborted();
          const winner = await raceCandidates(nonPool.slice(index, index + 2), strategy, settings, signal);
          if (!winner) continue;
          pinned = { ip: winner.candidate.ip, pool: false, strategy };
          if (winner.socket) ready = winner.socket;
          return pinned;
        }
      }
      if (pool.length) {
        // User-pinned Anycast/pool edges run last, validated cleanly with HEAD /
        // before dispatching any mutating registration payload.
        const poolStrategy = strategies.find((item) => item.label === "both-compact") || strategies[strategies.length - 1];
        lastStrategy = poolStrategy;
        for (let index = 0; index < pool.length; index += 2) {
          signal?.throwIfAborted();
          const winner = await raceCandidates(pool.slice(index, index + 2), poolStrategy, settings, signal);
          if (!winner) continue;
          pinned = { ip: winner.candidate.ip, pool: true, strategy: poolStrategy };
          return pinned;
        }
      }
      throw Object.assign(new WarpError("NETWORK"), { detail: "tls", strategy: lastStrategy.label });
    })();
    return prepared;
  }

  async function dialSessionSocket(candidate, strategy, signal) {
    const budget = Math.max(strategy.timeoutMs, 5000);
    const result = await dialDirect(candidate, strategy, settings, timeoutSignal(signal, budget));
    if (result.socket) return result.socket;
    const fresh = await dialDirect({ ip: candidate.ip, pool: false }, strategy, settings, timeoutSignal(signal, budget));
    if (!fresh.socket) throw new WarpError("NETWORK");
    return fresh.socket;
  }

  async function connectPinned(signal) {
    if (closed) throw new WarpError("NETWORK");
    if (!pinned) await prepare(signal);
    if (ready && !ready.destroyed) {
      const socket = ready;
      ready = null;
      return socket;
    }
    if (signal?.aborted) throw signal.reason;
    try {
      return await dialSessionSocket({ ip: pinned.ip, pool: false }, pinned.strategy, signal);
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      for (const alternate of candidateList) {
        if (alternate.ip === pinned.ip) continue;
        signal?.throwIfAborted();
        try {
          const socket = await dialSessionSocket(alternate, pinned.strategy, signal);
          pinned = { ip: alternate.ip, pool: !!alternate.pool, strategy: pinned.strategy };
          return socket;
        } catch {
          if (signal?.aborted) throw signal.reason;
        }
      }
      throw Object.assign(new WarpError("NETWORK"), { detail: "tls", strategy: pinned.strategy.label });
    }
  }

  agent.createConnection = (agentOptions, callback) => {
    connectPinned(agentOptions.tgSignal).then((socket) => callback(null, socket), callback);
  };

  return {
    agent,
    prepare,
    close() {
      closed = true;
      ready?.destroy();
      ready = null;
      agent.destroy();
    },
    get route() {
      return pinned ? { pool: pinned.pool, strategy: pinned.strategy.label } : null;
    }
  };
}

function accessToken(team, teamToken) {
  try {
    requireWarp(teamToken.length <= 8192 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(teamToken), "TEAM_TOKEN");
    const [header, payload] = teamToken.split(".");
    const { alg } = JSON.parse(Buffer.from(header, "base64url"));
    const { iss, exp } = JSON.parse(Buffer.from(payload, "base64url"));
    // This is input validation, not authentication. Cloudflare verifies the signature and enrollment policy.
    requireWarp(alg === "RS256" && iss === `https://${team}.cloudflareaccess.com` &&
      Number.isSafeInteger(exp) && exp > unixNow(), "TEAM_TOKEN");
    return teamToken;
  } catch { throw new WarpError("TEAM_TOKEN"); }
}

function requestApi({ origin, connect, testCa, signal, agent, antiDpi }, step, method, path, payload, headers = {}) {
  return new Promise((resolve, reject) => {
    let request, raw, done = false;
    function finish(error, data) {
      if (done) return;
      done = true;
      signal.removeEventListener("abort", abort);
      if (error) {
        request?.destroy();
        raw?.destroy();
        reject(error);
      } else resolve(data);
    }
    const networkError = () => finish(new WarpError("NETWORK"));
    const abort = () => finish(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) return abort();
    const dial = connect ? Promise.resolve().then(() => signal.aborted ? null : connect(new URL(origin), { signal })) : Promise.resolve();
    dial.then((socket) => {
      if (socket instanceof Socket) raw = socket;
      if (signal.aborted) return raw?.destroy();
      if (connect && (!raw || raw.destroyed || raw.connecting || raw.encrypted)) return networkError();
      const secure = origin.protocol === "https:";
      const host = origin.hostname.replace(/^\[|\]$/g, "");
      const tlsOptions = { host, ...(isIP(host) ? {} : { servername: host }), rejectUnauthorized: true,
        ...(testCa === undefined ? {} : { ca: testCa }), ALPNProtocols: ["http/1.1"], minVersion: "TLSv1.2" };
      let connection;
      if (agent) connection = { agent, tgSignal: signal };
      else if (raw) {
        const wire = antiDpi && antiDpi.tlsFragmentMode !== "off"
          ? createAntiDpiSocket(raw, { ...antiDpi, upstreamHost: host }) : raw;
        connection = { createConnection: () => tls.connect({ ...tlsOptions, socket: wire }) };
      } else connection = { agent: false };
      const body = payload === undefined ? undefined : JSON.stringify(payload);
      request = (secure ? https : http).request(new URL(path, origin), {
        method, maxHeaderSize: 16 * 1024, ...tlsOptions, ...connection,
        headers: { "User-Agent": "WARP for Android", "CF-Client-Version": "a-6.35-4471", Accept: "application/json",
          "Accept-Encoding": "identity", Connection: agent ? "keep-alive" : "close", ...headers,
          ...(body === undefined ? {} : { "Content-Type": "application/json; charset=UTF-8", "Content-Length": Buffer.byteLength(body) }) }
      }, (response) => {
        response.once("error", networkError).once("aborted", networkError);
        response.once("close", () => { if (!response.complete) networkError(); });
        const status = response.statusCode;
        if (status >= 300 && status < 400) return finish(new WarpError("REDIRECT"));
        if (status < 200 || status >= 300) return finish(Object.assign(new WarpError("HTTP", `WARP API refused ${step} (HTTP ${status}).`), { status }));
        if (Number(response.headers["content-length"]) > MAX_BODY) return finish(new WarpError("SIZE"));
        const encoding = response.headers["content-encoding"];
        if (encoding && encoding !== "identity") return finish(new WarpError("RESPONSE"));
        const chunks = [];
        let size = 0;
        response.on("data", (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY) finish(new WarpError("SIZE"));
          else chunks.push(chunk);
        });
        response.once("end", () => {
          try {
            const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
            requireWarp(object(data) && data.success !== false && !(Array.isArray(data.errors) && data.errors.length), "RESPONSE");
            finish(null, data);
          } catch { finish(new WarpError("RESPONSE")); }
        });
      });
      request.once("error", networkError).once("close", networkError).once("upgrade", (_response, socket) => {
        socket.destroy();
        finish(new WarpError("RESPONSE"));
      });
      request.end(body);
    }).catch(networkError);
  });
}

function der(tag, ...parts) {
  const value = Buffer.concat(parts);
  const n = value.length;
  const header = n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 0xff];
  return Buffer.concat([Buffer.from(header), value]);
}

function asnTime(seconds) {
  const iso = new Date(seconds * 1000).toISOString().slice(0, 19).replace(/[-T:]/g, "");
  const utc = Number(iso.slice(0, 4)) < 2050;
  return der(utc ? 0x17 : 0x18, Buffer.from(`${iso.slice(utc ? 2 : 0)}Z`, "ascii"));
}

function masqueKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spki = publicKey.export({ type: "spki", format: "der" });
  const now = unixNow();
  // Aether presents a self-signed P-256 client cert for the SPKI registered with Cloudflare, not a CA-issued cert.
  const algorithm = Buffer.from("300a06082a8648ce3d040302", "hex"); // ecdsa-with-SHA256
  const emptyName = der(0x30);
  const tbs = der(0x30, Buffer.from("a003020102020100", "hex"), algorithm, emptyName,
    der(0x30, asnTime(now), asnTime(now + CERT_LIFETIME)), emptyName, spki);
  const signature = sign("sha256", tbs, privateKey);
  const cert = new X509Certificate(der(0x30, tbs, algorithm, der(0x03, Buffer.from([0]), signature)));
  return { publicKey: spki.toString("base64"), cert_pem: cert.toString(),
    key_pem: privateKey.export({ type: "pkcs8", format: "pem" }), cert_issued_at: now };
}

function normalizeAddress(value, version) {
  if (typeof value !== "string") return null;
  const [ip, prefix, ...rest] = value.trim().split("/");
  return !rest.length && plainIp(ip, version) && (prefix === undefined ||
    (/^\d{1,3}$/.test(prefix) && Number(prefix) <= (version === 4 ? 32 : 128))) ? ip : null;
}

function mergeProfile(identity, response, wireguard) {
  requireWarp(response.id === identity.device_id, "RESPONSE");
  const { config, account, token } = response;
  if (token !== undefined && token !== "") {
    requireWarp(bearer(token), "RESPONSE");
    identity.access_token = token;
  }
  for (const [name, raw, version] of [["ipv4", config?.interface?.addresses?.v4, 4], ["ipv6", config?.interface?.addresses?.v6, 6]]) {
    if (raw !== undefined && raw !== "") {
      const ip = normalizeAddress(raw, version);
      requireWarp(ip && ip !== "0.0.0.0", "RESPONSE");
      identity[name] = ip;
    }
  }
  for (const [name, raw] of [["organization", account?.organization], ["gateway_proxy", config?.services?.http_proxy]]) {
    if (raw !== undefined && raw !== "") {
      requireWarp(configText(raw), "RESPONSE");
      identity[name] = raw.trim();
    }
  }
  const endpoint = config?.peers?.[0]?.endpoint?.v4;
  if (endpoint !== undefined && endpoint !== "") {
    requireWarp(typeof endpoint === "string", "RESPONSE");
    const ip = endpoint.trim().replace(/:\d{1,5}$/, "");
    requireWarp(plainIp(ip, 4), "RESPONSE");
    identity.assigned_endpoint = ip;
  }
  const peer = config?.peers?.[0]?.public_key;
  if (wireguard && peer !== undefined && peer !== "") {
    requireWarp(base64(peer, 32), "RESPONSE");
    identity.wg_peer_public_key = peer;
  }
  const clientId = config?.client_id;
  if (clientId !== undefined && clientId !== "") {
    requireWarp(base64(clientId, 3), "RESPONSE");
    identity.client_id = clientId;
  }
}

function randomAndroidId(length) {
  let text = "";
  while (text.length < length) text += randomBytes(length).toString("base64url").replace(/[-_]/g, "");
  return text.slice(0, length);
}

async function provision(api, { jwt, license, masque }) {
  let key, privateKey, pair, installId, fcmToken, serial;
  try {
    const wg = generateKeyPairSync("x25519");
    privateKey = Buffer.from(wg.privateKey.export({ format: "jwk" }).d, "base64url");
    privateKey[0] &= 248;
    privateKey[31] = (privateKey[31] & 127) | 64;
    key = Buffer.from(wg.publicKey.export({ format: "jwk" }).x, "base64url").toString("base64");
    if (masque) pair = masqueKeypair();
    installId = jwt ? randomAndroidId(22) : "";
    fcmToken = jwt ? `${installId}:APA91b${randomAndroidId(134)}` : "";
    serial = jwt ? installId : randomBytes(8).toString("hex");
  } catch { throw new WarpError("CRYPTO"); }
  const base = { key, tos: new Date().toISOString(), model: "PC", locale: "en_US", install_id: installId, fcm_token: fcmToken, serial_number: serial };
  const registration = jwt ? { ...base, name: installId } : { ...base, os_version: "", key_type: "curve25519", tunnel_type: "wireguard" };
  const response = await requestApi(api, "device registration", "POST", REG, registration,
    jwt ? { "CF-Access-Jwt-Assertion": jwt } : {});
  const config = response.config;
  const peerKey = config?.peers?.[0]?.public_key;
  requireWarp(deviceId(response.id) && bearer(response.token) && Array.isArray(config?.peers) && base64(peerKey, 32), "RESPONSE");
  const identity = { device_id: response.id, access_token: response.token, ipv4: "", ipv6: "", client_id: "AAAA",
    wg_private_key: privateKey.toString("base64"), wg_peer_public_key: peerKey, organization: "", gateway_proxy: "", assigned_endpoint: "" };
  mergeProfile(identity, response);
  requireWarp(validIdentity(identity, false), "RESPONSE");
  const path = `${REG}/${identity.device_id}`;
  const authenticated = () => ({ Authorization: `Bearer ${identity.access_token}` });
  if (license) {
    // ViRb3/wgcf: UpdateAccount uses PUT on the account, not registration or device PATCH.
    const account = await requestApi(api, "WARP+ license update", "PUT", `${path}/account`, { license }, authenticated());
    requireWarp(account.warp_plus === true, "LICENSE");
  }
  if (pair) {
    const { publicKey, ...credentials } = pair;
    const update = await requestApi(api, "MASQUE key enrollment", "PATCH", path,
      { key: publicKey, key_type: "secp256r1", tunnel_type: "masque" }, authenticated());
    mergeProfile(identity, update);
    Object.assign(identity, credentials);
  }
  const enabled = await requestApi(api, "WARP activation", "PATCH", path, { warp_enabled: true }, authenticated());
  requireWarp(enabled.warp_enabled !== false, "RESPONSE");
  mergeProfile(identity, enabled, !masque);
  if (jwt) {
    const profile = await requestApi(api, "Zero Trust profile verification", "GET", path, undefined, authenticated());
    identity.assigned_endpoint = ""; // The initial WireGuard registration is not a verified team endpoint hint.
    mergeProfile(identity, profile, !masque);
    requireWarp(configText(profile.account?.organization) && profile.account.organization.trim() !== "" && profile.warp_enabled !== false, "TEAM");
  }
  return identity;
}

export async function enrollWarpKeys(stateDir, { team = "", license = "", teamToken = "", connect, signal,
  endpoint, testCa, allowHttpInTests = false, timeoutMs = TIMEOUT_MS, direct, antiDpi } = {}) {
  requireWarp(typeof team === "string" && typeof license === "string" && typeof teamToken === "string" &&
    (connect === undefined || typeof connect === "function") && (signal === undefined || signal instanceof AbortSignal) &&
    (direct === undefined || object(direct)) && (antiDpi === undefined || object(antiDpi)) &&
    Number.isInteger(timeoutMs) && timeoutMs >= 1 && timeoutMs <= TIMEOUT_MS, "INPUT");
  team = team.trim().toLowerCase();
  license = license.trim();
  teamToken = teamToken.trim();
  requireWarp((!team || /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(team)) &&
    (!license || /^[A-Za-z0-9-]{1,128}$/.test(license)) && !(team && license) && (team || !teamToken), "INPUT");
  const jwt = team ? accessToken(team, teamToken) : "";
  const origin = apiTarget(endpoint, testCa, allowHttpInTests, connect);
  // A literal loopback fixture keeps the simple, explicitly trusted test
  // transport. The production API host gets the built-in multi-source router
  // unless the caller injected its own raw-socket connector.
  const builtinDirect = !connect && (direct !== undefined || (origin.protocol === "https:" && origin.hostname === API_HOST));
  const directory = localPath(stateDir);
  const key = activeKey(directory);
  requireWarp(!active.has(key), "BUSY");
  if (signal?.aborted) throw new WarpError("CANCELLED");
  try {
    requireWarp(checkDirectory(directory, true), "STATE");
    const existing = fs.lstatSync(join(directory, STATE_FILE), LSTAT);
    if (existing) checkStateFile(existing);
  } catch { throw new WarpError("STATE"); }

  const controller = new AbortController();
  active.set(key, controller);
  const abort = () => controller.abort(new WarpError("CANCELLED"));
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new WarpError("TIMEOUT")), timeoutMs);
  const transport = builtinDirect ? createWarpDirectTransport({
    ...direct,
    host: direct?.host || origin.hostname,
    port: direct?.port || Number(origin.port || 443),
    testCa: direct?.testCa ?? testCa,
    allowHttpInTests: direct?.allowHttpInTests ?? allowHttpInTests
  }) : null;
  try {
    const api = { origin, connect, testCa, signal: controller.signal, ...(transport ? { agent: transport.agent } : {}),
      ...(antiDpi === undefined ? {} : { antiDpi }) };
    await transport?.prepare(controller.signal);
    const wireguard = await provision(api, { jwt, license, masque: false });
    const masque = await provision(api, { jwt, license, masque: true });
    requireWarp(wireguard.device_id !== masque.device_id && validIdentity(masque, true), "RESPONSE");
    controller.signal.throwIfAborted();
    const state = { version: STATE_VERSION, generation: randomUUID(), account: team ? "team" : license ? "warp-plus" : "warp", wireguard, masque };
    try {
      requireWarp(checkDirectory(directory), "STATE");
      writePrivate(directory, STATE_FILE, `${JSON.stringify(state)}\n`);
    } catch { throw new WarpError("STATE"); }
    return statusOf(state);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    transport?.close();
    active.delete(key);
  }
}
