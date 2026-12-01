import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { applySystemUpdate, createUpdateChild, serveUpdateSupervisor, updateControlTestHooks } from "../src/update-control.mjs";
import { updateError, waitForUpdate } from "../src/update-network.mjs";

const HOST = "127.0.0.1";
const KEY = "test-private-relay-key-2026";
const OLD = "1.0.0";
const NEXT = "1.1.0";

async function listen(server) {
  server.listen(0, HOST);
  await once(server, "listening");
  return server.address().port;
}

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "tg-update-control-"));
  const stop = new AbortController();
  let done;
  let outcome;
  t.after(async () => {
    stop.abort();
    try { await done; }
    finally { await fs.rm(dir, { recursive: true, force: true }); }
  });

  const reserve = http.createServer();
  const listenPort = await listen(reserve);
  await new Promise((resolve) => reserve.close(resolve));
  const appDir = path.join(dir, "app");
  const entryFile = path.join(appDir, "server.mjs");
  const envFile = path.join(dir, "private.json");
  const stops = path.join(dir, "stops.log");
  const options = { appDir, envFile, entryFile, listenPort, listenHost: HOST, relayKey: KEY, currentVersion: OLD };
  const release = (version, fields = {}) => fs.writeFile(path.join(appDir, "package.json"), JSON.stringify({
    name: "tunnelgosha", type: "module", version, ...fields
  }));
  await fs.mkdir(appDir);
  await Promise.all([
    fs.copyFile(new URL("fixtures/update-control-child.fixture", import.meta.url), entryFile),
    ...["update-control.mjs", "update.mjs", "update-install.mjs", "update-network.mjs"].map((file) =>
      fs.copyFile(new URL(`../src/${file}`, import.meta.url), path.join(appDir, file))),
    fs.writeFile(envFile, JSON.stringify({ listenHost: HOST, listenPort, relayKey: KEY, stops })),
    fs.writeFile(path.join(appDir, "install.sh"), "RELAY_MODULES=(server.mjs)\n"),
    fs.writeFile(path.join(appDir, "tunnelgosha-cli.sh"), "#!/bin/sh\n"),
    fs.writeFile(stops, ""), release(OLD)
  ]);

  async function request(resource) {
    const response = await fetch(`http://${HOST}:${listenPort}${resource}`, {
      headers: { "X-TunnelGosha-Auth": KEY, Connection: "close" }, signal: AbortSignal.timeout(2_000)
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  return { options, dir, release, request, stop: () => stop.abort(),
    stopped: async () => (await fs.readFile(stops, "utf8")).trim().split("\n").filter(Boolean).map(JSON.parse),
    start(install, healthMs = 8_000) {
      done = updateControlTestHooks.supervise(options, ({ currentVersion }) => ({
        install: (callbacks) => install(callbacks, currentVersion)
      }), { signal: stop.signal, healthMs });
      void done.then((value) => { outcome = value; });
      return done;
    },
    async waitFor(state, version) {
      const until = Date.now() + 15_000;
      let last;
      do {
        const info = await request("/status").catch((error) => {
          if (!(error instanceof TypeError) && error.name !== "TimeoutError") throw error;
        });
        if (info) last = info;
        if (info?.authorized && info.status.state === state && (!version || version === info.version)) return info;
        await delay(25);
      } while (!outcome && Date.now() < until);
      assert.fail(`Child did not reach ${state}; last status: ${JSON.stringify(last)}; supervisor: ${JSON.stringify(outcome)}`);
    }
  };
}

test("only installed systemd root path and dedicated loopback flat layouts are eligible", async (t) => {
  assert.deepEqual(await applySystemUpdate({ relayKey: KEY, currentVersion: OLD }), {
    ok: false, state: "failed", code: "ERR_TG_UPDATE_LAYOUT"
  });
  assert.equal(createUpdateChild(), undefined);
  assert.equal((await serveUpdateSupervisor({})).ok, false);
  const f = await fixture(t);
  const never = () => assert.fail("invalid layout attempted to update");
  for (const changes of [{ listenPort: 0 }, { listenHost: "localhost" }, { listenHost: "0.0.0.0" }, { listenPort: 443 }]) {
    assert.equal((await updateControlTestHooks.supervise({ ...f.options, ...changes }, never)).code, "ERR_TG_UPDATE_OPTIONS");
  }
  assert.equal((await updateControlTestHooks.supervise({ ...f.options, entryFile: f.options.envFile }, never)).code, "ERR_TG_UPDATE_LAYOUT");
  await fs.mkdir(path.join(f.dir, ".git"));
  assert.equal((await updateControlTestHooks.supervise(f.options, never)).code, "ERR_TG_UPDATE_LAYOUT");
});

test("system activation and rollback require the unit to be active and the exact authenticated release", async (t) => {
  const requests = [];
  let mode = "healthy";
  let reportedVersion = NEXT;
  const server = http.createServer((req, res) => {
    requests.push([req.url, req.method, req.headers["x-tunnelgosha-auth"]]);
    if (req.headers["x-tunnelgosha-auth"] !== KEY || mode === "unauthorized") res.statusCode = 403;
    if (mode === "stall") return;
    res.end(JSON.stringify({ ok: true, service: "tunnelgosha", version: reportedVersion,
      ...(mode === "oversize" ? { extra: "x".repeat(20_000) } : {}) }));
  });
  const listenPort = await listen(server);
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections?.(); }));
  const calls = [];
  let active = false;
  const endpoint = { listenHost: HOST, listenPort, relayKey: KEY };
  const command = (action) => {
    calls.push(action);
    return action !== "is-active" || active;
  };
  const life = updateControlTestHooks.systemLifecycle(endpoint, command);
  const shortLife = updateControlTestHooks.systemLifecycle(endpoint, command, 400);
  const signal = new AbortController().signal;
  await assert.rejects(shortLife.activate({ version: NEXT, signal }), { code: "ERR_TG_UPDATE_ACTIVATION" });
  assert.deepEqual(requests, []);
  active = true;
  calls.length = 0;
  await life.quiesce({ signal });
  await life.activate({ version: NEXT, signal });
  assert.deepEqual(calls.slice(0, 3), ["stop", "restart", "is-active"]);
  assert.equal(calls.at(-1), "is-active");
  assert.ok(requests.length > 0);
  for (const request of requests) assert.deepEqual(request, ["/_tg_relay_ping", "GET", KEY]);
  for (const invalid of ["unauthorized", "stall", "oversize", "wrong-version"]) {
    mode = invalid;
    reportedVersion = invalid === "wrong-version" ? OLD : NEXT;
    await assert.rejects(shortLife.activate({ version: NEXT, signal }), { code: "ERR_TG_UPDATE_ACTIVATION" });
  }
  mode = "healthy";
  reportedVersion = OLD;
  calls.length = 0;
  await life.deactivate({ signal });
  await life.rollback({ version: OLD, signal });
  assert.deepEqual(calls.slice(0, 3), ["stop", "restart", "is-active"]);
  assert.equal(calls.at(-1), "is-active");
});

