import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, randomBytes, X509Certificate } from "node:crypto";
import {
  chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync,
  readSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";

// The default store is TunnelGosha/local-ca under LocalAppData on Windows, or
// tunnelgosha/local-ca under XDG_CONFIG_HOME (default ~/.config) on Unix.
// An override must be an absolute, dedicated local directory with no symlink
// components. Windows inherits ACLs from the per-user profile or chosen parent.
const WINDOWS = process.platform === "win32";
const CA_NAME = "TunnelGosha Local CA";
const LOCK = ".initializing";
const CERT = "cert.pem";
const KEY = "key.pem";
const DAY_MS = 86_400_000;
const LEAF_DAYS = 90;
const ROOT_DAYS = 3650;
const SERVER_AUTH = "1.3.6.1.5.5.7.3.1";
const LSTAT_OPTIONS = { throwIfNoEntry: false };
const MESSAGES = {
  DOMAIN: "PUBLIC_DOMAIN must be a single DNS hostname.",
  DIRECTORY: "The local CA directory must be an absolute local path.",
  MISSING: "Local CA material has not been initialized.",
  STATE: "Local CA storage or certificate state is invalid or unsafe.",
  BUSY: "Local CA initialization is locked.",
  VALIDITY: "A local CA certificate is expired or not yet valid.",
  EXPIRING: "The local CA expires too soon to issue a leaf certificate.",
  OPENSSL: "Local CA generation failed. OpenSSL 1.1.1 or newer must be on PATH."
};

class LocalCaError extends Error {
  constructor(reason) {
    super(MESSAGES[reason]);
    this.code = `ERR_TG_LOCAL_CA_${reason}`;
  }
}

function requireState(condition) {
  if (!condition) throw new LocalCaError("STATE");
}

function dnsName(domain) {
  if (typeof domain !== "string" || domain.length > 254 || /[^a-z0-9.-]/i.test(domain)) {
    throw new LocalCaError("DOMAIN");
  }
  const name = domain.toLowerCase().replace(/\.$/, "");
  const labels = name.split(".");
  if (name.length > 253 || labels.length < 2 || /^(?:\d+|0x[0-9a-f]*)$/.test(labels.at(-1)) ||
      !labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new LocalCaError("DOMAIN");
  }
  return name;
}

function absoluteLocalPath(value) {
  return typeof value === "string" && !value.includes("\0") && isAbsolute(value) &&
    (!WINDOWS || /^[a-z]:[\\/]/i.test(value));
}

function storePath(directory) {
  if (directory === undefined) {
    let base = WINDOWS ? process.env.LOCALAPPDATA : process.env.XDG_CONFIG_HOME;
    if (!absoluteLocalPath(base)) {
      const home = homedir();
      if (!absoluteLocalPath(home)) throw new LocalCaError("DIRECTORY");
      base = WINDOWS ? join(home, "AppData", "Local") : join(home, ".config");
    }
    directory = join(base, WINDOWS ? "TunnelGosha" : "tunnelgosha", "local-ca");
  }
  if (!absoluteLocalPath(directory)) throw new LocalCaError("DIRECTORY");
  const path = resolve(directory);
  if (dirname(path) === path) throw new LocalCaError("DIRECTORY");
  return path;
}

function isPrivate(stat) {
  return WINDOWS || (stat.uid === process.geteuid() && (stat.mode & 0o077) === 0);
}

function checkStore(path, create, privateStore = true) {
  const parent = dirname(path);
  if (parent !== path && !checkStore(parent, create, false)) return false;
  let stat = lstatSync(path, LSTAT_OPTIONS);
  if (!stat && create) {
    try {
      mkdirSync(path, { mode: 0o700 });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    stat = lstatSync(path);
  }
  if (!stat) return false;
  requireState(stat.isDirectory());
  if (privateStore) {
    requireState(isPrivate(stat));
  } else if (!WINDOWS) {
    // A sticky directory such as /tmp is safe if its owner is trusted too.
    requireState((stat.uid === 0 || stat.uid === process.geteuid()) &&
      ((stat.mode & 0o022) === 0 || (stat.mode & 0o1000) !== 0));
  }
  return true;
}

function hasPair(path, required = true) {
  const stat = lstatSync(path, LSTAT_OPTIONS);
  if (stat) requireState(stat.isDirectory() && isPrivate(stat));
  else if (required) throw new LocalCaError("MISSING");
  return Boolean(stat);
}

function readPem(path) {
  const safeFile = (stat) => stat?.isFile() && stat.nlink === 1 && isPrivate(stat) &&
    stat.size > 0 && stat.size <= 16_384;
  const before = lstatSync(path, LSTAT_OPTIONS);
  requireState(safeFile(before));
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd);
    requireState(safeFile(stat) && stat.dev === before.dev && stat.ino === before.ino);
    const data = Buffer.alloc(stat.size + 1);
    let size = 0;
    while (size < data.length) {
      const bytes = readSync(fd, data, size, data.length - size, null);
      if (bytes === 0) break;
      size += bytes;
    }
    requireState(size === stat.size);
    return data.toString("utf8", 0, size);
  } finally {
    closeSync(fd);
  }
}

