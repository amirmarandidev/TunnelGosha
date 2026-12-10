import { execFile } from "node:child_process";
import fs from "node:fs";
import { isIP } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const PROTOCOL_FLAGS = {
  masque: ["--masque"], "masque-h2": ["--masque"], wg: ["--wg", "--wireguard", "--warp"],
  gool: ["--gool", "--wiw"], "gool-classic": ["--gool-classic"], mim: ["--mim", "--masque-in-masque"]
};
const FAMILY_FLAGS = { 4: "-4", 6: "-6", auto: "--dual" };
const FAMILY_NAMES = { 4: "v4", 6: "v6", auto: "both" };
const MASQUE = ["masque", "masque-h2", "gool", "mim"];
const CARRIERS = ["tor", "psiphon"];
const SETPRIV = "/usr/bin/setpriv";
const HELP_BYTES = 64 * 1024;
const HELP_TIMEOUT_MS = 2500;
const HELP_TTL_MS = 60000;
const HELP_CACHE_SIZE = 32;
const FINALMASK_LIMIT = 4096;
const profiles = new WeakSet();
const cliDetails = new WeakMap();
const helpCache = new Map();
let pendingHelp = 0;

export const AETHER_LOOPBACK = "127.0.0.1";
export const AETHER_CLI_STYLES = Object.freeze(["auto", "cluvex", "pattng"]);
export const AETHER_PROTOCOLS = Object.freeze(Object.keys(PROTOCOL_FLAGS));
export const AETHER_SCANS = Object.freeze(["default", "turbo", "balanced", "thorough", "stealth", "ironclad"]);
export const AETHER_NOIZE_PROFILES = Object.freeze(["auto", "off", "light", "firewall", "balanced", "gfw", "aggressive"]);
export const AETHER_EXIT_NODES = Object.freeze(["freedom", "psiphon", "tor", "custom"]);
export const AETHER_PSIPHON_REGIONS = Object.freeze(["off", "auto", "US", "DE", "NL", "GB", "FR", "CA", "JP", "SG"]);
export const AETHER_DIAL_MODES = Object.freeze(["", "oob.0"]);
export const AETHER_FIELDS = Object.freeze([
  "AETHER_BIN", "AETHER_SOCKS_PORT", "AETHER_STATE_DIR", "AETHER_CLI_STYLE", "AETHER_PROTOCOL", "AETHER_SCAN", "AETHER_NOIZE",
  "AETHER_FRAGMENT", "AETHER_PEER", "AETHER_GOOL_PEER", "AETHER_QUICK_RECONNECT", "AETHER_EXIT_NODE", "AETHER_PSIPHON",
  "AETHER_TOR", "AETHER_DIAL_MODE", "AETHER_FINALMASK"
]);

const UPSTREAM_FLAGS = new Set([
  "--bind", "--config", "--protocol", "--ip", "--scan", "--noize", "--quick-reconnect", "--no-quick-reconnect",
  "--h2", "--http2", "--h3", "--quic", "--tls-verify", "--fragment", "--peer", "--gool-peer", "--wiw-outer", "--mim-outer",
  "--h2-peer", "--psiphon-region", ...Object.values(FAMILY_FLAGS), ...Object.values(PROTOCOL_FLAGS).flat(),
  ...CARRIERS.flatMap((name) => [`--${name}`, `--${name}-bind`])
]);
const UPLINK_FLAGS = new Set(["--exit-node", "--dial-mode", "--finalmask"]);
const OPTION_VALUES = {
  "--protocol": AETHER_PROTOCOLS, "--ip": ["v4", "v6", "both", "dual"],
  "--scan": [...AETHER_SCANS, "verified"], "--exit-node": AETHER_EXIT_NODES, "--dial-mode": AETHER_DIAL_MODES,
  "--psiphon": AETHER_PSIPHON_REGIONS.map((region) => region.toLowerCase())
};
const DOCUMENTED_VALUES = /^[a-z0-9.-]+(?:[ \t]*[|,][ \t]*[a-z0-9.-]+)+$/i;
const documentedValues = (text) => /^\[possible values:[ \t]*([^\]]+)\]/i.exec(text.trim())?.[1]?.trim();

