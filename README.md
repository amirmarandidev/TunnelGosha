# TunnelGosha — Iran Server Relay Companion for ProxyGosha

> The optional Iranian VPS or local desktop relay for **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**. No npm dependencies, with a built-in IP & DNS Scanner, Auto-DPI route tester, and a private browser control panel.

<p align="center">
  <a href="https://github.com/amirmarandidev/TunnelGosha/stargazers"><img src="https://img.shields.io/github/stars/amirmarandidev/TunnelGosha?style=for-the-badge&color=gold" alt="GitHub Stars"></a>
  <a href="https://github.com/amirmarandidev/ProxyGosha"><img src="https://img.shields.io/badge/Companion_for-ProxyGosha-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Companion for ProxyGosha"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-18%2B%20Zero--Deps-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 18+ Zero Dependencies"></a>
  <a href="https://desktop.telegram.org/"><img src="https://img.shields.io/badge/Telegram-WEB%20Proxy-2CA5E0?style=for-the-badge&logo=telegram&logoColor=white" alt="Telegram WEB Proxy"></a>
</p>

<p align="center">
  <a href="README.md"><b>English</b></a> •
  <a href="docs/README.ar.md"><b>العربية</b></a> •
  <a href="docs/README.fa.md"><b>فارسی</b></a> •
  <a href="docs/README.ru.md"><b>Русский</b></a> •
  <a href="docs/README.zh.md"><b>简体中文</b></a> •
  <a href="docs/llms.txt"><b>llms.txt</b></a>
</p>

---

<p align="center">
  <a href="https://t.me/amirdotlog"><img src="https://img.shields.io/badge/Telegram-amirdotlog-2CA5E0?style=for-the-badge&logo=telegram&logoColor=white" alt="Telegram Channel"></a>
  <a href="https://www.youtube.com/@amirmarandidev"><img src="https://img.shields.io/badge/YouTube-amirmarandidev-red?style=for-the-badge&logo=youtube&logoColor=white" alt="YouTube Channel"></a>
</p>

