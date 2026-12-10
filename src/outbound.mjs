import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { randomInt } from "node:crypto";
import { Duplex } from "node:stream";
import { acquireAetherProxy } from "./aether-runtime.mjs";
import { loadAetherConfig } from "./outbound-aether.mjs";
import { parseRealityUrl } from "./outbound-reality.mjs";
import { managedRealityProxy, startXray, validXrayBin } from "./reality-runtime.mjs";

export { launchAether } from "./aether-runtime.mjs";

const DNS_CACHE_MS = 60000;
const DNS_TIMEOUT_MS = 4000;
const DOH_JSON = "application/dns-json";
const DOH_WIRE = "application/dns-message";
const DNS_HEADER_BYTES = 12;
const POOL_COOLDOWN_MS = 30000;
const MAX_PROXY_HEADER_BYTES = 16384;

export const DNS_MODES = ["system", "custom", "doh", "pool"];
export const TLS_FRAGMENT_MODES = ["off", "tcp", "tls-record", "both"];
export const OUTBOUND_MODES = ["auto", "direct", "proxy", "reality", "aether"];
const realityRunners = new WeakMap();

export function ipLiteral(value) {
  const ip = value.replace(/^\[([^\]]+)\]$/, "$1");
  if (net.isIPv4(ip)) return ip;
  if (!net.isIPv6(ip) || ip.includes("%")) return "";
  return new URL(`http://[${ip}]/`).hostname.slice(1, -1);
}

function option(env, key, fallback = "") {
  const value = String(env[key] ?? "");
  if (/[^\x20-\x7e]/.test(value)) throw new Error(`${key} must contain printable ASCII only.`);
  return value.trim() || fallback;
}

function readRange(env, key, fallback, min, max) {
  const match = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(option(env, key, fallback));
  const a = Number(match?.[1]);
  const b = Number(match?.[2] ?? match?.[1]);
  if (!match || a < min || b > max || b < a) {
    throw new Error(`${key} must be a number or min-max range between ${min} and ${max}.`);
  }
  return [a, b];
}

function readList(env, key, max, parse) {
  const value = option(env, key);
  if (!value) return [];
  const entries = value.split(",").map((entry) => parse(entry.trim()));
  if (entries.length > max || entries.some((entry) => !entry)) {
    throw new Error(`${key} must be a comma-separated list of up to ${max} valid addresses.`);
  }
  return [...new Set(entries)];
}

export function dnsServer(value) {
  const ip = ipLiteral(value);
  if (ip) return ip;
  const match = /^(\[[^\[\]]+\]|[^:]+):(\d{1,5})$/.exec(value);
  const address = match && ipLiteral(match[1]);
  const port = Number(match?.[2]);
  if (!address || port < 1 || port > 65535) return "";
  return net.isIPv6(address) ? `[${address}]:${port}` : `${address}:${port}`;
}

const PROXY_SCHEMES = ["socks5h", "socks5", "http"];
export { PROXY_SCHEMES };

function validProxyHost(host) {
  return !!host && (net.isIP(host) || (host.length <= 253 &&
    host.replace(/\.$/, "").split(".").every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))));
}

export function readProxy(value) {
  if (!value) return null;
  try {
    if (value.length > 2048 || !/^(?:socks5h?|http):\/\/[^\s\\]+$/i.test(value)) throw new Error();
    const url = new URL(value);
    const scheme = url.protocol.slice(0, -1);
    const port = Number(url.port || (scheme === "http" ? 80 : 0));
    const host = ipLiteral(url.hostname) || url.hostname;
    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    const auth = user || password ? Buffer.from(`${user}:${password}`) : null;
    if (!validProxyHost(host) || !port || (url.pathname && url.pathname !== "/") || /[?#]/.test(value) ||
        /[\x00-\x1f\x7f]/.test(user + password) || (auth && (!user ||
          (scheme === "http" ? user.includes(":") || auth.length > 1024 :
            !password || Buffer.byteLength(user) > 255 || Buffer.byteLength(password) > 255)))) {
      throw new Error();
    }
    return { value, scheme, host, port, user, password, auth };
  } catch (_) {
    throw new Error("UPSTREAM_PROXY must be a valid socks5://, socks5h://, or http:// proxy URL with a valid port and optional credentials.");
  }
}

export function buildProxyUrl({ scheme, host, port, user = "", password = "" }) {
  const ip = ipLiteral(host);
  if (!PROXY_SCHEMES.includes(scheme) || (!ip && !validProxyHost(host)) || !/^[1-9][0-9]{0,4}$/.test(String(port)) || Number(port) > 65535) {
    throw new Error("Invalid proxy scheme, host, or port.");
  }
  const authority = net.isIPv6(ip) ? `[${ip}]` : (ip || host).toLowerCase();
  const credentials = user || password ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}@` : "";
  return readProxy(`${scheme}://${credentials}${authority}:${port}`).value;
}

