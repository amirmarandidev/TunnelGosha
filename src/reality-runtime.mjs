import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { buildRealityConfig } from "./outbound-reality.mjs";

const loopback = "127.0.0.1";
const runners = new Set();
process.once("exit", () => {
  for (const runner of runners) runner.stop();
});

export function managedRealityProxy(cfg) {
  const password = createHmac("sha256", cfg.relayKey).update("tunnelgosha-xray-socks-v1\0")
    .update(cfg.upstreamRealityUrl).update("\0" + cfg.realityCleanIp).digest("base64url");
  return { scheme: "socks5", host: loopback, port: cfg.xraySocksPort, user: "tg", password, auth: true };
}

export function validXrayBin(bin) {
  return typeof bin === "string" && !/[^\x20-\x7e]/.test(bin) && isAbsolute(bin) &&
    (process.platform !== "win32" || /^[a-z]:[\\/][^:]*$/i.test(bin));
}

export function xrayExecutable(bin) {
  if (!validXrayBin(bin)) return false;
  try {
    const stat = fs.statSync(bin);
    if (!stat.isFile() || (stat.mode & 0o6000)) return false;
    fs.accessSync(bin, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function startXray(cfg, address, managed = false) {
  const failure = (code) => Object.assign(new Error(code), { code });
  if (!cfg.xrayBin) throw failure("ERR_TG_XRAY_MISSING");
  if (process.getuid?.() === 0) throw failure("ERR_TG_XRAY_ROOT");
  if (!xrayExecutable(cfg.xrayBin)) throw failure("ERR_TG_XRAY_EXECUTABLE");
  let proxy;
  if (managed) {
    proxy = managedRealityProxy(cfg);
  } else {
    const reservation = net.createServer().listen(0, loopback);
    await once(reservation, "listening");
    const { port } = reservation.address();
    await new Promise((resolve) => reservation.close(resolve));
    proxy = { scheme: "socks5", host: loopback, port, user: "tg", password: randomBytes(24).toString("hex"), auth: true };
  }
  const directory = fs.mkdtempSync(join(tmpdir(), "tg-xray-"));
  const file = join(directory, "config.json");
  const removeConfig = () => { try { fs.rmSync(directory, { recursive: true, force: true }); } catch {} };
  let child;
  try {
    const { port, user, password } = proxy;
    fs.writeFileSync(file, JSON.stringify(buildRealityConfig(cfg.upstreamReality, { port, address, user, password })), { mode: 0o600, flag: "wx" });
    const env = Object.fromEntries(["PATH", "SystemRoot", "WINDIR", "TEMP", "TMP"].filter((key) => process.env[key]).map((key) => [key, process.env[key]]));
    child = spawn(cfg.xrayBin, ["run", "-config", file], { cwd: dirname(cfg.xrayBin), env, shell: false, stdio: "ignore", windowsHide: true });
  } catch {
    removeConfig();
    throw failure("ERR_TG_XRAY_START");
  }
  const runner = {
    proxy, dead: false,
    stop() {
      if (!runner.dead) child.kill();
      removeConfig();
    }
  };
  runners.add(runner);
  runner.exited = new Promise((resolve) => {
    child.once("close", (code) => {
      runner.dead = true;
      runners.delete(runner);
      removeConfig();
      resolve(code);
    });
  });
  child.once("error", () => { runner.dead = true; }); // Do not expose binary output, argv or OS errors.
  const deadline = performance.now() + 3000;
  while (!runner.dead && performance.now() < deadline) {
    const available = await new Promise((resolve) => {
      const probe = net.connect({ host: loopback, port: proxy.port });
      probe.setTimeout(150);
      const finish = (ok) => { probe.destroy(); resolve(ok); };
      probe.once("connect", () => finish(true)).once("error", () => finish(false)).once("timeout", () => finish(false));
    });
    if (available && !runner.dead) {
      if (!managed) child.unref();
      return runner;
    }
    await delay(50);
  }
  runner.stop();
  throw failure("ERR_TG_XRAY_START");
}
