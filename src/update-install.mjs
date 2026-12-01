import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { parseUpdateVersion, readUpdateJson, updateError, waitForUpdate, withUpdateDeadline } from "./update-network.mjs";

export const ROOT_FILES = Object.freeze(["install.sh", "tunnelgosha-cli.sh", "package.json"]);
const REQUIRED_MODULES = [
  "server.mjs", "outbound.mjs", "outbound-reality.mjs", "reality-runtime.mjs", "relay.mjs", "relay-websocket.mjs",
  "local-ca.mjs", "scanner.mjs", "scanner-panel.mjs", "panel-icons.mjs", "vazirmatn.woff2", "vazirmatn.OFL.txt",
  "outbound-aether.mjs", "aether-runtime.mjs", "build-seal.mjs", "update.mjs", "update-network.mjs", "update-install.mjs", "update-control.mjs"
];
const LOCAL_FILE_LIMIT = 2 * 1024 * 1024;
const LOCAL_DATA_LIMIT = 64 * 1024 * 1024;
const LINUX = process.platform === "linux";
const MODE_MASK = 0o7777;
const PYTHON = "/usr/bin/python3";
const DIR_FLAGS = constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0);
const EXCHANGE = `import ctypes, os, sys
rename = ctypes.CDLL(None, use_errno=True).renameat2
rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
sys.exit(bool(rename(-100, os.fsencode(sys.argv[1]), -100, os.fsencode(sys.argv[2]), 2)))`;

