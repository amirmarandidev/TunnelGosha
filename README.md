# TunnelGosha — Iran Server Relay for ProxyGosha

> **Read this in Persian:** [راهنمای فارسی (README.fa.md)](./README.fa.md)

**TunnelGosha** (`v1.1.0`) is the official, optional **Iran server (VPS) companion** for **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) (`v1.6.0+`)**.

Normally, Telegram connects directly from your phone or computer to Cloudflare (`Telegram → ProxyGosha on Cloudflare → Telegram DC`). When an ISP heavily throttles or blocks direct access to Cloudflare IPs/SNIs, **TunnelGosha** lets you place your own Iranian VPS in front of ProxyGosha:

```text
Telegram Client  ──(HTTPS/WSS :443)──▶  TunnelGosha (Your Iran VPS)
                                              │
                                    (TLS 1.3 + X-TunnelGosha-Auth)
                                              ▼
                                  ProxyGosha (Cloudflare Worker v1.6.0+)
                                              │
                                        (MTProto Obf2)
                                              ▼
                                    Telegram Data Centers
```

---

## Key Features (`v1.1.0`)

- **1-Line Zero-Typing Install (`--pair=`):** Copy one command from **ProxyGosha → ⚡ Tunnel Mode**, paste it once into SSH on your Iran VPS, and it automatically installs Node.js (including Ubuntu 18.04 `glibc-217`), Iran-optimized Caddy Auto-HTTPS, Linux TCP BBR, the `tunnelgosha` menu, and your private Web Control Panel.
- **Built-in Interactive Control Menu (`tunnelgosha`) & 5-Stage Doctor:** Run `sudo tunnelgosha` anytime for numbered controls (links + QR code, live 5-Stage Doctor with orange-cloud DNS & IPv4/IPv6 detection, profile switcher, BBR optimizer, restart/logs/reset) — zero Linux commands to memorize.
- **Secret Glassmorphism Web Panel (`/<PANEL_KEY>`):** Zero-JS, bilingual (English / Persian) browser dashboard on a private secret path to switch profiles (`video` / `balanced` / `mobile`), toggle IPv4/IPv6 or clean Cloudflare IP live (persisting cleanly to `.env`), copy Telegram links, and run the 5-Stage Doctor from your phone — while everyone else sees only the decoy site.
- **Network & Video Tuning (`TUNNEL_PROFILE` + `UPSTREAM_FAMILY` + Caddy H3-off):**
  - `video` (512 KB socket buffer, 5m idle), `balanced` (256 KB, default), `mobile` (64 KB, fast keepalive for Irancell/lossy links).
  - Defaults to `UPSTREAM_FAMILY=4` (IPv4 toward Cloudflare) to prevent dual-stack IPv6 `RELAY_IP` mismatches.
  - Caddy disables HTTP/3 (QUIC/UDP 443) stalls in Iran and sets unlimited stream timeouts for large video downloads.
- **Zero external dependencies & strict stealth:** Pure Node.js (`>= 18.18`) ES module (`server.mjs`), full TLS verification, strict admin isolation, and zero sensitive logging.

---

## Important Requirement: Domain + Valid HTTPS (`:443`)

Official Telegram WEB Proxy (`tg://webproxy?server=...`) **rejects raw IP addresses** and enforces valid HTTPS TLS on port **443**.

Before starting TunnelGosha:
1. Point a DNS **`A` record** from a domain or subdomain you own (e.g. `ir.yourdomain.ir`) directly to your **Iran VPS IP**.
2. Make sure it is **DNS-only** (if your DNS is on Cloudflare, turn the cloud **gray / DNS-only** — NOT orange proxied, otherwise traffic would go straight to Cloudflare instead of your Iran server!).
3. Ports **80** and **443** must be open on your Iran VPS firewall so **Caddy** (or Certbot/Nginx) can automatically issue and renew a free Let's Encrypt TLS certificate.

---

## Quick Setup (3 Steps)

### Step 1 — Switch to **⚡ Tunnel Mode** in ProxyGosha (`v1.6.0+`)

