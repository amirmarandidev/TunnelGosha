import { fork, spawn } from "node:child_process";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createUpdater } from "./update.mjs";
import { compareVersions, parseUpdateVersion, safeUpdateError, updateError, waitForUpdate } from "./update-network.mjs";

const SYSTEM_APP_DIR = "/opt/tunnelgosha";
const SYSTEM_ENV_FILE = "/etc/tunnelgosha/.env";
const SYSTEM_UNIT = "tunnelgosha.service";
const HEALTH_MS = 8_000;
const MSG = Object.freeze({ ready: "tg-update:ready", install: "tg-update:install", status: "tg-update:status" });

function validKey(key) {
  return typeof key === "string" && /^[\x21-\x7e]{16,128}$/.test(key) && key === key.trim();
}

function validEndpoint(address, port) {
  return (address === "127.0.0.1" || address === "::1") && Number.isInteger(port) && port >= 1024 && port <= 65535;
}

function failed(reason) {
  return { ok: false, state: "failed", code: safeUpdateError(reason, "INSTALL").code };
}

async function installWith(updaterFactory, current, options) {
  try {
    const result = await updaterFactory({ currentVersion: current.text }).install(options);
    return { ok: true, state: "installed", version: parseUpdateVersion(result.version).text };
  } catch (error) {
    const code = safeUpdateError(error, "INSTALL").code;
    if (code === "ERR_TG_UPDATE_CURRENT") return { ok: true, state: "no-update", version: current.text };
    if (code === "ERR_TG_UPDATE_ROLLED_BACK") return { ok: false, state: "rolled-back", version: current.text, code };
    return { ok: false, state: "failed", code };
  }
}

function ping({ listenHost, listenPort, relayKey }, version, signal) {
  return new Promise((resolve) => {
    const request = http.get({ hostname: listenHost, port: listenPort, path: "/_tg_relay_ping", agent: false, signal,
      headers: { "X-TunnelGosha-Auth": relayKey, Accept: "application/json" } }, (response) => {
      let size = 0;
      const chunks = [];
      response.once("error", () => resolve(false));
      response.once("close", () => resolve(false));
      if (response.statusCode !== 200) return response.destroy();
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > 16 * 1024) response.destroy();
        else chunks.push(chunk);
      });
      response.once("end", () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          resolve(size <= 16 * 1024 && body?.ok === true && body.service === "tunnelgosha" && body.version === version);
        } catch { resolve(false); }
      });
    });
    request.once("error", () => resolve(false));
  });
}

async function waitForHealth(endpoint, version, signal, isActive) {
  while (!signal.aborted) {
    const attempt = AbortSignal.any([signal, AbortSignal.timeout(1_000)]);
    if ((!isActive || await isActive(attempt)) && await ping(endpoint, version, attempt) &&
        (!isActive || await isActive(attempt)) && !attempt.aborted) return;
    await delay(100, undefined, { signal }).catch(() => {});
  }
  throw updateError("ACTIVATION");
}

function systemctl(action, signal) {
  const args = ["--no-ask-password", action, ...(action === "is-active" ? ["--quiet"] : []), SYSTEM_UNIT];
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  if (deadline.aborted) return false;
  return new Promise((resolve) => {
    const child = spawn("/usr/bin/systemctl", args, { cwd: "/", env: { LANG: "C", PATH: "/usr/bin:/bin" },
      stdio: "ignore", signal: deadline, killSignal: "SIGKILL" });
    child.on("error", () => {});
    child.once("close", (code) => resolve(code === 0 && !deadline.aborted));
  });
}

function systemLifecycle(endpoint, run, healthMs = HEALTH_MS) {
  const stop = async ({ signal }) => {
    if (!await run("stop", signal)) throw updateError("ACTIVATION");
  };
  const start = async ({ version, signal }) => {
    if (!await run("restart", signal)) throw updateError("ACTIVATION");
    await waitForHealth(endpoint, version, AbortSignal.any([signal, AbortSignal.timeout(healthMs)]),
      (probeSignal) => run("is-active", probeSignal));
  };
  return { quiesce: stop, activate: start, deactivate: stop, rollback: start };
}

function watchTermination(stop) {
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  return () => {
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
  };
}

export async function applySystemUpdate(options) {
  const moduleFile = `${SYSTEM_APP_DIR}/update-control.mjs`;
  if (process.platform !== "linux" || process.getuid() !== 0 || process.geteuid() !== 0 ||
      fileURLToPath(import.meta.url) !== moduleFile) return failed(updateError("LAYOUT"));
  const cancel = new AbortController();
  const unwatch = watchTermination(() => cancel.abort());
  try {
    const { currentVersion, relayKey } = options ?? {};
    if (await fs.realpath(moduleFile) !== moduleFile) throw updateError("LAYOUT");
    if (!validKey(relayKey)) throw updateError("OPTIONS");
    const endpoint = { listenHost: "127.0.0.1", listenPort: 8080, relayKey };
    // Applying always uses the updater's direct route, never the configured check route.
    return await installWith(createUpdater, parseUpdateVersion(currentVersion), { appDir: SYSTEM_APP_DIR,
      envFile: SYSTEM_ENV_FILE, signal: cancel.signal, ...systemLifecycle(endpoint, systemctl) });
  } catch (error) {
    return failed(error);
  } finally {
    unwatch();
  }
}

