import fs from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { aetherFixture } from "./aether-socks.mjs";

// Reduced option rows from aether/src/cli.rs at CluvexStudio/Aether v2.4.0
// and PattNG's pinned patterniha/Aether d58f9d5 (both advertise both forms).
export const AETHER_HELP = `Aether - a censorship circumvention client.

Usage:
  aether [OPTIONS]

  --bind <addr>            local SOCKS5 listen address
  --config <path>          base identity config path
  --quick-reconnect        auto-accept reconnecting with the last known working gateway
  --no-quick-reconnect     always scan fresh, ignore any saved last-connection gateway
  -4                       scan/connect over IPv4 only
  -6                       scan/connect over IPv6 only
  --dual                   scan/connect over both IPv4 and IPv6
  --ip <v4|v6|both>        the same choice written out
  --peer <ip:port>         force a MASQUE/WireGuard peer, skip scanning
  --masque                 use MASQUE over QUIC/HTTP-3
  --wg, --wireguard, --warp
                           use classic WireGuard
  --gool, --wiw            use gool: a wireguard warp tunnel carried inside a masque one
  --gool-peer <ip:port>    the wireguard endpoint gool dials inside the tunnel
  --gool-classic           the older gool: wireguard tunneled in wireguard
  --mim, --masque-in-masque
                           use MASQUE-in-MASQUE
  --protocol <name>        masque | wg | gool | mim
  --wiw-outer <ip:port>    the outer hop, the one your network sees
  --mim-outer <ip:port>    the outer hop, the one your network sees
  --scan <mode>            turbo | balanced | thorough | verified | ironclad
  --noize <profile>        off | light | firewall | balanced | gfw | aggressive
  --h2, --http2            use HTTP/2 (TCP) instead of HTTP/3 (QUIC)
  --h3, --quic             use HTTP/3 (QUIC), without asking
  --h2-peer <ip:port>      override the peer used for the HTTP/2 transport
  --fragment               fragment the TLS ClientHello
  --tls-verify             hold the certificate of the MASQUE gateway to the pins aether carries
  --tor                    carry tor inside the tunnel
  --tor-bind <addr>        where the tor proxy listens with --tor and --tor-reverse
  --psiphon                carry psiphon inside the tunnel
  --psiphon-bind <addr>    where the psiphon proxy listens with --psiphon and --psiphon-reverse
  --psiphon-region <cc>    ask psiphon to leave from this country, e.g. DE.
`;

export const NAMED_ONLY_HELP = AETHER_HELP.replace(/^  (?:--(?:masque|wg,|gool,|mim,|dual)|-[46])[^\n]*\n/gm, "");
export const SHORT_ONLY_HELP = AETHER_HELP.replace(/^  --(?:protocol|ip) [^\n]*\n/gm, "");
// A synthetic help variant for testing advertised extensions, not a claim that either official core implements them.
export const EXTENDED_HELP = NAMED_ONLY_HELP
  .replace(/^  --(?:gool-classic|h2,|h3,|no-quick-reconnect|psiphon-region)[^\n]*\n/gm, "")
  .replace(/^  --protocol[^\n]*/m, "  --protocol <PROTOCOL>\n      [possible values: masque, masque-h2, wg, gool, gool-classic, mim]")
  .replace("<v4|v6|both>", "<v4|v6|dual>")
  .replace(/^  --psiphon +carry[^\n]*/m, "  --psiphon <auto|us|DE>        select the Psiphon region") +
  "  --exit-node <freedom|psiphon|tor|custom>   uplink profile\n  --dial-mode <oob.0>    dial mode\n  --finalmask <JSON>     numeric Xray masks\n";

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , mode, ...args] = process.argv;
  if (mode === "help" || mode === "overflow" || mode === "hang") {
    if (args.length !== 1 || args[0] !== "--help") throw new Error("Unexpected help arguments");
    if (process.platform === "linux" && !/^NoNewPrivs:[ \t]+1$/m.test(fs.readFileSync("/proc/thread-self/status", "utf8"))) {
      throw new Error("Fixture help process gained privileges");
    }
    if (mode === "help") process.stdout.write(AETHER_HELP);
    if (mode === "overflow") process.stderr.write("PRIVATE FIXTURE HELP".repeat(10000));
    if (mode === "hang") setInterval(() => {}, 1000);
  } else {
    const arg = (flag) => args.includes(flag) ? args[args.indexOf(flag) + 1] : "";
    if (mode === "quick") {
      const lastconn = join(process.cwd(), "aether-masque-lastconn.toml");
      if (fs.existsSync(lastconn)) fs.writeFileSync(join(process.cwd(), "reused"), "true");
      else fs.writeFileSync(lastconn, 'peer = "[2001:db8::1]:443"\nprofile = "firewall"\ncarrier = "masque-h3"\n');
    }
    // Only the configured exit speaks SOCKS; testing the auxiliary WARP port would fail readiness.
    const listener = arg(mode === "carrier" ? "--psiphon-bind" : "--bind");
    if (!/^127\.0\.0\.1:\d{4,5}$/.test(listener)) throw new Error("Unexpected fixture listener");
    aetherFixture().listen(Number(listener.split(":")[1]), "127.0.0.1");
  }
}