1. Open your ProxyGosha Admin Panel: `https://your-cf-domain.com/<ADMIN_KEY>`.
2. Click the **⚡ Tunnel Mode** toggle in the top header — the panel switches to a sleek Glassmorphism workspace showing:
   - **1-Line Zero-Typing Install Command (`--pair=...`)** (recommended!)
   - **`UPSTREAM_URL`**, auto-derived **`RELAY_KEY`** (works zero-config!), **`PROXY_SECRET`**, and a ready-to-paste **`.env`** block
3. *(Optional security lock)* In Step 2 of Tunnel Mode (with `SETTINGS_KV` or Cloudflare Variables), you can also set `RELAY_DOMAIN`, `RELAY_IP` (run `tunnelgosha ips` on your VPS to copy both IPv4 & IPv6), or **Tunnel-Only (`RELAY_ONLY=true`)**.

---

### Step 2 — Run TunnelGosha on Your Iran VPS

#### Method 1: 1-Line Zero-Typing Install (Fastest — Ubuntu / Debian)

Paste the **1-Line Install Command** copied from **ProxyGosha → ⚡ Tunnel Mode** directly into SSH on your Iran VPS:

```bash
curl -fsSL https://raw.githubusercontent.com/amirmarandidev/TunnelGosha/main/install.sh | sudo bash -s -- --pair=<YOUR_PAIR_TOKEN>
```

Or if you cloned `TunnelGosha` locally:

```bash
cd TunnelGosha
sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>
# Or interactive / reconfigure / apply local .env:
# sudo bash install.sh
# sudo bash install.sh --from-env
# sudo bash install.sh --reset
```

The installer automatically installs Node.js (including Ubuntu 18.04 `glibc-217`), Caddy Auto-HTTPS (with HTTP/3 disabled & unlimited media stream timeouts for Iran), optional Linux TCP BBR, the global **`tunnelgosha`** control menu, and generates a private **`PANEL_KEY`** for your zero-JS Glassmorphism Web Control Panel (`https://ir.yourdomain.ir/<PANEL_KEY>`).

#### Method 2: Docker Compose (TunnelGosha + Caddy Auto-HTTPS)

```bash
cd TunnelGosha
cp .env.example .env
# Paste the .env block generated in your ProxyGosha Panel into .env
docker compose up -d --build
```

#### Method 3: Manual (Node.js + Caddy or Nginx)

```bash
cd TunnelGosha
cp .env.example .env
# Edit .env with PUBLIC_DOMAIN, UPSTREAM_URL, RELAY_KEY
node server.mjs
```

Then place **[Caddy](./Caddyfile.example)** (recommended — automatic HTTPS, HTTP/3 disabled for Iran) or **[Nginx](./nginx.conf.example)** in front of `127.0.0.1:8080`.

> If you already have TLS certificate files on the server and don't want Caddy/Nginx, set `LISTEN_HOST=0.0.0.0`, `LISTEN_PORT=443`, `TLS_CERT=/path/to/fullchain.pem`, and `TLS_KEY=/path/to/privkey.pem` directly in `.env`.

---

### Step 3 — Manage Without Linux Commands (Browser Web Panel or `tunnelgosha` Menu)

- **Browser Web Panel (Zero SSH):** Open the secret URL printed at the end of install:
  - English: `https://ir.yourdomain.ir/<PANEL_KEY>`
  - Persian: `https://ir.yourdomain.ir/<PANEL_KEY>?lang=fa`
  - Switch profiles live (`video` / `balanced` / `mobile`), toggle `UPSTREAM_FAMILY` (`4`/`6`/`auto`), set a clean Cloudflare `UPSTREAM_IP`, copy Telegram links, or run the **5-Stage Live Doctor**.
- **Interactive CLI Menu:** Run **`sudo tunnelgosha`** in SSH anytime (or quick commands: `tunnelgosha doctor`, `tunnelgosha link`, `tunnelgosha profile video`, `tunnelgosha ips`, `tunnelgosha bbr`).
- **Verify from ProxyGosha:** Open `https://your-cf-domain.com/<ADMIN_KEY>/status?probe=relay` — seeing **OK (`v1.1.0`)** confirms DNS, SSL, and `RELAY_KEY` pairing are working.