export function loadOutboundConfig(env, { upstreamIp, upstreamFamily }) {
  const upstreamDnsMode = option(env, "UPSTREAM_DNS_MODE", "system").toLowerCase();
  const tlsFragmentMode = option(env, "TLS_FRAGMENT_MODE", "off").toLowerCase();
  if (!DNS_MODES.includes(upstreamDnsMode)) throw new Error("UPSTREAM_DNS_MODE must be system, custom, doh, or pool.");
  if (!TLS_FRAGMENT_MODES.includes(tlsFragmentMode)) throw new Error("TLS_FRAGMENT_MODE must be off, tcp, tls-record, or both.");
  const outboundMode = option(env, "OUTBOUND_MODE", "auto").toLowerCase();
  if (!OUTBOUND_MODES.includes(outboundMode)) throw new Error("OUTBOUND_MODE must be auto, direct, proxy, reality, or aether.");
  const upstreamProxy = readProxy(option(env, "UPSTREAM_PROXY"));
  const upstreamRealityUrl = option(env, "UPSTREAM_REALITY_URL");
  const upstreamReality = upstreamRealityUrl ? parseRealityUrl(upstreamRealityUrl) : null;
  const rawRealityPin = option(env, "UPSTREAM_REALITY_CLEAN_IP");
  const realityCleanIp = ipLiteral(rawRealityPin);
  if (rawRealityPin && !realityCleanIp) throw new Error("UPSTREAM_REALITY_CLEAN_IP must be a valid IP address.");
  const xrayBin = option(env, "XRAY_BIN");
  if (xrayBin && !validXrayBin(xrayBin)) throw new Error("XRAY_BIN must be an absolute path to a verified local executable.");
  const rawXrayPort = option(env, "XRAY_SOCKS_PORT");
  const xraySocksPort = rawXrayPort ? Number(rawXrayPort) : 0;
  if (rawXrayPort && (!/^\d{4,5}$/.test(rawXrayPort) || xraySocksPort < 1024 || xraySocksPort > 65535)) {
    throw new Error("XRAY_SOCKS_PORT must be a loopback port between 1024 and 65535.");
  }
  if ((outboundMode === "proxy" && !upstreamProxy) || (outboundMode === "reality" && !upstreamReality)) {
    throw new Error("The selected OUTBOUND_MODE requires its matching outbound URL.");
  }
  const aetherConfig = loadAetherConfig(env, upstreamFamily);
  if (outboundMode === "aether" && !aetherConfig.aether) throw new Error("OUTBOUND_MODE=aether requires AETHER_BIN or AETHER_SOCKS_PORT.");
  if (upstreamReality && xraySocksPort && xraySocksPort === aetherConfig.aetherSocksPort) {
    throw new Error("Reality and Aether must use distinct managed SOCKS ports.");
  }

  const upstreamDns = readList(env, "UPSTREAM_DNS", 8, dnsServer);
  const upstreamIps = readList(env, "UPSTREAM_IPS", 32, ipLiteral);
  const dohValue = option(env, "UPSTREAM_DOH");
  let upstreamDoh = null;
  if (dohValue) {
    try {
      if (!/^https:\/\/[^\s\\#]+$/i.test(dohValue) || dohValue.length > 2048) throw new Error();
      upstreamDoh = new URL(dohValue);
      if (upstreamDoh.username || upstreamDoh.password) throw new Error();
    } catch (_) {
      throw new Error("UPSTREAM_DOH must be an HTTPS URL without credentials or a fragment.");
    }
  }
  const dohIpValue = option(env, "UPSTREAM_DOH_IP");
  const upstreamDohIp = ipLiteral(dohIpValue);
  if (dohIpValue && (!upstreamDohIp || !upstreamDoh)) {
    throw new Error("UPSTREAM_DOH_IP requires a valid IP address and UPSTREAM_DOH.");
  }

  if (!upstreamIp) {
    if (upstreamDnsMode === "custom" && !upstreamDns.length) throw new Error("Custom DNS mode requires UPSTREAM_DNS.");
    if (upstreamDnsMode === "doh" && !upstreamDoh) throw new Error("DoH mode requires UPSTREAM_DOH.");
    if (upstreamDnsMode === "pool" && !upstreamIps.some((ip) => upstreamFamily === "auto" || net.isIP(ip) === Number(upstreamFamily))) {
      throw new Error("IP pool mode requires at least one UPSTREAM_IPS address matching UPSTREAM_FAMILY.");
    }
  }

  return {
    upstreamDnsMode, upstreamDns, upstreamDoh, upstreamDohIp, upstreamIps, tlsFragmentMode,
    tlsFragmentLen: readRange(env, "TLS_FRAGMENT_LEN", "4-12", 1, 256),
    tlsFragmentDelayMs: readRange(env, "TLS_FRAGMENT_DELAY_MS", "2-8", 0, 100),
    outboundMode, upstreamProxy, upstreamRealityUrl, upstreamReality, realityCleanIp, xrayBin, xraySocksPort, ...aetherConfig
  };
}

export function activeOutboundMode(cfg) {
  if (cfg.outboundMode && cfg.outboundMode !== "auto") return cfg.outboundMode;
  return cfg.upstreamReality ? "reality" : cfg.aether ? "aether" : cfg.upstreamProxy ? "proxy" : "direct";
}

function failure(code) {
  return Object.assign(new Error(code), { code });
}

function withAbort(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then((value) => {
      signal.removeEventListener("abort", abort);
      resolve(value);
    }, (err) => {
      signal.removeEventListener("abort", abort);
      reject(err);
    });
    if (signal.aborted) abort();
  });
}

function tlsIdentity(host) {
  return { host, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: true };
}

