import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import http2 from "node:http2";
import https from "node:https";
import { setTimeout as delay } from "node:timers/promises";
import { createOutbound } from "./outbound.mjs";

export const RELAY_TRANSPORTS = ["ws", "auto", "h2-mux", "http-relay", "hop"];
export const RELAY_PREFIX = "/_tg_relay/v1";
export const MAX_RELAY_MESSAGE = 2 * 1024 * 1024;
const UP_LIMIT = 128 * 1024;
const META_LIMIT = 2048;
const RELAY_MAX_RESPONSE = MAX_RELAY_MESSAGE + META_LIMIT + 30;
const H2_STREAMS_PER_CONNECTION = 64;
const H2_MAX_CONNECTIONS = 4;
const OPEN_COOLDOWN_MS = 30_000;
const EMPTY = Buffer.alloc(0);
const REQUEST_AAD = Buffer.from("tunnelgosha-relay-v1:request");
const RESPONSE_AAD = Buffer.from("tunnelgosha-relay-v1:response:");

export function loadRelayConfig(env, upstreamIsHttps) {
  const relayTransport = String(env.RELAY_TRANSPORT || "ws").trim().toLowerCase();
  if (!RELAY_TRANSPORTS.includes(relayTransport)) throw new Error("Invalid RELAY_TRANSPORT.");
  if (relayTransport !== "ws" && !upstreamIsHttps) throw new Error("HTTP relay carriers require a verified HTTPS upstream.");
  const value = String(env.RELAY_HOP_URL || "").trim();
  let relayHopUrl = null;
  if (value) {
    try {
      relayHopUrl = new URL(value);
      if (value.length > 2048 || /[\s\x00-\x1f\x7f]/.test(value) || relayHopUrl.protocol !== "https:" ||
          relayHopUrl.username || relayHopUrl.password || relayHopUrl.hash) throw new Error();
    } catch {
      throw new Error("RELAY_HOP_URL must be an HTTPS endpoint without credentials or a fragment.");
    }
  }
  if (relayTransport === "hop" && !relayHopUrl) throw new Error("RELAY_TRANSPORT=hop requires RELAY_HOP_URL.");
  return { relayTransport, relayHopUrl };
}

export function parseRelayProtocol(protocol) {
  const mux = /^tproxy-v1\.([A-Za-z0-9_-]{64})$/.exec(protocol);
  if (mux) return { token: mux[1], lane: 0 };
  const lane = /^tproxy-lane-v1\.([A-Za-z0-9_-]{64})\.([1-9][0-9]{0,7})$/.exec(protocol);
  if (!lane || Number(lane[2]) > 0xffffff) return null;
  return { token: lane[1], lane: Number(lane[2]) };
}

async function readResponse(stream, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes) throw new Error("Relay response exceeds limit");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function createRelayHttp2(origin, dial) {
  const sessions = new Set();
  let opening;
  let retired = false;

  function openSession() {
    const pending = (async () => {
      const socket = await dial();
      if (retired || !socket.authorized || socket.alpnProtocol !== "h2") {
        socket.destroy();
        throw new Error("Verified HTTP/2 unavailable");
      }
      let session;
      try {
        session = http2.connect(origin, {
          createConnection: () => socket,
          settings: { enablePush: false },
          maxSessionMemory: 16,
        });
      } catch (error) {
        socket.destroy();
        throw error;
      }
      const entry = { session, streams: 0, limit: H2_STREAMS_PER_CONNECTION, timer: null };
      sessions.add(entry);
      session.on("error", () => session.destroy());
      session.on("goaway", () => session.close());
      session.on("remoteSettings", (settings) => {
        entry.limit = Math.min(H2_STREAMS_PER_CONNECTION, settings.maxConcurrentStreams);
      });
      session.on("close", () => {
        clearTimeout(entry.timer);
        sessions.delete(entry);
      });
      return entry;
    })();
    opening = pending;
    return pending.finally(() => { opening = undefined; });
  }

  return {
    async request(path, { method, headers, body, signal }) {
      let entry;
      while (!entry) {
        signal.throwIfAborted();
        if (retired) throw new Error("HTTP/2 pool retired");
        entry = [...sessions].find(({ session, streams, limit }) => !session.closed && !session.destroyed && streams < limit);
        if (!entry) {
          if (sessions.size >= H2_MAX_CONNECTIONS) throw new Error("HTTP/2 pool at capacity");
          await (opening || openSession());
        }
      }
      entry.streams++;
      clearTimeout(entry.timer);
      try {
        const stream = entry.session.request({
          ":method": method, ":path": path, ...headers,
          [http2.sensitiveHeaders]: ["authorization", "x-tunnelgosha-auth", "x-relay-channel"]
        }, { endStream: !body?.length, signal });
        let responseHeaders;
        stream.on("response", (value) => { responseHeaders = value; });
        if (body?.length) stream.end(body);
        try {
          const response = await readResponse(stream, RELAY_MAX_RESPONSE);
          if (!responseHeaders) throw new Error("Missing HTTP/2 relay response");
          return { status: responseHeaders[":status"], headers: responseHeaders, body: response };
        } finally {
          stream.destroy();
        }
      } finally {
        entry.streams--;
        if (!entry.streams && !entry.session.closed && !entry.session.destroyed) {
          entry.timer = setTimeout(() => entry.session.close(), 60_000);
          entry.timer.unref();
        }
      }
    },
    close() {
      retired = true;
      for (const { session } of sessions) session.destroy();
    },
  };
}

