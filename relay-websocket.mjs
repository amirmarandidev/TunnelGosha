import { constants as bufferConstants, isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const BAD_REQUEST = "HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\nSec-WebSocket-Version: 13\r\n\r\n";
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const EMPTY = Buffer.alloc(0);
const CLOSE_TIMEOUT_MS = 5000;
const OPEN = 0, CLOSING = 1, ENDING = 2, CLOSED = 3;

const trimOws = (value) => value.replace(/^[ \t]+|[ \t]+$/g, "");
const hasToken = (value, token) => typeof value === "string" &&
  value.split(",").some((entry) => trimOws(entry).toLowerCase() === token);

function handshakeKey(req, protocol) {
  const headers = req?.headers;
  if (!headers || req.method !== "GET" || !/^1\.[1-9][0-9]*$/.test(req.httpVersion) ||
      typeof headers.host !== "string" || !trimOws(headers.host) || req.headersDistinct?.host?.length > 1 ||
      !hasToken(headers.upgrade, "websocket") || !hasToken(headers.connection, "upgrade")) return null;

  const bodyLength = headers["content-length"];
  if (headers["transfer-encoding"] !== undefined ||
      (bodyLength !== undefined && (typeof bodyLength !== "string" || !/^0+$/.test(trimOws(bodyLength))))) return null;

  const version = headers["sec-websocket-version"];
  const rawKey = headers["sec-websocket-key"];
  if (typeof version !== "string" || trimOws(version) !== "13" || typeof rawKey !== "string") return null;
  const key = trimOws(rawKey);
  if (key.length !== 24 || !key.endsWith("==") || Buffer.from(key, "base64").toString("base64") !== key) return null;

  if (protocol != null && (typeof protocol !== "string" || !TOKEN.test(protocol))) return null;
  const offered = headers["sec-websocket-protocol"];
  if (offered === undefined) return protocol == null ? key : null;
  if (typeof offered !== "string") return null;
  const choices = offered.split(",").map(trimOws);
  if (choices.some((choice) => !TOKEN.test(choice)) || new Set(choices).size !== choices.length ||
      (protocol != null && !choices.includes(protocol))) return null;
  return key;
}

export function validateRelayWebSocket(req, protocol) {
  return handshakeKey(req, protocol) !== null;
}

function encodeFrame(opcode, payload) {
  const length = payload.length;
  const headerLength = length < 126 ? 2 : length <= 0xffff ? 4 : 10;
  const frame = Buffer.allocUnsafe(headerLength + length);
  frame[0] = 0x80 | opcode;
  if (headerLength === 2) frame[1] = length;
  else if (headerLength === 4) {
    frame[1] = 126;
    frame.writeUInt16BE(length, 2);
  } else {
    frame[1] = 127;
    frame.writeBigUInt64BE(BigInt(length), 2);
  }
  payload.copy(frame, headerLength);
  return frame;
}

function validCloseCode(code) {
  return Number.isInteger(code) && (
    (code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006) ||
    (code >= 3000 && code <= 4999)
  );
}

function closeFrame(code) {
  const payload = Buffer.alloc(2);
  payload.writeUInt16BE(code);
  return encodeFrame(8, payload);
}

function ignoreSocketError() {}

export function acceptRelayWebSocket(req, socket, head, protocol, {
  idleMs = 180000,
  onMessage,
  onClose,
  maxMessageBytes = 16 * 1024 * 1024
} = {}) {
  if (!Number.isInteger(idleMs) || idleMs < 0 || idleMs > 0x7fffffff) throw new RangeError("Invalid WebSocket idle timeout");
  if (!Number.isSafeInteger(maxMessageBytes) || maxMessageBytes < 0 || maxMessageBytes > bufferConstants.MAX_LENGTH - 10) {
    throw new RangeError("Invalid WebSocket message limit");
  }

  let state = OPEN;
  let idleTimer, closeTimer;
  let sending = false;
  const writes = new Set();

  const header = Buffer.alloc(14);
  const controlPayload = Buffer.alloc(125);
  let headerBytes = 0;
  let lengthEnd = 2;
  let frameLength = -1;
  let frameBytes = 0;
  let opcode, final;
  let fragmented = false;
  let message = EMPTY;
  let messageBytes = 0;

  function write(data) {
    return new Promise((resolve, reject) => {
      if (socket.destroyed || !socket.writable) return reject(new Error("WebSocket socket is not writable"));
      const done = (error) => {
        if (!writes.delete(done)) return;
        if (error) reject(error);
        else {
          idleTimer?.refresh();
          resolve();
        }
      };
      writes.add(done);
      try { socket.write(data, done); } catch (error) { done(error); }
    });
  }

  function beginClosing() {
    state = CLOSING;
    clearTimeout(idleTimer);
    idleTimer = undefined;
    message = EMPTY;
    closeTimer = setTimeout(terminate, CLOSE_TIMEOUT_MS).unref();
    // Cleanup can use the returned handle, even when the upgrade was rejected.
    if (onClose) void Promise.resolve().then(() => onClose()).catch(() => {});
  }

  function terminate() {
    if (state === CLOSED) return;
    if (state === OPEN) beginClosing();
    state = CLOSED;
    clearTimeout(closeTimer);
    head = undefined;
    socket.off("data", onData);
    socket.off("end", onEnd);
    socket.off("close", terminate);
    socket.on("error", ignoreSocketError);
    socket.off("error", terminate);
    if (writes.size) {
      const error = new Error("WebSocket closed before write completed");
      for (const done of writes) done(error);
    }
    if (!socket.destroyed) socket.destroy();
  }

  function endSocket(data) {
    if (state >= ENDING) return;
    if (state === OPEN) beginClosing();
    state = ENDING;
    socket.pause();
    socket.off("data", onData);
    if (socket.destroyed || !socket.writable) return terminate();
    try { socket.end(data, terminate); } catch { terminate(); }
  }

  function fail(code) {
    endSocket(state === OPEN ? closeFrame(code) : undefined);
  }

  function close(code = 1000) {
    if (state !== OPEN) return;
    if (!validCloseCode(code) || code === 1010) throw new RangeError("Invalid server WebSocket close code");
    const frame = closeFrame(code);
    beginClosing();
    void write(frame).catch(terminate);
  }

  function onEnd() {
    if (state === OPEN) terminate();
    else if (state === CLOSING) endSocket();
  }

  async function consume(chunk) {
    let offset = 0;
    function copyHeader(end) {
      const count = Math.min(end - headerBytes, chunk.length - offset);
      if (count > 0) {
        chunk.copy(header, headerBytes, offset, offset + count);
        headerBytes += count;
        offset += count;
      }
      return headerBytes === end;
    }

    try {
      while (state < ENDING && offset < chunk.length) {
        if (headerBytes < 2) {
          if (!copyHeader(2)) break;
          final = (header[0] & 0x80) !== 0;
          opcode = header[0] & 0x0f;
          const size = header[1] & 0x7f;
          if ((header[0] & 0x70) || !(header[1] & 0x80)) return fail(1002);
          if (opcode >= 8) {
            if (opcode > 10 || !final || size > 125 || (opcode === 8 && size === 1)) return fail(1002);
          } else if (opcode > 2 || (opcode === 0) !== fragmented) {
            return fail(1002);
          }
          lengthEnd = size === 126 ? 4 : size === 127 ? 10 : 2;
        }

        const control = opcode >= 8;
        if (frameLength < 0) {
          if (!copyHeader(lengthEnd)) break;
          let length = header[1] & 0x7f;
          if (lengthEnd === 4) {
            length = header.readUInt16BE(2);
            if (length < 126) return fail(1002);
          } else if (lengthEnd === 10) {
            const wideLength = header.readBigUInt64BE(2);
            if (wideLength < 65536n || (header[2] & 0x80)) return fail(1002);
            length = Number(wideLength);
          }
          if (opcode === 1) return fail(1003);
          if (!control && length > maxMessageBytes - messageBytes) return fail(1009);
          frameLength = length;
        }

        if (!copyHeader(lengthEnd + 4)) break;
        const count = Math.min(frameLength - frameBytes, chunk.length - offset);
        if (count > 0) {
          if (control || state === OPEN) {
            // Grow on receipt, not from the advertised length or number of fragments.
            const start = control ? frameBytes : messageBytes;
            if (!control && start + count > message.length) {
              const grown = Buffer.alloc(Math.min(maxMessageBytes, Math.max(start + count, message.length * 2)));
              message.copy(grown, 0, 0, start);
              message = grown;
            }
            const target = control ? controlPayload : message;
            for (let i = 0; i < count; i++) {
              target[start + i] = chunk[offset + i] ^ header[lengthEnd + ((frameBytes + i) & 3)];
            }
          }
          if (!control) messageBytes += count;
          frameBytes += count;
          offset += count;
        }
        if (frameBytes !== frameLength) break;

        const length = frameLength;
        headerBytes = frameBytes = 0;
        frameLength = -1;
        if (opcode === 8) {
          const payload = controlPayload.subarray(0, length);
          const code = length ? payload.readUInt16BE(0) : 0;
          if (length && !validCloseCode(code)) return fail(1002);
          if (length && !isUtf8(payload.subarray(2))) return fail(1007);
          return endSocket(state === OPEN ? encodeFrame(8, code === 1010 ? EMPTY : payload) : undefined);
        }
        if (opcode === 9) await write(encodeFrame(10, controlPayload.subarray(0, length)));
        if (!control) {
          fragmented = !final;
          if (final) {
            const payload = message.subarray(0, messageBytes);
            message = EMPTY;
            messageBytes = 0;
            if (state === OPEN) await onMessage?.(payload);
          }
        }
      }
    } catch {
      fail(1011);
    } finally {
      if (state < ENDING) socket.resume();
    }
  }

  function onData(chunk) {
    socket.pause();
    idleTimer?.refresh();
    void consume(chunk);
  }

  socket.on("error", terminate);
  socket.once("close", terminate);
  socket.once("end", onEnd);
  socket.pause();

  const key = handshakeKey(req, protocol);
  if (socket.destroyed || !socket.writable || socket.readableEnded) terminate();
  else if (!key) endSocket(BAD_REQUEST);
  else {
    const accept = createHash("sha1").update(key + GUID).digest("base64");
    const response = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      (protocol == null ? "" : `Sec-WebSocket-Protocol: ${protocol}\r\n`) + "\r\n";
    socket.on("data", onData);
    if (idleMs) idleTimer = setTimeout(() => close(1001), idleMs).unref();
    void write(response).then(() => {
      const initial = head;
      head = undefined;
      if (state >= ENDING) return;
      if (initial?.length) onData(initial);
      else socket.resume();
    }).catch(terminate);
  }

  return {
    async send(bytes) {
      if (state !== OPEN) throw new Error("WebSocket is closing or closed");
      if (sending) throw new Error("Await the pending WebSocket send before sending again");
      const payload = ArrayBuffer.isView(bytes) ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) :
        bytes instanceof ArrayBuffer ? Buffer.from(bytes) : null;
      if (payload === null) throw new TypeError("WebSocket send requires bytes");
      if (payload.length > maxMessageBytes) throw new RangeError("WebSocket message exceeds limit");
      sending = true;
      try { await write(encodeFrame(2, payload)); }
      catch (error) { terminate(); throw error; }
      finally { sending = false; }
    },
    close,
    get closed() { return state !== OPEN; }
  };
}