test("supervisor serializes private IPC and replaces the child only after staging", async (t) => {
  const f = await fixture(t);
  const calls = [];
  let verified;
  const stage = new Promise((resolve) => { verified = resolve; });
  const done = f.start(async (tx, previousVersion) => {
    calls.push([previousVersion, tx.expectedVersion, tx.appDir, tx.envFile]);
    await waitForUpdate(stage, tx.signal);
    await tx.quiesce({ signal: tx.signal });
    assert.equal((await f.stopped()).length, 1);
    await f.release(NEXT);
    await tx.activate({ version: NEXT, signal: tx.signal });
    return { previousVersion, version: NEXT };
  });
  const original = await f.waitFor("idle");
  assert.deepEqual(original.argv, ["--update-child"]);
  assert.equal(await f.request("/request?version=not-semver"), false);
  await f.request(`/raw?version=${OLD}`);
  assert.deepEqual((await f.request("/status")).status, { state: "idle" });
  assert.equal(await f.request(`/request?version=v${NEXT}`), true);
  assert.deepEqual((await f.waitFor("installing")).status, { state: "installing", version: NEXT });
  assert.equal(await f.request("/request?version=1.9.0"), false);
  await f.request("/raw?version=2.0.0");
  assert.deepEqual(await f.stopped(), []);
  verified();
  const next = await f.waitFor("installed");
  assert.equal(next.version, NEXT);
  assert.notEqual(next.pid, original.pid);
  assert.deepEqual(next.status, { state: "installed", version: NEXT });
  assert.deepEqual(calls, [[OLD, NEXT, f.options.appDir, f.options.envFile]]);
  f.stop();
  assert.deepEqual(await done, { ok: true, state: "stopped" });
  assert.deepEqual(await f.stopped(), [{ pid: original.pid, version: OLD }, { pid: next.pid, version: NEXT }]);
});

