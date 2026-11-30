import http from "node:http";
import { pathToFileURL } from "node:url";
import { createOutbound, ipLiteral, loadOutboundConfig } from "../src/outbound.mjs";
import { HOP_MAX_REQUEST, RELAY_PREFIX, readResponse, requestHttps } from "../src/relay.mjs";

// Put this loopback listener behind HTTPS with a request-size limit and rate limit.
// It has a single fixed destination and never reads keys or caller headers.
export function createHopForwarder(env) {
  let target;
  try {
    target = new URL(env.HOP_WORKER_URL);
    if (target.protocol !== "https:" || target.username || target.password || target.search || target.hash || target.pathname !== "/") throw new Error();
  } catch {
    throw new Error("HOP_WORKER_URL must be the fixed HTTPS Worker origin.");
  }
  const upstreamIp = ipLiteral(env.UPSTREAM_IP || "");
  const upstreamFamily = env.UPSTREAM_FAMILY || "auto";
  const maxSockets = Number(env.HOP_MAX_REQUESTS || 288);
  if ((env.UPSTREAM_IP && !upstreamIp) || !["auto", "4", "6"].includes(upstreamFamily) ||
      !Number.isInteger(maxSockets) || maxSockets < 1 || maxSockets > 1056) throw new Error("Invalid hop limits or egress settings.");
  const outbound = createOutbound({
    ...loadOutboundConfig(env, { upstreamIp, upstreamFamily }), upstreamIp, upstreamFamily,
    upstreamHost: ipLiteral(target.hostname) || target.hostname, upstreamPort: Number(target.port || 443), upstreamIsHttps: true,
    wsHandshakeTimeoutMs: 6000, wsKeepAliveMs: 20000, tcpBufferBytes: 64 * 1024
  }, { maxSockets });
  let requests = 0;
  const server = http.createServer({ headersTimeout: 10000, requestTimeout: 15000, maxHeaderSize: 4096 }, async (req, res) => {
    const send = (status, body, headers) => {
      if (!res.destroyed) res.writeHead(status, { "Cache-Control": "no-store", ...headers }).end(body);
    };
    if (req.method !== "POST" || req.url !== "/envelope" || req.headers["content-type"] !== "application/octet-stream") {
      return send(404, undefined, { Connection: "close" });
    }
    const length = Number(req.headers["content-length"]);
    if (!Number.isInteger(length) || length < 32 || length > HOP_MAX_REQUEST) return send(400, undefined, { Connection: "close" });
    if (requests >= maxSockets) return send(429, undefined, { Connection: "close" });
    const stop = new AbortController();
    res.once("close", () => stop.abort());
    requests++;
    try {
      const body = await readResponse(req, HOP_MAX_REQUEST);
      const reply = await requestHttps(target, `${RELAY_PREFIX}/envelope`, outbound.agent, {
        method: "POST", body, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(34000)]),
        headers: { "Content-Type": "application/octet-stream", "Content-Length": body.length }
      });
      if (reply.status === 200 && reply.headers["content-type"] === "application/octet-stream") {
        send(200, reply.body, { "Content-Type": "application/octet-stream", "Content-Length": reply.body.length });
      } else {
        send(reply.status >= 500 || reply.status === 429 ? reply.status : 404);
      }
    } catch {
      send(502);
    } finally {
      requests--;
    }
  });
  server.once("close", () => outbound.destroy());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const port = Number(process.env.HOP_LISTEN_PORT || 8081);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error();
    const server = createHopForwarder(process.env);
    server.on("error", () => { process.stderr.write("Hop listener failed. Check the port.\n"); process.exitCode = 1; });
    server.listen(port, "127.0.0.1");
  } catch {
    process.stderr.write("Invalid hop configuration. Check HOP_WORKER_URL, HOP_LISTEN_PORT and outbound settings.\n");
    process.exitCode = 1;
  }
}