function send(peer, message) {
  if (!peer.connected) return false;
  try {
    peer.send(message, () => {});
    return true;
  } catch { return false; }
}

export function createUpdateChild({ onDisconnect } = {}) {
  if (!process.argv.includes("--update-child") || !process.connected || typeof process.send !== "function") return undefined;
  let status = { state: "idle" };
  let authorized = false;
  let announced = false;
  process.on("message", (message) => {
    if (!announced || message?.type !== MSG.status || !message.status) return;
    authorized = true;
    status = message.status;
  });
  process.once("disconnect", async () => {
    try { await onDisconnect?.(); }
    catch { process.exit(1); }
    process.exit(0);
  });
  return {
    notifyListening(address) {
      if (announced || !validEndpoint(address?.address, address?.port)) return;
      announced = send(process, { type: MSG.ready, address: address.address, port: address.port });
    },
    requestInstall(version) {
      if (!authorized || status.state === "installing") return false;
      try { version = parseUpdateVersion(version).text; }
      catch { return false; }
      if (!send(process, { type: MSG.install, version })) return false;
      status = { state: "installing", version };
      return true;
    },
    status: () => ({ ...status })
  };
}

async function getEntry(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}

async function standaloneLayout(options, fixture) {
  const uid = fixture ? undefined : process.geteuid?.();
  if (!fixture && (process.platform !== "linux" || !uid || process.getuid() !== uid || process.getgid() !== process.getegid())) {
    throw updateError("LAYOUT");
  }
  let { appDir, envFile, entryFile, currentVersion, listenHost, listenPort, relayKey } = options ?? {};
  if (!validEndpoint(listenHost, listenPort) || !validKey(relayKey) ||
      ![appDir, envFile, entryFile].every((value) => typeof value === "string" && value.length)) throw updateError("OPTIONS");
  const current = parseUpdateVersion(currentVersion);
  appDir = path.resolve(appDir);
  envFile = path.resolve(envFile);
  entryFile = path.resolve(entryFile);
  const parent = path.dirname(appDir);
  const systemRelative = path.relative(SYSTEM_APP_DIR, appDir);
  const compare = (name) => process.platform === "win32" ? name.toLowerCase() : name;
  try {
    if (appDir === parent || (systemRelative !== ".." && !systemRelative.startsWith(`..${path.sep}`) && !path.isAbsolute(systemRelative)) ||
        compare(entryFile) !== compare(path.join(appDir, "server.mjs")) || compare(await fs.realpath(appDir)) !== compare(appDir) ||
        (await fs.realpath(envFile)) === SYSTEM_ENV_FILE || await getEntry(path.join(appDir, "src", "server.mjs"))) throw updateError("LAYOUT");
    for (let dir = appDir; ; dir = path.dirname(dir)) {
      const info = await fs.lstat(dir);
      const trustedSticky = dir !== appDir && info.uid === 0 && (info.mode & 0o1000);
      if (!info.isDirectory() || await getEntry(path.join(dir, ".git")) || (uid !== undefined &&
          ((info.uid !== uid && (dir === appDir || info.uid !== 0)) || ((info.mode & 0o022) && !trustedSticky)))) throw updateError("LAYOUT");
      if (dir === path.dirname(dir)) break;
    }
    await Promise.all([entryFile, path.join(appDir, "install.sh"), path.join(appDir, "tunnelgosha-cli.sh"),
      path.join(appDir, "package.json"), envFile].map(async (file) => {
      const stat = await fs.lstat(file);
      if (!stat.isFile() || (uid !== undefined && ((stat.uid !== uid && stat.uid !== 0) || (stat.mode & 0o022)))) throw updateError("LAYOUT");
    }));
    await fs.access(envFile, constants.R_OK);
    await fs.access(appDir, constants.W_OK | constants.X_OK);
    await fs.access(parent, constants.W_OK | constants.X_OK);
    if (!fixture) await fs.access("/usr/bin/python3", constants.X_OK);
  } catch { throw updateError("LAYOUT"); }
  return { appDir, envFile, entryFile, current, listenHost, listenPort, relayKey };
}

