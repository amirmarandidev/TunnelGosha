import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { AETHER_LOOPBACK, buildAetherArgs, validAetherBin, validAetherSocksPort } from "./outbound-aether.mjs";

const STARTUP_MS = 180000;
const IDLE_MS = 15000;
const SETPRIV = "/usr/bin/setpriv";
const running = new Set();
const failure = (code) => Object.assign(new Error(code), { code });

process.once("exit", () => {
  for (const stop of running) stop();
});

function loopbackProxy(port) {
  if (!validAetherSocksPort(port)) throw failure("ERR_TG_AETHER_PORT");
  return Object.freeze({ scheme: "socks5h", host: AETHER_LOOPBACK, port, auth: null });
}

function needsSetpriv() {
  if (process.platform !== "linux") return false;
  try {
    if (/^NoNewPrivs:[ \t]+1$/m.test(fs.readFileSync("/proc/thread-self/status", "utf8"))) return false;
  } catch {}
  try {
    const stat = fs.lstatSync(SETPRIV);
    if (!stat.isFile() || stat.uid !== 0 || (stat.mode & 0o6022)) throw new Error();
    fs.accessSync(SETPRIV, fs.constants.X_OK);
    return true;
  } catch {
    throw failure("ERR_TG_AETHER_SANDBOX");
  }
}

async function reservePort(port) {
  const reservation = net.createServer((socket) => socket.destroy()).listen(port, AETHER_LOOPBACK);
  await once(reservation, "listening");
  const address = reservation.address();
  await new Promise((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve()));
  return address.port;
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

export async function launchAether(cfg, managed = false, { spawnChild = spawn, signal, startupMs = STARTUP_MS } = {}) {
  if (!cfg.aetherBin) throw failure("ERR_TG_AETHER_MISSING");
  if (process.getuid?.() === 0 || process.geteuid?.() === 0) throw failure("ERR_TG_AETHER_ROOT");
  if (managed && !validAetherSocksPort(cfg.aetherSocksPort)) throw failure("ERR_TG_AETHER_PORT");
  signal?.throwIfAborted();
  try {
    if (!validAetherBin(cfg.aetherBin)) throw new Error();
    const stat = fs.statSync(cfg.aetherBin);
    if (!stat.isFile() || (stat.mode & 0o6000)) throw new Error();
    fs.accessSync(cfg.aetherBin, fs.constants.X_OK);
  } catch {
    throw failure("ERR_TG_AETHER_EXECUTABLE");
  }
  const setpriv = needsSetpriv();

  let proxy;
  try {
    // Refuse a pre-existing listener in managed launch mode, rather than probing it as our child.
    proxy = loopbackProxy(await reservePort(managed ? cfg.aetherSocksPort : 0));
  } catch {
    throw failure("ERR_TG_AETHER_BIND");
  }
  signal?.throwIfAborted();

  let directory, child;
  const cleanup = () => {
    if (directory) try { fs.rmSync(directory, { recursive: true, force: true }); } catch {}
  };
  try {
    directory = fs.mkdtempSync(join(tmpdir(), "tg-aether-"));
    const args = buildAetherArgs(cfg.aether, { port: proxy.port, configPath: join(directory, "aether.toml") });
    const env = { HOME: directory, TMPDIR: directory };
    if (process.platform === "win32") {
      Object.assign(env, { USERPROFILE: directory, TEMP: directory, TMP: directory });
      for (const key of ["SystemRoot", "WINDIR"]) if (process.env[key]) env[key] = process.env[key];
    }
    child = spawnChild(setpriv ? SETPRIV : cfg.aetherBin, setpriv ? ["--no-new-privs", "--", cfg.aetherBin, ...args] : args,
      { cwd: directory, env, shell: false, stdio: "ignore", windowsHide: true });
  } catch {
    cleanup();
    throw failure("ERR_TG_AETHER_START");
  }

  const ended = new AbortController();
  let spawned = false;
  let killTimer;
  const forceStop = () => { child.kill("SIGKILL"); cleanup(); };
  const runner = {
    proxy, dead: false,
    stop() {
      if (runner.dead) return;
      markDead();
      child.kill();
      killTimer = setTimeout(() => child.kill("SIGKILL"), 1000);
      killTimer.unref();
    },
    exited: new Promise((resolve) => child.once("close", (code) => {
      markDead();
      clearTimeout(killTimer);
      running.delete(forceStop);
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
  const deadline = AbortSignal.any([ended.signal, AbortSignal.timeout(startupMs), ...(signal ? [signal] : [])]);
  try {
    while (!deadline.aborted) {
      // Aether can bind its listener before its tunnel is able to speak SOCKS.
      if (spawned && await socksReady(proxy.port, deadline) && !deadline.aborted) {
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

export function createAetherRuntime({ spawnChild, startupMs, idleMs = IDLE_MS } = {}) {
  const states = new Map();
  return async function acquire(cfg, signal, shutdown) {
    signal.throwIfAborted();
    if (cfg.aetherSocksPort) return { proxy: loopbackProxy(cfg.aetherSocksPort), release() {} };
    const key = JSON.stringify([cfg.aetherBin, cfg.aether]);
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
      entry.ready = launchAether(cfg, false, { spawnChild, startupMs, signal: startup.signal }).then((runner) => {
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