export function readInstallerModules(body, required = true) {
  let source;
  try { source = new TextDecoder("utf-8", { fatal: true }).decode(body); }
  catch { throw updateError("BUNDLE"); }
  const declarations = [...source.matchAll(/^[ \t]*RELAY_MODULES[ \t]*=/gm)];
  const literal = /^[ \t]*RELAY_MODULES[ \t]*=[ \t]*\(([a-z\d_. \t\r\n-]*)\)[ \t]*(?:#[^\r\n]*)?\r?$/im.exec(source);
  if (declarations.length !== 1 || !literal || declarations[0].index !== literal.index) throw updateError("BUNDLE");
  const names = literal[1].trim().split(/\s+/);
  const lower = names.map((name) => name.toLowerCase());
  if (names.length > 64 || new Set(lower).size !== names.length || names.some((name) =>
    !/^[a-z\d][a-z\d_.-]{0,79}$/i.test(name) || /\.{2}|\.$/.test(name) ||
    /^(?:aux|con|com[0-9]|lpt[0-9]|nul|prn)(?:\.|$)/i.test(name) || ROOT_FILES.includes(name.toLowerCase())) ||
    (required && REQUIRED_MODULES.some((name) => !names.includes(name)))) throw updateError("BUNDLE");
  return names;
}

export function readPackageVersion(body, code) {
  const pkg = readUpdateJson(body, code);
  if (pkg.name !== "tunnelgosha" || pkg.type !== "module" || typeof pkg.version !== "string" || pkg.version.startsWith("v")) {
    throw updateError(code);
  }
  try { return parseUpdateVersion(pkg.version); }
  catch { throw updateError(code); }
}

async function entry(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}

function sameInode(a, b) {
  return Boolean(a && b && a.dev === b.dev && a.ino === b.ino && a.mode === b.mode && a.uid === b.uid && a.gid === b.gid);
}

function sameSnapshot(a, b) {
  return sameInode(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs;
}

async function readLocalFile(file, stat, limit, code) {
  if (!stat?.isFile() || stat.size > limit) throw updateError(code);
  const fd = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    if (!sameSnapshot(stat, await fd.stat())) throw updateError(code);
    const body = Buffer.alloc(stat.size);
    for (let offset = 0; offset < body.length;) {
      const { bytesRead } = await fd.read(body, offset, body.length - offset, offset);
      if (!bytesRead) throw updateError(code);
      offset += bytesRead;
    }
    if (!sameSnapshot(stat, await fd.stat())) throw updateError(code);
    return body;
  } finally {
    await fd.close();
  }
}

async function installedFile(appDir, name) {
  const file = path.join(appDir, name);
  return readLocalFile(file, await entry(file), LOCAL_FILE_LIMIT, "LAYOUT");
}

async function writeFile(file, body, mode, owner) {
  const fd = await fs.open(file, "wx", 0o600);
  try {
    await fd.writeFile(body);
    if (owner && LINUX) {
      const current = await fd.stat();
      if (owner.uid !== current.uid || owner.gid !== current.gid) await fd.chown(owner.uid, owner.gid);
    }
    await fd.chmod(mode);
    await fd.sync();
  } finally {
    await fd.close();
  }
}

async function syncDirectory(dir) {
  if (!LINUX) return;
  const fd = await fs.open(dir, DIR_FLAGS);
  try { await fd.sync(); }
  finally { await fd.close(); }
}

function run(executable, args, signal, code) {
  signal.throwIfAborted();
  const env = process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : { PATH: "/usr/bin:/bin" };
  return new Promise((resolve, reject) => {
    let failed = false;
    const child = spawn(executable, args, { signal, env, stdio: "ignore", windowsHide: true });
    child.on("error", () => { failed = true; });
    child.once("close", (status) => {
      if (signal.aborted) reject(signal.reason);
      else if (failed || status !== 0) reject(updateError(code));
      else resolve();
    });
  });
}

async function writeRelease(dir, files, signal, bash) {
  for (const [name, body] of files) {
    signal.throwIfAborted();
    const file = path.join(dir, name);
    await writeFile(file, body, name.endsWith(".sh") ? 0o755 : 0o644);
    if (/\.(?:mjs|cjs|js)$/i.test(name)) await run(process.execPath, ["--check", "--", file], signal, "SYNTAX");
    else if (/\.sh$/i.test(name)) await run(bash, ["--noprofile", "--norc", "-n", "--", file], signal, "SYNTAX");
  }
}

async function verifyLayout(appDir, parent) {
  const live = await entry(appDir);
  const normalize = (value) => process.platform === "win32" ? value.toLowerCase() : value;
  if (!live?.isDirectory() || appDir === parent || normalize(await fs.realpath(appDir)) !== normalize(appDir) ||
      await entry(path.join(appDir, ".git")) || await entry(path.join(appDir, "src", "server.mjs"))) throw updateError("LAYOUT");
  const uid = LINUX ? process.geteuid() : null;
  if (LINUX && (live.uid !== uid || (live.mode & 0o022))) throw updateError("LAYOUT");
  for (let dir = parent; ; dir = path.dirname(dir)) {
    if (await entry(path.join(dir, ".git"))) throw updateError("LAYOUT");
    if (LINUX) {
      const stat = await fs.lstat(dir);
      if (!stat.isDirectory() || (stat.uid !== uid && stat.uid !== 0) ||
          ((stat.mode & 0o022) && !(stat.uid === 0 && stat.mode & 0o1000))) throw updateError("LAYOUT");
    }
    if (dir === path.dirname(dir)) break;
  }
  if (!(await entry(path.join(appDir, "server.mjs")))?.isFile() ||
      !(await entry(path.join(appDir, "tunnelgosha-cli.sh")))?.isFile()) throw updateError("LAYOUT");
  return live;
}

function safeConfigPath(appDir, file, releaseNames) {
  if (!file) return;
  const relative = path.relative(appDir, path.resolve(file));
  if (relative && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative) &&
      releaseNames.has(relative.split(path.sep)[0].toLowerCase())) throw updateError("CONFIG");
}

