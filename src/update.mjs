import { createHash, timingSafeEqual } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { installUpdate, readInstallerModules, readPackageVersion, ROOT_FILES } from "./update-install.mjs";
import { compareVersions, createUpdateNetwork, parseUpdateVersion, readUpdateJson, REPO, safeUpdateError, updateError, withUpdateDeadline } from "./update-network.mjs";

const API = "https://api.github.com";
const GITHUB = "https://github.com";
const RAW = "https://raw.githubusercontent.com";
const JSON_TYPE = "application/vnd.github+json";
const METADATA_LIMIT = 256 * 1024;
const FILE_LIMIT = 2 * 1024 * 1024;
const BUNDLE_LIMIT = 16 * 1024 * 1024;
const TAR_LIMIT = 32 * 1024 * 1024;
const SUM_LIMIT = 64 * 1024;
const CHECKSUM_FILE = /(?:^sha(?:1|256|512)sums(?:\.txt)?$|^checksums?(?:\.txt)?$|\.sha(?:1|256|512)(?:sum)?(?:\.txt)?$)/i;
const CHECKSUM_HEX = /^[a-f\d]{64}$/i;
const SOURCE_ARCHIVE = /\.(?:tar\.(?:gz|xz|bz2|zst)|tgz|zip)$/;

async function readLatest(network, signal) {
  const body = await network.get(network.latest, { signal, limit: METADATA_LIMIT, accept: JSON_TYPE, sameResource: !network.fixture });
  const release = readUpdateJson(body, "RELEASE");
  const version = parseUpdateVersion(release.tag_name);
  if ((release.draft !== undefined && release.draft !== false) || (release.prerelease !== undefined && release.prerelease !== false) ||
      (release.assets !== undefined && (!Array.isArray(release.assets) || release.assets.length > 64))) throw updateError("RELEASE");
  return { tag: release.tag_name, version, assets: release.assets ?? [], notes: typeof release.body === "string" ? release.body : "" };
}

function assetName(asset) {
  const name = asset?.name;
  if (typeof name !== "string" || !/^[a-z\d][a-z\d_.+-]{0,127}$/i.test(name) || /[\r\n]|\.{2}|\.$/.test(name)) {
    throw updateError("RELEASE");
  }
  return name.toLowerCase();
}

function sha256(body) {
  return createHash("sha256").update(body).digest();
}

function requireDigest(body, digest) {
  if (!timingSafeEqual(sha256(body), Buffer.from(digest, "hex"))) throw updateError("CHECKSUM");
}

function advertisedDigest(asset) {
  if (asset.digest === undefined || asset.digest === null) return null;
  const match = typeof asset.digest === "string" && /^sha256:([a-f\d]{64})$/i.exec(asset.digest);
  if (!match || match[0] !== asset.digest) throw updateError("CHECKSUM");
  return match[1].toLowerCase();
}

function findChecksum(body, asset, specific) {
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(body); }
  catch { throw updateError("CHECKSUM"); }
  if (specific && CHECKSUM_HEX.test(text.trim())) return text.trim().toLowerCase();
  const found = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const standard = /^([a-f\d]{64})[ \t]+\*?(\S+)$/i.exec(line);
    const bsd = /^SHA256 \(([^()]+)\) = ([a-f\d]{64})$/i.exec(line);
    if (!standard && !bsd) throw updateError("CHECKSUM");
    const [name, digest] = standard ? [standard[2], standard[1]] : [bsd[1], bsd[2]];
    if (name.replace(/^\.\//, "") === asset.name) found.add(digest.toLowerCase());
  }
  if (found.size !== 1) throw updateError("CHECKSUM");
  return [...found][0];
}

function checksumInNotes(notes) {
  const values = new Set();
  for (const [, kind, value] of notes.matchAll(/^[ \t*`-]*(SHA-?(?:1|256|512))[*`]*[ \t]*[:=][ \t]*(.+)$/gim)) {
    const digest = value.replace(/^[*`\s]+|[*`\s]+$/g, "");
    if (kind.replace("-", "").toLowerCase() !== "sha256" || !CHECKSUM_HEX.test(digest)) throw updateError("CHECKSUM");
    values.add(digest.toLowerCase());
  }
  if (values.size > 1) throw updateError("CHECKSUM");
  return [...values][0];
}

