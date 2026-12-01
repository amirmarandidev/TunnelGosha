import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { once } from "node:events";
import { Duplex } from "node:stream";

export const REPO = "amirmarandidev/TunnelGosha";
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const ORIGINS = new Set(["https://api.github.com", "https://github.com", "https://objects.githubusercontent.com", "https://raw.githubusercontent.com"]);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const AUTHORITY = /^(?:https?:)?\/\/(\[[0-9a-f:.]+\]|[a-z\d.-]+)(?::\d+)?(?=[/?]|$)/i;
const VERSION_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([a-z\d-]+(?:\.[a-z\d-]+)*))?(?:\+([a-z\d-]+(?:\.[a-z\d-]+)*))?$/i;
const MESSAGES = {
  OPTIONS: "Invalid updater configuration.",
  VERSION: "The release or installed version is not valid semantic versioning.",
  STALE: "The selected release or installed version has changed. Check again before updating.",
  CURRENT: "The installed release is already current or newer. No update was applied.",
  CANCELLED: "The update operation was cancelled.",
  TIMEOUT: "The update operation timed out.",
  ORIGIN: "An update URL or redirect is outside the allowed GitHub origins.",
  REDIRECT: "The update server returned an invalid redirect chain.",
  REQUEST: "Could not connect to the verified update server.",
  HTTP: "The update server did not return the requested release data.",
  SIZE: "The update server response exceeded its size limit.",
  RELEASE: "The update server returned invalid release metadata.",
  TAG: "The update release could not be resolved to a verified commit identifier.",
  CHECKSUM: "The advertised release checksum could not be verified.",
  BUNDLE: "The release does not contain a valid, complete TunnelGosha file set.",
  SYNTAX: "A release file did not pass the Node or Bash syntax check.",
  LAYOUT: "Updates require an owner-controlled flat TunnelGosha installation, not a checkout.",
  CONFIG: "Existing local configuration could not be preserved safely.",
  LOCKED: "An update is already running, or an earlier transaction requires recovery.",
  EXCHANGE: "Atomic directory exchange is unavailable. The installed release was not replaced.",
  INSTALL: "The update could not be staged or installed safely.",
  ACTIVATION: "The update service lifecycle check failed.",
  ROLLED_BACK: "Update activation failed. The previous release was restored and verified.",
  ROLLBACK: "The previous release could not be fully restored and verified. Operator recovery is required."
};

class UpdateError extends Error {}

export function updateError(code) {
  return Object.assign(new UpdateError(MESSAGES[code]), { code: `ERR_TG_UPDATE_${code}` });
}

export function safeUpdateError(error, fallback) {
  return error instanceof UpdateError ? error : updateError(fallback);
}

export function parseUpdateVersion(value) {
  const match = typeof value === "string" && value.length <= 128 && VERSION_PATTERN.exec(value);
  const prerelease = match && (match[4]?.split(".") ?? []);
  if (!match || match[0] !== value || value.startsWith("V") || prerelease.some((part) => /^0\d+$/.test(part))) {
    throw updateError("VERSION");
  }
  return { text: value.replace(/^v/, ""), numbers: match.slice(1, 4), prerelease };
}

export function compareVersions(a, b) {
  const compare = (left, right) => left === right ? 0 : left < right ? -1 : 1;
  const numeric = (left, right) => compare(left.length, right.length) || compare(left, right);
  for (let i = 0; i < 3; i++) {
    const diff = numeric(a.numbers[i], b.numbers[i]);
    if (diff) return diff;
  }
  const left = a.prerelease;
  const right = b.prerelease;
  if (!left.length || !right.length) return compare(!left.length, !right.length);
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const ln = /^\d+$/.test(left[i]);
    const rn = /^\d+$/.test(right[i]);
    const diff = ln && rn ? numeric(left[i], right[i]) : ln !== rn ? compare(rn, ln) : compare(left[i], right[i]);
    if (diff) return diff;
  }
  return compare(left.length, right.length);
}

export async function withUpdateDeadline(ms, work, external) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(updateError("TIMEOUT")), ms);
  const cancel = () => controller.abort(updateError("CANCELLED"));
  external?.addEventListener("abort", cancel, { once: true });
  if (external?.aborted) cancel();
  try {
    controller.signal.throwIfAborted();
    return await work(controller.signal);
  } finally {
    clearTimeout(timer);
    external?.removeEventListener("abort", cancel);
  }
}

export function waitForUpdate(value, signal, discard) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(value).then((result) => {
      signal.removeEventListener("abort", abort);
      if (!signal.aborted) resolve(result);
      else if (discard) discard(result);
    }, (error) => {
      signal.removeEventListener("abort", abort);
      reject(error);
    });
    if (signal.aborted) abort();
  });
}

export function readUpdateJson(body, code) {
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw updateError(code);
  }
}