function readCertificate(path) {
  const pem = readPem(join(path, CERT));
  const cert = new X509Certificate(pem);
  requireState(pem.replace(/\r\n/g, "\n").trim() === cert.toString().trim());
  const now = Date.now();
  if (!(Date.parse(cert.validFrom) <= now && now < Date.parse(cert.validTo))) {
    throw new LocalCaError("VALIDITY");
  }
  return cert;
}

function readKey(path, cert, ca) {
  const pem = readPem(join(path, KEY));
  const key = createPrivateKey(pem);
  requireState(cert.checkPrivateKey(key) && (!ca || !ca.checkPrivateKey(key)) &&
    pem.replace(/\r\n/g, "\n").trim() === key.export({ format: "pem", type: "pkcs8" }).trim());
  return pem;
}

function readRoot(path, withKey = false) {
  const ca = readCertificate(path);
  requireState(ca.ca && ca.subject === `CN=${CA_NAME}` && ca.checkIssued(ca) && ca.verify(ca.publicKey));
  if (withKey) readKey(path, ca);
  return ca;
}

function leafPath(store, name) {
  return join(store, `leaf-${createHash("sha256").update(name).digest("hex")}`);
}

function readLeaf(path, name, ca) {
  const cert = readCertificate(path);
  const usage = cert.keyUsage;
  requireState(!cert.ca && cert.subjectAltName === `DNS:${name}` &&
    usage?.length === 1 && usage[0] === SERVER_AUTH && cert.checkIssued(ca) && cert.verify(ca.publicKey) &&
    Date.parse(cert.validTo) <= Date.parse(ca.validTo));
  return { cert: cert.toString(), key: readKey(path, cert, ca) };
}

function openssl(cwd, args) {
  try {
    execFileSync("openssl", args, {
      cwd, env: { ...process.env, OPENSSL_CONF: "openssl.cnf" },
      shell: false, stdio: "ignore", windowsHide: true, timeout: 60_000
    });
  } catch {
    throw new LocalCaError("OPENSSL");
  }
}