---

## Configuration Reference (`.env`)

| Variable | Required | Default | Description |
| --- | :---: | --- | --- |
| `PUBLIC_DOMAIN` | Yes | — | Domain(s) pointing to your Iran VPS IP (`A` record, DNS-only / gray cloud). Comma-separated for multiple domains. |
| `UPSTREAM_URL` | Yes | — | Your ProxyGosha Cloudflare Worker HTTPS URL (e.g. `https://cf.yourdomain.com`). |
| `RELAY_KEY` | Yes | — | Shared 16–128 char secret key (no spaces). Must match `RELAY_KEY` in ProxyGosha. |
| `PROXY_SECRET` | No | — | Primary Telegram WEB Proxy secret from ProxyGosha Tunnel Mode (used by `--print-link`, `--doctor`, and the Web Panel). |
| `PANEL_KEY` | No | *(auto in `install.sh`)* | Secret 16–128 char path key enabling the built-in Zero-JS Glassmorphism Web Panel at `/<PANEL_KEY>`. |
| `TUNNEL_PROFILE` | No | `balanced` | Network/media preset: `video` (512 KB, 5m idle), `balanced` (256 KB, 3m idle), or `mobile` (64 KB, fast keepalive for Irancell/lossy links). |
| `UPSTREAM_FAMILY` | No | `4` | Upstream IP stack toward Cloudflare: `4` (IPv4 only — avoids IPv6 `RELAY_IP` mismatches), `6`, or `auto`. |
| `TCP_BUFFER_KB` | No | *(profile)* | Optional explicit socket `highWaterMark` override in KiB (`16`–`1024`). |
| `UPSTREAM_IP` | No | — | Optional clean Cloudflare IPv4/IPv6 while preserving strict TLS SNI & cert checks against `UPSTREAM_URL`. |
| `LISTEN_HOST` / `LISTEN_PORT` | No | `127.0.0.1` / `8080` | Bind address and port (`0.0.0.0` / `443` for Docker or native TLS). |
| `TLS_CERT` / `TLS_KEY` | No | — | Optional PEM certificate and key paths for direct HTTPS without Caddy/Nginx. |
| `SESSION_PATH`, `WS_PATH`, `UP_PATH`, `DOWN_PATH` | No | `/api/v1/*` | Custom carrier paths (only change if customized in ProxyGosha). |
| `REQUEST_TIMEOUT_MS` / `WS_IDLE_TIMEOUT_MS` / `MAX_WS_CONNS` | No | *(profile)* | Optional overrides for HTTP timeout, WS idle timeout, and concurrent WebSocket limit. |

---

## Running Local Automated End-to-End Tests

Requires only Node.js `>= 18.18` (zero packages to install):

```bash
node test_e2e.mjs
```

This runs **13 live local TCP + WebSocket + Obfuscated2 end-to-end tests** (`Mock Telegram Client ↔ TunnelGosha v1.1.0 ↔ ProxyGosha v1.6.0 ↔ Mock Telegram DC`), including network profiles, `--decode-pair`, Secret Web Panel CSRF & live `.env` persistence, and 5-Stage Doctor diagnostics. Note: these are local automated simulations and do not substitute for field testing on a real Iranian ISP.

---

## Honest Limitations & Safety Notes

- **International connectivity is still needed on the Iran VPS:** TunnelGosha forwards traffic from your Iran VPS to Cloudflare Workers. If international internet is completely severed at the national/datacenter level, no external tunnel can reach Cloudflare.
- **VPS rules & traffic quotas:** Check your Iranian hosting provider's terms of service, bandwidth limits, and abuse policies before running relay traffic.
- **Keep `RELAY_KEY` and `ADMIN_KEY` separate:** Never reuse your ProxyGosha `ADMIN_KEY` as `RELAY_KEY`. Even if an Iran VPS were compromised, ProxyGosha blocks all admin routes on relay traffic and never exposes `ADMIN_KEY`.
