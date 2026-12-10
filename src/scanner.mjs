import { randomBytes } from "node:crypto";
import { promises as dns } from "node:dns";
import https from "node:https";
import net from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { dnsServer, ipLiteral, lookupDoh } from "./outbound.mjs";

const QUERY_TIMEOUT_MS = 6000;
const MAX_DISCOVERED_IPS = 256;
const MAX_RANGE_BYTES = 16 * 1024;
const MAX_RANGES_PER_FAMILY = 128;
const MAX_CF_DNS_SEEDS_PER_FAMILY = 8;
const CLOUDFLARE_PROBE_INTERVAL_MS = 400;
const CLEAN_SAMPLE_COUNTS = [4, 12, 24];

// Exact last-known lists from https://www.cloudflare.com/ips-v4 and
// https://www.cloudflare.com/ips-v6, retrieved 2026-11-28 in published order.
const CLOUDFLARE_SNAPSHOT = {
  4: [
    "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
    "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
    "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
    "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22"
  ],
  6: [
    "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32",
    "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32"
  ]
};

// Public recursive services, not CDN ranges. Entries are candidates, not endorsements.
export const CATALOG = [
  ["Cloudflare", "1.1.1.1 1.0.0.1 2606:4700:4700::1111 2606:4700:4700::1001", "https://cloudflare-dns.com/dns-query", "1.1.1.1 2606:4700:4700::1111"],
  ["Google Public DNS", "8.8.8.8 8.8.4.4 2001:4860:4860::8888 2001:4860:4860::8844", "https://dns.google/dns-query", "8.8.8.8 2001:4860:4860::8888"],
  ["Quad9", "9.9.9.9 149.112.112.112 2620:fe::fe 2620:fe::9", "https://dns.quad9.net/dns-query", "9.9.9.9 2620:fe::fe"],
  ["AdGuard DNS", "94.140.14.14 94.140.15.15 2a10:50c0::ad1:ff 2a10:50c0::ad2:ff", "https://dns.adguard-dns.com/dns-query", "94.140.14.14 2a10:50c0::ad1:ff"],
  ["OpenDNS", "208.67.222.222 208.67.220.220 2620:119:35::35 2620:119:53::53", "https://doh.opendns.com/dns-query", "208.67.222.222 2620:119:35::35"],
  ["CleanBrowsing", "185.228.168.9 185.228.169.9 2a0d:2a00:1::2 2a0d:2a00:2::2", "https://doh.cleanbrowsing.org/doh/security-filter/", "185.228.168.9 2a0d:2a00:1::2"],
  ["Control D", "76.76.2.0 76.76.10.0 2606:1a40:: 2606:1a40:1::", "https://freedns.controld.com/p0", "76.76.2.0 2606:1a40::"],
  ["DNS.SB", "185.222.222.222 45.11.45.11 2a09:: 2a11::", "https://doh.dns.sb/dns-query", "185.222.222.222 2a09::"],
  ["Mullvad", "", "https://dns.mullvad.net/dns-query", "194.242.2.2 2a07:e340::2"],
  ["AliDNS", "223.5.5.5 223.6.6.6 2400:3200::1 2400:3200:baba::1", "https://dns.alidns.com/dns-query", "223.5.5.5 2400:3200::1"],
  ["Hurricane Electric", "74.82.42.42 2001:470:20::2"],
  ["Yandex DNS", "77.88.8.8 77.88.8.1 2a02:6b8::feed:0ff 2a02:6b8:0:1::feed:0ff"],
  ["Shecan", "178.22.122.100 185.51.200.2"]
];

function ipNumber(address, family) {
  if (family === 4) return address.split(".").reduce((value, octet) => (value << 8n) | BigInt(octet), 0n);
  const [before, after] = address.split("::");
  const head = before ? before.split(":") : [];
  const tail = after ? after.split(":") : [];
  return [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail]
    .reduce((value, hextet) => (value << 16n) | BigInt(`0x${hextet}`), 0n);
}