async function preserveLocalData(appDir, staged, existing, replaced, live, signal) {
  const snapshots = [];
  let budget = LOCAL_DATA_LIMIT;

  async function copyDirectory(source, destination, relative, depth) {
    if (depth > 16) throw updateError("CONFIG");
    // Pin each source directory before enumerating it, so a mutable config subtree cannot redirect privileged reads.
    const fd = LINUX ? await fs.open(source, DIR_FLAGS) : null;
    try {
      const before = fd ? await fd.stat() : await fs.lstat(source);
      if (!before.isDirectory() || before.dev !== live.dev) throw updateError("CONFIG");
      const fromDir = fd ? `/proc/self/fd/${fd.fd}` : source;
      const directory = await fs.opendir(fromDir);
      for await (const item of directory) {
        signal.throwIfAborted();
        const key = item.name.toLowerCase();
        if (depth === 0 && existing.has(key)) continue;
        if (item.name.includes("\ufffd") || snapshots.length >= 4096 || (depth === 0 && replaced.has(key))) throw updateError("CONFIG");
        const src = path.join(fromDir, item.name);
        const dest = path.join(destination, item.name);
        const subpath = path.join(relative, item.name);
        const stat = await fs.lstat(src);
        if (stat.dev !== live.dev) throw updateError("CONFIG");
        snapshots.push([subpath, stat]);
        if (stat.isDirectory()) {
          await fs.mkdir(dest, { mode: 0o700 });
          await copyDirectory(src, dest, subpath, depth + 1);
          if (LINUX) {
            const target = await fs.lstat(dest);
            if (target.uid !== stat.uid || target.gid !== stat.gid) await fs.chown(dest, stat.uid, stat.gid);
          }
          await fs.chmod(dest, stat.mode & MODE_MASK);
          await syncDirectory(dest);
        } else if (stat.isFile()) {
          const bytes = await readLocalFile(src, stat, budget, "CONFIG");
          budget -= bytes.length;
          await writeFile(dest, bytes, stat.mode & MODE_MASK, stat);
        } else if (stat.isSymbolicLink()) {
          await fs.symlink(await fs.readlink(src), dest);
          if (LINUX) await fs.lchown(dest, stat.uid, stat.gid);
        } else {
          throw updateError("CONFIG");
        }
        if (!sameSnapshot(stat, await entry(src))) throw updateError("CONFIG");
      }
      if (!sameSnapshot(before, fd ? await fd.stat() : await fs.lstat(source))) throw updateError("CONFIG");
      if (depth === 0) snapshots.push(["", before]);
    } finally {
      await fd?.close();
    }
  }

  try {
    await copyDirectory(appDir, staged, "", 0);
    return snapshots;
  } catch (error) {
    signal.throwIfAborted();
    throw updateError("CONFIG");
  }
}

async function assertSnapshot(dir, snapshots) {
  for (const [file, stat] of snapshots) {
    if (!sameSnapshot(stat, await entry(path.join(dir, file)))) throw updateError("CONFIG");
  }
}

async function lifecycle(callback, appDir, version, timeout, external) {
  await withUpdateDeadline(timeout, async (signal) => {
    const result = await waitForUpdate(callback({ appDir, version, signal }), signal);
    if (result === false) throw updateError("ACTIVATION");
  }, external);
}

