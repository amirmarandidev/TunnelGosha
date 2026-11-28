import assert from "node:assert/strict";
import dgram from "node:dgram";
import { once } from "node:events";
import http from "node:http";
import net from "node:net";

const LOOPBACK = "127.0.0.1";

export async function listenLocal(server, host = LOOPBACK, port = 0) {
  const sockets = new Set();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.once("close", () => sockets.delete(socket));
  });
  server.listen(port, host);
  await once(server, "listening");
  return {
    server,
    port: server.address().port,
    close: () => new Promise((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(resolve);
    })
  };
}

function forwardLocal(client, targetPort, head, reply) {
  client.pause();
  client.setNoDelay(true);
  const upstream = net.connect({ host: LOOPBACK, port: targetPort });
  upstream.setNoDelay(true);
  upstream.on("error", () => client.destroy());
  upstream.once("close", () => client.destroy());
  client.once("close", () => upstream.destroy());
  upstream.once("connect", () => {
    if (client.destroyed) return;
    if (reply) client.write(reply);
    if (head?.length) upstream.write(head);
    client.pipe(upstream).pipe(client);
  });
}

export async function startWireTap(targetPort, { host, port, accept = () => true } = {}) {
  const connections = [];
  const server = net.createServer((socket) => {
    const chunks = [];
    connections.push(chunks);
    if (!accept()) return void socket.destroy();
    socket.on("data", (chunk) => chunks.push(chunk));
    forwardLocal(socket, targetPort);
  });
  return { ...await listenLocal(server, host, port), connections };
}

export function assertSplitClientHello(chunks, hostname, paced) {
  const wire = Buffer.concat(chunks);
  const payloads = [];
  const boundaries = [];
  const wireBoundaries = [];
  let offset = 0;
  let payloadLength = 0;
  let helloLength;
  while (helloLength === undefined || payloadLength < helloLength) {
    assert.ok(offset + 5 <= wire.length, "Missing complete TLS record header");
    assert.equal(wire[offset], 0x16, "ClientHello must use TLS Handshake records");
    assert.equal(wire[offset + 1], 3);
    const length = wire.readUInt16BE(offset + 3);
    const end = offset + 5 + length;
    assert.ok(length > 0 && end <= wire.length, "Invalid TLS handshake record length");
    payloads.push(wire.subarray(offset + 5, end));
    payloadLength += length;
    boundaries.push(payloadLength);
    wireBoundaries.push(end);
    offset = end;
    if (helloLength === undefined && payloadLength >= 4) {
      const header = Buffer.concat(payloads);
      assert.equal(header[0], 1, "Expected ClientHello as first handshake message");
      helloLength = 4 + header.readUIntBE(1, 3);
    }
  }

  const hello = Buffer.concat(payloads).subarray(0, helloLength);
  // Skip the session ID, cipher suites and compression methods to reach extensions.
  let pos = 4 + 2 + 32;
  pos += 1 + hello[pos];
  pos += 2 + hello.readUInt16BE(pos);
  pos += 1 + hello[pos];
  const extensionsEnd = pos + 2 + hello.readUInt16BE(pos);
  pos += 2;
  while (pos < extensionsEnd && hello.readUInt16BE(pos) !== 0) {
    pos += 4 + hello.readUInt16BE(pos + 2);
  }
  assert.ok(pos + 9 <= extensionsEnd, "ClientHello has no SNI extension");
  assert.equal(hello[pos + 6], 0, "Expected an SNI host_name entry");
  const start = pos + 9;
  const end = start + hello.readUInt16BE(pos + 7);
  assert.equal(hello.toString("ascii", start, end), hostname);
  assert.ok(boundaries.some((boundary) => start < boundary && boundary < end), "SNI hostname must straddle TLS records");

  if (paced) {
    // TCP read sizes are arbitrary. Only require an observed break within a record,
    // not a given packet count, fragment size, or elapsed wall time.
    let readEnd = 0;
    assert.ok(chunks.some((chunk) => {
      readEnd += chunk.length;
      return readEnd < offset && !wireBoundaries.includes(readEnd);
    }), "both mode should deliver part of a TLS record in a separate TCP read");
  }
}