async function supervise(options, updaterFactory, { signal, healthMs = HEALTH_MS, fixture = false } = {}) {
  let layout;
  try { layout = await standaloneLayout(options, fixture); }
  catch (reason) { return failed(reason); }
  const { appDir, envFile, entryFile, listenHost, listenPort } = layout;
  const shutdown = new AbortController();
  let current = layout.current;
  let status = { state: "idle" };
  let child;
  let job;
  let outcome;
  let resolveEnd;
  const end = new Promise((resolve) => { resolveEnd = resolve; });

  function finish(result) {
    if (outcome) return;
    outcome = result;
    shutdown.abort(updateError("ACTIVATION"));
    job?.cancel.abort();
    resolveEnd();
  }

  function publish() {
    if (child?.healthy && !child.closing) send(child.process, { type: MSG.status, status });
  }

  async function halt() {
    const slot = child;
    if (!slot) return;
    if (!slot.closing) {
      slot.expectedExit = true;
      // Disconnect requests graceful shutdown over IPC on both POSIX and Windows.
      slot.closing = (async () => {
        try { if (slot.process.connected) slot.process.disconnect(); } catch {}
        try { await waitForUpdate(slot.exited, AbortSignal.timeout(3_000)); }
        catch {
          slot.process.kill("SIGKILL");
          await waitForUpdate(slot.exited, AbortSignal.timeout(2_000));
        }
        if (child === slot) child = undefined;
      })();
    }
    await slot.closing;
  }

  function requestInstall(version) {
    let selected;
    try { selected = parseUpdateVersion(version); } catch {}
    if (outcome || !child?.healthy || child.lost.signal.aborted || job || !selected || compareVersions(selected, current) <= 0) {
      publish();
      return;
    }
    status = { state: "installing", version: selected.text };
    publish();
    const cancel = new AbortController();
    const task = installWith(updaterFactory, current, { appDir, envFile, expectedVersion: selected.text, signal: cancel.signal,
      quiesce: halt, activate: start, deactivate: halt,
      async rollback(context) { await halt(); await start(context); } }).then(({ ok, ...result }) => {
      if (ok && result.state === "installed") current = parseUpdateVersion(result.version);
      status = result;
      publish();
      const unverified = !child?.healthy || child.lost.signal.aborted;
      if (result.code === "ERR_TG_UPDATE_ROLLBACK" || (!outcome && unverified)) {
        const terminal = failed(updateError(result.code === "ERR_TG_UPDATE_ROLLBACK" ? "ROLLBACK" : "ACTIVATION"));
        if (outcome) outcome = terminal;
        else finish(terminal);
      }
    }).catch(() => finish(failed(updateError("ACTIVATION")))).finally(() => { job = undefined; });
    job = { cancel, task };
  }

  async function start({ version, signal: lifecycle }) {
    if (child || lifecycle.aborted) throw updateError("ACTIVATION");
    const env = { ...process.env, ENV_FILE: envFile };
    delete env.NODE_OPTIONS;
    const processChild = fork(entryFile, ["--update-child"], { cwd: appDir, env, execArgv: [],
      stdio: ["ignore", "inherit", "inherit", "ipc"], windowsHide: true });
    const slot = child = { process: processChild, lost: new AbortController(), healthy: false };
    const lost = () => {
      if (slot.lost.signal.aborted) return;
      const reason = updateError("ACTIVATION");
      slot.lost.abort(reason);
      if (slot !== child || slot.expectedExit) return;
      if (job) job.cancel.abort(reason);
      else finish(failed(reason));
    };
    // A parent-initiated disconnect does not reliably emit ChildProcess 'close'.
    slot.exited = new Promise((resolve) => {
      processChild.once("exit", () => { lost(); resolve(); });
      processChild.on("error", () => { lost(); if (!processChild.pid) resolve(); });
    });
    processChild.once("disconnect", lost);
    let ready;
    const listening = new Promise((resolve) => { ready = resolve; });
    processChild.on("message", (message) => {
      if (child !== slot || slot.closing || slot.lost.signal.aborted) return;
      if (message?.type === MSG.ready && message.address === listenHost && message.port === listenPort) ready();
      if (message?.type === MSG.install) requestInstall(message.version);
    });
    const deadline = AbortSignal.any([lifecycle, slot.lost.signal, AbortSignal.timeout(healthMs)]);
    await waitForUpdate(listening, deadline);
    await waitForHealth(layout, version, deadline);
    slot.healthy = true;
    publish();
  }

  const stop = () => finish({ ok: true, state: "stopped" });
  const unwatch = watchTermination(stop);
  signal?.addEventListener("abort", stop, { once: true });
  if (signal?.aborted) stop();
  try {
    if (!outcome) await start({ version: current.text, signal: shutdown.signal });
    await end;
  } catch { finish(failed(updateError("ACTIVATION"))); }
  finally {
    try { await job?.task; await halt(); }
    catch { if (outcome?.ok !== false) outcome = failed(updateError("ACTIVATION")); }
    signal?.removeEventListener("abort", stop);
    unwatch();
  }
  return outcome;
}

export function serveUpdateSupervisor(options) {
  return supervise(options, createUpdater);
}

// Fixtures cannot redirect the privileged entry point or its systemctl calls.
export const updateControlTestHooks = Object.freeze({ systemLifecycle,
  supervise: (options, updaterFactory, settings) => supervise(options, updaterFactory, { ...settings, fixture: true }) });
