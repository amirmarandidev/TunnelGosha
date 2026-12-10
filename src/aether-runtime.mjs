import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { readWarpStatus, stageWarpConfig } from "./aether-warp.mjs";
import {
  AETHER_LOOPBACK, aetherAuxListeners, aetherChildCommand, aetherChildOptions, aetherExecutableIdentity,
  buildAetherArgs, inspectAetherCli, validAetherBin, validAetherSocksPort
} from "./outbound-aether.mjs";

const STARTUP_MS = 180000;
const IDLE_MS = 15000;
const LAST_CONNECTION_BYTES = 4096;
const quickConnections = new Map();
const running = new Set();
const failure = (code) => Object.assign(new Error(code), { code });

process.once("exit", () => {
  for (const stop of running) stop();
});

function loopbackProxy(port) {
  if (!validAetherSocksPort(port)) throw failure("ERR_TG_AETHER_PORT");
  return Object.freeze({ scheme: "socks5h", host: AETHER_LOOPBACK, port, auth: null });
}

async function reservePort(port) {
  const reservation = net.createServer((socket) => socket.destroy()).listen({ port, host: AETHER_LOOPBACK, exclusive: true });
  await once(reservation, "listening");
  return reservation;
}

function warpGeneration(readStatus, dir) {
  const status = readStatus(dir);
  if (status.state === "invalid") throw failure("ERR_TG_AETHER_WARP_STATE");
  return status.generation;
}

function runtimeKey(cfg, executable, generation) {
  return JSON.stringify([cfg.aetherBin, executable, cfg.aetherStateDir, generation, cfg.aetherProfile]);
}

function rememberGateway(file, key) {
  let fd;
  try {
    const lookup = fs.lstatSync(file);
    if (!lookup.isFile() || lookup.nlink !== 1 || lookup.size > LAST_CONNECTION_BYTES) return;
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.dev !== lookup.dev || stat.ino !== lookup.ino) return;
    const bytes = Buffer.alloc(LAST_CONNECTION_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const n = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (!n) break;
      length += n;
    }
    if (!length || length > LAST_CONNECTION_BYTES) return;
    const text = bytes.toString("utf8", 0, length);
    const peer = /^peer = "(?:\[([0-9a-f:.]+)\]|([0-9.]+)):([1-9][0-9]{0,4})"$/im.exec(text);
    if (!peer || Number(peer[3]) > 65535 || (peer[1] ? !net.isIPv6(peer[1]) : !net.isIPv4(peer[2]))) return;
    const profile = /^profile = "[a-z-]{0,32}"$/m.exec(text)?.[0];
    const carrier = /^carrier = "(?:masque-h[23]|wireguard)"$/m.exec(text)?.[0];
    quickConnections.delete(key);
    if (quickConnections.size >= 32) quickConnections.delete(quickConnections.keys().next().value);
    quickConnections.set(key, { text: [peer[0], profile, carrier, ""].filter((line) => line !== undefined).join("\n"), expires: Date.now() + 3600000 });
  } catch { /* Quick reconnect is a hint; the core can rerun its validated discovery. */ }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

async function waitForHelp(help, signal) {
  let abort;
  try {
    return await Promise.race([help, new Promise((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    })]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

function socksReady(port, signal) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: AETHER_LOOPBACK, port });
    const unavailable = () => finish(false);
    let buf = Buffer.alloc(0);
    let done = false;
    function finish(ready) {
      if (done) return;
      done = true;
      signal.removeEventListener("abort", unavailable);
      socket.destroy();
      resolve(ready);
    }
    socket.setTimeout(1000);
    socket.once("connect", () => socket.write(Buffer.from([5, 1, 0])));
    socket.once("close", unavailable).once("error", unavailable).once("timeout", unavailable);
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk.subarray(0, 2 - buf.length)]);
      if (buf.length === 2) finish(buf[0] === 5 && buf[1] === 0);
    });
    signal.addEventListener("abort", unavailable, { once: true });
    if (signal.aborted) unavailable();
  });
}