function requestDoh(url, pin, mediaType, signal, cfg = {}) {
  signal.throwIfAborted();
  const host = ipLiteral(url.hostname) || url.hostname;
  const isWire = mediaType === DOH_WIRE;
  const maxBytes = isWire ? 65535 : 32768;
  const antiDpi = cfg.tlsFragmentMode && cfg.tlsFragmentMode !== "off" ? {
    tlsFragmentMode: cfg.tlsFragmentMode,
    tlsFragmentLen: cfg.tlsFragmentLen || [4, 12],
    tlsFragmentDelayMs: cfg.tlsFragmentDelayMs || [2, 8],
    tcpBufferBytes: cfg.tcpBufferBytes || 64 * 1024,
    upstreamHost: host
  } : null;
  // Isolate each pinned DoH probe on a short-lived single-use agent so plain and
  // fragmented handshakes never share sockets inside Node's keep-alive globalAgent.
  const pinAgent = pin ? new https.Agent({ keepAlive: false, maxSockets: 1 }) : null;
  if (pinAgent) {
    pinAgent.createConnection = () => {
      const tlsOptions = {
        ...tlsIdentity(host), host: pin, port: Number(url.port || 443),
        checkServerIdentity: (_name, cert) => tls.checkServerIdentity(host, cert),
        minVersion: "TLSv1.2", ALPNProtocols: ["http/1.1"],
        ...(cfg.ecdhCurve === undefined ? {} : { ecdhCurve: cfg.ecdhCurve }),
        ...(cfg.dohCa === undefined ? {} : { ca: cfg.dohCa })
      };
      if (!antiDpi) return tls.connect(tlsOptions);
      const raw = net.connect({ host: pin, port: Number(url.port || 443), highWaterMark: antiDpi.tcpBufferBytes });
      return tls.connect({ ...tlsOptions, socket: createAntiDpiSocket(raw, antiDpi) });
    };
  }
  // An IP-literal URL does not invoke Node's lookup callback. Dial the pin in
  // createConnection instead, while verifying the original DoH URL identity.
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      ...tlsIdentity(host),
      signal,
      agent: pinAgent || false,
      headers: { Accept: mediaType, Connection: "close" }
    }, (res) => {
      res.on("error", reject);
      const status = res.statusCode;
      const contentType = res.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
      if (status !== 200 || (isWire ? contentType !== DOH_WIRE : contentType === DOH_WIRE)) {
        resolve({ status });
        res.destroy();
        return;
      }
      const tooLarge = () => {
        reject(failure("ERR_TG_DOH_SIZE"));
        res.destroy();
      };
      if (Number(res.headers["content-length"]) > maxBytes) return tooLarge();
      let size = 0;
      const chunks = [];
      res.on("data", (chunk) => {
        if (chunk.length > maxBytes - size) return tooLarge();
        size += chunk.length;
        chunks.push(chunk);
      });
      res.on("end", () => {
        const age = /^\d+$/.test(res.headers.age) ? Number(res.headers.age) : 0;
        resolve({ status, body: Buffer.concat(chunks, size), age });
      });
    });
    req.on("error", reject);
    req.end();
  }).catch((err) => {
    signal.throwIfAborted();
    // Node errors can include request or response details; expose only the code.
    throw failure(err.code || "ERR_TG_DOH_REQUEST");
  });
}

function dohName(value) {
  if (typeof value !== "string" || value.length > 254) return null;
  const name = value.replace(/\.$/, "");
  return value === "." || (name.length <= 253 && name.split(".").every((label) => /^[a-z0-9_-]{1,63}$/i.test(label)))
    ? name.toLowerCase() : null;
}

function dohQuery(name, type) {
  const header = Buffer.alloc(DNS_HEADER_BYTES);
  header.writeUInt16BE(0x0100, 2); // ID zero, recursion desired.
  header.writeUInt16BE(1, 4);
  const labels = name ? name.split(".").map((label) => Buffer.from(String.fromCharCode(label.length) + label, "ascii")) : [];
  return Buffer.concat([header, ...labels, Buffer.from([0, 0, type, 0, 1])]); // Root label, QTYPE, IN.
}

function readDohName(packet, offset, limit = packet.length) {
  const labels = [];
  let end;
  let expandedBytes = 1;
  let jumps = 0;
  while (offset < limit) {
    const start = offset;
    const size = packet[offset++];
    if (size === 0) return [labels.join("."), end ?? offset];
    if ((size & 0xc0) === 0xc0) {
      if (offset >= limit || ++jumps > 128) break;
      const target = ((size & 0x3f) << 8) | packet[offset++];
      if (target < DNS_HEADER_BYTES || target >= start) break;
      end ??= offset;
      // Only earlier bytes can contribute the suffix; the bound shrinks at each pointer.
      offset = target;
      limit = start;
    } else {
      expandedBytes += size + 1;
      if (size > 63 || expandedBytes > 255 || offset + size > limit) break;
      // Escape label separators so a literal dot cannot match a name with two labels.
      labels.push(packet.toString("latin1", offset, offset + size)
        .replace(/[.\\A-Z]/g, (char) => char === "." || char === "\\" ? "\\" + char : char.toLowerCase()));
      offset += size;
    }
  }
  throw failure("ERR_TG_DOH_RESPONSE");
}

function dohAddresses(name, records, age = 0) {
  const aliases = new Map();
  for (const { owner, target, ttl } of records) {
    if (target === undefined) continue;
    const previous = aliases.get(owner);
    aliases.set(owner, {
      target: previous && previous.target !== target ? null : target,
      ttl: Math.min(previous?.ttl ?? Infinity, Number.isFinite(ttl) ? ttl : Infinity)
    });
  }
  const seen = new Set();
  let aliasTtl = Infinity;
  while (aliases.has(name)) {
    const { target, ttl } = aliases.get(name);
    if (target === null || seen.has(name)) throw failure("ERR_TG_DOH_RESPONSE");
    seen.add(name);
    aliasTtl = Math.min(aliasTtl, ttl);
    name = target;
  }
  return records.filter((record) => record.owner === name && record.address).map(({ address, ttl }) => {
    const remaining = Math.min(aliasTtl, Number.isFinite(ttl) ? ttl : Infinity);
    return { address, ttl: Number.isFinite(remaining) ? Math.max(0, remaining - age) : ttl };
  });
}