function readTar(body, signal) {
  const fail = () => updateError("BUNDLE");
  let tar;
  try { tar = gunzipSync(body, { maxOutputLength: TAR_LIMIT }); }
  catch { throw fail(); }
  const files = new Map();
  const entries = new Map();
  const string = (bytes) => {
    const end = bytes.indexOf(0);
    if (end === -1) return bytes.toString("latin1");
    if (bytes.subarray(end).some(Boolean)) throw fail();
    return bytes.subarray(0, end).toString("latin1");
  };
  const octal = (bytes) => {
    const value = bytes.toString("latin1").replace(/^[ ]+|[ \0]+$/g, "");
    if (!/^[0-7]{1,12}$/.test(value)) throw fail();
    return Number.parseInt(value, 8);
  };
  let globalComment = false;
  for (let offset = 0; offset + 512 <= tar.length;) {
    signal.throwIfAborted();
    const entry = tar.subarray(offset, offset + 512);
    const at = offset + 512;
    if (!entry.some(Boolean)) {
      if (offset + 1024 > tar.length || tar.length % 512 || tar.subarray(offset).some(Boolean)) throw fail();
      for (const name of entries.keys()) {
        for (let end = name.indexOf("/"); end !== -1; end = name.indexOf("/", end + 1)) {
          const parent = entries.get(name.slice(0, end));
          if (parent !== undefined && parent !== 53) throw fail();
        }
      }
      return files;
    }
    if (entries.size >= 1024 || entry.subarray(257, 262).toString("latin1") !== "ustar") throw fail();
    const sum = entry.reduce((total, byte, i) => total + (i >= 148 && i < 156 ? 32 : byte), 0);
    if (octal(entry.subarray(148, 156)) !== sum) throw fail();
    const size = octal(entry.subarray(124, 136));
    if (at + size > tar.length || size > FILE_LIMIT) throw fail();
    offset = at + Math.ceil(size / 512) * 512;
    const payload = tar.subarray(at, at + size);
    const type = entry[156];
    if (type === 103) {
      // Git archive may include a single global POSIX comment with the commit ID.
      const text = payload.toString("latin1");
      const match = /^(\d+) comment=[a-f\d]{40}\n$/.exec(text);
      if (globalComment || entries.size || !match || match[0] !== text || Number(match[1]) !== size) throw fail();
      globalComment = true;
      continue;
    }
    const prefix = string(entry.subarray(345, 500));
    const rawName = (prefix ? `${prefix}/` : "") + string(entry.subarray(0, 100));
    const name = type === 53 ? rawName.replace(/\/$/, "") : rawName;
    const key = name.toLowerCase();
    if (!name || name.length > 256 || name.split("/").some((part) => !/^[a-z\d_.+-]+$/i.test(part) || part === "." || part === "..") ||
        entries.has(key) || (type !== 0 && type !== 48 && type !== 53)) throw fail();
    entries.set(key, type);
    if (type === 53) {
      if (size) throw fail();
    } else {
      files.set(name, payload);
    }
  }
  throw fail();
}