function parseCidr(value, family) {
  const match = typeof value === "string" && value.length <= 49 && /^([a-f0-9:.]+)\/(0|[1-9]\d{0,2})$/i.exec(value);
  const address = match && ipLiteral(match[1]);
  const bits = family === 4 ? 32 : 128;
  const prefix = Number(match?.[2]);
  if (!address || net.isIP(address) !== family || prefix > bits) throw new Error("Invalid scanner range.");
  const size = 1n << BigInt(bits - prefix);
  const start = ipNumber(address, family);
  if (start % size !== 0n) throw new Error("Scanner range has host bits set.");
  return { cidr: `${address}/${prefix}`, start, end: start + size - 1n };
}

const NON_PUBLIC_RANGES = {
  4: ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
    "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24",
    "203.0.113.0/24", "224.0.0.0/3"].map((cidr) => parseCidr(cidr, 4)),
  6: ["2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"].map((cidr) => parseCidr(cidr, 6))
};

function publicRange(family, start, end) {
  if (family === 6 && ((start >> 125n) !== 1n || (end >> 125n) !== 1n)) return false; // Global unicast (2000::/3).
  return !NON_PUBLIC_RANGES[family].some((range) => start <= range.end && range.start <= end);
}

export function publicIp(address) {
  const family = net.isIP(address);
  if (!family) return false;
  const value = ipNumber(address, family);
  return publicRange(family, value, value);
}

function dnsAddress(endpoint) {
  return ipLiteral(endpoint) || (endpoint.startsWith("[") ? endpoint.slice(1, endpoint.indexOf("]")) : endpoint.split(":")[0]);
}

function formList(form, key, max, separator, parse) {
  const entries = (form.get(key) || "").split(separator).map((entry) => entry.trim()).filter(Boolean);
  if (entries.length > max) throw new Error("Too many scanner entries.");
  return entries.map(parse);
}

function publicCandidateIp(value) {
  const address = typeof value === "string" && ipLiteral(value);
  if (!address || !publicIp(address)) throw new Error("Expected a public candidate IP.");
  return address;
}

function candidateIps(form) {
  return formList(form, "scan_ips", 64, /[,\s]+/, publicCandidateIp);
}

function localHostname(host) {
  return !host.replace(/\.$/, "").includes(".") ||
    /(?:^|\.)(?:local|localdomain|localhost|lan|corp|home|internal|test|invalid|example|onion|alt|home\.arpa)\.?$/i.test(host);
}