function jsonDohAnswers(reply, name, type, family) {
  const question = reply.Question;
  if (reply.TC === true || (question !== undefined && (!Array.isArray(question) || question.length !== 1 ||
      dohName(question[0]?.name) !== name || question[0]?.type !== type))) throw failure("ERR_TG_DOH_RESPONSE");
  if (reply.Status !== 0 || !Array.isArray(reply.Answer)) return [];
  const records = [];
  for (const answer of reply.Answer) {
    if (typeof answer?.data !== "string") continue;
    // Older JSON endpoints may omit Question and answer names.
    const owner = question === undefined && answer.name === undefined ? name : dohName(answer.name);
    if (owner === null) continue;
    if (answer.type === 5) {
      const target = dohName(answer.data);
      if (target !== null) records.push({ owner, target, ttl: answer.TTL });
    } else if (answer.type === type && !answer.data.includes("%") && net.isIP(answer.data) === family) {
      records.push({ owner, address: answer.data, ttl: answer.TTL });
    }
  }
  return dohAddresses(name, records);
}

function wireDohAnswers(packet, name, type, age) {
  const invalid = () => failure("ERR_TG_DOH_RESPONSE");
  if (packet.length < DNS_HEADER_BYTES || packet.readUInt16BE(0) !== 0 || packet.readUInt16BE(4) !== 1) throw invalid();
  const flags = packet.readUInt16BE(2);
  // Require a complete standard response; AD and CD are allowed, reserved Z is not.
  if (!(flags & 0x8000) || (flags & 0x7a40)) throw invalid();
  const [question, end] = readDohName(packet, DNS_HEADER_BYTES);
  if (question !== name || end + 4 > packet.length || packet.readUInt16BE(end) !== type ||
      packet.readUInt16BE(end + 2) !== 1) throw invalid();

  const answers = packet.readUInt16BE(6);
  const authority = packet.readUInt16BE(8);
  const total = answers + authority + packet.readUInt16BE(10);
  let offset = end + 4;
  if (total * 11 > packet.length - offset) throw invalid();
  let rcode = flags & 0x0f;
  const records = [];
  for (let i = 0; i < total; i++) {
    const [owner, fields] = readDohName(packet, offset);
    if (fields + 10 > packet.length) throw invalid();
    const rrType = packet.readUInt16BE(fields);
    const rrClass = packet.readUInt16BE(fields + 2);
    const ttl = packet.readUInt32BE(fields + 4);
    const size = packet.readUInt16BE(fields + 8);
    const data = fields + 10;
    offset = data + size;
    if (offset > packet.length) throw invalid();

    if (rrType === 41 && i >= answers + authority) rcode |= (ttl >>> 24) << 4; // EDNS extended RCODE.
    if (rrClass !== 1) continue;
    if (rrType === 5) {
      const [target, targetEnd] = readDohName(packet, data, offset);
      if (targetEnd !== offset) throw invalid();
      if (i < answers) records.push({ owner, target, ttl });
    } else if (rrType === 1 || rrType === 28) {
      if (size !== (rrType === 1 ? 4 : 16)) throw invalid();
      if (i < answers && rrType === type) {
        const address = rrType === 1 ? packet.subarray(data, offset).join(".") :
          ipLiteral(Array.from({ length: 8 }, (_, j) => packet.readUInt16BE(data + j * 2).toString(16)).join(":"));
        records.push({ owner, address, ttl });
      }
    }
  }
  if (offset !== packet.length) throw invalid();
  return rcode ? [] : dohAddresses(name, records, age);
}

export async function lookupDoh(cfg, family, signal) {
  const timeout = AbortSignal.timeout(DNS_TIMEOUT_MS);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  deadline.throwIfAborted();
  let endpoint;
  try {
    endpoint = new URL(cfg.upstreamDoh);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.hash) throw new Error();
  } catch (_) {
    throw failure("ERR_TG_DOH_URL");
  }
  const rawPin = cfg.upstreamDohIp ?? "";
  const pin = typeof rawPin === "string" && ipLiteral(rawPin);
  if (rawPin !== "" && !pin) throw failure("ERR_TG_DOH_PIN");
  const name = dohName(cfg.upstreamHost);
  if (name === null || (family !== 4 && family !== 6)) throw failure("ERR_TG_DOH_QUESTION");
  const type = family === 4 ? 1 : 28;

  const jsonUrl = new URL(endpoint);
  jsonUrl.searchParams.set("name", cfg.upstreamHost);
  jsonUrl.searchParams.set("type", family === 4 ? "A" : "AAAA");
  const json = await requestDoh(jsonUrl, pin, DOH_JSON, deadline, cfg);
  if (json.body) {
    let reply;
    try { reply = JSON.parse(json.body.toString("utf8")); } catch (_) { /* Try the wire format instead. */ }
    if (Number.isInteger(reply?.Status)) return jsonDohAnswers(reply, name, type, family);
  }
  // Format or query-parameter rejection can indicate a wire-only endpoint. Never follow Location.
  if (json.status !== 200 && ![400, 404, 405, 406, 415, 422, 501].includes(json.status)) throw failure("ERR_TG_DOH_HTTP");
  endpoint.searchParams.set("dns", dohQuery(name, type).toString("base64url"));
  const wire = await requestDoh(endpoint, pin, DOH_WIRE, deadline, cfg);
  if (wire.status !== 200) throw failure("ERR_TG_DOH_HTTP");
  if (!wire.body) throw failure("ERR_TG_DOH_RESPONSE");
  return wireDohAnswers(wire.body, name, type, wire.age);
}