async function bundleFiles(network, release, signal) {
  const assets = new Map();
  for (const asset of release.assets) {
    const name = assetName(asset);
    if (assets.has(name)) throw updateError("RELEASE");
    assets.set(name, asset);
  }
  const sources = [...assets].filter(([name]) => SOURCE_ARCHIVE.test(name));
  const bundles = sources.filter(([name]) => /\.(?:tar\.gz|tgz)$/.test(name));
  const standard = bundles.filter(([name]) => {
    const stem = name.replace(/\.(?:tar\.gz|tgz)$/, "");
    return ["tunnelgosha", `tunnelgosha-${release.tag.toLowerCase()}`, `tunnelgosha-${release.version.text.toLowerCase()}`].includes(stem);
  });
  const candidates = standard.length ? standard : bundles;
  const anyChecksums = [...assets.keys()].some((name) => CHECKSUM_FILE.test(name));
  const notesDigest = checksumInNotes(release.notes);
  if (candidates.length !== 1) {
    if (anyChecksums || notesDigest || sources.some(([, item]) => item.digest != null)) throw updateError("CHECKSUM");
    return null;
  }
  const [name, archive] = candidates[0];
  const checksumAssets = [...assets].filter(([filename]) =>
    CHECKSUM_FILE.test(filename) && (!filename.includes(".sha") || filename.startsWith(`${name}.sha`)));
  const archiveDigest = advertisedDigest(archive);
  const checked = archiveDigest !== null || notesDigest !== undefined || checksumAssets.length > 0;
  if (!checked && (anyChecksums || sources.some(([, item]) => item.digest != null))) throw updateError("CHECKSUM");
  const base = `/${REPO}/releases/download/${encodeURIComponent(release.tag)}/`;
  async function download(asset, limit) {
    // The API may serve bytes directly, avoiding GitHub's browser download redirect to an unapproved CDN.
    if (Number.isSafeInteger(asset.id) && asset.id > 0) {
      try {
        return await network.get(network.endpoint(API, `/repos/${REPO}/releases/assets/${asset.id}`), { signal, limit, rejectJson: true });
      } catch (error) {
        if (error.code !== "ERR_TG_UPDATE_HTTP" && error.code !== "ERR_TG_UPDATE_ORIGIN") throw error;
      }
    }
    return network.get(network.endpoint(GITHUB, base + encodeURIComponent(asset.name)), { signal, limit });
  }
  let body;
  try {
    const expected = new Set([archiveDigest, notesDigest].filter(Boolean));
    for (const [filename, asset] of checksumAssets) {
      if (/(?:^sha(?:1|512)sums(?:\.txt)?$|\.sha(?:1|512)(?:sum)?(?:\.txt)?$)/.test(filename)) throw updateError("CHECKSUM");
      const contents = await download(asset, SUM_LIMIT);
      const digest = advertisedDigest(asset);
      if (digest) requireDigest(contents, digest);
      expected.add(findChecksum(contents, archive, filename.startsWith(`${name}.sha`)));
    }
    if (expected.size > 1) throw updateError("CHECKSUM");
    body = await download(archive, BUNDLE_LIMIT);
    if (expected.size) requireDigest(body, [...expected][0]);
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    if (checked) throw updateError("CHECKSUM");
    if (error.code === "ERR_TG_UPDATE_ORIGIN") return null;
    throw error;
  }
  const files = readTar(body, signal);
  const roots = [...files.keys()].filter((name) => /^(?:[^/]+\/)?install\.sh$/.test(name));
  if (roots.length !== 1) throw updateError("BUNDLE");
  const prefix = roots[0].slice(0, -"install.sh".length);
  if (prefix && [...files.keys()].some((file) => !file.startsWith(prefix))) throw updateError("BUNDLE");
  const modules = readInstallerModules(files.get(roots[0]));
  return new Map([
    ...ROOT_FILES.map((file) => [file, files.get(prefix + file)]),
    ...modules.map((file) => [file, files.get(`${prefix}src/${file}`)])
  ]);
}

async function pinnedFiles(network, release, signal) {
  const get = (pathname) => network.get(network.endpoint(API, `/repos/${REPO}/git/${pathname}`), {
    signal, limit: METADATA_LIMIT, accept: JSON_TYPE, sameResource: true
  });
  const ref = readUpdateJson(await get(`ref/tags/${encodeURIComponent(release.tag)}`), "TAG");
  if (ref.ref !== `refs/tags/${release.tag}`) throw updateError("TAG");
  const visited = new Set();
  let object = ref.object;
  let commit;
  for (;;) {
    if (typeof object?.sha !== "string" || object.sha.length !== 40 || !/^[a-f\d]+$/.test(object.sha) || visited.has(object.sha)) {
      throw updateError("TAG");
    }
    if (object.type === "commit") {
      commit = object.sha;
      break;
    }
    if (object.type !== "tag" || visited.size >= 4) throw updateError("TAG");
    visited.add(object.sha);
    const tag = readUpdateJson(await get(`tags/${object.sha}`), "TAG");
    if (tag.sha !== object.sha || (visited.size === 1 && tag.tag !== release.tag)) throw updateError("TAG");
    object = tag.object;
  }

  const files = new Map();
  let total = 0;
  async function add(name, pathname = name) {
    const body = await network.get(network.endpoint(RAW, `/${REPO}/${commit}/${pathname}`), {
      signal, limit: Math.min(FILE_LIMIT, BUNDLE_LIMIT - total), sameResource: true
    });
    total += body.length;
    if (total > BUNDLE_LIMIT) throw updateError("SIZE");
    files.set(name, body);
  }
  await add("install.sh");
  const modules = readInstallerModules(files.get("install.sh"));
  for (const file of ROOT_FILES.filter((name) => name !== "install.sh")) await add(file);
  for (const file of modules) await add(file, `src/${file}`);
  return files;
}