export function canScanCloudflare(cfg) {
  const host = cfg?.upstreamHost;
  const port = cfg?.upstreamPort ?? 443;
  if (!cfg?.upstreamIsHttps || typeof host !== "string" || ipLiteral(host) || localHostname(host) ||
      !Number.isInteger(port) || port < 1 || port > 65535) return false;
  const name = host.replace(/\.$/, "");
  const labels = name.split(".");
  const tld = labels.at(-1);
  return name.length <= 253 && /^[a-z]/i.test(tld) && tld.toLowerCase() !== "arpa" &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

export function parseScanOptions(form) {
  const family = form.get("scan_family") || "auto";
  if (!["4", "6", "auto"].includes(family)) throw new Error("Invalid scanner family.");
  const resolvers = formList(form, "scan_dns", 32, /[,\s]+/, (value) => {
    const address = dnsServer(value);
    if (!address || !publicIp(dnsAddress(address))) throw new Error("Expected a public DNS address.");
    return address;
  });
  const doh = formList(form, "scan_doh", 24, /\r?\n/, (line) => {
    const [value, pin, ...rest] = line.trim().split(/\s+/);
    if (value.length > 1024 || !/^https:\/\/[^\s\\?#]+$/i.test(value) || rest.length) throw new Error("Expected a public HTTPS DoH endpoint.");
    const url = new URL(value);
    const literal = ipLiteral(url.hostname);
    const address = pin ? ipLiteral(pin) : literal;
    if (url.username || url.password || (literal && !publicIp(literal)) || (pin && (!address || !publicIp(address)))) {
      throw new Error("Expected a public HTTPS DoH endpoint.");
    }
    return { url, address };
  });
  return { family, catalog: form.get("scan_catalog") === "1", resolvers, doh, ips: candidateIps(form) };
}

function validateCleanOptions(source, family, samples) {
  if (source !== "manual" && source !== "cloudflare") throw new Error("Invalid Clean IP scanner source.");
  if (!["auto", "4", "6"].includes(family)) throw new Error("Invalid scanner family.");
  if (!CLEAN_SAMPLE_COUNTS.includes(samples)) throw new Error("Invalid samples per prefix.");
}

export function parseCleanScanOptions(form) {
  const source = form.get("scan_source") || "cloudflare";
  const family = form.get("scan_family") || "auto";
  const depth = form.get("scan_samples") || "4";
  const samples = CLEAN_SAMPLE_COUNTS.find((count) => String(count) === depth);
  validateCleanOptions(source, family, samples);
  return { source, family, samples, ips: candidateIps(form) };
}

async function lookupSystem(host, family, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    dns.lookup(host, { family, all: true, verbatim: true })
      .then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

function withDeadline(signal) {
  return AbortSignal.any([signal, AbortSignal.timeout(QUERY_TIMEOUT_MS)]);
}

async function resolveCandidates(host, families, row, signal) {
  const answers = async (lookup) => {
    const result = await Promise.allSettled(families.map((family) => lookup(family)));
    return result.flatMap((part) => part.status === "fulfilled" ? part.value : [])
      .map(({ address }) => ipLiteral(address)).filter((ip) => ip && (row.trusted || publicIp(ip)));
  };
  if (row.kind === "system") return answers((family) => lookupSystem(host, family, withDeadline(signal)));
  if (row.kind === "dns") {
    const timeout = withDeadline(signal);
    const resolver = new dns.Resolver({ timeout: QUERY_TIMEOUT_MS - 500, tries: 1 });
    resolver.setServers([row.endpoint]);
    const abort = () => resolver.cancel();
    timeout.addEventListener("abort", abort, { once: true });
    try {
      timeout.throwIfAborted();
      return await answers((family) => family === 4 ? resolver.resolve4(host, { ttl: true }) : resolver.resolve6(host, { ttl: true }));
    } finally {
      timeout.removeEventListener("abort", abort);
    }
  }
  let pins = [row.address || ipLiteral(row.url.hostname)];
  if (!pins[0]) {
    const found = await lookupSystem(row.url.hostname, 0, withDeadline(signal));
    pins = [...new Set(found.map(({ address }) => ipLiteral(address)))].filter((ip) => ip && (row.trusted || publicIp(ip))).slice(0, 8);
  }
  for (const address of pins) {
    signal.throwIfAborted();
    const timeout = withDeadline(signal);
    const result = await answers((family) => lookupDoh({ upstreamHost: host, upstreamDoh: row.url, upstreamDohIp: address }, family, timeout));
    if (result.length) {
      row.address = address;
      row.endpoint = `${row.url.search ? row.url.origin : row.url.href} @ ${address}`;
      return result;
    }
  }
  return [];
}

async function scanEach(rows, limit, signal, test, interval = 0) {
  let next = 0;
  let nextLaunch = 0;
  await Promise.all(Array.from({ length: Math.min(rows.length, limit) }, async () => {
    while (!signal.aborted && next < rows.length) {
      if (interval) {
        const now = performance.now();
        if (now < nextLaunch) {
          await delay(Math.ceil(nextLaunch - now), undefined, { signal });
          continue;
        }
        nextLaunch = now + interval;
      }
      await test(rows[next++]);
    }
  }));
}

export function startIpScan(cfg, options, verifyIp) {
  if (!cfg.upstreamIsHttps) throw new Error("TLS verification requires an HTTPS upstream.");
  const controller = new AbortController();
  const { signal } = controller;
  const families = options.family === "auto" ? [4, 6] : [Number(options.family)];
  const host = cfg.upstreamHost;
  const resolverMap = new Map();
  const addDns = (provider, endpoint, trusted = false) => {
    const key = `dns:${endpoint}`;
    if (!resolverMap.has(key)) resolverMap.set(key, { kind: "dns", provider, endpoint, trusted });
  };
  const addDoh = (provider, url, address, trusted = false) => {
    const key = `doh:${url.href}:${address}`;
    if (!resolverMap.has(key)) resolverMap.set(key, {
      kind: "doh", provider, url, address, trusted,
      endpoint: `${url.search ? url.origin : url.href}${address ? ` @ ${address}` : ""}`
    });
  };
  const literal = ipLiteral(host);
  const localName = !literal && localHostname(host);
  if (!literal) {
    resolverMap.set("system", { kind: "system", provider: "System DNS", endpoint: "OS resolver", trusted: true });
    for (const endpoint of cfg.upstreamDns) addDns("Configured DNS", endpoint, true);
    if (cfg.upstreamDoh) addDoh("Configured DoH", cfg.upstreamDoh, cfg.upstreamDohIp, true);
    // Do not send locally scoped names to the public catalog (or to additional internet resolvers).
    if (!localName) {
      for (const endpoint of options.resolvers) addDns("Manual DNS", endpoint);
      for (const { url, address } of options.doh) addDoh("Manual DoH", url, address);
      if (options.catalog) {
        for (const [provider, addresses, doh, pins] of CATALOG) {
          for (const address of addresses.split(" ").filter(Boolean)) addDns(provider, address);
          if (doh) for (const pin of pins.split(" ")) addDoh(provider, new URL(doh), pin);
        }
      }
    }
  }
  const resolvers = [...resolverMap.values()].map((row, i) => ({
    ...row, id: i + 1, ms: null, status: "pending", families: [], verifiedFamilies: [], answers: []
  }));
  const job = {
    id: randomBytes(16).toString("base64url"), state: "running", startedAt: Date.now(), finishedAt: null,
    dnsTotal: resolvers.length, dnsDone: 0, ipTotal: 0, ipDone: 0, truncated: false, resolvers, ips: [],
    catalogSkipped: !!((options.catalog || options.resolvers.length || options.doh.length) && (literal || localName)),
    cancel: () => controller.abort()
  };

  job.done = (async () => {
    try {
      await scanEach(resolvers, 6, signal, async (row) => {
        const started = performance.now();
        let result = [];
        try { result = await resolveCandidates(host, families, row, signal); } catch (_) {}
        if (signal.aborted) return;
        row.answers = [...new Set(result)].filter((ip) => families.includes(net.isIP(ip)));
        row.families = [...new Set(row.answers.map((ip) => net.isIP(ip)))].sort();
        row.status = row.answers.length ? "answered" : "failed";
        row.ms = Math.round(performance.now() - started);
        job.dnsDone++;
      });
      signal.throwIfAborted();
      const candidates = new Set();
      const addCandidate = (value) => {
        const ip = ipLiteral(value);
        if (!ip || !families.includes(net.isIP(ip)) || candidates.has(ip)) return;
        if (candidates.size >= MAX_DISCOVERED_IPS) job.truncated = true;
        else candidates.add(ip);
      };
      for (const ip of [cfg.upstreamIp, ...options.ips, ...cfg.upstreamIps, literal]) addCandidate(ip);
      // Spread the budget over all resolvers instead of exhausting it on the first reply.
      const longest = Math.max(0, ...resolvers.map((row) => row.answers.length));
      for (let i = 0; i < longest && !job.truncated; i++) {
        for (const row of resolvers) if (row.answers[i]) addCandidate(row.answers[i]);
      }
      job.ipTotal = candidates.size;
      const rows = [...candidates].map((address, i) => ({ id: i + 1, address, family: net.isIP(address) }));
      await scanEach(rows, 4, signal, async (row) => {
        const started = performance.now();
        let verification = null;
        try { verification = await verifyIp(row.address, signal); } catch (_) {}
        if (signal.aborted) return;
        job.ips.push({ ...row, verification, ok: !!verification, ms: Math.round(performance.now() - started) });
        job.ipDone++;
      });
      signal.throwIfAborted();
      const verified = new Map(job.ips.filter((ip) => ip.ok).map((ip) => [ip.address, ip.family]));
      for (const row of resolvers) {
        row.verifiedFamilies = [...new Set(row.answers.map((ip) => verified.get(ip)).filter(Boolean))].sort();
        if (row.verifiedFamilies.length) row.status = "verified";
      }
      job.state = "done";
    } catch (_) {
      job.state = signal.aborted ? "cancelled" : "error";
    } finally {
      job.finishedAt = Date.now();
    }
  })();
  return job;
}

function downloadCloudflareRanges(family, signal) {
  const url = family === 4 ? "https://www.cloudflare.com/ips-v4" : "https://www.cloudflare.com/ips-v6";
  return new Promise((resolve, reject) => {
    const request = https.get(url, { agent: false, rejectUnauthorized: true, signal }, async (res) => {
      try {
        if (res.statusCode !== 200 || Number(res.headers["content-length"]) > MAX_RANGE_BYTES) {
          throw new Error("Cloudflare IP list unavailable.");
        }
        const chunks = [];
        let bytes = 0;
        for await (const chunk of res) {
          bytes += chunk.length;
          if (bytes > MAX_RANGE_BYTES) throw new Error("Cloudflare IP list too large.");
          chunks.push(chunk);
        }
        resolve(Buffer.concat(chunks, bytes).toString("utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
      } catch (err) {
        res.destroy();
        reject(err);
      }
    });
    request.once("error", reject);
  });
}

function parseRangeList({ ranges, source }, family) {
  if (!Array.isArray(ranges) || !ranges.length || ranges.length > MAX_RANGES_PER_FAMILY ||
      (source !== "live" && source !== "snapshot")) throw new Error("Invalid Cloudflare IP list.");
  const unique = new Map();
  for (const value of ranges) {
    const range = parseCidr(value, family);
    if (!publicRange(family, range.start, range.end)) throw new Error("Cloudflare range must be public.");
    unique.set(range.cidr, { ...range, family, source });
  }
  return [...unique.values()];
}

function abortable(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
  });
}

async function planCloudflareRanges(family, signal, loadRanges) {
  signal.throwIfAborted();
  const deadline = withDeadline(signal);
  if (loadRanges) return parseRangeList(await abortable(loadRanges(family, deadline), deadline), family);
  try {
    const ranges = await downloadCloudflareRanges(family, deadline);
    return parseRangeList({ ranges, source: "live" }, family);
  } catch (_) {
    signal.throwIfAborted();
    return parseRangeList({ ranges: CLOUDFLARE_SNAPSHOT[family], source: "snapshot" }, family);
  }
}

function formatIp(number, family) {
  if (family === 4) return [24n, 16n, 8n, 0n].map((shift) => (number >> shift & 255n).toString()).join(".");
  return ipLiteral(Array.from({ length: 8 }, (_, i) => (number >> BigInt(112 - 16 * i) & 65535n).toString(16)).join(":"));
}

function samplePrefix({ family, start, end }, samples, seeds) {
  // Skip the network address and IPv4 broadcast except on single/point-to-point prefixes.
  const skipEdges = end - start > 1n;
  const first = start + (skipEdges ? 1n : 0n);
  const usable = end - first + 1n - (family === 4 && skipEdges ? 1n : 0n);
  const count = usable < BigInt(samples) ? usable : BigInt(samples);
  return Array.from({ length: Number(count) }, (_, i) => {
    // Prefer a known service address in each stratum; otherwise sample it randomly.
    const from = first + usable * BigInt(i) / count;
    const to = first + usable * BigInt(i + 1) / count;
    const seed = seeds.find(({ number }) => from <= number && number < to);
    if (seed) return seed.address;
    const width = to - from;
    const offset = width === 1n ? 0n : BigInt(`0x${randomBytes(16).toString("hex")}`) % width;
    return formatIp(from + offset, family);
  });
}

// An injected loadRanges(familyNumber, signal) provides { ranges: [CIDR, ...], source }.
// verifyIp(address, signal) must check the configured HTTPS identity and application response.
export function startCleanIpScan(cfg, options, verifyIp, { loadRanges } = {}) {
  const { source = "cloudflare", family = "auto", samples = 4, ips = [] } = options;
  validateCleanOptions(source, family, samples);
  const host = cfg?.upstreamHost;
  if (!cfg?.upstreamIsHttps || typeof host !== "string" || !host) throw new Error("Clean IP verification requires an HTTPS upstream.");
  if (source === "cloudflare" && !canScanCloudflare(cfg)) throw new Error("Cloudflare range sampling requires a public HTTPS hostname.");
  if (!Array.isArray(ips) || ips.length > 64) throw new Error("Invalid scanner candidates.");
  const literal = ipLiteral(host);
  const seeds = [cfg.upstreamIp || "", ...ips.map(publicCandidateIp), ...(cfg.upstreamIps || []), literal].map(ipLiteral);
  const families = family === "auto" ? [4, 6] : [Number(family)];
  const controller = new AbortController();
  const { signal } = controller;
  const job = {
    id: randomBytes(16).toString("base64url"), state: "running", startedAt: Date.now(), finishedAt: null,
    source, family, samples, planning: true, prefixes: [], ipTotal: 0, ipDone: 0, ips: [], truncated: false,
    cancel: () => controller.abort()
  };

  job.done = Promise.resolve().then(async () => {
    try {
      signal.throwIfAborted();
      const candidates = new Map();
      const addCandidate = (address, prefix) => {
        const family = net.isIP(address);
        if (!families.includes(family)) return;
        let row = candidates.get(address);
        if (!row) {
          if (source === "manual" && candidates.size >= MAX_DISCOVERED_IPS) {
            job.truncated = true;
            return;
          }
          row = { id: candidates.size + 1, address, family, groups: [] };
          candidates.set(address, row);
        }
        if (prefix) {
          row.groups.push(prefix);
          prefix.total++;
        }
      };

      if (source === "cloudflare") {
        const [lists, answers] = await Promise.all([
          Promise.all(families.map((family) => planCloudflareRanges(family, signal, loadRanges))),
          loadRanges ? [] : resolveCandidates(host, families, { kind: "system" }, signal)
        ]);
        signal.throwIfAborted();
        const ranges = lists.flat();
        const dnsSeeds = { 4: [], 6: [] };
        const priority = new Set();
        for (const address of new Set(answers)) {
          const family = net.isIP(address);
          if (dnsSeeds[family].length >= MAX_CF_DNS_SEEDS_PER_FAMILY) continue;
          const number = ipNumber(address, family);
          if (ranges.some((range) => range.family === family && range.start <= number && number <= range.end)) {
            dnsSeeds[family].push({ address, number });
            priority.add(address);
          }
        }
        const plan = ranges.map((range) => ({
          prefix: { cidr: range.cidr, family: range.family, source: range.source, total: 0, done: 0, verified: 0 },
          addresses: samplePrefix(range, samples, dnsSeeds[range.family])
        }));
        job.prefixes = plan.map(({ prefix }) => prefix);
        for (const { prefix, addresses } of plan) {
          for (const address of addresses) if (priority.has(address)) addCandidate(address, prefix);
        }
        // Interleave prefixes so early probes are not concentrated in a single range.
        for (let i = 0; i < samples; i++) {
          for (const { prefix, addresses } of plan) {
            const address = addresses[i];
            if (address && !priority.has(address)) addCandidate(address, prefix);
          }
        }
      }
      for (const ip of seeds) if (ip && (source === "manual" || publicIp(ip))) addCandidate(ip);
      if (source === "manual" && !literal) {
        for (const ip of await resolveCandidates(host, families, { kind: "system", trusted: true }, signal)) addCandidate(ip);
      }
      signal.throwIfAborted();
      job.ipTotal = candidates.size;
      job.planning = false;

      await scanEach([...candidates.values()], 2, signal, async ({ groups, ...row }) => {
        const started = performance.now();
        let verification = null;
        try {
          const result = await abortable(verifyIp(row.address, signal), signal);
          if (["https", "websocket", "h2-mux", "http-relay", "bootstrap"].includes(result)) verification = result;
        } catch (_) {}
        if (signal.aborted) return;
        const ok = verification !== null;
        if (groups.length) row.prefix = groups[0].cidr;
        job.ips.push({ ...row, ok, verification, ms: Math.round(performance.now() - started) });
        job.ipDone++;
        for (const prefix of groups) {
          prefix.done++;
          if (ok) prefix.verified++;
        }
      }, source === "cloudflare" ? CLOUDFLARE_PROBE_INTERVAL_MS : 0);
      signal.throwIfAborted();
      job.state = "done";
    } catch (_) {
      job.state = signal.aborted ? "cancelled" : "error";
      controller.abort();
    } finally {
      job.planning = false;
      job.finishedAt = Date.now();
    }
  });
  return job;
}

export function scanSelection(job, choice, selectedIds = []) {
  if (job?.state !== "done" || typeof choice !== "string") return null;
  const clean = job.source === "cloudflare" || job.source === "manual";
  const family = (families) => families.includes(4) && families.includes(6) ? "auto" : String(families[0]);
  if (choice === "pool-selected" || choice === "dns-selected") {
    const pool = choice === "pool-selected";
    if (pool !== clean || !Array.isArray(selectedIds) || !selectedIds.length || selectedIds.length > (pool ? 32 : 8)) return null;
    const ids = new Set(selectedIds);
    if (ids.size !== selectedIds.length || [...ids].some((id) => typeof id !== "string" || !/^[1-9]\d{0,5}$/.test(id))) return null;
    const candidates = pool ? job.ips : job.resolvers;
    if (!Array.isArray(candidates)) return null;
    const rows = candidates.filter((row) => ids.delete(String(row?.id)));
    if (ids.size) return null;
    const latency = (ms) => Number.isFinite(ms) && ms >= 0 ? ms : Infinity;
    rows.sort((a, b) => latency(a.ms) - latency(b.ms) || a.id - b.id);
    if (pool) {
      const families = rows.map((row) => row.ok === true && net.isIP(row.address));
      if (!families.every(Boolean)) return null;
      return { UPSTREAM_DNS_MODE: "pool", UPSTREAM_IP: "", UPSTREAM_FAMILY: family(families), UPSTREAM_IPS: rows.map((row) => row.address).join(",") };
    }
    if (rows.some((row) => row.kind !== "dns" || row.status !== "verified" || !Array.isArray(row.verifiedFamilies) ||
      typeof row.endpoint !== "string" || !dnsServer(row.endpoint))) return null;
    // The first resolver to answer wins per family, so every selected resolver must have verified it.
    const common = [4, 6].filter((f) => rows.every((row) => row.verifiedFamilies.includes(f)));
    if (!common.length) return null;
    return { UPSTREAM_DNS_MODE: "custom", UPSTREAM_IP: "", UPSTREAM_FAMILY: family(common), UPSTREAM_DNS: rows.map((row) => row.endpoint).join(",") };
  }
  if (!/^(?:pool|pin:[1-9]\d{0,5}|(?:dns|doh)(?::[1-9]\d{0,5})?)$/.test(choice)) return null;
  const [kind, id] = choice.split(":");
  if (kind === "pin") {
    if (!clean) return null;
    const selected = job.ips.find((row) => row.ok === true && String(row.id) === id && net.isIP(row.address));
    return selected ? { UPSTREAM_IP: selected.address } : null;
  }
  if (kind === "pool") {
    const rows = job.ips.filter((ip) => ip.ok).sort((a, b) => a.ms - b.ms || a.id - b.id);
    if (!rows.length) return null;
    const dual = [rows.find((ip) => ip.family === 4), rows.find((ip) => ip.family === 6)].filter(Boolean);
    const selected = [...new Set([...rows.slice(0, 30), ...dual, ...rows.slice(30, 32)])].slice(0, 32);
    return { UPSTREAM_DNS_MODE: "pool", UPSTREAM_IP: "", UPSTREAM_FAMILY: family(selected.map((ip) => ip.family)), UPSTREAM_IPS: selected.map((ip) => ip.address).join(",") };
  }
  const rows = (job.resolvers || []).filter((row) => row.kind === kind && row.status === "verified" && (!id || String(row.id) === id))
    .sort((a, b) => b.verifiedFamilies.length - a.verifiedFamilies.length || a.ms - b.ms || a.id - b.id);
  if (!rows.length) return null;
  const [best] = rows;
  const tuning = { UPSTREAM_IP: "", UPSTREAM_FAMILY: family(best.verifiedFamilies) };
  if (kind === "doh") return { ...tuning, UPSTREAM_DNS_MODE: "doh", UPSTREAM_DOH: best.url.href, UPSTREAM_DOH_IP: best.address };
  const matching = rows.filter((row) => best.verifiedFamilies.every((f) => row.verifiedFamilies.includes(f))).slice(0, 8);
  return { ...tuning, UPSTREAM_DNS_MODE: "custom", UPSTREAM_DNS: matching.map((row) => row.endpoint).join(",") };
}