function requestHttps(target, path, agent, { method, headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const req = https.request(target, {
      path, method, headers, agent, signal, tgSignal: signal, rejectUnauthorized: true
    }, (res) => {
      readResponse(res, RELAY_MAX_RESPONSE).then((data) => {
        resolve({ status: res.statusCode, headers: res.headers, body: data });
      }, reject);
    });
    req.on("error", reject);
    req.end(body);
  });
}

function seal(key, aad, metadata, body) {
  const meta = Buffer.from(JSON.stringify(metadata));
  if (!meta.length || meta.length > META_LIMIT) throw new Error("Invalid relay metadata");
  const size = Buffer.alloc(2);
  size.writeUInt16BE(meta.length);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(aad);
  return Buffer.concat([nonce, cipher.update(size), cipher.update(meta), cipher.update(body), cipher.final(), cipher.getAuthTag()]);
}

function unseal(key, aad, envelope) {
  if (envelope.length < 32) throw new Error("Incomplete relay envelope");
  const cipher = createDecipheriv("aes-256-gcm", key, envelope.subarray(0, 12));
  cipher.setAAD(aad);
  cipher.setAuthTag(envelope.subarray(-16));
  const payload = Buffer.concat([cipher.update(envelope.subarray(12, -16)), cipher.final()]);
  const size = payload.readUInt16BE();
  if (!size || size > META_LIMIT || 2 + size > payload.length) throw new Error("Invalid relay envelope");
  return { metadata: JSON.parse(payload.toString("utf8", 2, 2 + size)), body: payload.subarray(2 + size) };
}

// Validate the entire message before forwarding any frames. Only DATA can be split.
function parseFrames(message, lane) {
  const frames = [];
  for (let start = 0; start < message.length;) {
    if (message.length - start < 8 || frames.length >= 4096) throw new Error("Invalid Telegram relay frame");
    const type = message[start];
    const id = message.readUIntBE(start + 1, 3);
    const size = message.readUInt32BE(start + 4);
    const end = start + 8 + size;
    const valid = type === 5 || type === 6 ? id === 0 && size <= 64 : id !== 0 && (!lane || lane === id) && (
      ((type === 1 || type === 3) && size === 0) || (type === 2 && size > 0 && size <= 1024 * 1024) || (type === 4 && size === 4)
    );
    if (!valid || end > message.length) throw new Error("Invalid Telegram relay frame");
    frames.push(message.subarray(start, end));
    start = end;
  }
  if (!frames.length) throw new Error("Empty Telegram relay message");
  return frames;
}

function* uploadBatches(message, lane) {
  const frames = parseFrames(message, lane);
  let batch = [];
  let total = 0;
  for (const frame of frames) {
    if (total + frame.length > UP_LIMIT && total) {
      yield Buffer.concat(batch, total);
      batch = [];
      total = 0;
    }
    if (frame.length > UP_LIMIT) {
      for (let start = 8; start < frame.length; start += UP_LIMIT - 8) {
        const end = Math.min(frame.length, start + UP_LIMIT - 8);
        const part = Buffer.allocUnsafe(8 + end - start);
        frame.copy(part, 0, 0, 4);
        part.writeUInt32BE(end - start, 4);
        frame.copy(part, 8, start, end);
        yield part;
      }
    } else {
      batch.push(frame);
      total += frame.length;
    }
  }
  if (total) yield Buffer.concat(batch, total);
}