function parseUrl(value, base) {
  if (typeof value !== "string" || !value.length || value.length > 4096 || /[^\x21-\x7e]|[\\#]/.test(value) ||
      ((!base || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value)) && !AUTHORITY.test(value))) {
    throw updateError("ORIGIN");
  }
  try {
    const url = new URL(value, base);
    const authority = AUTHORITY.exec(value)?.[1]?.replace(/^\[|\]$/g, "");
    if (url.username || url.password || url.hash || (authority && net.isIP(hostname(url)) && !net.isIP(authority))) throw new Error();
    return url;
  } catch {
    throw updateError("ORIGIN");
  }
}

function hostname(url) {
  return url.hostname.replace(/^\[|\]$/g, "");
}

function destroySocket(socket) {
  if (socket instanceof Duplex) socket.destroy();
}

async function request(url, { limit, accept, signal, rejectJson }, connect, ca) {
  let wire;
  let encrypted;
  try {
    signal.throwIfAborted();
    const secure = url.protocol === "https:";
    const host = hostname(url);
    const identity = {
      rejectUnauthorized: true, minVersion: "TLSv1.2", ca,
      servername: net.isIP(host) ? "" : host,
      checkServerIdentity: (_name, cert) => tls.checkServerIdentity(host, cert),
      ALPNProtocols: ["http/1.1"]
    };
    if (connect) {
      // The hook only chooses a route. It does not control HTTP, SNI or certificate verification.
      wire = await waitForUpdate(connect(new URL(url), { signal }), signal, destroySocket);
      if (!(wire instanceof Duplex) || wire.destroyed || wire.encrypted) throw updateError("REQUEST");
      signal.throwIfAborted();
      if (secure) {
        encrypted = tls.connect({ ...identity, host, socket: wire });
        await once(encrypted, "secureConnect", { signal });
      }
    }
    return await new Promise((resolve, reject) => {
      const req = (secure ? https : http).request(url, {
        signal, maxHeaderSize: 16 * 1024,
        ...(secure ? identity : {}),
        ...(wire ? { createConnection: () => encrypted ?? wire } : { agent: false }),
        headers: { Accept: accept, "Accept-Encoding": "identity", "User-Agent": "TunnelGosha-Updater", Connection: "close" }
      }, (res) => {
        res.on("error", reject);
        if (REDIRECTS.has(res.statusCode)) {
          resolve({ location: res.headers.location, redirect: true });
          res.destroy();
          return;
        }
        const fail = (code) => { reject(updateError(code)); res.destroy(); };
        if (res.statusCode !== 200) return fail("HTTP");
        if (res.headers["content-encoding"] && res.headers["content-encoding"].toLowerCase() !== "identity") return fail("HTTP");
        if (rejectJson && /^application\/(?:[^;]+\+)?json\b/i.test(res.headers["content-type"] ?? "")) return fail("HTTP");
        const length = res.headers["content-length"];
        if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > limit)) return fail("SIZE");
        let size = 0;
        const chunks = [];
        res.on("data", (chunk) => {
          if (chunk.length > limit - size) return fail("SIZE");
          size += chunk.length;
          chunks.push(chunk);
        });
        res.on("end", () => resolve({ body: Buffer.concat(chunks, size) }));
      });
      req.once("error", reject);
      // CONNECT/SOCKS may leave the raw socket paused. TLS takes over the HTTPS socket directly.
      if (wire && !secure) req.once("socket", () => wire.resume());
      req.end();
    });
  } catch (error) {
    signal.throwIfAborted();
    throw safeUpdateError(error, "REQUEST");
  } finally {
    destroySocket(encrypted);
    destroySocket(wire);
  }
}

export function createUpdateNetwork({ latestUrl, allowHttpInTests, testCa, connect }) {
  const latest = parseUrl(latestUrl ?? LATEST_RELEASE_URL);
  let fixture = false;
  if (latestUrl !== undefined) {
    const literal = AUTHORITY.exec(latestUrl)?.[1]?.replace(/^\[|\]$/g, "") ?? "";
    fixture = allowHttpInTests === true && ((net.isIPv4(literal) && literal.startsWith("127.")) ||
      (net.isIPv6(literal) && latest.hostname === "[::1]")) && ["http:", "https:"].includes(latest.protocol);
    if (!fixture) throw updateError("ORIGIN");
  }
  if ((connect !== undefined && typeof connect !== "function") ||
      (testCa !== undefined && !(fixture && latest.protocol === "https:"))) throw updateError("OPTIONS");

  async function get(endpoint, { signal, limit, accept = "application/octet-stream", sameResource = false, rejectJson = false }) {
    let url = parseUrl(endpoint);
    const resource = url.origin + url.pathname;
    for (let hops = 0; ; hops++) {
      if (fixture ? url.origin !== latest.origin : !ORIGINS.has(url.origin)) throw updateError("ORIGIN");
      const result = await request(url, { limit, accept, signal, rejectJson }, connect, testCa);
      if (!result.redirect) return result.body;
      if (hops === 4 || !result.location) throw updateError("REDIRECT");
      url = parseUrl(result.location, url);
      if (sameResource && url.origin + url.pathname !== resource) throw updateError("ORIGIN");
    }
  }

  return {
    get, fixture, latest: latest.href,
    endpoint(origin, pathname) { return (fixture ? latest.origin : origin) + pathname; }
  };
}
