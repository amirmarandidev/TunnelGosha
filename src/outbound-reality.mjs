import { isIP } from "node:net";

const SHARE_LINK = /^vless:\/\/([^@/?#]+)@([^@/?#]+)\?([^#]+)(?:#([A-Za-z0-9._~!$&'()*+,;=:@/?%\-]*))?$/;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const AUTHORITY = /^(\[[a-f0-9:.]+\]|[a-z0-9.-]+)(?::([1-9][0-9]{0,4}))?$/i;
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const FINGERPRINTS = new Set(["chrome", "firefox", "safari"]);
const VISION = "xtls-rprx-vision";
const COMMON_PARAMS = new Set(["type", "security", "encryption", "sni", "fp", "pbk", "sid", "spx", "flow"]);
const TRANSPORT_PARAMS = new Map([
  ["tcp", new Set(["headerType"])],
  ["xhttp", new Set(["path", "host", "mode"])],
  ["grpc", new Set(["serviceName", "authority", "mode"])]
]);
const XHTTP_MODES = new Set(["auto", "packet-up", "stream-up", "stream-one"]);
const SOCKS_TOKEN = /^[A-Za-z0-9._~-]{1,255}$/;
const parsedProfiles = new WeakSet();

function invalidUri(reason) {
  return new Error(`Invalid VLESS-REALITY URI: ${reason}.`);
}

function validPort(port) {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function validDnsName(name) {
  if (typeof name !== "string" || name.length > 253) return false;
  const labels = name.split(".");
  // Reject IPv4 lookalikes rather than treating an ambiguous address as DNS.
  return !/^(?:[0-9]+|0x[0-9a-f]*)$/i.test(labels.at(-1)) && labels.every((label) => DNS_LABEL.test(label));
}

function validDialAddress(address) {
  return typeof address === "string" && !address.includes("%") && (isIP(address) !== 0 || validDnsName(address));
}

function parseAuthority(value) {
  const match = AUTHORITY.exec(value);
  if (!match) return null;
  const [, valueHost, valuePort] = match;
  const bracketed = valueHost.startsWith("[");
  const host = bracketed ? valueHost.slice(1, -1) : valueHost;
  const port = valuePort === undefined ? undefined : Number(valuePort);
  if ((bracketed ? isIP(host) !== 6 : !validDialAddress(host)) || (port !== undefined && !validPort(port))) return null;
  return { host, port };
}

function decodeValue(raw) {
  let value;
  try {
    value = decodeURIComponent(raw);
  } catch {
    throw invalidUri("malformed percent encoding");
  }
  if (/[\x00-\x1f\x7f-\x9f]/.test(value)) throw invalidUri("unexpected control character");
  return value;
}

function validPath(path) {
  return path.length <= 1024 && /^\/[a-z0-9._~/\-]*$/i.test(path) && !path.includes("//") &&
    !path.split("/").some((segment) => segment === "." || segment === "..");
}

export function parseRealityUrl(raw) {
  // Parse the share-link grammar before any URL API can normalize its authority or discard syntax.
  const uri = typeof raw === "string" && raw.length <= 4096 && !/[^\x21-\x7e]|\\/.test(raw) && SHARE_LINK.exec(raw);
  if (!uri) throw invalidUri("expected a VLESS share link");
  const [, valueId, endpoint, query, label] = uri;
  const id = decodeValue(valueId);
  if (!UUID.test(id)) throw invalidUri("invalid UUID");
  const authority = parseAuthority(endpoint);
  if (!authority?.port) throw invalidUri("invalid dial address or port");
  const { host, port } = authority;
  if (label !== undefined) decodeValue(label);

  const params = new Map();
  for (const pair of query.split("&")) {
    const equals = pair.indexOf("=");
    if (equals <= 0) throw invalidUri("expected named parameters with values");
    const name = pair.slice(0, equals);
    if (params.has(name)) throw invalidUri("duplicate parameter");
    params.set(name, decodeValue(pair.slice(equals + 1)));
  }

  const type = params.get("type") ?? "tcp";
  const allowed = TRANSPORT_PARAMS.get(type);
  if (!allowed) throw invalidUri("unsupported transport");
  if ([...params.keys()].some((name) => !COMMON_PARAMS.has(name) && !allowed.has(name))) {
    throw invalidUri("unsupported parameter for this transport");
  }
  if (params.get("security") !== "reality" || (params.get("encryption") ?? "none") !== "none") {
    throw invalidUri("expected REALITY security and VLESS encryption none");
  }

  const serverName = params.get("sni") ?? host;
  if (!validDnsName(serverName)) throw invalidUri("SNI must be a DNS name");
  const fingerprint = params.get("fp");
  if (!FINGERPRINTS.has(fingerprint)) throw invalidUri("unsupported or missing fingerprint");
  const publicKey = params.get("pbk");
  if (!publicKey || !/^[A-Za-z0-9_-]{43}$/.test(publicKey) ||
      Buffer.from(publicKey, "base64url").toString("base64url") !== publicKey) {
    throw invalidUri("invalid X25519 key");
  }
  const shortId = params.get("sid") ?? "";
  if (!/^(?:[a-f0-9]{2}){0,8}$/i.test(shortId)) throw invalidUri("invalid short ID");
  const spiderX = params.get("spx") || "/";
  if (!validPath(spiderX)) throw invalidUri("invalid spider path");
  const flow = params.get("flow") ?? "";
  if (flow !== "" && (type !== "tcp" || flow !== VISION)) throw invalidUri("unsupported flow for this transport");

  let transportSettings;
  if (type === "tcp") {
    if ((params.get("headerType") ?? "none") !== "none") throw invalidUri("unsupported TCP header type");
  } else if (type === "xhttp") {
    const path = params.get("path") ?? "/";
    const mode = params.get("mode") ?? "auto";
    const httpHost = params.get("host");
    if (!validPath(path)) throw invalidUri("invalid XHTTP path");
    if (!XHTTP_MODES.has(mode)) throw invalidUri("unsupported XHTTP mode");
    if (httpHost && !parseAuthority(httpHost)) throw invalidUri("invalid XHTTP host");
    transportSettings = Object.freeze({ path, mode, ...(httpHost ? { host: httpHost } : {}) });
  } else {
    const serviceName = params.get("serviceName");
    const mode = params.get("mode") ?? "gun";
    // gRPC otherwise derives its HTTP/2 authority from the dial endpoint, which can be pinned later.
    const grpcAuthority = params.get("authority") || endpoint;
    if (!serviceName || serviceName.length > 128 ||
        !(/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(serviceName) ||
          (validPath(serviceName) && serviceName.indexOf("/", 1) > 1 && !serviceName.endsWith("/")))) {
      throw invalidUri("invalid gRPC service name");
    }
    if (mode !== "gun" && mode !== "multi") throw invalidUri("unsupported gRPC mode");
    if (!parseAuthority(grpcAuthority)) throw invalidUri("invalid gRPC authority");
    transportSettings = Object.freeze({ serviceName, multiMode: mode === "multi", authority: grpcAuthority });
  }

  const profile = Object.freeze({ host, port, id: id.toLowerCase(), network: type === "tcp" ? "raw" : type,
    serverName, fingerprint, publicKey, shortId: shortId.toLowerCase(), spiderX, flow,
    ...(transportSettings ? { transportSettings } : {}) });
  parsedProfiles.add(profile);
  return profile;
}

// Accept a validated profile from parseRealityUrl, not caller-supplied Xray settings.
export function buildRealityConfig(reality, options = {}) {
  if (!parsedProfiles.has(reality)) throw new Error("An already parsed VLESS-REALITY profile is required.");
  if (!options || typeof options !== "object" || Array.isArray(options) ||
      Object.keys(options).some((key) => !["port", "address", "user", "password"].includes(key))) {
    throw new Error("Invalid VLESS-REALITY config options.");
  }
  const { port, address = reality.host, user, password } = options;
  if (!validPort(port)) throw new Error("Invalid VLESS-REALITY SOCKS port.");
  if (!validDialAddress(address)) throw new Error("Invalid VLESS-REALITY dial address.");
  const auth = user !== undefined || password !== undefined;
  if (auth && (typeof user !== "string" || typeof password !== "string" ||
      !SOCKS_TOKEN.test(user) || !SOCKS_TOKEN.test(password))) {
    throw new Error("VLESS-REALITY SOCKS authentication requires a valid user and password.");
  }

  const { id, network, flow, serverName, fingerprint, publicKey, shortId, spiderX, transportSettings } = reality;
  const streamSettings = {
    network, security: "reality",
    realitySettings: { show: false, serverName, fingerprint, password: publicKey, shortId, spiderX }
  };
  if (transportSettings) streamSettings[`${network}Settings`] = { ...transportSettings };

  return {
    log: { loglevel: "none" },
    inbounds: [{ protocol: "socks", listen: "127.0.0.1", port,
      settings: auth ? { auth: "password", udp: false, accounts: [{ user, pass: password }] } : { auth: "noauth", udp: false } }],
    outbounds: [{ protocol: "vless",
      settings: { address, port: reality.port, id, encryption: "none", ...(flow ? { flow } : {}) },
      streamSettings }]
  };
}