function createDnsLookup(cfg, family) {
  const resolvers = cfg.upstreamDnsMode === "custom" ? cfg.upstreamDns.map((address) => {
    const timeout = Math.min(1000, Math.floor((DNS_TIMEOUT_MS - 250) / cfg.upstreamDns.length));
    const resolver = new dns.promises.Resolver({ timeout, tries: 1 });
    resolver.setServers([address]);
    return resolver;
  }) : [];
  let cache;
  let pending;

  async function query(ipFamily, signal) {
    if (cfg.upstreamDnsMode === "doh") return lookupDoh(cfg, ipFamily, signal);
    for (const resolver of resolvers) {
      signal.throwIfAborted();
      try {
        const answers = await withAbort(ipFamily === 4
          ? resolver.resolve4(cfg.upstreamHost, { ttl: true })
          : resolver.resolve6(cfg.upstreamHost, { ttl: true }), signal);
        if (answers.length) return answers;
      } catch (_) {
        // Try the next configured resolver, never the system resolver.
      }
    }
    return [];
  }

  return () => {
    if (cache?.expiresAt > Date.now()) return Promise.resolve(cache.addresses);
    if (!pending) {
      const signal = AbortSignal.timeout(DNS_TIMEOUT_MS);
      const families = family ? [family] : [4, 6];
      pending = Promise.allSettled(families.map((f) => query(f, signal))).then((results) => {
        const answers = results.flatMap((item) => item.status === "fulfilled" ? item.value : []);
        const addresses = [...new Set(answers.map((item) => item.address))];
        if (!addresses.length) throw failure("ERR_TG_DNS_NO_ADDRESS");
        const ttlMs = answers.reduce((min, answer) => Number.isFinite(answer.ttl)
          ? Math.min(min, Math.max(0, answer.ttl) * 1000) : min, DNS_CACHE_MS);
        cache = { expiresAt: Date.now() + ttlMs, addresses };
        return addresses;
      }).finally(() => { pending = null; });
    }
    return pending;
  };
}

function resolveHost(cfg, host, signal) {
  if (net.isIP(host)) return Promise.resolve([host]);
  const family = Number(cfg.upstreamFamily) || 0;
  if (cfg.upstreamDnsMode === "custom" || cfg.upstreamDnsMode === "doh") {
    return withAbort(createDnsLookup({ ...cfg, upstreamHost: host }, family)(), signal);
  }
  return withAbort(dns.promises.lookup(host, { all: true, family }), signal).then((answers) => answers.map(({ address }) => address));
}

export async function resolveOutbound(cfg, signal = AbortSignal.timeout(DNS_TIMEOUT_MS)) {
  if (cfg.upstreamIp) return [cfg.upstreamIp];
  if (cfg.upstreamDnsMode === "pool") return cfg.upstreamIps.filter((ip) => !Number(cfg.upstreamFamily) || net.isIP(ip) === Number(cfg.upstreamFamily));
  return resolveHost(cfg, cfg.upstreamHost, signal);
}

export async function launchReality(cfg, managed = false) {
  if (!cfg.xrayBin) throw failure("ERR_TG_XRAY_MISSING");
  const signal = AbortSignal.timeout(DNS_TIMEOUT_MS);
  const address = cfg.realityCleanIp || (await resolveHost({ ...cfg, upstreamDnsMode: cfg.realityDnsMode || cfg.upstreamDnsMode }, cfg.upstreamReality.host, signal))[0];
  if (!address) throw failure("ERR_TG_DNS_NO_ADDRESS");
  return startXray(cfg, address, managed);
}

async function realityProxy(cfg, signal) {
  if (cfg.xraySocksPort) return { proxy: managedRealityProxy(cfg), release() {} };
  const key = cfg.upstreamReality;
  let state = realityRunners.get(key);
  if (!state) {
    const entry = { users: 0, timer: null };
    const expire = () => { if (realityRunners.get(key) === entry) realityRunners.delete(key); };
    entry.ready = launchReality(cfg).then((runner) => {
      void runner.exited.then(expire);
      return runner;
    }, (error) => { expire(); throw error; });
    state = entry;
    realityRunners.set(key, state);
  }
  clearTimeout(state.timer);
  state.users++;
  const release = () => {
    if (--state.users) return;
    state.timer = setTimeout(() => {
      if (realityRunners.get(key) === state) realityRunners.delete(key);
      void state.ready.then((runner) => runner.stop(), () => {});
    }, 15000);
    state.timer.unref();
  };
  try {
    const runner = await withAbort(state.ready, signal);
    if (runner.dead) throw failure("ERR_TG_XRAY_START");
    return { proxy: runner.proxy, release };
  } catch (error) {
    release();
    throw error;
  }
}

function awaitSocket(socket, event, signal) {
  return new Promise((resolve, reject) => {
    const ready = () => finish();
    const closed = () => finish(failure("ERR_TG_SOCKET_CLOSED"));
    const aborted = () => finish(signal.reason);
    function finish(err) {
      socket.off(event, ready).off("close", closed).off("error", finish);
      signal.removeEventListener("abort", aborted);
      if (err) {
        socket.destroy();
        reject(err);
      } else {
        resolve(socket);
      }
    }
    socket.once(event, ready).once("close", closed).once("error", finish);
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) aborted();
  });
}