function issuePair(lock, destination, name, ca) {
  const days = ca ? Math.min(LEAF_DAYS, Math.floor((Date.parse(ca.validTo) - Date.now()) / DAY_MS) - 1) : ROOT_DAYS;
  if (days < 1) throw new LocalCaError("EXPIRING");
  const stage = join(lock, "pair");
  mkdirSync(stage, { mode: 0o700 });
  const cn = ca ? (name.length <= 64 ? name : "TunnelGosha Local TLS") : CA_NAME;
  const extensions = ca ? [
    "basicConstraints = critical,CA:FALSE",
    "keyUsage = critical,digitalSignature,keyEncipherment",
    "extendedKeyUsage = serverAuth",
    "subjectKeyIdentifier = hash",
    "authorityKeyIdentifier = keyid:always",
    `subjectAltName = DNS:${name}`
  ] : [
    "basicConstraints = critical,CA:TRUE,pathlen:0",
    "keyUsage = critical,keyCertSign,cRLSign",
    "subjectKeyIdentifier = hash"
  ];
  const config = join(stage, "openssl.cnf");
  writeFileSync(config, ["[req]", "prompt = no", "distinguished_name = dn", "[dn]", `CN = ${cn}`,
    "[ext]", ...extensions, ""].join("\n"), { mode: 0o600, flag: "wx" });
  const request = ["req", "-new", "-newkey", ca ? "rsa:2048" : "rsa:3072", "-nodes",
    "-sha256", "-config", "openssl.cnf", "-keyout", KEY];
  const validity = ["-days", String(days), "-set_serial", `0x01${randomBytes(15).toString("hex")}`];
  if (ca) {
    openssl(stage, [...request, "-out", "request.pem"]);
    openssl(stage, ["x509", "-req", "-in", "request.pem", "-CA", `../../root/${CERT}`,
      "-CAkey", `../../root/${KEY}`, "-sha256", "-extfile", "openssl.cnf", "-extensions", "ext",
      ...validity, "-out", CERT]);
    unlinkSync(join(stage, "request.pem"));
  } else {
    openssl(stage, [...request, "-x509", "-extensions", "ext", ...validity, "-out", CERT]);
  }
  unlinkSync(config);
  if (!WINDOWS) {
    chmodSync(join(stage, CERT), 0o600);
    chmodSync(join(stage, KEY), 0o600);
  }
  let root;
  if (ca) readLeaf(stage, name, ca);
  else root = readRoot(stage, true);
  // Publish a complete, validated pair while the exclusive initialization lock is held.
  requireState(!lstatSync(destination, LSTAT_OPTIONS));
  renameSync(stage, destination);
  return root;
}

function withStore(domain, directory, create, action) {
  const name = dnsName(domain);
  try {
    const store = storePath(directory);
    if (!checkStore(store, create)) throw new LocalCaError("MISSING");
    return action(store, name, join(store, "root"));
  } catch (error) {
    // Do not expose native errors, including paths and OpenSSL diagnostics.
    if (error instanceof LocalCaError) throw error;
    throw new LocalCaError("STATE");
  }
}

// Explicit issuance only. Valid pairs are reused; existing pairs are never
// replaced. To reissue a leaf, remove only its leaf-<sha256(normalized name)>
// directory, then initialize again. An expired CA requires deliberate replacement.
// Clear a stale .initializing directory only after confirming no writer is active.
export function initLocalCa(domain, directory) {
  withStore(domain, directory, true, (store, name, root) => {
    const lock = join(store, LOCK);
    try {
      mkdirSync(lock, { mode: 0o700 });
    } catch (error) {
      if (error.code === "EEXIST") throw new LocalCaError("BUSY");
      throw error;
    }
    try {
      const leaf = leafPath(store, name);
      let ca;
      if (hasPair(root, false)) {
        ca = readRoot(root, true);
      } else {
        // A missing root in a nonempty store is not a new installation.
        requireState(readdirSync(store).every((entry) => entry === LOCK));
        ca = issuePair(lock, root);
      }
      if (hasPair(leaf, false)) readLeaf(leaf, name, ca);
      else issuePair(lock, leaf, name, ca);
    } finally {
      rmSync(lock, { recursive: true, force: true });
    }
  });
}

// Read the exact-name leaf as PEM strings. No writes or OpenSSL child process.
export function readLocalTls(domain, directory) {
  return withStore(domain, directory, false, (store, name, root) => {
    const leaf = leafPath(store, name);
    hasPair(root);
    hasPair(leaf);
    return readLeaf(leaf, name, readRoot(root));
  });
}

// Read only the shared public CA certificate, independent of any leaf or key.
export function readLocalCa(domain, directory) {
  return withStore(domain, directory, false, (_store, _name, root) => {
    hasPair(root);
    return readRoot(root).toString();
  });
}