> [!NOTE]
> 🔗 **Main Project Required First:** TunnelGosha works together with **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** (your free Telegram WEB Proxy running on Cloudflare Workers). If you haven't set up ProxyGosha yet, follow the 5-minute setup guide there first!  
> 📢 **Telegram Updates Channel:** Join **[t.me/amirdotlog](https://t.me/amirdotlog)** for clean domains, updates, and tips.  
> 🔴 **YouTube Channel:** Watch setup walkthroughs at **[youtube.com/@amirmarandidev](https://www.youtube.com/@amirmarandidev)**.

---

## Highlights

- 🔎 **Built-in IP & DNS Scanner right inside the Web Panel:** Launch **IP Scanner** from the **Clean IP** or **DNS settings** page (or the sidebar) to test DNS/DoH resolvers or scan Cloudflare IP ranges directly from your Iran server. Sort Clean IPs by latency, pin a single IP into a live draft preview, or multi-select up to 32 verified Clean IPs / up to 8 compatible DNS resolvers — changes apply only when you explicitly click **Save**.
- **Independent outbound settings:** Keep the default WebSocket transport and choose direct access, a SOCKS5/HTTP CONNECT proxy, or a user-supplied Xray VLESS-Reality outbound. Choose DNS, destination IPs, and verified TLS ClientHello fragmentation separately. **Auto-DPI** compares a bounded set of routes before you apply anything.
- 🎨 **Sectioned Zero-JS Glassmorphism Panel Workspace (`/<PANEL_KEY>`):** Responsive sidebar navigation (`Overview`, `Network`, `Clean IP`, `DNS settings`, `TLS fragmentation`, `Relay`, `Outbound connection`) with English/Persian switching, quick DoH presets (`Cloudflare`, `Google Public DNS`, `AdGuard Unfiltered`), section-isolated saves, **IP Scanner**, and the 5-Stage Doctor.
- ⚡ **Live Health Sync with [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha):** ProxyGosha's panel now detects TunnelGosha live at the top of the page (Green = Connected with version, ping, profile, and active sessions; Red = Disconnected / Not Configured) and lets you toggle Tunnel Mode on or off in one click.
- 🚀 **Pairing Install (`--pair=`) & Interactive Menu:** Download the private pairing command from **ProxyGosha → ⚡ Tunnel Mode** to set up the VPS with Node.js, Caddy Auto-HTTPS, TCP BBR, the `sudo tunnelgosha` menu, and your private Web Panel.

<details>
<summary><b>Previous release (v1.1.0)</b></summary>

- **v1.1.0:** Added 1-line `--pair=` installer, interactive `sudo tunnelgosha` CLI menu, 5-Stage Doctor, Secret Glassmorphism Web Panel, `video`/`balanced`/`mobile` profiles, `UPSTREAM_FAMILY=4` default, TCP BBR helper, and Iran-tuned Caddy configuration.

</details>

---

## What this is

Normally, **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** works completely free with **no server** (`Telegram → ProxyGosha on Cloudflare → Telegram`).

However, when your mobile or home ISP heavily slows down or blocks direct connections to Cloudflare, **TunnelGosha** lets you place your own **Iranian VPS** in front of ProxyGosha as a clean, private bridge:

```text
Telegram  ──(HTTPS/WSS :443)──▶  TunnelGosha (Your Iran VPS)  ──(Encrypted TLS + RELAY_KEY)──▶  ProxyGosha (Cloudflare)  ──▶  Telegram
```

- **It looks like a normal website.** Anyone opening your Iran domain in a browser sees the exact same decoy store from your ProxyGosha Worker.
- **It does not decrypt chats.** TunnelGosha carries encrypted Telegram transport bytes; it does not change how Telegram encrypts chats.
- **Your admin panel stays isolated.** ProxyGosha strictly blocks its admin routes on traffic coming through TunnelGosha.
- **One VPS is enough.** The default verified WebSocket path needs neither a second VPS nor a Worker Durable Object (`PROXY_DO`). The optional outbound proxy and Reality modes work with that same WebSocket path without a Durable Object.
- **Zero npm dependencies.** The default relay uses only standard Node.js (`>= 18.18`). Xray is optional and not bundled or downloaded.

---

## Before you start

You need:

1. **A working [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) Worker on Cloudflare.** Use matching source builds for the private exports and new relay modes.
2. **One Iranian VPS (Ubuntu / Debian or Docker)** with a working route to the Worker. A separate proxy, Reality server, or HTTPS hop is optional. For desktop use instead, see [Local mode](#local-mode).
3. **A domain name pointed to your Iran VPS IP (required).** Official Telegram WEB Proxy rejects raw IP addresses and requires valid HTTPS on port `443`:
   - Point a DNS **`A` record** (for example `ir.yourdomain.ir`) directly to your **Iran VPS IP**.
   - Keep it **DNS-only** (if using Cloudflare DNS, turn the cloud **gray**, NOT orange — otherwise traffic goes straight to Cloudflare instead of your Iran server).
   - Keep ports **80** and **443** open so **Caddy** can automatically issue a free HTTPS certificate.

---

## Setup — three simple steps

### Step 1 — Export pairing settings from ProxyGosha

1. Open your **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** panel (`https://your-cf-domain.com/<ADMIN_KEY>`).
2. Click **⚡ Tunnel Mode** in the top header.
3. Choose **Download Pairing Command** (`--pair=...`) or **Download TunnelGosha .env**. The export includes the Worker URL, `RELAY_KEY` and `PROXY_SECRET`; keep it private and out of logs.

### Step 2 — Run TunnelGosha on your Iran VPS

#### Option A: Automatic Install (Ubuntu / Debian)

Run the downloaded pairing command in your TunnelGosha source directory on the VPS:

```bash
sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>
```

If you use the private `.env` export instead, use it as `.env` and run `sudo bash install.sh --from-env`.

The installer configures Node.js, Caddy HTTPS, optional TCP BBR, the `sudo tunnelgosha` menu, and the private Web Panel. It does not print the panel key. Use `sudo tunnelgosha link` only from a private terminal to retrieve the panel URL and Telegram links.

#### Option B: Docker Compose (TunnelGosha + Caddy Auto-HTTPS)

```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
cp .env.example .env
# Apply the settings from the private TunnelGosha .env download
docker compose up -d --build
```

#### Option C: Manual Run (Node.js + Caddy or Nginx)

```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
cp .env.example .env
# Fill in PUBLIC_DOMAIN, UPSTREAM_URL, RELAY_KEY
node server.mjs
```

Place **[Caddy](examples/Caddyfile.example)** (recommended for automatic HTTPS) or **[Nginx](examples/nginx.conf.example)** in front of `127.0.0.1:8080`.

### Step 3 — Connect & Manage Easily

Keep `.env` readable and writable only by its owner (`0600` on Unix, equivalent access controls elsewhere). On an installed VPS, `/etc/tunnelgosha/.env` is owned by the `tunnelgosha` service account.

- **From your browser (no SSH):** The private Zero-JS, CSRF-protected panel (`https://ir.yourdomain.ir/<PANEL_KEY>`, add `?lang=fa` for Persian) is served directly by TunnelGosha, even in hop mode. Use it for settings, **IP Scanner**, **Auto-DPI**, or **Doctor**. Stored secrets are not echoed in the panel HTML or diagnostics. With `PROXY_SECRET` configured, use `node server.mjs --print-link` in a private terminal for the Telegram link. `sudo tunnelgosha link` can also show the panel URL and Telegram links. Never log either command's output.
- **From SSH (`sudo tunnelgosha`):** Open a numbered menu anytime — no Linux commands to remember.
- **Live status in ProxyGosha:** Set `RELAY_DOMAIN` in **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) → ⚡ Tunnel Mode**. The status bar turns green when the authenticated check succeeds and can show the active relay modes TunnelGosha reports.

---

## Relay transports

Use complete, matching source checkouts of both projects. `RELAY_TRANSPORT` controls how TunnelGosha carries the client protocol; it does not select `OUTBOUND_MODE`. Translation expects the default Worker WebSocket bridge. A client using `CARRIER=https` already speaks HTTP: its requests are not translated, though full hop seals and forwards them.

| `RELAY_TRANSPORT` | What it does |
|---|---|
| `ws` (default) | Passes the WebSocket through to the Worker without `PROXY_DO`, including over an outbound proxy or Reality. |
| `auto` | Tries `h2-mux`, `http-relay`, then stateless `ws` before accepting the client WebSocket. Caches verified carrier absence or a `404` marked `no-do` for five minutes and backs off for 30 seconds on transient failures. An active H2 channel can retry over H1 to the same Durable Object, not open a replacement channel. |
| `h2-mux` / `http-relay` | Both serialize uploads and use downlink long polls. `h2-mux` uses pooled TLS connections with ALPN `h2`; `http-relay` uses HTTPS/1.1. Neither uses a duplex Worker request. Explicit selections fail closed rather than changing carriers. |
| `hop` | Explicit only; sends AES-GCM envelopes to a fixed `RELAY_HOP_URL` HTTPS POST endpoint. It is not an `auto` fallback. |

Bind a SQLite Durable Object as `PROXY_DO` to the existing `ProxySessionDO` class on ProxyGosha for `h2-mux`, `http-relay`, or `hop`. `SETTINGS_KV` is optional and only persists Worker panel settings. `MAX_TRANSLATED_WS` defaults to `256`, accepts `1` to `1024`, and is capped by `MAX_WS_CONNS`. Each translated WebSocket has its own upload acknowledgements and downlink cursor. A brief interruption is recoverable only while the client channel, Durable Object, and Telegram DC TCP connection survive.

### Optional HTTPS hop

With `RELAY_TRANSPORT=hop`, `HOP_FULL_PROXY=true` is the default. It seals the public decoy, bridge and session bootstrap, translated WebSocket traffic, and existing HTTPS client routes. Use `HOP_FULL_PROXY=false` only for an older Worker that supports translated envelopes but not full hop: the decoy, bootstrap, and existing HTTPS client paths then go to the Worker without the hop, using the configured outbound route and verified TLS.

- **TunnelGosha to hop:** Set `RELAY_HOP_URL` to a fixed, verified HTTPS endpoint. Do not put credentials or fragments in the URL; keep any query string private. `RELAY_HOP_IP` overrides the hop pool (`RELAY_HOP_IPS`, up to 32). With neither, TunnelGosha resolves the hop using the selected custom DNS/DoH resolver or system DNS. Worker pins and pools do not select the hop address. The URL is write-only in the panel; leave it blank to keep it, or select removal. Active channels keep their original route.
- **Hop to Worker:** Run [the reference forwarder](examples/hop-forwarder.mjs) with `HOP_WORKER_URL=https://your-worker.example` (fixed Worker origin), `HOP_LISTEN_PORT=8081`, and `HOP_MAX_REQUESTS=288` (the latter two are defaults). It listens for HTTP on `127.0.0.1` only. Put it behind HTTPS, restrict access by network and rate, and expose only the fixed `POST /envelope` route. It forwards the binary body unchanged to `/_tg_relay/v1/envelope` and returns sealed replies unchanged. It uses the same verified TLS code, with its own optional Worker pin, DNS, or proxy settings. It never needs `RELAY_KEY` and is not a general proxy.
- **Limits and trust:** Envelopes allow 2 KiB of metadata, 128 KiB translated uploads or 512 KiB existing HTTP uploads, and 2 MiB reply bodies, with a 120-second clock window. AES-GCM protects metadata and payload and binds replies to requests. The hop can observe envelope sizes and timing, drop traffic, or replay it within the window; it cannot read the sealed metadata. An authenticated ping can return sealed clock, IP, and domain check booleans without revealing those values. Admin routes are not exposed and HMAC client token authentication still applies.
- **Worker policy:** Set `RELAY_DOMAIN` to the operator's public TunnelGosha domain, not the hop hostname. If using `RELAY_IP`, allow the hop's actual Worker-facing egress, not the clean IP used to reach the Worker. In legacy direct-bootstrap mode, also allow the actual egress of the non-hop route.

## Outbound routing

`OUTBOUND_MODE=auto|direct|proxy|reality` is independent of the relay transport. `auto` (default) selects a configured Reality link, then a configured ordinary proxy, otherwise direct; it does not fall back to a different outbound after a failure. `proxy` uses `UPSTREAM_PROXY` (`socks5://`, `socks5h://`, or `http://` CONNECT). Either proxy or Reality works with `RELAY_TRANSPORT=ws` without a Durable Object.

A Worker destination uses `UPSTREAM_IP` if pinned, or the selected system DNS, custom DNS, DoH, or health-adaptive `UPSTREAM_IPS` pool. This is separate from `UPSTREAM_REALITY_CLEAN_IP`, which pins the Reality server's dial address. Without a Reality pin, its own hostname uses the selected custom DNS/DoH or system DNS; the Worker pool is never used for the Reality server.

`UPSTREAM_REALITY_URL` accepts only allowlisted standard VLESS-Reality TCP, XHTTP, or gRPC share links. Set `XRAY_BIN` to an absolute path to an executable you have verified and supplied. With `XRAY_SOCKS_PORT` omitted or empty, Xray runs as a non-root child inside the app sandbox with an ephemeral, authenticated loopback SOCKS listener. On a systemd install, a port from `1024` to `65535` instead uses `tunnelgosha-xray.service`; use the CLI to rotate a managed link.

```bash
sudo tunnelgosha reality set [--xray-bin=/absolute/verified/xray] [--socks-port=PORT]
```

Supply the URI only at the hidden terminal prompt or via private stdin, never as a command argument. Omitted options retain their configured values; use `--socks-port=` to select child mode. `sudo tunnelgosha reality test`, `remove`, and `status` test the route, clear the configuration, or report status without printing the link. In managed mode, `set` restarts Xray and tests the route before restarting TunnelGosha, and attempts to restore the prior settings and service state on failure. TunnelGosha does not download Xray.

`TLS_FRAGMENT_MODE` is independent of both selections. `tcp` paces writes, `tls-record` splits the ClientHello into valid TLS records, and `both` combines them. All carriers honor it for the app's upstream HTTPS/WSS connections with strict certificate and hostname verification. It does not change Xray's own Reality handshake, forge packets, perform native DPI desynchronization, or need raw kernel privileges.

## Local mode

On Windows, Linux or macOS, `MITM_MODE=local` (or `--local-mitm`) runs TunnelGosha as a local HTTPS listener rather than a public VPS service.

1. Set `LISTEN_HOST=127.0.0.1` and `LISTEN_PORT=443` (or leave the port unset). Choose one exact, user-owned `PUBLIC_DOMAIN`, different from the HTTPS ProxyGosha hostname. Map only that local name to `127.0.0.1` in your hosts file. Do not map the Worker hostname or use a wildcard.
2. Run `node server.mjs --local-mitm --ca-init` explicitly with OpenSSL on your `PATH`. `node server.mjs --local-mitm --ca-print` displays only the public CA certificate. If needed, trust it manually in the intended app or OS trust store. Keep the CA private key private.
3. Start with `node server.mjs --local-mitm`. No proxy or trust settings are changed automatically, and the local CA is not used to verify upstream Worker TLS.

---

## Built-in Anti-DPI, IP Scanner & Tuning

If your Iran VPS faces filtering or slowness on the way to the Worker or hop, use the built-in tools to test TunnelGosha's routes without changing system DNS:

- **IP Scanner (in your Web Panel):** Open **IP Scanner** from the **Clean IP** / **DNS settings** pages or the sidebar:
  - **DNS Check:** Tests system DNS, custom DNS, DoH servers, and public resolvers against your exact Worker (masking DoH query tokens in results) and lets you multi-select up to 8 verified DNS resolvers sharing a supported IP family (`IPv4`/`IPv6`).
  - **Clean IPs:** Tests manual IPs or samples Cloudflare ranges, sorts results by measured ping (`Fastest`/`Slowest`), and lets you pin a single Clean IP via a draft review card or multi-select up to 32 verified Clean IPs. Selected values review cleanly first and never take effect until you click **Save** (or **Save and use list**).
- **DNS Presets & Sectioned Controls:** Try built-in **Cloudflare**, **Google Public DNS**, and **AdGuard Unfiltered** DoH drafts right inside **DNS settings**, and toggle `TLS fragmentation` cleanly per section without altering saved values in other sections.
- **Auto-DPI (`sudo tunnelgosha auto-dpi` or panel button):** Runs bounded trials, discovers advertised carriers and `PROXY_DO` through authenticated Worker checks, and skips unsupported choices. With `PROXY_SECRET`, it verifies a protocol round-trip; an authenticated ping or a TLS result alone is not proof. Scanning and benchmarking leave settings unchanged until **Save** or **Apply** (CLI: `--apply`).
- **Speed Profiles:**
  - `video` — Larger `512 KB` buffer and `5m` idle timeout for smooth media/video downloads.
  - `balanced` — Default (`256 KB` buffer, `3m` idle).
  - `mobile` — Smaller `64 KB` buffer and faster keepalive for unstable mobile networks.
- **Optional ByeDPI helper:** On systemd servers, if you place a verified `ciadpi` binary in `/usr/local/bin/ciadpi`, you can run `sudo tunnelgosha byedpi install` to chain TunnelGosha through it safely.

---

## Settings reference (`.env`)

Only the first three settings are required for the default WebSocket path. Optional modes may require additional settings as noted below.

| Variable | Required | Default | Plain-language purpose |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | Yes | — | Your Iran domain(s) pointing to this VPS (`A` record, DNS-only / gray cloud). |
| `UPSTREAM_URL` | Yes | — | Your **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** Cloudflare Worker HTTPS URL. |
| `RELAY_KEY` | Yes | — | Secret key matching `RELAY_KEY` in ProxyGosha (auto-filled by `--pair=`). |
| `PROXY_SECRET` | No | — | Telegram secret from ProxyGosha (for private `--print-link` export and full diagnostics). |
| `PANEL_KEY` | No | Generated by `install.sh` only | Secret path enabling your private Web Panel at `https://your-domain/<PANEL_KEY>`. The panel is disabled if the key is unset. |
| `RELAY_TRANSPORT` | No | `ws` | `ws`, `auto`, `h2-mux`, `http-relay`, or `hop`. |
| `MAX_TRANSLATED_WS` | No | `256` | Concurrent translated WebSockets (`1` to `1024`, capped by `MAX_WS_CONNS`). |
| `RELAY_HOP_URL` | For `hop` | none | Fixed, verified HTTPS POST endpoint, without URL credentials or a fragment. Write-only in the panel. |
| `HOP_FULL_PROXY` | No | `true` | Seal bootstrap and existing HTTP client traffic as well as translated WebSockets. `false` enables legacy direct bootstrap. |
| `RELAY_HOP_IP` / `RELAY_HOP_IPS` | No | none | Hop-only destination IP pin or pool of up to 32 addresses. |
| `MITM_MODE` | No | `vps` | Set to `local` for the loopback-only, single-domain TLS listener. |
| `TUNNEL_PROFILE` | No | `balanced` | `video`, `balanced`, or `mobile`. |
| `UPSTREAM_FAMILY` | No | `4` | `4` (IPv4 only — avoids IPv6 `RELAY_IP` mismatches), `6`, or `auto`. |
| `UPSTREAM_IP` | No | — | Optional Worker destination pin (takes priority over the Worker DNS mode). |
| `UPSTREAM_DNS_MODE` | No | `system` | `system`, `custom` (SmartDNS/custom DNS), `doh` (DNS over HTTPS), or `pool` (Clean IP list). |
| `UPSTREAM_DNS` / `UPSTREAM_DOH` / `UPSTREAM_IPS` | No | — | Custom DNS IPs, HTTPS DoH URL (+ optional `UPSTREAM_DOH_IP`), or up to 32 Worker IPs. |
| `OUTBOUND_MODE` | No | `auto` | `auto`, `direct`, `proxy`, or `reality`. Auto prefers configured Reality, then proxy, then direct. |
| `UPSTREAM_PROXY` | For `proxy` | none | An ordinary `socks5://`, `socks5h://`, or `http://` CONNECT proxy URL. |
| `UPSTREAM_REALITY_URL` / `UPSTREAM_REALITY_CLEAN_IP` | URL for `reality`; pin optional | none | Private VLESS-Reality share link and optional Reality endpoint pin. |
| `XRAY_BIN` / `XRAY_SOCKS_PORT` | Binary for `reality`; port optional | none | Absolute path to verified Xray; empty port selects an app child, `1024` to `65535` selects the installed systemd service. |
| `TLS_FRAGMENT_MODE` | No | `off` | `off`, `tcp`, `tls-record`, or `both`; tuned with `TLS_FRAGMENT_LEN` and `TLS_FRAGMENT_DELAY_MS`. |
| `LISTEN_HOST` / `LISTEN_PORT` | No | `127.0.0.1` / `8080` | VPS listener behind Caddy/Nginx by default. Local mode uses `127.0.0.1` / `443` and its explicitly initialized certificate, not `TLS_CERT` / `TLS_KEY`. |

---

## Troubleshooting

**Doctor stages:** Address resolution; active outbound readiness with verified TLS; direct Worker HTTPS and authenticated capability discovery; an active bridge, session, and protocol round-trip (WebSocket application PONG or PONG with HTTP ACK/cursor checks); and clock, egress, and domain sanity. Set `PROXY_SECRET` for the round-trip. A proxy, Reality, or full hop can pass on the active route even when baseline direct access fails. The Worker's authenticated capability list alone does not prove H2 readiness.

| What you see | What to do |
|---|---|
| Opening your Iran domain shows an online store | Completely normal! That's ProxyGosha's camouflage working through your server. Add `/<PANEL_KEY>` to open TunnelGosha's panel. |
| Telegram stays on "Connecting…" | Run `sudo tunnelgosha doctor` (or click **Run 5-Stage Doctor** in your panel) to see exactly which stage failed. |
| Doctor says DNS points to a Cloudflare IP | Your Iran domain has the **orange cloud** on in Cloudflare DNS. Switch it to **gray cloud (DNS-only)** so traffic hits your Iran VPS first. |
| ProxyGosha rejects the relay | Check `RELAY_KEY` and the public TunnelGosha domain in `RELAY_DOMAIN`. For `RELAY_IP`, use the actual egress seen by the Worker. In hop mode this is the hop egress; also allow the non-hop route's egress if using legacy bootstrap. |
| An explicit HTTP carrier or `hop` fails | Check the Worker `PROXY_DO` binding and advertised capabilities, then the active round-trip. For full hop, deploy a compatible ProxyGosha Worker. |
| Slow or blocked route from Iran VPS to Cloudflare | Open **IP Scanner** or run `sudo tunnelgosha auto-dpi` to find a working DNS, DoH, clean IP, or TLS fragmentation route. |
| ProxyGosha top status bar shows Red (Not Configured) | Enter your Iran domain in `RELAY_DOMAIN` inside **ProxyGosha → ⚡ Tunnel Mode** and make sure Tunnel Mode switch is ON. |

---

## FAQ

<details>
<summary><b>Do I need ProxyGosha first?</b></summary>
Yes. TunnelGosha is the Iran-side relay bridge that connects to your <b><a href="https://github.com/amirmarandidev/ProxyGosha">ProxyGosha</a></b> Worker on Cloudflare. You don't need TunnelGosha if direct Cloudflare connections already work smoothly on your network.
</details>

<details>
<summary><b>Can I use a raw IP instead of a domain name?</b></summary>
No. Official Telegram WEB Proxy rejects raw IPs and requires a valid HTTPS certificate on port <code>443</code>. Point any domain or subdomain (DNS-only / gray cloud) to your Iran VPS IP and Caddy handles SSL automatically.
</details>

<details>
<summary><b>Does TunnelGosha work during a total international internet shutdown?</b></summary>
No. Your Iran VPS still needs outbound access to reach Cloudflare Workers. During filtering, throttling, or partial disruptions, TunnelGosha + Anti-DPI tools help; during a complete international cutoff, no external tunnel can connect.
</details>

<details>
<summary><b>Can anyone access my ProxyGosha admin panel through my Iran VPS?</b></summary>
No. Both TunnelGosha and ProxyGosha strictly block admin routes on relay traffic, and you should never reuse your <code>ADMIN_KEY</code> as <code>RELAY_KEY</code>.
</details>

---

## Project structure

```text
TunnelGosha/
|-- .github/workflows/  GitHub Actions checks
|-- docs/               Translated guides and technical reference
|-- examples/           Reverse proxy templates and the reference hop forwarder
|-- scripts/            Development tooling
|-- src/                Application modules
`-- test/               Test suites, helpers and loopback TLS fixtures
```

Run `npm start` or `node server.mjs` from the checkout. The root entry point reads `.env` beside it by default, and the installer, CLI, Dockerfile, and Compose file remain at the root.

### Development checks

From the repository root with Node.js `>= 18.18` (no `npm install` needed):

```bash
npm run check        # JavaScript syntax
npm run test:local   # Self-contained tests; no Worker checkout required
```

Run `npm test` to include the integration suite with a matching ProxyGosha `worker.js` from a sibling checkout, or set `PROXYGOSHA_WORKER` to its path. `npm run test:e2e` runs only that suite. The harness uses real TLS, HTTP/2, HTTP/1.1, and WebSockets on loopback, with a Node Worker/Durable Object shim and an Obfuscated2 mock DC. On Windows it uses a SOCKS fixture rather than real Xray; it does not exercise Linux systemd or the live Cloudflare edge. See the [technical reference](docs/llms-full.txt).

GitHub Actions runs the standalone checks and validates the Docker build without a Worker checkout.

---

## Honest Notes & Disclaimer

- Check your Iranian VPS provider's terms of service and monthly bandwidth limits before relaying heavy media traffic.
- This project is provided for educational purposes and personal use. You are responsible for how you configure and use it.

---

## Support

TunnelGosha and **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** are free and open source. To support development, star the repositories or donate:

- **USDT (BEP20):** `0xd593ae9D32bEA690EC62460C54BF3951aFFF7803`
- **USDT (TRC20):** `THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M`