export function createUpdater({ currentVersion, connect, allowHttpInTests, latestUrl, testCa, exchangeForTests, bashPathForTests,
  ttlMs = 300_000, timeoutMs = 12_000, installTimeoutMs = 90_000, lifecycleTimeoutMs = 30_000 } = {}) {
  const version = parseUpdateVersion(currentVersion);
  const network = createUpdateNetwork({ latestUrl, allowHttpInTests, testCa, connect });
  const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  if (!integer(ttlMs, 0, 3_600_000) || !integer(timeoutMs, 1, 60_000) || !integer(installTimeoutMs, 1, 180_000) ||
      !integer(lifecycleTimeoutMs, 1, 60_000) || (exchangeForTests !== undefined && (!network.fixture || typeof exchangeForTests !== "function")) ||
      (bashPathForTests !== undefined && (!network.fixture || typeof bashPathForTests !== "string"))) throw updateError("OPTIONS");

  let cached;
  let pending;
  function check({ force = false } = {}) {
    if (pending) return pending;
    if (!force && cached?.until > performance.now()) return Promise.resolve(cached.result);
    pending = withUpdateDeadline(timeoutMs, async (signal) => {
      const release = await readLatest(network, signal);
      const result = Object.freeze({ currentVersion: version.text, latestVersion: release.version.text,
        updateAvailable: compareVersions(release.version, version) > 0,
        releaseUrl: `${GITHUB}/${REPO}/releases/tag/${encodeURIComponent(release.tag)}` });
      cached = { until: performance.now() + ttlMs, result };
      return result;
    }).catch((error) => { throw safeUpdateError(error, "REQUEST"); }).finally(() => { pending = null; });
    return pending;
  }

  async function install(options = {}) {
    try {
      const { expectedVersion, ...transaction } = options;
      const expected = expectedVersion === undefined ? null : parseUpdateVersion(expectedVersion);
      return await installUpdate({ ...transaction, version, installTimeoutMs, lifecycleTimeoutMs, exchangeForTests, bashPathForTests,
        async load(signal) {
          // Never activate a cached release selection, and check again inside the local transaction lock.
          const release = await readLatest(network, signal);
          if (expected && expected.text !== release.version.text) throw updateError("STALE");
          if (compareVersions(release.version, version) <= 0) throw updateError("CURRENT");
          // GitHub's automatic tarball redirects to codeload, which is not authorized here.
          const files = await bundleFiles(network, release, signal) ?? await pinnedFiles(network, release, signal);
          const server = files.get("server.mjs")?.toString("utf8");
          const declarations = server && [...server.matchAll(/^[ \t]*export[ \t]+const[ \t]+VERSION[ \t]*=[ \t]*(["'])([^\r\n"']+)\1[ \t]*;?[ \t]*(?:\/\/[^\r\n]*)?\r?$/gm)];
          if ([...files.values()].some((body) => !body?.length) || files.get("vazirmatn.woff2")?.subarray(0, 4).toString("latin1") !== "wOF2" ||
              readPackageVersion(files.get("package.json"), "BUNDLE").text !== release.version.text ||
              declarations?.length !== 1 || declarations[0][2] !== release.version.text) {
            throw updateError("BUNDLE");
          }
          return { version: release.version, files };
        } });
    } catch (error) {
      throw safeUpdateError(error, "INSTALL");
    }
  }

  return { check, install };
}