export async function launchAether(cfg, managed = false, {
  spawnChild = spawn, execHelp, signal, startupMs = STARTUP_MS, readStatus = readWarpStatus, stageConfig = stageWarpConfig,
  expectedExecutable, expectedGeneration
} = {}) {
  signal?.throwIfAborted();
  const executable = aetherExecutableIdentity(cfg.aetherBin);
  if (expectedExecutable !== undefined && expectedExecutable !== executable) throw failure("ERR_TG_AETHER_EXECUTABLE");
  if (managed && !validAetherSocksPort(cfg.aetherSocksPort)) throw failure("ERR_TG_AETHER_PORT");
  const { aetherBin, aetherStateDir, aetherProfile } = cfg;
  const timeout = AbortSignal.timeout(startupMs);
  const startup = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const reservations = [];
  const releasePorts = () => Promise.all(reservations.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));

  let directory, child, proxy, group, treeTool, quickPath, quickKey;
  const cleanup = () => {
    if (directory) try { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); } catch {}
  };
  try {
    // Hold the listener ports during discovery and credential staging, then hand them to the child.
    try { reservations.push(await reservePort(managed ? cfg.aetherSocksPort : 0)); }
    catch { throw failure("ERR_TG_AETHER_BIND"); }
    proxy = loopbackProxy(reservations[0].address().port);
    startup.throwIfAborted();
    const cli = await waitForHelp(inspectAetherCli(aetherBin, aetherProfile.cliStyle, { execHelp }), startup);
    try {
      for (const _ of aetherAuxListeners(aetherProfile)) reservations.push(await reservePort(0));
    } catch { throw failure("ERR_TG_AETHER_BIND"); }
    startup.throwIfAborted();
    directory = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), "tg-aether-"));
    const generation = expectedGeneration === undefined ? warpGeneration(readStatus, aetherStateDir) : expectedGeneration;
    const options = { ...aetherChildOptions(directory), stdio: "ignore" };
    if (generation) options.env.AETHER_REPROVISION = "0";
    const runtimeEnv = {};
    let configPath;
    try {
      configPath = stageConfig(aetherStateDir, directory, {
        protocol: aetherProfile.protocol, style: cli.style, expectedGeneration: generation, runtimeEnv
      });
    } catch (error) {
      const kind = ["CHANGED", "EXPIRED", "SCOPE"].find((key) => error?.code === `ERR_TG_WARP_${key}`) || "STATE";
      throw failure(`ERR_TG_AETHER_WARP_${kind}`);
    }
    const auxPorts = reservations.slice(1).map((server) => server.address().port);
    const args = buildAetherArgs(aetherProfile, { port: proxy.port, configPath, cli, auxPorts });
    const [file, childArgs] = aetherChildCommand(aetherBin, args);
    const assigned = /^([0-9.]+):(443|2408)$/.exec(runtimeEnv.AETHER_TEAM_ENDPOINT);
    if (generation && assigned && net.isIPv4(assigned[1]) && aetherProfile.family !== "6" && !aetherProfile.peer) {
      options.env.AETHER_TEAM_ENDPOINT = assigned[0];
    }
    if (auxPorts.length > 0 || aetherProfile.exitNode === "custom" || aetherProfile.dialMode || aetherProfile.finalmask) {
      if (process.platform === "win32") {
        if (!validAetherBin(options.env.SystemRoot)) throw failure("ERR_TG_AETHER_SANDBOX");
        treeTool = join(options.env.SystemRoot, "System32", "taskkill.exe");
        if (!fs.statSync(treeTool, { throwIfNoEntry: false })?.isFile()) throw failure("ERR_TG_AETHER_SANDBOX");
      } else group = options.detached = true;
    }
    const { protocol, peer, quickReconnect } = aetherProfile;
    if (quickReconnect && !peer && ["wg", "masque", "masque-h2"].includes(protocol)) {
      // The core still verifies the cached gateway on every new tunnel; no identity files are retained here.
      quickPath = join(directory, `${basename(configPath, ".toml")}${protocol === "wg" ? "" : "-masque"}-lastconn.toml`);
      quickKey = runtimeKey(cfg, executable, generation);
      const cached = quickConnections.get(quickKey);
      if (cached?.expires > Date.now()) fs.writeFileSync(quickPath, cached.text, { mode: 0o600, flag: "wx" });
    }
    await releasePorts();
    startup.throwIfAborted();
    if (aetherExecutableIdentity(aetherBin) !== executable) throw failure("ERR_TG_AETHER_EXECUTABLE");
    if (warpGeneration(readStatus, aetherStateDir) !== generation) throw failure("ERR_TG_AETHER_WARP_CHANGED");
    child = spawnChild(file, childArgs, options);
  } catch (error) {
    await releasePorts();
    cleanup();
    signal?.throwIfAborted();
    if (typeof error?.code === "string" && error.code.startsWith("ERR_TG_AETHER_")) throw error;
    throw failure("ERR_TG_AETHER_START");
  }

  const ended = new AbortController();
  let spawned = false, ready = false;
  let killTimer;
  const kill = (how) => {
    if (group && child.pid) try { process.kill(-child.pid, how); return; } catch {}
    if (treeTool && child.pid && child.exitCode === null && child.signalCode === null) {
      const result = spawnSync(treeTool, ["/PID", String(child.pid), "/T", "/F"],
        { ...aetherChildOptions(directory), stdio: "ignore", timeout: 1000 });
      if (result.status === 0) return;
    }
    child.kill(how);
  };
  const forceStop = () => { kill("SIGKILL"); cleanup(); };
  const runner = {
    proxy, dead: false,
    stop() {
      if (runner.dead) return;
      markDead();
      kill("SIGTERM");
      killTimer = setTimeout(() => kill("SIGKILL"), 1000);
      killTimer.unref();
    },
    exited: new Promise((resolve) => child.once("close", (code) => {
      markDead();
      clearTimeout(killTimer);
      running.delete(forceStop);
      if (group && child.pid) try { process.kill(-child.pid, "SIGKILL"); } catch {}
      if (ready && quickPath) rememberGateway(quickPath, quickKey);
      cleanup();
      resolve(code);
    }))
  };
  function markDead() {
    runner.dead = true;
    ended.abort();
  }
  running.add(forceStop);
  child.once("spawn", () => { spawned = true; });
  child.once("exit", markDead);
  child.on("error", markDead); // Never expose child output, arguments, or OS errors.
  const deadline = AbortSignal.any([ended.signal, startup]);
  try {
    while (!deadline.aborted) {
      // Aether can bind its listener before its tunnel is able to speak SOCKS.
      if (spawned && await socksReady(proxy.port, deadline) && !deadline.aborted) {
        ready = true;
        if (!managed) child.unref();
        return runner;
      }
      await delay(200, undefined, { signal: deadline });
    }
  } catch {}
  runner.stop();
  await runner.exited;
  signal?.throwIfAborted();
  throw failure("ERR_TG_AETHER_START");
}