export async function startMockDns({ silent = false } = {}) {
  const queries = [];
  const server = dgram.createSocket("udp4");
  server.on("message", (packet, peer) => {
    let end = 12;
    const labels = [];
    while (packet[end]) {
      const length = packet[end++];
      labels.push(packet.toString("ascii", end, end + length));
      end += length;
    }
    const type = packet.readUInt16BE(end + 1);
    queries.push({ name: labels.join("."), type });
    if (silent) return;
    const answer = Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 127, 0, 0, 1]);
    const header = Buffer.alloc(12);
    packet.copy(header, 0, 0, 2);
    header.writeUInt16BE(0x8180, 2);
    header.writeUInt16BE(1, 4);
    if (type === 1) header.writeUInt16BE(1, 6);
    server.send(Buffer.concat([header, packet.subarray(12, end + 5), ...(type === 1 ? [answer] : [])]), peer.port, peer.address);
  });
  server.bind(0, LOOPBACK);
  await once(server, "listening");
  return { port: server.address().port, queries, close: () => new Promise((resolve) => server.close(resolve)) };
}

export async function startMockProxy(kind, targetPort, username, password) {
  const requests = [];
  let server;
  if (kind === "http") {
    const basic = "Basic " + Buffer.from(`${username}:${password}`).toString("base64");
    server = http.createServer((req, res) => res.writeHead(405).end());
    server.on("connect", (req, socket, head) => {
      const [host, port] = req.url.split(":");
      const authorized = req.headers["proxy-authorization"] === basic;
      requests.push({ host, port: Number(port), authorized });
      if (!authorized) return void socket.end("HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n");
      forwardLocal(socket, targetPort, head, "HTTP/1.1 200 Connection Established\r\n\r\n");
    });
  } else {
    server = net.createServer((socket) => {
      let pending = Buffer.alloc(0);
      let phase = 0;
      const parse = (chunk) => {
        pending = Buffer.concat([pending, chunk]);
        if (phase === 0) {
          if (pending.length < 2 || pending.length < 2 + pending[1]) return;
          const end = 2 + pending[1];
          if (pending[0] !== 5 || !pending.subarray(2, end).includes(2)) return void socket.end(Buffer.from([5, 255]));
          socket.write(Buffer.from([5, 2]));
          pending = pending.subarray(end);
          phase++;
        }
        if (phase === 1) {
          if (pending.length < 2 || pending.length < 3 + pending[1]) return;
          const passwordOffset = 2 + pending[1];
          const end = passwordOffset + 1 + pending[passwordOffset];
          if (pending.length < end) return;
          if (pending[0] !== 1 || pending.toString("utf8", 2, passwordOffset) !== username ||
            pending.toString("utf8", passwordOffset + 1, end) !== password) return void socket.end(Buffer.from([1, 1]));
          socket.write(Buffer.from([1, 0]));
          pending = pending.subarray(end);
          phase++;
        }
        if (pending.length < 5) return;
        const type = pending[3];
        if (pending[0] !== 5 || pending[1] !== 1 || pending[2] !== 0 || (type !== 1 && type !== 3)) {
          return void socket.destroy();
        }
        const portOffset = type === 1 ? 8 : 5 + pending[4];
        if (pending.length < portOffset + 2) return;
        const host = type === 1 ? pending.subarray(4, 8).join(".") : pending.toString("ascii", 5, portOffset);
        requests.push({ host, port: pending.readUInt16BE(portOffset), authorized: true });
        socket.off("data", parse);
        forwardLocal(socket, targetPort, pending.subarray(portOffset + 2), Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]));
      };
      socket.on("data", parse);
    });
  }
  return { ...await listenLocal(server), requests };
}