test("supervisor does not send the relay key before the forked child reports its bound port", async (t) => {
  const f = await fixture(t);
  let requests = 0;
  const unrelated = http.createServer((req, res) => {
    requests++;
    res.end(JSON.stringify({ ok: true, service: "tunnelgosha", version: OLD }));
  });
  unrelated.listen(f.options.listenPort, HOST);
  await once(unrelated, "listening");
  t.after(() => new Promise((resolve) => unrelated.close(resolve)));
  const done = f.start(() => assert.fail("unrelated listener was authorized"));
  assert.deepEqual(await done, { ok: false, state: "failed", code: "ERR_TG_UPDATE_ACTIVATION" });
  assert.equal(requests, 0);
});

test("no-update and sanitized pre-activation failures keep the current child running", async (t) => {
  const f = await fixture(t);
  const done = f.start(async ({ expectedVersion }) => {
    if (expectedVersion === NEXT) throw updateError("CURRENT");
    throw Object.assign(new Error(KEY), { code: KEY });
  });
  const original = await f.waitFor("idle");
  assert.equal(await f.request(`/request?version=${NEXT}`), true);
  const unchanged = await f.waitFor("no-update");
  assert.deepEqual(unchanged.status, { state: "no-update", version: OLD });
  assert.equal(unchanged.pid, original.pid);
  assert.equal(await f.request("/request?version=2.0.0"), true);
  const failure = await f.waitFor("failed");
  assert.deepEqual(failure.status, { state: "failed", code: "ERR_TG_UPDATE_INSTALL" });
  assert.equal(failure.pid, original.pid);
  f.stop();
  assert.deepEqual(await done, { ok: true, state: "stopped" });
});

for (const [reason, release] of [["reports the previous version", { reportedVersion: OLD }], ["crashes", { crashes: true }]]) {
  test(`failed candidate ${reason}: previous child is restored and authenticated before reporting rollback`, async (t) => {
    const f = await fixture(t);
    const events = [];
    const done = f.start(async (tx) => {
      await tx.quiesce({ signal: tx.signal });
      await f.release(NEXT, release);
      await assert.rejects(tx.activate({ version: NEXT, signal: tx.signal }));
      events.push("activation failed");
      const signal = new AbortController().signal;
      await tx.deactivate({ signal });
      await f.release(OLD);
      await tx.rollback({ version: OLD, signal });
      events.push("rollback verified");
      throw updateError("ROLLED_BACK");
    }, 4_000);
    const original = await f.waitFor("idle");
    assert.equal(await f.request(`/request?version=${NEXT}`), true);
    const restored = await f.waitFor("rolled-back");
    assert.equal(restored.version, OLD);
    assert.notEqual(restored.pid, original.pid);
    assert.deepEqual(restored.status, { state: "rolled-back", version: OLD, code: "ERR_TG_UPDATE_ROLLED_BACK" });
    assert.deepEqual(events, ["activation failed", "rollback verified"]);
    f.stop();
    assert.deepEqual(await done, { ok: true, state: "stopped" });
  });
}

test("shutdown during an install waits for rollback and then disconnects the restored child", async (t) => {
  const f = await fixture(t);
  const done = f.start(async (tx) => {
    await tx.quiesce({ signal: tx.signal });
    await f.release(NEXT);
    await tx.activate({ version: NEXT, signal: tx.signal });
    await assert.rejects(delay(10_000, undefined, { signal: tx.signal }), { name: "AbortError" });
    const signal = new AbortController().signal;
    await tx.deactivate({ signal });
    await f.release(OLD);
    await tx.rollback({ version: OLD, signal });
    throw updateError("ROLLED_BACK");
  });
  const original = await f.waitFor("idle");
  assert.equal(await f.request(`/request?version=${NEXT}`), true);
  const candidate = await f.waitFor("installing", NEXT);
  assert.equal(candidate.version, NEXT);
  f.stop();
  assert.deepEqual(await done, { ok: true, state: "stopped" });
  const stopped = await f.stopped();
  assert.deepEqual(stopped.map(({ version }) => version), [OLD, NEXT, OLD]);
  assert.deepEqual(stopped.slice(0, 2).map(({ pid }) => pid), [original.pid, candidate.pid]);
  await assert.rejects(f.request("/status"));
});

test("an unexpected child exit is reported instead of leaving a supervisor without a listener", async (t) => {
  const f = await fixture(t);
  const done = f.start(() => assert.fail("crashed server requested an update"));
  await f.waitFor("idle");
  await f.request("/crash");
  assert.deepEqual(await done, { ok: false, state: "failed", code: "ERR_TG_UPDATE_ACTIVATION" });
});