export function createAetherRuntime({ spawnChild, execHelp, startupMs, idleMs = IDLE_MS, readStatus = readWarpStatus, stageConfig } = {}) {
  const states = new Map();
  return async function acquire(cfg, signal, shutdown) {
    signal.throwIfAborted();
    if (cfg.aetherSocksPort) return { proxy: loopbackProxy(cfg.aetherSocksPort), release() {} };
    const executable = aetherExecutableIdentity(cfg.aetherBin);
    const generation = warpGeneration(readStatus, cfg.aetherStateDir);
    const key = runtimeKey(cfg, executable, generation);
    let state = states.get(key);
    if (!state) {
      const startup = new AbortController();
      const entry = { users: 0, timer: null, runner: null };
      entry.forget = () => {
        clearTimeout(entry.timer);
        if (states.get(key) === entry) states.delete(key);
      };
      entry.stop = () => {
        entry.forget();
        if (entry.runner) entry.runner.stop();
        else startup.abort();
      };
      entry.ready = launchAether(cfg, false, { spawnChild, execHelp, startupMs, signal: startup.signal, readStatus, stageConfig,
        expectedExecutable: executable, expectedGeneration: generation }).then((runner) => {
        entry.runner = runner;
        void runner.exited.then(entry.forget);
        if (startup.signal.aborted) runner.stop();
        return runner;
      }, (error) => { entry.forget(); throw error; });
      states.set(key, entry);
      state = entry;
    }
    clearTimeout(state.timer);
    state.users++;
    let released = false;
    const release = (immediate = false) => {
      if (released) return;
      released = true;
      if (--state.users || states.get(key) !== state) return;
      if (immediate) state.stop();
      else {
        state.timer = setTimeout(state.stop, idleMs);
        state.timer.unref();
      }
    };
    let abort;
    try {
      const runner = await Promise.race([state.ready, new Promise((_, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      })]);
      signal.throwIfAborted();
      if (runner.dead) throw failure("ERR_TG_AETHER_START");
      return { proxy: runner.proxy, release };
    } catch (error) {
      release(shutdown?.aborted);
      throw error;
    } finally {
      signal.removeEventListener("abort", abort);
    }
  };
}

export const acquireAetherProxy = createAetherRuntime();