function readProxyReply(socket, length, signal) {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const closed = () => finish(failure("ERR_TG_PROXY_CLOSED"));
    const aborted = () => finish(signal.reason);
    const data = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const end = typeof length === "number" ? length : buf.indexOf("\r\n\r\n") + 4;
      if (typeof length !== "number" && (end > MAX_PROXY_HEADER_BYTES || (end === 3 && buf.length > MAX_PROXY_HEADER_BYTES))) {
        return finish(failure("ERR_TG_PROXY_RESPONSE"));
      }
      if ((typeof length === "number" || end >= 4) && buf.length >= end) finish(null, end);
    };
    function finish(err, end) {
      socket.pause();
      socket.off("data", data).off("end", closed).off("close", closed).off("error", finish);
      signal.removeEventListener("abort", aborted);
      if (err) {
        reject(err);
      } else {
        if (buf.length > end) socket.unshift(buf.subarray(end));
        resolve(buf.subarray(0, end));
      }
    }
    socket.on("data", data).once("end", closed).once("close", closed).once("error", finish);
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) aborted();
    else if (socket.destroyed || socket.readableEnded) closed();
    else socket.resume();
  });
}

function socksAddress(host) {
  if (net.isIPv4(host)) return Buffer.from([1, ...host.split(".").map(Number)]);
  if (net.isIPv6(host)) {
    const normalized = new URL(`http://[${host}]/`).hostname.slice(1, -1);
    const [left, right] = normalized.split("::");
    const a = left ? left.split(":") : [];
    const b = right ? right.split(":") : [];
    const parts = right === undefined ? a : [...a, ...Array(8 - a.length - b.length).fill("0"), ...b];
    const wire = Buffer.alloc(17);
    wire[0] = 4;
    parts.forEach((part, i) => wire.writeUInt16BE(parseInt(part, 16), 1 + i * 2));
    return wire;
  }
  const name = Buffer.from(host, "ascii");
  if (!name.length || name.length > 255) throw failure("ERR_TG_SOCKS_ADDRESS");
  return Buffer.concat([Buffer.from([3, name.length]), name]);
}

