import { isIP } from "node:net";
import path from "node:path";

const PROTOCOL_FLAGS = Object.freeze({
  masque: "--masque", "masque-h2": "--masque", wg: "--wg", gool: "--gool", "gool-classic": "--gool-classic", mim: "--mim"
});
const FAMILY_FLAGS = Object.freeze({ 4: "-4", 6: "-6", auto: "--dual" });
const MASQUE = ["masque", "masque-h2", "gool", "mim"];
const profiles = new WeakSet();

export const AETHER_LOOPBACK = "127.0.0.1";
export const AETHER_PROTOCOLS = Object.freeze(Object.keys(PROTOCOL_FLAGS));
export const AETHER_SCANS = Object.freeze(["turbo", "balanced", "thorough", "stealth", "ironclad"]);
export const AETHER_NOIZE_PROFILES = Object.freeze(["off", "light", "firewall", "balanced", "gfw", "aggressive"]);

export function validAetherBin(value) {
  return typeof value === "string" && !/[\x00-\x1f\x7f]/.test(value) && path.isAbsolute(value) &&
    (process.platform !== "win32" || /^[a-z]:[\\/][^:]*$/i.test(value));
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

export function loadAetherConfig(env, upstreamFamily = "4") {
  const read = (key, fallback = "") => {
    const raw = env[key] ?? "";
    if (typeof raw !== "string" || /[^\x20-\x7e]/.test(raw)) throw new Error(`${key} must contain printable ASCII only.`);
    return raw.trim() || fallback;
  };
  const choice = (key, allowed, fallback = "") => {
    const value = read(key, fallback).toLowerCase();
    if (value && !allowed.includes(value)) throw new Error(`${key} must be one of: ${allowed.join(", ")}.`);
    return value;
  };
  const bool = (key) => choice(key, ["true", "false"], "false") === "true";

  const aetherBin = read("AETHER_BIN");
  if (aetherBin && !validAetherBin(aetherBin)) throw new Error("AETHER_BIN must be an absolute path to a verified local executable.");
  const rawPort = read("AETHER_SOCKS_PORT");
  const aetherSocksPort = Number(rawPort);
  if (rawPort && (!/^[1-9][0-9]{3,4}$/.test(rawPort) || !validAetherSocksPort(aetherSocksPort))) {
    throw new Error("AETHER_SOCKS_PORT must be a loopback port between 1024 and 65535.");
  }
  const protocol = choice("AETHER_PROTOCOL", AETHER_PROTOCOLS, "masque");
  const scan = choice("AETHER_SCAN", AETHER_SCANS);
  const noize = choice("AETHER_NOIZE", AETHER_NOIZE_PROFILES);
  const fragment = bool("AETHER_FRAGMENT");
  const peer = readEndpoint(read("AETHER_PEER"), "AETHER_PEER");
  const goolPeer = readEndpoint(read("AETHER_GOOL_PEER"), "AETHER_GOOL_PEER");
  if (peer && protocol === "mim") throw new Error("AETHER_PEER is not supported by AETHER_PROTOCOL=mim.");
  if (goolPeer && protocol !== "gool") throw new Error("AETHER_GOOL_PEER requires AETHER_PROTOCOL=gool.");
  const family = String(upstreamFamily);
  if (!aetherBin && !aetherSocksPort) return { aetherBin, aetherSocksPort, aether: null };
  if (!Object.hasOwn(FAMILY_FLAGS, family)) throw new Error("Aether requires UPSTREAM_FAMILY to be 4, 6, or auto.");
  const aether = Object.freeze({ protocol, scan, noize, fragment, family, peer, goolPeer });
  profiles.add(aether);
  return { aetherBin, aetherSocksPort, aether };
}

export function buildAetherArgs(profile, { port, configPath } = {}) {
  if (!profiles.has(profile)) throw new Error("An already parsed Aether profile is required.");
  if (!validAetherSocksPort(port)) throw new Error("Invalid Aether SOCKS port.");
  if (!validAetherBin(configPath)) throw new Error("An absolute Aether state file path is required.");
  const { protocol, family, scan, noize, fragment, peer, goolPeer } = profile;
  const args = ["--bind", `${AETHER_LOOPBACK}:${port}`, "--config", configPath, PROTOCOL_FLAGS[protocol], FAMILY_FLAGS[family],
    "--no-quick-reconnect"];
  if (MASQUE.includes(protocol)) args.push(protocol === "masque-h2" ? "--h2" : "--h3", "--tls-verify");
  if (scan) args.push("--scan", scan);
  if (noize) args.push("--noize", noize);
  if (fragment) args.push("--fragment");
  if (peer) args.push("--peer", peer);
  if (goolPeer) args.push("--gool-peer", goolPeer);
  return args;
}
