import https from "node:https";
import { isIP } from "node:net";
import tls from "node:tls";
import { createOutbound, launchAether } from "./outbound.mjs";
import { aetherEnv, loadAetherConfig } from "./outbound-aether.mjs";
import { readWarpStatus } from "./aether-warp.mjs";

// Cloudflare's published WARP ingress ranges and a verified Aether MASQUE edge, not the Worker CDN pool.
const INGRESS = {
  masque: { 4: ["162.159.197.3", "162.159.198.1", "162.159.192.1"], 6: ["2606:4700:102::3", "2606:4700:102::1", "2606:4700:102::2"] },
  wg: { 4: ["162.159.193.1", "162.159.193.2", "162.159.193.3"], 6: ["2606:4700:100::1", "2606:4700:100::2", "2606:4700:100::3"] }
};
const TRACE_HOST = "www.cloudflare.com";
const TRACE_PATH = "/cdn-cgi/trace";
const MASQUE_AUTHORITY = "cloudflareaccess.com";
const peerValue = (host, port) => `${isIP(host) === 6 ? `[${host}]` : host}:${port}`;

function probeTlsIngress({ host, port }, signal, fixture) {
  return new Promise((resolve) => {
    const socket = tls.connect({ host, port, servername: fixture?.servername || MASQUE_AUTHORITY, ALPNProtocols: ["h2"],
      rejectUnauthorized: true, minVersion: "TLSv1.2", signal, ...(fixture?.ca ? { ca: fixture.ca } : {}) });
    socket.once("secureConnect", () => {
      resolve(socket.authorized && socket.alpnProtocol === "h2");
      socket.destroy();
    });
    socket.once("error", () => resolve(false));
    socket.once("close", () => resolve(false));
  });
}

async function probeCore(cfg, { host, port }, signal) {
  const core = loadAetherConfig({ ...aetherEnv(cfg), AETHER_SOCKS_PORT: "", AETHER_PEER: peerValue(host, port),
    AETHER_QUICK_RECONNECT: "false", AETHER_EXIT_NODE: "freedom", AETHER_PSIPHON: "off", AETHER_TOR: "false",
    AETHER_DIAL_MODE: "", AETHER_FINALMASK: "" }, cfg.upstreamFamily);
  const runner = await launchAether({ ...cfg, ...core }, false, { signal });
  const route = createOutbound({ ...cfg, upstreamHost: TRACE_HOST, upstreamPort: 443, upstreamIp: "", upstreamIsHttps: true,
    upstreamDnsMode: "system", tlsFragmentMode: "off", outboundMode: "proxy", upstreamProxy: runner.proxy });
  try {
    return await new Promise((resolve) => {
      const req = https.get({ hostname: TRACE_HOST, path: TRACE_PATH, agent: route.agent, tgSignal: signal, signal }, (res) => {
        if (res.statusCode !== 200) { res.destroy(); return resolve(false); }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
          if (body.length > 4096) { res.destroy(); resolve(false); }
        });
        res.once("end", () => resolve(/^warp=(?:on|plus)\r?$/m.test(body)));
        res.once("error", () => resolve(false));
        res.once("aborted", () => resolve(false));
      });
      req.once("error", () => resolve(false));
    });
  } finally {
    route.destroy();
    runner.stop();
    await runner.exited;
  }
}

export async function scanAetherEndpoint(cfg, { signal, fixture } = {}) {
  if (fixture && !cfg.allowHttpInTests) throw new Error("Aether scan fixture is disabled.");
  const { protocol, scan } = cfg.aetherProfile;
  const wireguard = protocol === "wg" || protocol === "gool-classic";
  const family = cfg.upstreamFamily === "auto" ? [4, 6] : [Number(cfg.upstreamFamily)];
  const limit = ({ turbo: 1, thorough: 3, ironclad: 3 })[scan] || 2;
  const ingress = INGRESS[wireguard ? "wg" : "masque"];
  const candidates = fixture?.candidates || Array.from({ length: limit }, (_, i) => family.map((f) => ({
    host: ingress[f][i], port: wireguard ? 2408 : 443
  }))).flat();
  if (fixture && (!Array.isArray(candidates) || candidates.length > 6 || candidates.some(({ host, port }) =>
    !["127.0.0.1", "::1"].includes(host) || !Number.isInteger(port) || port < 1 || port > 65535))) throw new Error("Invalid Aether scan fixture.");
  const deadline = AbortSignal.any([AbortSignal.timeout(26000), ...(signal ? [signal] : [])]);
  async function best(probe, list, timeoutMs, evidence, width) {
    const results = [];
    for (let i = 0; i < list.length && !deadline.aborted; i += width) {
      await Promise.all(list.slice(i, i + width).map(async (candidate) => {
        const started = performance.now();
        try {
          if (await probe(candidate, AbortSignal.any([deadline, AbortSignal.timeout(timeoutMs)]))) {
            results.push({ peer: peerValue(candidate.host, candidate.port), ms: Math.round(performance.now() - started), evidence });
          }
        } catch {}
      }));
      if (results.length && scan !== "thorough" && scan !== "ironclad") break;
    }
    return results.sort((a, b) => a.ms - b.ms)[0];
  }
  if (!fixture && cfg.aetherBin && readWarpStatus(cfg.aetherStateDir).enrolled) {
    // Reuse one enrollment sequentially rather than open two tunnels for the same device identity.
    const result = await best((candidate, stop) => probeCore(cfg, candidate, stop), candidates.slice(0, 2), 9500, "warp", 1);
    if (result) return result;
  }
  if (wireguard) return null; // A TCP probe cannot verify a WireGuard UDP peer.
  return await best((candidate, stop) => probeTlsIngress(candidate, stop, fixture), candidates, 1800, "tls-h2", 2) || null;
}