const failure = (code, message = code) => Object.assign(new Error(message), { code });

function capability(field, message) {
  return Object.assign(failure("ERR_TG_AETHER_CAPABILITY", message || `${field} is not supported by this Aether CLI.`), { field });
}

export function validAetherBin(value) {
  return typeof value === "string" && value.length <= 4096 && !/[\x00-\x1f\x7f]/.test(value) && path.isAbsolute(value) &&
    (process.platform !== "win32" || /^[a-z]:[\\/][^:"<>|?*]*$/i.test(value));
}

export function validAetherSocksPort(port) {
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}

function readEndpoint(value, key) {
  if (!value) return "";
  const match = /^(?:\[([a-f0-9:.]+)\]|([0-9.]+)):([1-9][0-9]{0,4})$/i.exec(value);
  const port = Number(match?.[3]);
  if (!match || port > 65535 || (match[1] ? isIP(match[1]) !== 6 : isIP(match[2]) !== 4)) {
    throw new Error(`${key} must be an IPv4:port or [IPv6]:port endpoint.`);
  }
  const host = match[1] ? new URL(`http://[${match[1]}]/`).hostname : match[2];
  return `${host}:${port}`;
}

function validFinalmask(value) {
  const shape = (obj, ...keys) => obj !== null && typeof obj === "object" && !Array.isArray(obj) && Object.keys(obj).every((key) => keys.includes(key));
  const range = (text, max) => {
    const m = typeof text === "string" && /^(0|[1-9][0-9]{0,4})(?:-(0|[1-9][0-9]{0,4}))?$/.exec(text);
    return m && Number(m[2] ?? m[1]) <= max && Number(m[1]) <= Number(m[2] ?? m[1]);
  };
  const list = (a, max, check) => Array.isArray(a) && a.length <= max && a.every(check);
  const uint = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
  if (!shape(value, "tcp", "udp")) return false;
  // PattN's numeric fragment, merge and random-noise presets only; no scripts, custom headers or file-backed settings.
  return (!Object.hasOwn(value, "tcp") || list(value.tcp, 8, (mask) => {
    if (!shape(mask, "type", "settings")) return false;
    const s = mask.settings;
    if (mask.type === "merge") return shape(s, "times", "delayMs", "maxBytes") &&
      uint(s.times, 1000) && uint(s.delayMs, 1000) && uint(s.maxBytes, 65535);
    return mask.type === "fragment" && shape(s, "packets", "length", "interval", "lengths", "delays", "maxSplit") &&
      (s.packets === "tlshello" || range(s.packets, 65535)) &&
      (s.length !== undefined ? range(s.length, 4096) : list(s.lengths, 16, (item) => range(item, 4096)) && s.lengths.length > 0) &&
      (s.lengths === undefined || list(s.lengths, 16, (item) => range(item, 4096))) &&
      (s.interval === undefined || range(s.interval, 1000)) && (s.delays === undefined || list(s.delays, 16, (item) => range(item, 1000))) &&
      (s.maxSplit === undefined || range(s.maxSplit, 128));
  })) && (!Object.hasOwn(value, "udp") || list(value.udp, 8, (mask) => {
    if (!shape(mask, "type", "settings") || mask.type !== "noise") return false;
    const s = mask.settings;
    return shape(s, "reset", "noise") && (s.reset === undefined || range(s.reset, 3600)) && list(s.noise, 32, (item) =>
      shape(item, "rand", "delay") && range(item.rand, 1500) && (item.delay === undefined || range(item.delay, 1000)));
  }));
}

export function loadAetherConfig(env, upstreamFamily = "4") {
  const read = (key, fallback = "") => {
    const raw = env[key] ?? "";
    if (typeof raw !== "string" || /[^\x20-\x7e]/.test(raw)) throw new Error(`${key} must contain printable ASCII only.`);
    return raw.trim() || fallback;
  };
  const choice = (key, allowed, fallback, aliases = {}) => {
    const value = read(key, fallback).toLowerCase();
    const normalized = Object.hasOwn(aliases, value) ? aliases[value] : value;
    if (!allowed.includes(normalized)) throw new Error(`${key} must be one of: ${allowed.map((item) => item || "blank").join(", ")}.`);
    return normalized;
  };
  const bool = (key) => choice(key, ["true", "false"], "false") === "true";

  const aetherBin = read("AETHER_BIN");
  if (aetherBin && !validAetherBin(aetherBin)) throw new Error("AETHER_BIN must be an absolute path to a verified local executable.");
  const stateDir = read("AETHER_STATE_DIR") || path.join(path.dirname(path.resolve(read("ENV_FILE", ".env"))), ".aether");
  const aetherStateDir = validAetherBin(stateDir) ? path.resolve(stateDir) : "";
  if (!aetherStateDir || path.dirname(aetherStateDir) === aetherStateDir) throw new Error("AETHER_STATE_DIR must be an absolute local directory path below the filesystem root.");
  const rawPort = read("AETHER_SOCKS_PORT");
  const aetherSocksPort = Number(rawPort);
  if (rawPort && (!/^[1-9][0-9]{3,4}$/.test(rawPort) || !validAetherSocksPort(aetherSocksPort))) {
    throw new Error("AETHER_SOCKS_PORT must be a loopback port between 1024 and 65535.");
  }
  const cliStyle = choice("AETHER_CLI_STYLE", AETHER_CLI_STYLES, "auto", { pattn: "pattng" });
  const protocol = choice("AETHER_PROTOCOL", AETHER_PROTOCOLS, "masque");
  const scan = choice("AETHER_SCAN", AETHER_SCANS, "default", { verified: "stealth" });
  const noize = choice("AETHER_NOIZE", AETHER_NOIZE_PROFILES, "auto");
  const fragment = bool("AETHER_FRAGMENT");
  const quickReconnect = bool("AETHER_QUICK_RECONNECT");
  const peer = readEndpoint(read("AETHER_PEER"), "AETHER_PEER");
  const goolPeer = readEndpoint(read("AETHER_GOOL_PEER"), "AETHER_GOOL_PEER");
  if (goolPeer && protocol !== "gool") throw new Error("AETHER_GOOL_PEER requires AETHER_PROTOCOL=gool.");
  const tor = bool("AETHER_TOR");
  const psiphon = choice("AETHER_PSIPHON", AETHER_PSIPHON_REGIONS, "off",
    Object.fromEntries(AETHER_PSIPHON_REGIONS.slice(2).map((region) => [region.toLowerCase(), region])));
  const exitNode = choice("AETHER_EXIT_NODE", AETHER_EXIT_NODES, "freedom");
  const dialMode = choice("AETHER_DIAL_MODE", AETHER_DIAL_MODES, "", { default: "" });
  let finalmask = read("AETHER_FINALMASK");
  if (finalmask) {
    try {
      if (finalmask.length > FINALMASK_LIMIT) throw new Error();
      const parsed = JSON.parse(finalmask);
      if (!validFinalmask(parsed)) throw new Error();
      finalmask = JSON.stringify(parsed);
    } catch {
      throw new Error(`AETHER_FINALMASK must be a JSON object of at most ${FINALMASK_LIMIT} characters containing only supported numeric fragment, merge, or random-noise masks.`);
    }
  }
  const family = String(upstreamFamily);
  if (!Object.hasOwn(FAMILY_FLAGS, family)) throw new Error("Aether requires UPSTREAM_FAMILY to be 4, 6, or auto.");
  const aetherProfile = Object.freeze({ cliStyle, protocol, scan, noize, fragment, family, peer, goolPeer, quickReconnect, exitNode, psiphon, tor, dialMode, finalmask });
  profiles.add(aetherProfile);
  return { aetherBin, aetherSocksPort, aetherStateDir, aetherProfile, aether: aetherBin || aetherSocksPort ? aetherProfile : null };
}

export function aetherEnv(cfg) {
  const { cliStyle, protocol, scan, noize, fragment, peer, goolPeer, quickReconnect, exitNode, psiphon, tor, dialMode, finalmask } = cfg.aetherProfile;
  return {
    AETHER_BIN: cfg.aetherBin, AETHER_SOCKS_PORT: cfg.aetherSocksPort ? String(cfg.aetherSocksPort) : "", AETHER_STATE_DIR: cfg.aetherStateDir,
    AETHER_CLI_STYLE: cliStyle, AETHER_PROTOCOL: protocol, AETHER_SCAN: scan, AETHER_NOIZE: noize, AETHER_FRAGMENT: String(fragment),
    AETHER_PEER: peer, AETHER_GOOL_PEER: goolPeer, AETHER_QUICK_RECONNECT: String(quickReconnect), AETHER_EXIT_NODE: exitNode,
    AETHER_PSIPHON: psiphon, AETHER_TOR: String(tor), AETHER_DIAL_MODE: dialMode, AETHER_FINALMASK: finalmask
  };
}

export function aetherExecutableIdentity(bin) {
  if (!bin) throw failure("ERR_TG_AETHER_MISSING");
  if (process.getuid?.() === 0 || process.geteuid?.() === 0) throw failure("ERR_TG_AETHER_ROOT");
  try {
    if (!validAetherBin(bin)) throw new Error();
    const stat = fs.statSync(bin, { bigint: true });
    if (!stat.isFile() || stat.mode & 0o6000n) throw new Error();
    fs.accessSync(bin, fs.constants.X_OK);
    return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
  } catch {
    throw failure("ERR_TG_AETHER_EXECUTABLE");
  }
}

export function aetherChildCommand(bin, args) {
  if (process.platform !== "linux") return [bin, args];
  try {
    if (/^NoNewPrivs:[ \t]+1$/m.test(fs.readFileSync("/proc/thread-self/status", "utf8"))) return [bin, args];
  } catch {}
  try {
    const stat = fs.lstatSync(SETPRIV);
    if (!stat.isFile() || stat.uid !== 0 || (stat.mode & 0o6022)) throw new Error();
    fs.accessSync(SETPRIV, fs.constants.X_OK);
  } catch {
    throw failure("ERR_TG_AETHER_SANDBOX");
  }
  return [SETPRIV, ["--no-new-privs", "--", bin, ...args]];
}

export function aetherChildOptions(directory) {
  const env = { HOME: directory, TMPDIR: directory };
  if (process.platform === "win32") {
    Object.assign(env, { USERPROFILE: directory, TEMP: directory, TMP: directory });
    for (const key of ["SystemRoot", "WINDIR"]) if (validAetherBin(process.env[key])) env[key] = process.env[key];
  }
  return { cwd: directory, env, shell: false, windowsHide: true };
}

function parseHelp(stdout, stderr) {
  const text = `${stdout}\n${stderr}`.replace(/\x1b\[[0-9;]*m/g, "");
  if (!/^Aether\b/im.test(text) && !/^\s*(?:Usage:\s*)?aether\s+\[OPTIONS\]/im.test(text)) {
    throw failure("ERR_TG_AETHER_CLI", "The executable did not identify itself as Aether.");
  }
  const flags = new Set();
  const valueHints = new Map();
  const valueFlags = new Set();
  let declared = [];
  for (const line of text.split(/\r?\n/)) {
    const option = /^[ \t]{0,12}((?:--[a-z0-9]+(?:-[a-z0-9]+)*|-[a-z0-9])(?:[ \t]*[,/][ \t]*(?:--[a-z0-9]+(?:-[a-z0-9]+)*|-[a-z0-9]))*)(?=$|[ \t=<\[])/.exec(line);
    let documented = documentedValues(line);
    let metavar;
    if (option) {
      declared = option[1].split(/[,/]/).map((alias) => alias.trim());
      const hint = line.slice(option[0].length);
      const argument = /^[ \t]*(?:=[ \t]*)?(?:<([^<>]+)>|\[([a-z0-9_.|,-]+)\])|^ ([A-Z][A-Z_-]+)\b/.exec(hint);
      metavar = (argument?.[1] ?? argument?.[2] ?? argument?.[3])?.trim();
      const tail = hint.slice(argument?.[0].length ?? 0).trim();
      documented = documentedValues(tail) || (DOCUMENTED_VALUES.test(metavar ?? "") ? metavar : DOCUMENTED_VALUES.test(tail) ? tail : undefined);
      for (const flag of declared) {
        if (UPSTREAM_FLAGS.has(flag) || (UPLINK_FLAGS.has(flag) && metavar)) flags.add(flag);
        if (metavar) valueFlags.add(flag);
      }
    } else if (!documented) {
      if (/^\S/.test(line)) declared = [];
      continue;
    }
    for (const flag of declared) {
      if (!flags.has(flag) || !Object.hasOwn(OPTION_VALUES, flag)) continue;
      const allowed = OPTION_VALUES[flag];
      const candidates = documented?.split(/[ \t]*[|,][ \t]*/) ?? (metavar && allowed.includes(metavar.toLowerCase()) ? [metavar] : null);
      if (candidates) valueHints.set(flag, new Map(candidates.filter((value) => allowed.includes(value.toLowerCase())).map((value) => [value.toLowerCase(), value])));
    }
  }
  return { flags, valueHints, valueFlags };
}

async function probeHelp(bin, execHelp) {
  const [file, args] = aetherChildCommand(bin, ["--help"]);
  let directory;
  try {
    directory = fs.mkdtempSync(path.join(fs.realpathSync(tmpdir()), "tg-aether-help-"));
    const options = { ...aetherChildOptions(directory), encoding: "utf8", timeout: HELP_TIMEOUT_MS,
      maxBuffer: HELP_BYTES, killSignal: "SIGKILL" };
    return await new Promise((resolve, reject) => {
      const child = execHelp(file, args, options, (err, stdout, stderr) => {
        if (err || Buffer.byteLength(stdout || "") + Buffer.byteLength(stderr || "") > HELP_BYTES) return reject(new Error());
        try { resolve(parseHelp(stdout || "", stderr || "")); } catch (error) { reject(error); }
      });
      child?.stdin?.on("error", () => {}).end();
    });
  } catch {
    throw failure("ERR_TG_AETHER_CLI", "Could not read supported Aether CLI options from --help.");
  } finally {
    if (directory) try { fs.rmSync(directory, { recursive: true, force: true }); } catch {}
  }
}

export async function inspectAetherCli(bin, requestedStyle = "auto", { execHelp = execFile } = {}) {
  const identity = aetherExecutableIdentity(bin);
  const request = requestedStyle === "pattn" ? "pattng" : requestedStyle;
  if (!AETHER_CLI_STYLES.includes(request)) throw capability("AETHER_CLI_STYLE");
  let entry = helpCache.get(bin);
  if (entry?.identity !== identity || entry.execHelp !== execHelp || entry.expires <= Date.now()) {
    if (pendingHelp >= 4) throw failure("ERR_TG_AETHER_CLI", "Too many Aether CLI checks are pending.");
    helpCache.delete(bin);
    if (helpCache.size >= HELP_CACHE_SIZE) helpCache.delete(helpCache.keys().next().value);
    entry = { identity, execHelp, expires: Infinity };
    const pending = entry;
    pendingHelp++;
    entry.result = probeHelp(bin, execHelp).finally(() => {
      pendingHelp--;
      pending.expires = Date.now() + HELP_TTL_MS;
    });
    helpCache.set(bin, entry);
  }
  const { flags, valueHints, valueFlags } = await entry.result;
  // PattN/PattNG use --protocol/--ip; recent upstream builds advertise both forms.
  const cluvex = Object.values(PROTOCOL_FLAGS).flat().some((flag) => flags.has(flag)) && Object.values(FAMILY_FLAGS).some((flag) => flags.has(flag));
  const pattng = flags.has("--protocol") && flags.has("--ip");
  if (!flags.has("--bind") || !flags.has("--config") || !flags.has("--scan") || !(cluvex || pattng)) {
    throw failure("ERR_TG_AETHER_CLI", "The executable does not advertise a supported Aether CLI.");
  }
  if ((request === "cluvex" && !cluvex) || (request === "pattng" && !pattng)) throw capability("AETHER_CLI_STYLE");
  const carrier = (name) => flags.has(`--${name}`) && flags.has(`--${name}-bind`);
  const cli = Object.freeze({ style: request === "auto" ? cluvex ? "cluvex" : "pattng" : request,
    flags: Object.freeze([...flags].sort()), capabilities: Object.freeze({
      scanOnly: false, tlsVerify: flags.has("--tls-verify"), fragment: flags.has("--fragment"),
      quickReconnect: flags.has("--quick-reconnect"), peer: flags.has("--peer"), goolPeer: flags.has("--gool-peer"),
      tor: carrier("tor"), psiphon: carrier("psiphon"), psiphonRegion: flags.has("--psiphon-region") ||
        AETHER_PSIPHON_REGIONS.slice(2).some((region) => valueHints.get("--psiphon")?.has(region.toLowerCase())),
      mimOuter: flags.has("--mim-outer"), wiwOuter: flags.has("--wiw-outer"), h2Peer: flags.has("--h2-peer"),
      exitNode: flags.has("--exit-node") && (!valueHints.has("--exit-node") || valueHints.get("--exit-node").has("custom")),
      dialMode: flags.has("--dial-mode") && (!valueHints.has("--dial-mode") || valueHints.get("--dial-mode").has("oob.0")),
      finalmask: flags.has("--finalmask")
    }) });
  cliDetails.set(cli.flags, { flags, valueHints, valueFlags, style: cli.style });
  return cli;
}

function aetherCarriers(profile) {
  return CARRIERS.filter((name) => name === profile.exitNode || (name === "tor" ? profile.tor : profile.psiphon !== "off"));
}

export function aetherAuxListeners(profile) {
  const exit = CARRIERS.includes(profile.exitNode) ? profile.exitNode : "freedom";
  return ["freedom", ...aetherCarriers(profile)].filter((name) => name !== exit).map((name) => name === "freedom" ? "--bind" : `--${name}-bind`);
}

export function buildAetherArgs(profile, { port, configPath, cli, auxPorts } = {}) {
  if (!profiles.has(profile)) throw new Error("An already parsed Aether profile is required.");
  if (!validAetherSocksPort(port)) throw new Error("Invalid Aether SOCKS port.");
  if (!validAetherBin(configPath)) throw new Error("An absolute Aether state file path is required.");
  const details = cli == null
    ? { flags: UPSTREAM_FLAGS, valueHints: new Map([["--scan", new Set(["verified", ...AETHER_SCANS.slice(1)])]]), valueFlags: new Set(),
      style: profile.cliStyle === "auto" ? "cluvex" : profile.cliStyle }
    : cliDetails.get(cli.flags);
  if (!details || (cli && cli.style !== details.style) || (profile.cliStyle !== "auto" && details.style !== profile.cliStyle)) {
    throw capability("AETHER_CLI_STYLE");
  }
  const aux = aetherAuxListeners(profile);
  auxPorts ??= aux.map((_, i) => 1024 + ((port - 1024 + i + 1) % (65536 - 1024)));
  if (!Array.isArray(auxPorts) || auxPorts.length !== aux.length || [...auxPorts].some((item) => !validAetherSocksPort(item)) || new Set([port, ...auxPorts]).size !== aux.length + 1) {
    throw new Error("Invalid Aether auxiliary SOCKS ports.");
  }
  const bind = (flag) => `${AETHER_LOOPBACK}:${auxPorts[aux.indexOf(flag)] ?? port}`;
  const { flags, valueHints, valueFlags } = details;
  const advertises = (option, value) => !valueHints.has(option) || valueHints.get(option).has(value);
  const args = [];
  const add = (option, field, ...values) => {
    const flag = (Array.isArray(option) ? option : [option]).find((item) => flags.has(item));
    if (!flag) throw capability(field);
    args.push(flag, ...values);
  };
  add("--bind", "AETHER_SOCKS_PORT", bind("--bind"));
  add("--config", "AETHER_STATE_DIR", configPath);
  const { protocol, family, scan, noize, fragment, peer, goolPeer, quickReconnect } = profile;
  const namedH2 = details.style === "pattng" && valueHints.get("--protocol")?.has("masque-h2");
  const namedClassic = details.style === "pattng" && valueHints.get("--protocol")?.has("gool-classic");
  if (protocol === "gool" && !namedClassic && !flags.has("--gool-classic") && !flags.has("--gool-peer")) throw capability("AETHER_PROTOCOL");
  if (details.style === "cluvex") {
    add(PROTOCOL_FLAGS[protocol], "AETHER_PROTOCOL");
    add(FAMILY_FLAGS[family], "UPSTREAM_FAMILY");
  } else {
    const word = protocol === "masque-h2" && !namedH2 ? "masque" : protocol === "gool-classic" && !namedClassic ? "gool" : protocol;
    if (!advertises("--protocol", word)) throw capability("AETHER_PROTOCOL");
    add("--protocol", "AETHER_PROTOCOL", word);
    if (protocol === "gool-classic" && !namedClassic) add("--gool-classic", "AETHER_PROTOCOL");
    const ip = family === "auto" && !advertises("--ip", "both") ? "dual" : FAMILY_NAMES[family];
    if (!advertises("--ip", ip)) throw capability("UPSTREAM_FAMILY");
    add("--ip", "UPSTREAM_FAMILY", ip);
  }
  if (quickReconnect) add("--quick-reconnect", "AETHER_QUICK_RECONNECT");
  else if (flags.has("--no-quick-reconnect")) add("--no-quick-reconnect", "AETHER_QUICK_RECONNECT");
  if (MASQUE.includes(protocol)) {
    if (!flags.has("--tls-verify")) throw capability("AETHER_PROTOCOL", "This Aether CLI cannot verify the MASQUE gateway TLS certificate.");
    if (protocol === "masque-h2") {
      if (!namedH2) add(["--h2", "--http2"], "AETHER_PROTOCOL");
    } else if (!namedH2 || flags.has("--h3") || flags.has("--quic")) add(["--h3", "--quic"], "AETHER_PROTOCOL");
    args.push("--tls-verify");
  }
  const scans = valueHints.get("--scan");
  const scanWord = scan === "stealth" ? (scans?.has("verified") ? "verified" : scans?.has("stealth") ? "stealth" : "") :
    scan === "default" && !scans?.has("default") ? "balanced" : scan;
  if (!scanWord || !advertises("--scan", scanWord)) throw capability("AETHER_SCAN");
  add("--scan", "AETHER_SCAN", scanWord);
  if (noize !== "auto") add("--noize", "AETHER_NOIZE", noize);
  if (fragment) add("--fragment", "AETHER_FRAGMENT");
  if (peer) {
    if (protocol === "mim") add("--mim-outer", "AETHER_PEER", peer);
    else if (protocol === "gool-classic") add("--wiw-outer", "AETHER_PEER", peer);
    else if (protocol === "masque-h2" && flags.has("--h2-peer")) {
      if (flags.has("--peer")) add("--peer", "AETHER_PEER", peer);
      add("--h2-peer", "AETHER_PEER", peer);
    } else add("--peer", "AETHER_PEER", peer);
  }
  if (goolPeer) add("--gool-peer", "AETHER_GOOL_PEER", goolPeer);
  const psiphonRegion = profile.psiphon === "off" ? "auto" : profile.psiphon;
  for (const name of aetherCarriers(profile)) {
    const field = `AETHER_${name.toUpperCase()}`;
    if (name === "psiphon" && valueFlags.has("--psiphon")) {
      const word = valueHints.get("--psiphon")?.get(psiphonRegion.toLowerCase());
      if (!word) throw capability(field);
      add("--psiphon", field, word);
    } else add(`--${name}`, field);
    add(`--${name}-bind`, field, bind(`--${name}-bind`));
  }
  if (psiphonRegion !== "auto" && !valueFlags.has("--psiphon")) add("--psiphon-region", "AETHER_PSIPHON", psiphonRegion);
  for (const [flag, field, value] of [["--exit-node", "AETHER_EXIT_NODE", profile.exitNode === "custom" ? "custom" : ""],
    ["--dial-mode", "AETHER_DIAL_MODE", profile.dialMode], ["--finalmask", "AETHER_FINALMASK", profile.finalmask]]) {
    if (!value) continue;
    if (!flags.has(flag) || !advertises(flag, value)) throw capability(field, `${field} requires an Aether CLI that explicitly supports it.`);
    add(flag, field, value);
  }
  return args;
}