export function createRelayCarrier(cfg, onDestroy = () => {}) {
  const shutdown = new AbortController();
  const cooldowns = new Map();
  let h1, h2, h2Outbound, hopAgent, key;
  let leases = 0;
  let retired = false;

  function destroy() {
    if (shutdown.signal.aborted) return;
    shutdown.abort();
    h2?.close();
    h2Outbound?.destroy();
    h1?.destroy();
    hopAgent?.destroy();
    onDestroy();
  }

  function release() {
    if (--leases === 0 && retired) destroy();
  }

  async function request(mode, op, fields, body, callerSignal, timeoutMs) {
    const signals = [shutdown.signal, AbortSignal.timeout(timeoutMs)];
    if (callerSignal) signals.push(callerSignal);
    const signal = AbortSignal.any(signals);
    signal.throwIfAborted();
    if (mode === "hop") {
      key ??= createHash("sha256").update("tunnelgosha-relay-v1\0").update(cfg.relayKey).digest();
      hopAgent ??= new https.Agent({ keepAlive: true, maxSockets: 128, maxFreeSockets: 16 });
      const envelope = seal(key, REQUEST_AAD, { op, ts: Date.now(), ...fields }, body);
      const result = await requestHttps(cfg.relayHopUrl, cfg.relayHopUrl.pathname + cfg.relayHopUrl.search, hopAgent, {
        method: "POST", signal, body: envelope, headers: {
          "content-type": "application/octet-stream", "content-length": envelope.length,
          accept: "application/octet-stream", "cache-control": "no-store"
        }
      });
      if (result.status >= 500 || result.status === 429) return result;
      if (result.status !== 200 || result.headers["content-type"] !== "application/octet-stream") {
        throw new Error("Relay hop rejected the envelope");
      }
      const { metadata, body: reply } = unseal(key, Buffer.concat([RESPONSE_AAD, envelope.subarray(0, 12)]), result.body);
      if (!Number.isInteger(metadata?.status) || metadata.status < 200 || metadata.status > 599) {
        throw new Error("Invalid relay hop response");
      }
      return { status: metadata.status, body: reply, headers: {
        "x-up-ack": metadata.upAck, "x-down-cursor": metadata.downCursor
      } };
    }

    const path = op === "ping" ? "/_tg_relay_ping" : `${RELAY_PREFIX}/${op === "open" || op === "close" ? "session" : op}`;
    const method = op === "ping" ? "GET" : op === "close" ? "DELETE" : "POST";
    const headers = {
      "x-tunnelgosha-auth": cfg.relayKey, "x-tunnelgosha-host": fields.host,
      accept: op === "ping" ? "application/json" : "application/octet-stream",
      "cache-control": "no-store",
      ...(fields.token ? {
        authorization: `Bearer ${fields.token}`, "x-relay-channel": fields.channel, "x-relay-lane": String(fields.lane)
      } : {}),
      ...(op === "up" ? {
        "content-type": "application/octet-stream", "content-length": body.length, "x-up-seq": String(fields.seq)
      } : {}),
      ...(op === "down" ? { "x-down-cursor": String(fields.cursor) } : {})
    };
    if (mode === "h2-mux") {
      h2Outbound ??= createOutbound({ ...cfg, tlsFragmentMode: "off" });
      h2 ??= createRelayHttp2(cfg.upstreamUrl.origin, () => h2Outbound.connect({
        alpn: "h2", signal: shutdown.signal, timeoutMs: Math.min(cfg.wsHandshakeTimeoutMs, 2500)
      }));
      return h2.request(path, { method, headers, body, signal });
    }
    h1 ??= createOutbound({ ...cfg, tlsFragmentMode: "off" });
    return requestHttps(cfg.upstreamUrl, path, h1.agent, { method, headers, body, signal });
  }

  return {
    async open({ token, lane, host }, signal, selected = cfg.relayTransport) {
      if (retired || shutdown.signal.aborted) throw new Error("Relay carrier retired");
      const automatic = selected === "auto";
      const candidates = automatic ? ["h2-mux", "http-relay"] : [selected];
      const fields = { token, lane, host, channel: randomBytes(16).toString("hex") };
      let mode;
      leases++;
      try {
        for (const candidate of candidates) {
          if (automatic && (cooldowns.get(candidate) || 0) > Date.now()) continue;
          signal?.throwIfAborted();
          const result = await request(candidate, "open", fields, EMPTY, signal,
            Math.min(cfg.wsHandshakeTimeoutMs, automatic ? 2500 : 5000)).catch(() => null);
          if (result?.status === 204) {
            mode = candidate;
            break;
          }
          // A 404 can be caused by one client's bad token, not by the transport.
          if (automatic && (!result || result.status === 502 || result.status === 504)) {
            cooldowns.set(candidate, Date.now() + OPEN_COOLDOWN_MS);
          }
        }
        if (!mode || signal?.aborted) throw new Error("Relay session unavailable");
      } catch (error) {
        release();
        throw error;
      }

      const controller = new AbortController();
      let preferred = mode;
      let closing;
      let seq = 1;
      let cursor = 0;
      async function exchange(op, ordered, body, accept) {
        for (const backoff of [0, 150, 450, 1000]) {
          if (backoff) await delay(backoff, undefined, { signal: controller.signal });
          controller.signal.throwIfAborted();
          shutdown.signal.throwIfAborted();
          const candidate = preferred;
          const timeout = op === "down" ? 35_000 : 7000;
          const result = await request(candidate, op, { ...fields, ...ordered }, body, controller.signal, timeout).catch(() => null);
          if (result && result.status < 500 && result.status !== 429) {
            if (!accept(result)) throw new Error("Relay channel lost or response invalid");
            if (candidate === preferred) mode = candidate;
            return result;
          }
          // HTTP/1.1 reaches the same DO. Replay the same seq/cursor, never open a replacement.
          if (automatic && candidate === "h2-mux" && (!result || result.status === 502 || result.status === 504)) {
            preferred = "http-relay";
          }
        }
        throw new Error("Relay retry limit reached");
      }

      return {
        get mode() { return mode; },
        async send(message) {
          for (const body of uploadBatches(message, lane)) {
            await exchange("up", { seq }, body, (result) => result.status === 204 && result.headers["x-up-ack"] === String(seq));
            seq++;
          }
        },
        async poll(onMessage) {
          const started = Date.now();
          const result = await exchange("down", { cursor }, EMPTY, (reply) =>
            (reply.status === 204 && reply.headers["x-down-cursor"] === String(cursor)) ||
            (reply.status === 200 && reply.headers["x-down-cursor"] === String(cursor + 1)));
          if (result.status === 200) {
            parseFrames(result.body, lane);
            await onMessage(result.body);
            cursor++;
          } else if (Date.now() - started < 50) {
            await delay(50, undefined, { signal: controller.signal });
          }
        },
        close() {
          if (closing) return closing;
          controller.abort();
          // The DO idle alarm also cleans up clients that cannot reach it to close.
          closing = request(preferred, "close", fields, EMPTY, undefined, 1500).catch(() => {}).finally(release);
          return closing;
        }
      };
    },
    async probe(mode, host, credentials, signal) {
      if (!credentials) return false;
      const timeout = AbortSignal.timeout(6500);
      const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
      let channel;
      const abort = () => { void channel?.close(); };
      try {
        channel = await this.open({ ...credentials, host }, deadline, mode);
        deadline.throwIfAborted();
        deadline.addEventListener("abort", abort, { once: true });
        const ping = Buffer.from([5, 0, 0, 0, 0, 0, 0, 0]);
        await channel.send(ping);
        let ok = false;
        await channel.poll((data) => { ok = data.equals(Buffer.from([6, 0, 0, 0, 0, 0, 0, 0])); });
        return ok ? channel.mode : false;
      } catch {
        return false;
      } finally {
        deadline.removeEventListener("abort", abort);
        await channel?.close();
      }
    },
    async capabilities(mode, host) {
      try {
        const reply = await request(mode, "ping", { host }, EMPTY, undefined, 5000);
        if (reply.status !== 200 || reply.body.length > 4096) return false;
        const ping = JSON.parse(reply.body.toString("utf8"));
        return ping?.ok === true && ping.service === "proxygosha" && ping.relayProtocol === 1 &&
          Array.isArray(ping.transports) && ping.transports.includes(mode);
      } catch {
        return false;
      }
    },
    retire() {
      retired = true;
      if (!leases) destroy();
    },
    destroy
  };
}