export async function installUpdate({ appDir, version, envFile, load, quiesce, activate, deactivate, rollback, signal, exchangeForTests, bashPathForTests,
  installTimeoutMs, lifecycleTimeoutMs }) {
  if (typeof appDir !== "string" || !appDir.length || typeof activate !== "function" || typeof rollback !== "function" ||
      (quiesce !== undefined && typeof quiesce !== "function") || (envFile !== undefined && typeof envFile !== "string") ||
      (deactivate !== undefined && typeof deactivate !== "function") ||
      (signal !== undefined && !(signal instanceof AbortSignal))) {
    throw updateError("OPTIONS");
  }
  if (signal?.aborted) throw updateError("CANCELLED");
  if (!exchangeForTests) {
    if (!LINUX) throw updateError("EXCHANGE");
    try { await fs.access(PYTHON, constants.X_OK); }
    catch { throw updateError("EXCHANGE"); }
  }
  appDir = path.resolve(appDir);
  const parent = path.dirname(appDir);
  await verifyLayout(appDir, parent);
  const key = createHash("sha256").update(appDir).digest("hex").slice(0, 16);
  const lock = path.join(parent, `.tunnelgosha-update-${key}.lock`);
  try { await fs.mkdir(lock, { mode: 0o700 }); }
  catch (error) {
    if (error.code === "EEXIST") throw updateError("LOCKED");
    throw updateError("LAYOUT");
  }
  let keep = false;
  let stageRoot;
  let staged;
  let live;
  let candidate;
  let quiesced = false;
  let attempted = false;
  let activating;
  let previousPackage;

  const exchange = () => withUpdateDeadline(10_000, async (signal) => {
    if (exchangeForTests) await waitForUpdate(exchangeForTests(appDir, staged), signal);
    else await run(PYTHON, ["-I", "-S", "-B", "-c", EXCHANGE, appDir, staged], signal, "EXCHANGE");
  });
  async function state() {
    const [atLive, atStage] = await Promise.all([entry(appDir), entry(staged)]);
    if (sameInode(live, atLive) && sameInode(candidate, atStage)) return "previous";
    if (sameInode(candidate, atLive) && sameInode(live, atStage)) return "candidate";
    return "unknown";
  }

  try {
    live = await verifyLayout(appDir, parent);
    previousPackage = await installedFile(appDir, "package.json");
    const installed = readPackageVersion(previousPackage, "LAYOUT");
    if (installed.text !== version.text) throw updateError("STALE");
    const modules = readInstallerModules(await installedFile(appDir, "install.sh"), false);
    const existing = new Set([...ROOT_FILES, ...modules].map((file) => file.toLowerCase()));
    const { release, replaced } = await withUpdateDeadline(installTimeoutMs, async (signal) => {
      const release = await load(signal);
      const replaced = new Set([...release.files.keys()].map((file) => file.toLowerCase()));
      const code = new Set([...existing, ...replaced]);
      const configFile = path.resolve(envFile || path.join(appDir, ".env"));
      safeConfigPath(appDir, configFile, code);
      const resolved = await fs.realpath(configFile).catch((error) => {
        if (error.code !== "ENOENT") throw updateError("CONFIG");
      });
      safeConfigPath(appDir, resolved, code);
      // The outer directory stays owner-only while either release is kept beneath it.
      stageRoot = await fs.mkdtemp(path.join(parent, ".tunnelgosha-stage-"));
      staged = path.join(stageRoot, "app");
      await fs.mkdir(staged, { mode: 0o700 });
      await writeRelease(staged, release.files, signal, bashPathForTests ?? "/bin/bash");
      signal.throwIfAborted();
      return { release, replaced };
    }, signal);
    if (signal?.aborted) throw updateError("CANCELLED");
    if (quiesce) {
      quiesced = true;
      await lifecycle(quiesce, appDir, version.text, lifecycleTimeoutMs, signal);
    }
    const snapshots = await withUpdateDeadline(installTimeoutMs, (signal) => preserveLocalData(appDir, staged, existing, replaced, live, signal), signal);
    if (LINUX && (await fs.lstat(staged)).gid !== live.gid) await fs.chown(staged, live.uid, live.gid);
    await fs.chmod(staged, live.mode & MODE_MASK);
    await syncDirectory(staged);
    candidate = await fs.lstat(staged);
    if (await state() !== "previous") throw updateError("LAYOUT");
    if (!previousPackage.equals(await installedFile(appDir, "package.json"))) throw updateError("STALE");
    if (signal?.aborted) throw updateError("CANCELLED");
    attempted = true;
    await exchange();
    if (await state() !== "candidate") throw updateError("EXCHANGE");
    await Promise.all([syncDirectory(parent), syncDirectory(stageRoot)]);
    await assertSnapshot(staged, snapshots);
    for (const [name, body] of release.files) {
      if (signal?.aborted) throw updateError("CANCELLED");
      if (!body.equals(await installedFile(appDir, name))) throw updateError("BUNDLE");
    }
    activating = release.version.text;
    await lifecycle(activate, appDir, release.version.text, lifecycleTimeoutMs, signal);
    if (await state() !== "candidate" || !release.files.get("package.json").equals(await installedFile(appDir, "package.json")) || signal?.aborted) {
      throw updateError("ACTIVATION");
    }
    return { previousVersion: version.text, version: release.version.text };
  } catch (error) {
    if (!attempted && !quiesced) throw error;
    let swapped = false;
    let stopped = true;
    try {
      if (attempted) {
        const status = await state();
        if (status === "unknown") throw updateError("ROLLBACK");
        if (status === "candidate") {
          swapped = true;
          if (activating && deactivate) {
            try { await lifecycle(deactivate, appDir, activating, lifecycleTimeoutMs); }
            catch { stopped = false; }
          }
          // Probe identities even if the exchange helper exited after completing the syscall.
          await exchange().catch(() => {});
          if (await state() !== "previous") throw updateError("ROLLBACK");
          await Promise.all([syncDirectory(parent), syncDirectory(stageRoot)]);
        }
      }
      if ((swapped || quiesced) && !previousPackage.equals(await installedFile(appDir, "package.json"))) {
        throw updateError("ROLLBACK");
      }
    } catch {
      keep = true;
      throw updateError("ROLLBACK");
    }
    if (swapped || quiesced) {
      try { await lifecycle(rollback, appDir, version.text, lifecycleTimeoutMs); }
      catch { throw updateError("ROLLBACK"); }
      if (!stopped) throw updateError("ROLLBACK");
      throw updateError("ROLLED_BACK");
    }
    if (error.code === "ERR_TG_UPDATE_TIMEOUT") throw error;
    throw updateError("EXCHANGE");
  } finally {
    if (!keep) {
      if (stageRoot) await fs.rm(stageRoot, { recursive: true, force: true }).catch(() => {});
      await fs.rmdir(lock).catch(() => {});
    }
  }
}