async function negotiateProxy(socket, proxy, host, port, signal) {
  if (proxy.scheme === "http") {
    const authority = `${net.isIPv6(host) ? `[${host}]` : host}:${port}`;
    const auth = proxy.auth ? `Proxy-Authorization: Basic ${proxy.auth.toString("base64")}\r\n` : "";
    socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n${auth}\r\n`);
    const reply = await readProxyReply(socket, null, signal);
    const status = Number(/^HTTP\/1\.[01] (\d{3})\b/.exec(reply.toString("latin1"))?.[1]);
    if (status === 407) throw failure("ERR_TG_PROXY_AUTH");
    if (!(status >= 200 && status < 300)) throw failure("ERR_TG_PROXY_CONNECT");
    return;
  }

  const method = proxy.auth ? 2 : 0;
  socket.write(Buffer.from([5, 1, method]));
  const choice = await readProxyReply(socket, 2, signal);
  if (choice[0] !== 5 || choice[1] !== method) throw failure("ERR_TG_PROXY_AUTH");
  if (method === 2) {
    const user = Buffer.from(proxy.user);
    const password = Buffer.from(proxy.password);
    socket.write(Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([password.length]), password]));
    const authResult = await readProxyReply(socket, 2, signal);
    if (authResult[0] !== 1 || authResult[1] !== 0) throw failure("ERR_TG_PROXY_AUTH");
  }

  const portBytes = Buffer.alloc(2);
  portBytes.writeUInt16BE(port);
  socket.write(Buffer.concat([Buffer.from([5, 1, 0]), socksAddress(host), portBytes]));
  const header = await readProxyReply(socket, 4, signal);
  if (header[0] !== 5 || header[1] !== 0 || header[2] !== 0) throw failure("ERR_TG_PROXY_CONNECT");
  const size = header[3] === 1 ? 4 : header[3] === 4 ? 16 : header[3] === 3 ? (await readProxyReply(socket, 1, signal))[0] : 0;
  if (!size) throw failure("ERR_TG_PROXY_RESPONSE");
  await readProxyReply(socket, size + 2, signal);
}

function choose([min, max]) {
  return min === max ? min : randomInt(min, max + 1);
}

function sniCut(payload) {
  // ClientHello: handshake header, legacy version/random, session ID, cipher
  // suites, compression methods, then the type/length-prefixed extensions.
  if (payload[0] !== 1 || payload.length < 39) return 0;
  let offset = 39 + payload[38];
  if (offset + 2 > payload.length) return 0;
  offset += 2 + payload.readUInt16BE(offset);
  if (offset >= payload.length) return 0;
  offset += 1 + payload[offset];
  if (offset + 2 > payload.length) return 0;
  const end = Math.min(payload.length, offset + 2 + payload.readUInt16BE(offset));
  for (offset += 2; offset + 4 <= end;) {
    const type = payload.readUInt16BE(offset);
    const size = payload.readUInt16BE(offset + 2);
    offset += 4;
    if (offset + size > end) return 0;
    if (type === 0 && size >= 5) {
      const namesEnd = Math.min(offset + size, offset + 2 + payload.readUInt16BE(offset));
      for (let i = offset + 2; i + 3 <= namesEnd;) {
        const nameType = payload[i];
        const nameLen = payload.readUInt16BE(i + 1);
        i += 3;
        if (i + nameLen > namesEnd) return 0;
        if (nameType === 0 && nameLen > 1) return i + Math.floor(nameLen / 2);
        i += nameLen;
      }
    }
    offset += size;
  }
  return 0;
}

function splitHandshake(buf, cfg) {
  const recordEnd = 5 + buf.readUInt16BE(3);
  if (recordEnd <= 5 || recordEnd > buf.length) throw failure("ERR_TG_CLIENT_HELLO");
  const payload = buf.subarray(5, recordEnd);
  const cut = sniCut(payload);
  if (!cut && !net.isIP(cfg.upstreamHost) && cfg.upstreamHost.length > 1) throw failure("ERR_TG_CLIENT_HELLO_SNI");
  const chunks = [];
  for (let offset = 0; offset < payload.length;) {
    const end = Math.min(offset + choose(cfg.tlsFragmentLen), cut > offset ? cut : payload.length);
    const size = end - offset;
    chunks.push(Buffer.from([0x16, buf[1], buf[2], size >> 8, size & 0xff]), payload.subarray(offset, end));
    offset = end;
  }
  return Buffer.concat([...chunks, buf.subarray(recordEnd)]);
}

function writeTcpFragments(raw, buf, cfg, callback) {
  let offset = 0;
  let timer;
  let finished = false;
  const close = () => finish(failure("ERR_TG_SOCKET_CLOSED"));
  function finish(err) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    raw.off("close", close);
    callback(err);
  }
  function next() {
    if (raw.destroyed) return close();
    const end = Math.min(buf.length, offset + choose(cfg.tlsFragmentLen));
    const fragment = buf.subarray(offset, end);
    offset = end;
    raw.write(fragment, (err) => {
      if (finished) return;
      if (err || offset === buf.length) return finish(err);
      const delay = choose(cfg.tlsFragmentDelayMs);
      if (delay) timer = setTimeout(next, delay);
      else next();
    });
  }
  raw.once("close", close);
  next();
}

export function createAntiDpiSocket(raw, cfg) {
  const passthrough = raw.write.bind(raw);
  // Without TCP_NODELAY the kernel may merge the fragments into one segment,
  // which defeats the point of record splitting and TCP segmentation together.
  if (typeof raw.setNoDelay === "function") raw.setNoDelay(true);
  const wrapper = new Duplex({
    highWaterMark: cfg.tcpBufferBytes,
    read() { raw.resume(); },
    write(chunk, encoding, callback) {
      // All later writes use the original Buffer and the raw socket callback.
      this._write = passthrough;
      if (chunk[0] !== 0x16 || chunk.length <= 5) return passthrough(chunk, encoding, callback);
      const mode = cfg.tlsFragmentMode;
      let hello;
      try {
        hello = mode === "tls-record" || mode === "both" ? splitHandshake(chunk, cfg) : chunk;
      } catch (err) {
        callback(err);
        return;
      }
      if (mode === "tcp" || mode === "both") writeTcpFragments(raw, hello, cfg, callback);
      else passthrough(hello, encoding, callback);
    },
    final(callback) { raw.end(callback); },
    destroy(err, callback) { raw.destroy(); callback(err); }
  });
  raw.pause();
  raw.on("data", (chunk) => { if (!wrapper.push(chunk)) raw.pause(); });
  raw.once("end", () => wrapper.push(null));
  raw.once("error", (err) => wrapper.destroy(err));
  raw.once("close", () => wrapper.destroy());
  return wrapper;
}

export function createOutbound(cfg, { probePool = false, maxSockets = 256 } = {}) {
  const { upstreamHost, upstreamPort, upstreamIsHttps, upstreamIp, upstreamDnsMode } = cfg;
  const activeMode = activeOutboundMode(cfg);
  const upstreamProxy = activeMode === "proxy" ? cfg.upstreamProxy : null;
  const reality = activeMode === "reality";
  const aether = activeMode === "aether";
  const family = Number(cfg.upstreamFamily) || 0;
  // Aether resolves destination names inside its tunnel; a Worker pin is still an explicit destination.
  const mode = upstreamIp ? "pinned" : aether ? "system" : upstreamDnsMode;
  const lookup = mode === "custom" || mode === "doh" ? createDnsLookup(cfg, family) : null;
  const pool = mode === "pool" ? cfg.upstreamIps.filter((ip) => !family || net.isIP(ip) === family)
    .map((ip) => ({ ip, failures: 0, latency: Infinity, availableAt: 0, triedAt: 0 })) : [];
  const closed = new AbortController();
  const sampler = new AbortController();
  const aetherSockets = new Set();
  let nextSampleAt = 0;

  async function dial(host, signal, alpn = "http/1.1") {
    signal.throwIfAborted();
    const route = reality ? await realityProxy(cfg, signal) : aether ? await acquireAetherProxy(cfg, signal, closed.signal) : null;
    const proxy = route?.proxy || upstreamProxy;
    const target = proxy || { host, port: upstreamPort };
    let raw;
    let connected = false;
    try {
      signal.throwIfAborted();
      raw = net.connect({
        host: target.host, port: target.port,
        ...(!proxy && !net.isIP(host) ? { family, autoSelectFamily: !family } : {}),
        highWaterMark: cfg.tcpBufferBytes
      });
      if (aether) {
        aetherSockets.add(raw);
        raw.once("close", () => { aetherSockets.delete(raw); route.release(closed.signal.aborted); });
      } else if (route) raw.once("close", route.release);
      raw.setNoDelay(true).setKeepAlive(true, cfg.wsKeepAliveMs);
      await awaitSocket(raw, "connect", signal);
      connected = true;
      if (proxy) await negotiateProxy(raw, proxy, host, upstreamPort, signal);
      if (!upstreamIsHttps) return raw;

      signal.throwIfAborted();
      const wire = cfg.tlsFragmentMode === "off" ? raw : createAntiDpiSocket(raw, cfg);
      const secure = tls.connect({
        ...tlsIdentity(upstreamHost), socket: wire, ALPNProtocols: [alpn], highWaterMark: cfg.tcpBufferBytes
      });
      await awaitSocket(secure, "secureConnect", signal);
      if (alpn === "h2" && secure.alpnProtocol !== "h2") {
        secure.destroy();
        throw new Error("Upstream did not negotiate HTTP/2");
      }
      return secure;
    } catch (err) {
      if (raw) raw.destroy();
      else route?.release(aether && closed.signal.aborted);
      if (proxy && !connected && (!aether || !signal.aborted)) throw failure("ERR_TG_PROXY_UNREACHABLE");
      throw err;
    }
  }

  const proxyUnavailable = (err) => typeof err.code === "string" &&
    (err.code === "ERR_TG_PROXY_AUTH" || err.code === "ERR_TG_PROXY_UNREACHABLE" ||
      err.code.startsWith("ERR_TG_XRAY_") || err.code.startsWith("ERR_TG_AETHER_"));
  const dialBudget = (ms) => Math.min(0x7fffffff, Math.max(1, Math.floor(ms)));

  function markHealthy(candidate, started) {
    const ms = performance.now() - started;
    candidate.latency = Number.isFinite(candidate.latency) ? 0.75 * candidate.latency + 0.25 * ms : ms;
    candidate.availableAt = 0;
    candidate.failures = 0;
  }

  function markFailed(candidate) {
    candidate.failures++;
    candidate.availableAt = Date.now() + POOL_COOLDOWN_MS;
  }

  function sampleAlternate(winner, alpn) {
    const now = Date.now();
    if (!probePool || now < nextSampleAt || sampler.signal.aborted) return;
    const alternate = pool.filter((candidate) => candidate !== winner && candidate.availableAt <= now &&
      candidate.triedAt + POOL_COOLDOWN_MS <= now).sort((a, b) => a.triedAt - b.triedAt)[0];
    if (!alternate) return;
    // Learn about alternatives on demand, without delaying or sending a copy of the user's request.
    alternate.triedAt = now;
    nextSampleAt = now + POOL_COOLDOWN_MS;
    const started = performance.now();
    const signal = AbortSignal.any([sampler.signal, AbortSignal.timeout(dialBudget(cfg.wsHandshakeTimeoutMs))]);
    dial(alternate.ip, signal, alpn).then((socket) => {
      markHealthy(alternate, started);
      socket.destroy();
    }, (err) => {
      if (!sampler.signal.aborted && !proxyUnavailable(err)) markFailed(alternate);
    });
  }

  async function connect({ signal, timeoutMs = cfg.wsHandshakeTimeoutMs, alpn = "http/1.1" } = {}) {
    const budget = dialBudget(timeoutMs);
    const deadline = performance.now() + budget;
    const timeout = AbortSignal.timeout(budget);
    const total = AbortSignal.any(signal ? [signal, timeout, closed.signal] : [timeout, closed.signal]);
    total.throwIfAborted();
    let candidates;
    if (upstreamIp) candidates = [{ ip: upstreamIp }];
    else if (mode === "pool") {
      candidates = pool.filter(({ availableAt }) => availableAt <= Date.now())
        .sort((a, b) => a.failures - b.failures || a.latency - b.latency);
    } else if (lookup) candidates = (await withAbort(lookup(), total)).map((ip) => ({ ip }));
    else if ((reality || upstreamProxy?.scheme === "socks5") && !net.isIP(upstreamHost)) {
      const addresses = await withAbort(dns.promises.lookup(upstreamHost, { all: true, family }), total);
      candidates = addresses.map(({ address }) => ({ ip: address }));
    } else candidates = [{ ip: upstreamHost }];

    let lastError = failure(mode === "pool" ? "ERR_TG_POOL_COOLDOWN" : "ERR_TG_DNS_NO_ADDRESS");
    for (const [i, candidate] of candidates.entries()) {
      total.throwIfAborted();
      if (candidate.availableAt > Date.now()) continue;
      const started = performance.now();
      const remaining = candidates.length - i;
      const attemptMs = Math.floor((deadline - started) / Math.min(remaining, 4));
      if (attemptMs <= 0) throw failure("ERR_TG_CONNECT_TIMEOUT");
      const attempt = remaining > 1 ? AbortSignal.any([total, AbortSignal.timeout(attemptMs)]) : total;
      if (mode === "pool") candidate.triedAt = Date.now();
      try {
        const socket = await dial(candidate.ip, attempt, alpn);
        if (mode === "pool") {
          markHealthy(candidate, started);
          sampleAlternate(candidate, alpn);
        }
        return socket;
      } catch (err) {
        if (proxyUnavailable(err)) throw err;
        if (mode === "pool" && !signal?.aborted && !closed.signal.aborted) {
          markFailed(candidate);
        }
        lastError = err;
      }
    }
    throw lastError;
  }

  const Agent = upstreamIsHttps ? https.Agent : http.Agent;
  const agent = new Agent({ keepAlive: true, keepAliveMsecs: cfg.wsKeepAliveMs, maxSockets, maxFreeSockets: 32 });
  // Return only a verified, ready socket. Failover never replays HTTP or WS bytes.
  agent.createConnection = (options, callback) => {
    connect({ signal: options.tgSignal, timeoutMs: options.tgConnectTimeout }).then((socket) => {
      callback(null, socket);
      if (!upstreamIsHttps && (upstreamProxy || reality || aether)) process.nextTick(() => socket.resume());
    }, callback);
  };

  return {
    agent,
    connect,
    retire() {
      sampler.abort();
      agent.keepSocketAlive = () => false;
      for (const sockets of Object.values(agent.freeSockets)) for (const socket of sockets) socket.destroy();
    },
    destroy() {
      sampler.abort();
      closed.abort();
      agent.destroy();
      for (const socket of aetherSockets) socket.destroy();
    }
  };
}
