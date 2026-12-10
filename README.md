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
  <a href="docs/llms.txt"><b>llms.txt</b></a> •
  <a href="docs/llms-full.txt"><b>Technical reference</b></a>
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
- **Independent outbound settings:** Keep the default WebSocket transport and choose Direct, a SOCKS5/HTTP CONNECT Proxy, Xray VLESS-Reality, or Aether Core. The [outbound workspace](#outbound-routing) tests routes without activating them and includes structured profiles, Aether endpoint scanning, and optional WARP enrollment. DNS, destination IPs, and verified TLS ClientHello fragmentation remain separate.
- 🎨 **Sectioned Glassmorphism Panel Workspace (`/<PANEL_KEY>`):** Responsive sidebar navigation (`Overview`, `Network`, `Clean IP`, `DNS settings`, `TLS fragmentation`, `Relay`, `Outbound connection`) with English/Persian switching, quick DoH presets (`Cloudflare`, `Google Public DNS`, `AdGuard Unfiltered`), section-isolated saves, **IP Scanner**, the 5-Stage Doctor, and a cryptographically bound credit/donation footer with one-click **Click to Copy**. JavaScript is optional and used only for clipboard copying.
- ⚡ **Live Health Sync with [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha):** ProxyGosha's panel now detects TunnelGosha live at the top of the page (Green = Connected with version, ping, profile, and active sessions; Red = Disconnected / Not Configured) and lets you toggle Tunnel Mode on or off in one click.
- 🚀 **Pairing Install (`--pair=`) & Interactive Menu:** Download the private pairing command from **ProxyGosha → ⚡ Tunnel Mode** to set up the VPS with Node.js, Caddy Auto-HTTPS, TCP BBR, the `sudo tunnelgosha` menu, and your private Web Panel.
- 🔄 **Verified GitHub Release Updates:** Check for newer GitHub releases from the Web Panel or CLI (`node server.mjs --check-update` / `sudo tunnelgosha update --check`), and apply verified atomic updates on Linux systemd via `sudo tunnelgosha update` (with health-checked rollback and an optional `--auto-enable` daily timer).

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
- **One VPS is enough.** The default verified WebSocket path needs neither a second VPS nor a Worker Durable Object (`PROXY_DO`). The optional proxy, Reality, and Aether outbound modes work with that same WebSocket path without a Durable Object.
- **Zero npm dependencies.** The default relay uses only standard Node.js (`>= 18.18`). Xray and Aether are optional; neither binary is bundled or installed automatically.

---

## Quick Navigation

- [Complete A-to-Z Setup Guide (0 to 100)](#complete-a-to-z-setup-guide-0-to-100)
  - [Step 0 — Do You Need TunnelGosha?](#step-0--do-you-need-tunnelgosha)
  - [Step 1 — Prerequisites: ProxyGosha, Iran VPS & DNS (Gray Cloud)](#step-1--prerequisites-proxygosha-iran-vps--dns-gray-cloud)
  - [Step 2 — Export Pairing Settings from ProxyGosha](#step-2--export-pairing-settings-from-proxygosha)
  - [Step 3 — Install TunnelGosha on Your Iran VPS](#step-3--install-tunnelgosha-on-your-iran-vps)
  - [Step 4 — Pair ProxyGosha Back & Retrieve Your Private Links](#step-4--pair-proxygosha-back--retrieve-your-private-links)
  - [Step 5 — Connect Telegram & Check Stealth Camouflage](#step-5--connect-telegram--check-stealth-camouflage)
  - [Step 6 — Verify All 5 Stages with Doctor](#step-6--verify-all-5-stages-with-doctor)
  - [Step 7 — Daily Management (Web Panel & SSH CLI Menu)](#step-7--daily-management-web-panel--ssh-cli-menu)
  - [Step 8 — Bypassing Heavy Filtering (Step-by-Step Playbook)](#step-8--bypassing-heavy-filtering-step-by-step-playbook)
- [Relay transports](#relay-transports) • [Outbound routing](#outbound-routing) • [Local mode](#local-mode) • [Updates](#updates)
- [Built-in Anti-DPI, IP Scanner & Tuning](#built-in-anti-dpi-ip-scanner--tuning) • [Settings reference (`.env`)](#settings-reference-env) • [Troubleshooting](#troubleshooting) • [FAQ](#faq)

---

## Complete A-to-Z Setup Guide (0 to 100)

Follow these steps in exact order if you are setting up TunnelGosha for the first time. Everything can be managed from your browser once installation finishes.

### Step 0 — Do You Need TunnelGosha?

| Scenario | Recommended Setup | Extra Requirements |
|---|---|---|
| Direct Cloudflare works on your network | **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) only** (Direct Mode) | Free Cloudflare Worker + custom domain (no VPS) |
| Local ISP blocks/throttles direct Cloudflare | **Standard TunnelGosha** (`ws` default) | One Iran VPS + one gray-cloud domain (`PROXY_DO` not required) |
| Iran VPS itself also struggles to reach Cloudflare | **TunnelGosha + Built-in Anti-DPI / Outbound** | Same single VPS using IP Scanner, DoH, TLS Fragment, Reality, Aether Core, or optional `hop` / `PROXY_DO` |
| Desktop testing or single-machine localhost relay | **[Local mode](#local-mode)** (`--local-mitm`) | Own computer (`127.0.0.1:443`), OpenSSL, manual hosts entry & CA trust |

---

### Step 1 — Prerequisites: ProxyGosha, Iran VPS & DNS (Gray Cloud)

Before touching any VPS commands, make sure all three pieces below are ready:

#### 1.1 Deploy ProxyGosha on Cloudflare First
1. Deploy **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** on Cloudflare Workers using a **matching release build**.
2. Set a strong **`ADMIN_KEY`** (`>= 16` chars) and attach a custom domain to your Worker (for example `cf.yourdomain.com`).
3. **Recommended (30 seconds, free):** Bind a Cloudflare Workers KV namespace named **`SETTINGS_KV`** to your Worker so you can toggle Tunnel Mode ON/OFF and save `RELAY_DOMAIN` live from ProxyGosha's panel without redeploying.
4. **Only needed later if translating WebSockets to HTTP:** Do **not** worry about `PROXY_DO` yet unless you specifically plan to use `h2-mux`, `http-relay`, or `hop` instead of the default `ws` transport.

#### 1.2 Prepare One Iran VPS
- **OS:** Ubuntu (`20.04` / `22.04` / `24.04` recommended; `install.sh` also includes automatic glibc-217 Node 22 fallback for older systems) or Debian (`11` / `12`), or Docker on Linux.
- **Resources:** `1 vCPU` and `512 MB–1 GB RAM` are plenty; check your host's monthly traffic/fair-use rules before relaying heavy video traffic.
- **Firewall Ports:** Open inbound TCP **`80`** (needed by Caddy for automatic Let's Encrypt HTTPS certificates), inbound TCP **`443`** (Telegram WEB Proxy HTTPS traffic), and your SSH port (usually `22`):
  ```bash
  sudo ufw allow 22/tcp
  sudo ufw allow 80/tcp
  sudo ufw allow 443/tcp
  ```
- **Basic Reachability Check (over SSH):** Confirm the VPS can pull packages/releases cleanly:
  ```bash
  curl -I https://github.com
  ```

#### 1.3 Point a Domain to Your Iran VPS (`A` Record — GRAY CLOUD!)
Official Telegram WEB Proxy rejects raw IP addresses and requires valid HTTPS on port `443`. Create a **separate domain or subdomain** just for your Iran VPS (do **not** reuse the direct custom domain attached to your Cloudflare Worker):

| Type | Name | IPv4 Content | Proxy Status (Cloudflare DNS) |
|---|---|---|---|
| `A` | `ir` *(gives `ir.yourdomain.ir`)* | `<YOUR_IRAN_VPS_PUBLIC_IP>` | **DNS only (Gray Cloud — OFF!)** |

> [!IMPORTANT]
> **Keep the Cloudflare cloud GRAY (DNS-only), NEVER orange (Proxied).**
> If orange cloud stays ON, Caddy on your Iran VPS cannot issue its HTTPS certificate and Telegram connects straight to Cloudflare instead of your Iran server. Verify propagation on the VPS before installing:
> ```bash
> getent ahostsv4 ir.yourdomain.ir
> ```
> The printed IP must match your **Iran VPS IP**, not a `104.x` / `172.64.x` / `188.114.x` Cloudflare IP.

---

### Step 2 — Export Pairing Settings from ProxyGosha

1. Open your ProxyGosha panel directly from a device/network that reaches Cloudflare:
   `https://<your-worker-domain>/<ADMIN_KEY>` *(never through a relay route — admin routes are strictly blocked on relays)*.
2. Click **⚡ Tunnel Mode** in the top bar.
3. Choose one of the two private downloads:
   - **Option A — Download TunnelGosha `.env` (Recommended / Safest):** Downloads `tunnelgosha.env` containing `UPSTREAM_URL`, `RELAY_KEY`, `PROXY_SECRET`, `PUBLIC_DOMAIN`, and optional custom Worker paths. Keeping credentials in a file avoids exposing secrets in shell history or process lists.
   - **Option B — Download Pairing Command (Fastest):** Downloads a private text snippet containing `sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>`.

> [!WARNING]
> Neither export displays secrets inside the HTML page. Treat downloaded `.env` and `--pair=` files like passwords — keep them private, never paste them into public logs, screenshots, or Git commits, and delete temporary copies after installation.

---

### Step 3 — Install TunnelGosha on Your Iran VPS

Connect to your Iran VPS via SSH (`ssh root@<IRAN_VPS_IP>`) and pick **one** installation method:

#### Method A1: Hardened Systemd Install from `.env` (Recommended & Safest)
1. Clone the repository and enter the directory:
   ```bash
   git clone https://github.com/amirmarandidev/TunnelGosha.git
   cd TunnelGosha
   ```
2. Save the private `tunnelgosha.env` you downloaded in Step 2 as `.env` inside `TunnelGosha/`, confirm `PUBLIC_DOMAIN=ir.yourdomain.ir` matches your real gray-cloud domain (replace any placeholder), and lock permissions:
   ```bash
   chmod 600 .env
   ```
3. Run the non-interactive installer:
   ```bash
   sudo bash install.sh --from-env
   ```

#### Method A2: 1-Command Pairing Install (`--pair=`, Fastest)
From a cloned `TunnelGosha` directory, run the pairing command downloaded from ProxyGosha:
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>
```
Or, if running the official installer script directly without cloning first:
```bash
curl -fsSL https://raw.githubusercontent.com/amirmarandidev/TunnelGosha/main/install.sh | sudo bash -s -- --pair=<YOUR_PAIR_TOKEN>
```
If `PUBLIC_DOMAIN` was not already embedded in the token, `install.sh` asks for your Iran domain interactively.

**Useful optional flags on `install.sh`** *(for both `--from-env` and `--pair=`)*:

| Flag | Example | Effect |
|---|---|---|
| `--domain=<host>` | `--domain=ir.yourdomain.ir` | Override `PUBLIC_DOMAIN` cleanly on install |
| `--profile=<name>` | `--profile=mobile` | Preselect `video`, `balanced` (default), or `mobile` |
| `--family=<stack>` | `--family=4` | Preselect upstream IP stack: `4` (recommended), `6`, or `auto` |
| `--bbr` / `--no-bbr` | `--bbr` | Automatically enable or skip Linux TCP BBR + 16 MB socket buffers |
| `--reset` | `sudo bash install.sh --reset` | Clear existing configuration and reconfigure cleanly from scratch |

#### Method A3: Interactive Manual Installer (No Pairing File Needed)
If you prefer entering values manually or reconfiguring later, run inside `TunnelGosha/`:
```bash
sudo bash install.sh
```
The script walks you through **7 numbered prompts** + TCP BBR:
1. **`PUBLIC_DOMAIN`** — your Iran gray-cloud domain (e.g. `ir.yourdomain.ir`)
2. **`UPSTREAM_URL`** — your Cloudflare Worker URL (e.g. `https://cf.yourdomain.com`)
3. **`RELAY_KEY`** — matching secret key from ProxyGosha (`>= 16` chars, hidden input)
4. **`PROXY_SECRET`** — optional Telegram secret from ProxyGosha (`-` to clear, needed for `--print-link` and full Doctor round-trip)
5. **`TUNNEL_PROFILE`** — `video` (`512 KB`), `balanced` (`256 KB`, default), or `mobile` (`64 KB`)
6. **`UPSTREAM_FAMILY`** — `4` (IPv4 only — recommended to avoid IPv6 `RELAY_IP` mismatches), `6`, or `auto`
7. **`UPSTREAM_IP`** — optional Cloudflare Clean IP pin (`-` to leave blank)
8. **TCP BBR prompt (`[Y/n]`)** — enables Linux BBR congestion control and 16 MB socket buffers for smoother video downloads.

<details>
<summary><b>What does <code>install.sh</code> configure automatically on your server?</b></summary>

1. Verifies Node.js `>= 18.18` (installs Node.js 22 LTS, or Node.js `v22.14.0` glibc-217 on older Linux) and ensures `/usr/bin/python3` is available for atomic Linux updates.
2. Checks whether `PUBLIC_DOMAIN` accidentally resolves to a Cloudflare proxy IP (orange cloud warning) before touching TLS.
3. Installs **Caddy** and configures `/etc/caddy/Caddyfile` with automatic Let's Encrypt HTTPS on `:443`, disabling HTTP/3 QUIC stalls (`protocols h1 h2`), removing access/error logs for privacy, stripping timeout caps, and proxying to `127.0.0.1:8080`.
4. Creates the unprivileged system account `tunnelgosha`, writes a hardened `tunnelgosha.service` systemd unit (`ProtectSystem=strict`, `ProtectHome=true`, `NoNewPrivileges=true`), locks `/etc/tunnelgosha/.env` to `0600` ownership, and auto-generates a strong 24-character **`PANEL_KEY`**.
5. Installs the interactive `/usr/local/bin/tunnelgosha` command and runs an authenticated health check against `http://127.0.0.1:8080/_tg_relay_ping`.

</details>

#### Method B: Docker Compose (TunnelGosha + Caddy Auto-HTTPS)
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
cp .env.example .env
# Apply the settings from your private ProxyGosha `tunnelgosha.env` download
chmod 600 .env
docker compose up -d --build
```
`docker-compose.yml` publishes ports `80/tcp`, `443/tcp`, and `443/udp`, mounts Caddy certificates in Docker volumes, and listens inside the container on `0.0.0.0:8080`.
*(To update a Docker deployment later, pull new commits and run `docker compose up -d --build`. `sudo tunnelgosha` and `--supervise-updates` are for systemd / supervised Linux hosts, not Docker containers.)*

#### Method C: Manual Run (Node.js + Existing Caddy or Nginx)
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
cp .env.example .env
# Set PUBLIC_DOMAIN, UPSTREAM_URL, RELAY_KEY (and optionally PROXY_SECRET, PANEL_KEY)
chmod 600 .env
node server.mjs
```
Place **[Caddy](examples/Caddyfile.example)** (recommended for automatic HTTPS) or **[Nginx](examples/nginx.conf.example)** in front of `127.0.0.1:8080`.

---

### Step 4 — Pair ProxyGosha Back & Retrieve Your Private Links

Once `install.sh` reports `TunnelGosha v1.2.0 is UP and running!`:

1. **Reveal your Telegram WEB Proxy link & Secret Web Panel URL** in a private terminal *(never copy outputs into public logs)*:
   ```bash
   sudo tunnelgosha link
   ```
   This prints:
   - Your **Telegram WEB Proxy Link(s)** (`tg://webproxy?server=ir.yourdomain.ir&secret=...`, plus a terminal QR code if `qrencode` is installed and `PROXY_SECRET` is configured)
   - Your **Secret Web Control Panel URLs**:
     - English: `https://ir.yourdomain.ir/<PANEL_KEY>`
     - Persian: `https://ir.yourdomain.ir/<PANEL_KEY>?lang=fa`
   *(For manual installs, use `ENV_FILE=/path/to/.env node server.mjs --print-link` in a private terminal.)*

2. **Detect your VPS outbound IP (optional `RELAY_IP` lock):**
   ```bash
   sudo tunnelgosha ips
   ```
   Copy the printed IPv4 (and IPv6 if using IPv6/auto) if you want ProxyGosha to restrict relay access to your server IP only.

3. **Register your Iran domain inside ProxyGosha → ⚡ Tunnel Mode:**
   1. Back in your **ProxyGosha Admin Panel** (`https://<cf-domain>/<ADMIN_KEY>`), open **⚡ Tunnel Mode**.
   2. Enter **`ir.yourdomain.ir`** in **`RELAY_DOMAIN`** *(comma-separated if multiple)*.
   3. Optionally paste the IP from `sudo tunnelgosha ips` into **`RELAY_IP`**.
   4. Make sure the visual **Tunnel Mode switch is ON (green)** and save *(requires `SETTINGS_KV` or Worker Env Vars)*.
   5. Watch the live **Tunnel Status Bar** at the top of ProxyGosha (or click **Recheck**): when authenticated health succeeds, the badge turns **Green (Connected)** with your live domain, TunnelGosha version, ping, and reported active transports!

---

### Step 5 — Connect Telegram & Check Stealth Camouflage

1. **Test Camouflage in Browser:**
   - Open `https://ir.yourdomain.ir` -> visitors see the **normal decoy website** served by ProxyGosha.
   - Open `https://ir.yourdomain.ir/<PANEL_KEY>` (or `?lang=fa`) -> opens your private **TunnelGosha Glassmorphism Web Panel**.
2. **Connect Telegram Desktop / Mobile:**
   - Click the **`tg://webproxy?server=ir.yourdomain.ir&secret=...`** link printed by `sudo tunnelgosha link` (or download it from **ProxyGosha → Download Telegram Links** after saving `RELAY_DOMAIN`).
   - Confirm **Connect / Add Proxy (WEB)** in Telegram. All traffic now flows:
     `Telegram ──▶ TunnelGosha (ir.yourdomain.ir:443) ──▶ ProxyGosha (Cloudflare) ──▶ Telegram DCs`.

---

### Step 6 — Verify All 5 Stages with Doctor

If Telegram connects immediately, you are done! To verify the entire pipeline or pinpoint any bottleneck:
- In SSH:
  ```bash
  sudo tunnelgosha doctor
  ```
- Or open your Web Panel **Overview** card and click **Run 5-Stage Doctor** *(works with zero JavaScript)*.

**What the 5 Stages check:**
1. **Domain & DNS Resolution** — confirms `PUBLIC_DOMAIN` does not hit a Cloudflare orange-cloud IP and Worker hostname resolves.
2. **Active Outbound Readiness (Verified TLS)** — checks Direct, Proxy, Reality, or Aether route connectivity.
3. **Direct Worker HTTPS & Authenticated Capability Discovery** — checks baseline access and reads advertised Worker transports.
4. **Full Bridge, Session & Protocol Round-Trip** — sends a real handshake and verifies application **PONG** *(plus `ACK`/cursor for HTTP relays; requires `PROXY_SECRET`)*.
5. **Clock, Egress IP & Domain Sanity** — catches Worker `RELAY_IP` / `RELAY_DOMAIN` mismatches or >120s clock drift.

You can also inspect Worker-side counters and run `?probe=relay` from ProxyGosha's `/<ADMIN_KEY>/status` page.

---

### Step 7 — Daily Management (Web Panel & SSH CLI Menu)

Keep `.env` readable/writable only by its owner (`0600` on Unix; `/etc/tunnelgosha/.env` is owned by `tunnelgosha` on systemd).

#### A. Zero-JS Secret Web Control Panel (`https://ir.yourdomain.ir/<PANEL_KEY>`)
Served directly by TunnelGosha (even when `RELAY_TRANSPORT=hop`), with CSRF protection, English/Persian switcher, dark glassmorphism UI, a cryptographically bound footer with **Click to Copy**, and seven independent sidebar sections:

| Section (`?section=`) | Purpose |
|---|---|
| `overview` | Service summary, **Release updates** card, and **5-Stage Doctor** + **Auto-DPI** launchpad |
| `network` | Switch `TUNNEL_PROFILE` (`video`/`balanced`/`mobile`), `UPSTREAM_FAMILY` (`4`/`auto`/`6`), `TCP_BUFFER_KB` |
| `clean` | Pin a single Clean IP (`UPSTREAM_IP`) or manage up to 32 `UPSTREAM_IPS` + **Save and use list**; launch **IP Scanner** (`?scanner=1`) |
| `dns` | Pick `system`, `custom`, `doh`, or `pool`; preview built-in **Cloudflare**, **Google Public DNS**, and **AdGuard Unfiltered** DoH presets; launch **IP Scanner** |
| `fragment` | Toggle `TLS_FRAGMENT_MODE` (`off`/`tcp`/`tls-record`/`both`), byte length (`TLS_FRAGMENT_LEN`), and delay (`TLS_FRAGMENT_DELAY_MS`) |
| `relay` | Switch `RELAY_TRANSPORT` (`ws`/`auto`/`h2-mux`/`http-relay`/`hop`), set write-only `RELAY_HOP_URL`, toggle `HOP_FULL_PROXY`, set `RELAY_HOP_IP`/`RELAY_HOP_IPS` |
| `outbound` | Open **Automatic**, **Direct**, **Proxy**, **Reality**, and **Aether Core** tabs; test without saving/switching; manage `Get WARP keys` & **Scan for an endpoint** |

#### B. SSH Control Menu (`sudo tunnelgosha`)
Run `sudo tunnelgosha` in SSH anytime for the numbered interactive dashboard:

| Option | Action | Non-Interactive CLI Equivalent |
|:---:|---|---|
| `1` | Show Telegram Links & Secret Web Panel URL | `sudo tunnelgosha link` / `panel` |
| `2` | Run 5-Stage Live Doctor (Auto Diagnostics) | `sudo tunnelgosha doctor` |
| `3` | Change Network Profile (`video` / `balanced` / `mobile`) | `sudo tunnelgosha profile <name>` |
| `4` | Change Upstream IPv4/IPv6 or Clean Cloudflare IP | `sudo tunnelgosha family <4\|6\|auto>` |
| `5` | Enable Linux TCP BBR & Optimize Media Buffers | `sudo tunnelgosha bbr` |
| `6` | Show Server Public IPv4 & IPv6 (for `RELAY_IP`) | `sudo tunnelgosha ips` |
| `7` | Reconfigure Domain / Worker URL / Keys | `sudo bash /opt/tunnelgosha/install.sh` |
| `8` | Restart Services & View Recent Logs | `sudo tunnelgosha restart` / `logs` / `status` |
| `9` | Reset Config / Clean Uninstall | `sudo bash /opt/tunnelgosha/install.sh --reset` |
| `10` | Outbound / Anti-DPI Settings *(DNS, Fragment, Proxy, Auto-DPI, ByeDPI, Aether, Reality)* | `dns`, `fragment`, `proxy`, `auto-dpi [--apply]`, `byedpi`, `aether`, `reality` |
| `11` | Release Updates *(Check, Install, Enable/Disable Auto-Timer)* | `sudo tunnelgosha update [--check\|--auto-enable\|--auto-disable]` |

---

### Step 8 — Bypassing Heavy Filtering (Step-by-Step Playbook)

If Telegram connects to your Iran VPS, **but** your Iran VPS struggles to reach Cloudflare cleanly, escalate in order:

1. **Level 1 — Find a Clean Cloudflare IP & Working DoH (Browser Panel):**
   Open `https://ir.yourdomain.ir/<PANEL_KEY>?section=clean&scanner=1` -> run **Clean IPs** and **DNS Check** -> pin a single fast IP or check up to 32 IPs and click **Save and use list**. Try **DNS settings** presets (`Cloudflare`, `Google Public DNS`, `AdGuard Unfiltered`).
2. **Level 2 — Test Anti-DPI Fragmentation & Auto-DPI:**
   Enable **TLS fragmentation** (`tls-record`, `tcp`, or `both`) or run **Auto-DPI** (`sudo tunnelgosha auto-dpi --apply` or via the Web Panel). All verified TLS hostname and certificate checks remain active.
3. **Level 3 — Switch Relay Carrier or Add an Encrypted HTTPS Hop (Needs `PROXY_DO`):**
   If WebSocket traffic between your Iran VPS and Cloudflare is disrupted, bind SQLite `PROXY_DO` (`ProxySessionDO`) on your ProxyGosha Worker and set `RELAY_TRANSPORT=auto` (or `h2-mux` / `http-relay`) in **Relay**, or deploy **[examples/hop-forwarder.mjs](examples/hop-forwarder.mjs)** on an intermediate node with `RELAY_TRANSPORT=hop`.
4. **Level 4 — Route Outbound via SOCKS/HTTP Proxy, VLESS-Reality, or Aether Core:**
   Keep `RELAY_TRANSPORT=ws` *(no `PROXY_DO` needed!)* and open **Outbound connection** (`?section=outbound`) or `sudo tunnelgosha` menu `10`:
   - **Proxy:** forward through a trusted `socks5://`, `socks5h://`, or `http://` CONNECT proxy.
   - **Reality (Xray):** install a verified binary (`sudo tunnelgosha reality install-core ...`), import your `vless://` link as a private draft, test TLS, and click **Use this route**.
   - **Aether Core (`MASQUE`, `masque-h2`, `mim`, `gool`, `wg`):** install a compatible binary (`sudo tunnelgosha aether install-core ...`), enroll keys directly with **Get WARP keys** (uses built-in anti-DPI DoH + ClientHello fragmentation against `api.cloudflareclient.com`), run **Scan for an endpoint**, test TLS, and click **Use this route**.

---

> [!TIP]
> **Security Reminder on File Permissions:** Keep `.env` readable and writable only by its owner (`0600` on Unix, equivalent ACLs on Windows). On systemd installs, `/etc/tunnelgosha/.env` is owned by the dedicated `tunnelgosha` service account. The Web Panel never exposes stored secrets in HTML or diagnostics; use `sudo tunnelgosha link` or `node server.mjs --print-link` only in a private terminal.

---

## Relay transports

Use complete, matching source checkouts of both projects. `RELAY_TRANSPORT` controls how TunnelGosha carries the client protocol; it does not select `OUTBOUND_MODE`. Translation expects the default Worker WebSocket bridge. A client using `CARRIER=https` already speaks HTTP: its requests are not translated, though full hop seals and forwards them.

| `RELAY_TRANSPORT` | What it does |
|---|---|
| `ws` (default) | Passes the WebSocket through to the Worker without `PROXY_DO`, including over an outbound proxy, Reality, or Aether. |
| `auto` | Tries `h2-mux`, `http-relay`, then stateless `ws` before accepting the client WebSocket. Caches verified carrier absence or a `404` marked `no-do` for five minutes and backs off for 30 seconds on transient failures. An active H2 channel can retry over H1 to the same Durable Object, not open a replacement channel. |
| `h2-mux` / `http-relay` | Both serialize uploads and use downlink long polls. `h2-mux` uses pooled TLS connections with ALPN `h2`; `http-relay` uses HTTPS/1.1. Neither uses a duplex Worker request. Explicit selections fail closed rather than changing carriers. |
| `hop` | Explicit only; sends AES-GCM envelopes to a fixed `RELAY_HOP_URL` HTTPS POST endpoint. It is not an `auto` fallback. |

Bind a SQLite Durable Object as `PROXY_DO` to the existing `ProxySessionDO` class on ProxyGosha for `h2-mux`, `http-relay`, or `hop`. `SETTINGS_KV` is optional and only persists Worker panel settings. `MAX_TRANSLATED_WS` defaults to `256`, accepts `1` to `1024`, and is capped by `MAX_WS_CONNS`. Each translated WebSocket has its own upload acknowledgements and downlink cursor. A brief interruption is recoverable only while the client channel, Durable Object, and Telegram DC TCP connection survive.

### Optional HTTPS hop

With `RELAY_TRANSPORT=hop`, `HOP_FULL_PROXY=true` is the default. It seals the public decoy, bridge and session bootstrap, translated WebSocket traffic, and existing HTTPS client routes. Use `HOP_FULL_PROXY=false` only for an older Worker that supports translated envelopes but not full hop: the decoy, bootstrap, and existing HTTPS client paths then go to the Worker without the hop, using the configured outbound route and verified TLS.

- **TunnelGosha to hop:** Set `RELAY_HOP_URL` to a fixed, verified HTTPS endpoint. Do not put credentials or fragments in the URL; keep any query string private. `RELAY_HOP_IP` overrides the hop pool (`RELAY_HOP_IPS`, up to 32). With neither, TunnelGosha resolves the hop using the selected custom DNS/DoH resolver or system DNS. If Aether is active, it ignores the hop pool and resolves the hop hostname remotely unless `RELAY_HOP_IP` is set. Worker pins and pools do not select the hop address. The URL is write-only in the panel; leave it blank to keep it, or select removal. Active channels keep their original route.
- **Hop to Worker:** Run [the reference forwarder](examples/hop-forwarder.mjs) with `HOP_WORKER_URL=https://your-worker.example` (fixed Worker origin), `HOP_LISTEN_PORT=8081`, and `HOP_MAX_REQUESTS=288` (the latter two are defaults). It listens for HTTP on `127.0.0.1` only. Put it behind HTTPS, restrict access by network and rate, and expose only the fixed `POST /envelope` route. It forwards the binary body unchanged to `/_tg_relay/v1/envelope` and returns sealed replies unchanged. It uses the same verified TLS code, with its own optional Worker pin, DNS, or proxy settings. It never needs `RELAY_KEY` and is not a general proxy.
- **Limits and trust:** Envelopes allow 2 KiB of metadata, 128 KiB translated uploads or 512 KiB existing HTTP uploads, and 2 MiB reply bodies, with a 120-second clock window. AES-GCM protects metadata and payload and binds replies to requests. The hop can observe envelope sizes and timing, drop traffic, or replay it within the window; it cannot read the sealed metadata. An authenticated ping can return sealed clock, IP, and domain check booleans without revealing those values. Admin routes are not exposed and HMAC client token authentication still applies.
- **Worker policy:** Set `RELAY_DOMAIN` to the operator's public TunnelGosha domain, not the hop hostname. If using `RELAY_IP`, allow the hop's actual Worker-facing egress, not the clean IP used to reach the Worker. In legacy direct-bootstrap mode, also allow the actual egress of the non-hop route.

## Outbound routing

`OUTBOUND_MODE=auto|direct|proxy|reality|aether` is independent of `RELAY_TRANSPORT`. `auto` (default) selects the first configured route in this order: **Reality > Aether > Proxy > Direct**. It does not silently fall back when that route fails. All four outbounds work with `RELAY_TRANSPORT=ws` without a Durable Object.

### Outbound workspace

Open **Outbound connection** in the private panel at `https://ir.yourdomain.ir/<PANEL_KEY>?section=outbound`. The **Automatic**, **Direct**, **Proxy**, **Reality**, and **Aether Core** tabs are read-only GET navigation and work without JavaScript. Opening a tab does not select it for traffic. Automatic lists the configured priority, readiness, and active route; Aether Core is always shown, even if its executable is missing.

- **Test** is a separate CSRF-protected action. **Test Active Outbound** checks the currently selected route; the other tabs test their own route, with unsaved form values where applicable. **Verified TLS** means the certificate and hostname were verified for the tested Worker or hop, not that a Telegram round-trip succeeded. Test never saves settings, changes the live route, or restarts a managed core. Managed tests use the saved listener; use **Doctor** with `PROXY_SECRET` for the protocol round-trip.
- **Save settings** changes the profile without changing `OUTBOUND_MODE`. It can affect new connections if that profile is already selected or becomes preferred by `auto`. Use **Use this route** or **Save and use** to explicitly select the mode. **Discard draft** returns to the saved view of the same tab; leaving the workspace also does not save anything. Existing sessions may finish on their original route.
- **Direct** summarizes address selection and ClientHello fragmentation and links to **DNS settings**, **Clean IP**, and **TLS fragmentation**. `UPSTREAM_IP` pins a Worker destination before system DNS, custom DNS, DoH, or the health-adaptive `UPSTREAM_IPS` pool. `TLS_FRAGMENT_MODE=off|tcp|tls-record|both` is independent of the mode and carrier: paced writes or valid TLS records leave app certificate and hostname verification enabled and do not modify Xray's own handshake.
- **Proxy** accepts scheme (`socks5://`, `socks5h://`, or `http://` CONNECT), host, port, optional username and password, or a quick URL paste that takes precedence. Credentials and the pasted URL are write-only. Leave credentials blank to keep them on the same endpoint; re-enter them or choose **Use no authentication** when changing the endpoint. Use **Remove saved proxy** to clear the profile. `socks5h` and CONNECT delegate Worker DNS only in system DNS mode without a Worker IP pin.

### Reality with Xray

Enter the server address and port, UUID, flow (`none` or TCP-only `xtls-rprx-vision`), transport, SNI, uTLS fingerprint, public key (`pbk`), optional short ID (`sid`), and SpiderX (`spx`). TCP uses no header; XHTTP has path, optional host, and `auto|packet-up|stream-up|stream-one` mode; gRPC has service name, optional authority, and `gun|multi` mode. Fingerprints: `chrome`, `firefox`, `safari`, `ios`, `android`, `edge`, `360`, `qq`, `random`, `randomized`.

UUID, public key, short ID, and the full link are write-only. **Import as draft** validates a standard `vless://` Reality link and fills the profile without saving or activating it. Imported secrets stay in a private server-side draft, not in the URL or page. Leave secret fields blank to retain their saved or imported values; use **Clear Short ID** or **Clear Reality Config** explicitly. **Export vless:// link** is a CSRF-protected POST that downloads a private plain-text attachment of the validated draft or saved profile; no link is shown in the panel. Protect the download like a password. The optional `UPSTREAM_REALITY_CLEAN_IP` pins only the Reality server's dial address, not its identity or the Worker destination. Unpinned Reality servers use selected custom DNS/DoH or system DNS, never the Worker pool.

`XRAY_BIN` is an absolute path to a verified Xray executable. Leave `XRAY_SOCKS_PORT` empty for a non-root, sandboxed app child with ephemeral, authenticated SOCKS on `127.0.0.1`. On an installed systemd instance, a port from `1024` to `65535` uses `tunnelgosha-xray.service`. Installed binary and managed-core settings require the operator CLI; ordinary child profile tuning remains available in the panel.

```bash
sudo tunnelgosha reality set --xray-bin=/usr/local/bin/xray --socks-port=1080
sudo tunnelgosha reality test
sudo tunnelgosha reality status
```

Add `--clean-ip=IP` to pin the endpoint, `--clean-ip=` to clear the pin, or `--socks-port=` for child mode. Supply the URI at the hidden terminal prompt or via private stdin, never as an argument or in logs. Omitted options retain their values. `set` explicitly selects Reality; in managed mode it restarts and tests Xray before restarting TunnelGosha, with an attempted rollback on failure. `sudo tunnelgosha reality remove` clears the profile and disables the managed unit without deleting Xray.

### Aether Core

`AETHER_BIN` is an absolute path to a verified local executable. With `AETHER_SOCKS_PORT` empty, the app launches a non-root child on an ephemeral loopback port. Linux launches need inherited `NoNewPrivileges` or a trusted `/usr/bin/setpriv` (util-linux). A fixed port from `1024` to `65535` on systemd is managed by `tunnelgosha-aether.service`. Use the CLI for installed binary settings and managed profile changes; the panel can still tune child profiles. The local SOCKS5h listener is unauthenticated and must never be exposed. It resolves unpinned Worker and hop hostnames remotely (regardless of DNS mode); `UPSTREAM_IP` and `RELAY_HOP_IP` are explicit pins. App TLS still checks certificates and hostnames.

- **CLI style:** `AETHER_CLI_STYLE=auto|pattng|cluvex`. TunnelGosha inspects the configured binary's `--help`; `auto` prefers the supported Cluvex-style switches, and PattNG uses `--protocol` and `--ip`. For the default MASQUE/IPv4 profile, compatible builds use `--masque -4` or `--protocol masque --ip v4`, plus loopback bind, private config, HTTP/3 selection, MASQUE TLS verification, balanced scan, and no quick reconnect. An unsupported selection is rejected, not silently downgraded.
- **Protocol and peers:** `AETHER_PROTOCOL=masque|masque-h2|mim|gool|gool-classic|wg` (default `masque`). Shared `UPSTREAM_FAMILY=4|6|auto` chooses IPv4, IPv6, or dual stack. `AETHER_PEER` is an engine endpoint, not a Worker pin; `AETHER_GOOL_PEER` is the inner peer for `gool` only. Both require `IPv4:port` or `[IPv6]:port`; protocol-specific outer-peer overrides require compatible advertised flags.
- **Scan and obfuscation:** `AETHER_SCAN=default|turbo|balanced|thorough|stealth|ironclad`; `default` uses `balanced`, and `stealth` maps to `verified` when advertised by Cluvex. `AETHER_NOIZE=auto|off|light|firewall|balanced|gfw|aggressive`; `auto` uses the engine default without a Noize flag. `AETHER_FRAGMENT=false|true` controls engine fragmentation, separately from `TLS_FRAGMENT_MODE`. `AETHER_QUICK_RECONNECT=false|true` is off by default.
- **Exit and chaining:** `AETHER_EXIT_NODE=freedom|psiphon|tor|custom` (default `freedom`), `AETHER_PSIPHON=off|auto|US|DE|NL|GB|FR|CA|JP|SG`, `AETHER_TOR=false|true`. Set `AETHER_DIAL_MODE` to blank or `oob.0`; `AETHER_FINALMASK` is blank or a bounded, schema-validated JSON object. Stock Cluvex and PattN/PattNG Aether do not expose native flags for custom exits, `dialMode` or `finalMask`: the PattN GUI uses an Xray uplink for them. Only a compatible binary advertising an option can receive its flag; unsupported controls are disabled when detected and unsupported selections are rejected.
- **Preview and scan:** **Update command preview** is a CSRF-protected POST showing sanitized arguments (no keys, private state path, or raw mask). **Scan for an endpoint** can verify a Cloudflare WARP trace through an isolated native core when a compatible binary and enrollment are available. Otherwise it can verify certificate and hostname plus ALPN `h2` for Cloudflare MASQUE TLS ingress. That fallback is not a WARP test and does not test QUIC/UDP; TCP evidence is never accepted for WireGuard endpoints. A selected endpoint is an unsaved address/port draft, not a live change. This scan is separate from the Worker **IP Scanner**.

```bash
sudo tunnelgosha aether set --aether-bin=/usr/local/bin/aether --cli-style=auto --socks-port=
sudo tunnelgosha aether test
sudo tunnelgosha aether status
```

`set` explicitly selects Aether, retains omitted settings, and tests the Worker route before restarting TunnelGosha, with an attempted rollback on failure. Use `--socks-port=1089` instead for managed Aether. **Clear Aether Settings** is separate from clearing WARP keys. `sudo tunnelgosha aether remove` disables the managed unit and clears the route without deleting the executable or enrollment; an explicit `aether` selection returns to `auto`. See the [full CLI options](docs/llms-full.txt).

### WARP enrollment

Use **Get WARP keys** on the Aether tab or the installed CLI. Enrollment talks only to `api.cloudflareclient.com` over certificate- and hostname-verified TLS. It defaults to a direct connection with built-in DoH resolution and automatic anti-DPI TLS ClientHello fragmentation, falling back to user-pinned pool IPs only as a last resort; alternatively use the currently active outbound. It enrolls separate WireGuard X25519 and MASQUE P-256 identities and stores them in owner-only state, under `.aether` beside `ENV_FILE` by default. Leave `AETHER_STATE_DIR` unset for that default or set an absolute private directory accessible to the service account. Status badges show readiness and safe identifiers/addresses, not keys or tokens.

- **Personal WARP:** Leave all inputs blank. For WARP+, optionally provide a personal license, without any team inputs.
- **Zero Trust:** Enter the team slug and its short-lived Cloudflare Access WARP enrollment JWT. Sign in with an authorized account at `https://<team>.cloudflareaccess.com/warp` in your browser and take the `token` value from the WARP app callback. The slug alone is insufficient. Team enrollment works with `wg`, `masque`, or `masque-h2`; nested modes are rejected rather than substituting a personal identity for the inner tunnel. Do not combine Teams and a WARP+ license. Neither the JWT nor the license is stored.

```bash
sudo tunnelgosha aether get-warp-keys --via=direct
```

Use `--via=outbound` to enroll over the active route. Enter the team slug, JWT, and license at hidden prompts, or supply zero to three lines in that order through private stdin, preserving empty placeholders before a later value. To remove local enrollment (not revoke the device at Cloudflare), choose **Clear WARP keys** or run `sudo tunnelgosha aether clear-warp-keys`. For managed Aether, run `sudo systemctl restart tunnelgosha-aether.service` after enrollment or clearing; the running service does not reload its identity automatically. Existing sessions may finish with the earlier identity until it is retired or the service is restarted.

### Install verified cores

On Linux, supply a local binary or archive and its SHA-256 from a trusted source. Invoke the command for the core you want:

```bash
sudo tunnelgosha reality install-core --file=/path/to/asset --sha256="$TRUSTED_SHA256"
sudo tunnelgosha aether install-core --file=/path/to/asset --sha256="$TRUSTED_SHA256"
```

Use `--file=-` to read the asset from stdin. An explicit CLI `--url=` can instead fetch an allowlisted, version-pinned official GitHub asset; the same trusted SHA-256 is required. The installer stages and verifies the complete asset before inspecting an archive, installs only the matching executable with mode `0755` under `/usr/local/bin/`, and prints its digest-suffixed path. Use that path in `set` instead of the standard binary paths in the examples above. Installation does not execute or activate the core, change `.env`, or restart services. The web panel cannot download or install cores.

## Local mode

On Windows, Linux or macOS, `MITM_MODE=local` (or `--local-mitm`) runs TunnelGosha as a local HTTPS listener rather than a public VPS service.

1. Set `LISTEN_HOST=127.0.0.1` and `LISTEN_PORT=443` (or leave the port unset). Choose one exact, user-owned `PUBLIC_DOMAIN`, different from the HTTPS ProxyGosha hostname. Map only that local name to `127.0.0.1` in your hosts file. Do not map the Worker hostname or use a wildcard.
2. Run `node server.mjs --local-mitm --ca-init` explicitly with OpenSSL on your `PATH`. `node server.mjs --local-mitm --ca-print` displays only the public CA certificate. If needed, trust it manually in the intended app or OS trust store. Keep the CA private key private.
3. Start with `node server.mjs --local-mitm`. No proxy or trust settings are changed automatically, and the local CA is not used to verify upstream Worker TLS.

## Updates

Check the official TunnelGosha GitHub release without installing it:

```bash
node server.mjs --check-update
sudo tunnelgosha update --check
```

Only the second command requires a systemd installation. `UPDATE_CHECK_ROUTE=direct` (the default) contacts GitHub independently of the relay. Set `UPDATE_CHECK_ROUTE=outbound` to check through the selected outbound without reusing Worker pins or IP pools. GitHub TLS verification stays on. The panel checks in the background when enabled; its **Release updates** card in **Overview** also has a **Check for updates** form. Checks have a timeout and a short in-memory cache, so GitHub being offline or blocked does not stop normal startup, the panel, or relaying.

**Hardened systemd installations:** Install a newer release with exactly `sudo tunnelgosha update`. The relay service is not made writable and the panel does not perform privileged updates. `sudo tunnelgosha update --auto-enable` opts into the separate `tunnelgosha-update.timer` and its update service. The timer is disabled by default. Use `sudo tunnelgosha update --auto-disable` to stop future scheduled updates. System installation uses the direct GitHub route; the route setting above is for checks.

The updater accepts releases from the official repository over a fixed GitHub HTTPS allowlist, including redirects. It fetches fresh release metadata before an install, verifies advertised SHA-256 digests, and validates a release archive or uses raw files pinned to the commit resolved from the release tag. It checks the file layout, versions and syntax before activation; there is no downgrade or reinstall of the current version. Installation requires Linux, `/usr/bin/python3` with the standard library and a filesystem supporting atomic directory exchange (`renameat2(RENAME_EXCHANGE)`); there is no non-atomic fallback. Private `.env` and CA data are preserved, and the updater does not rewrite managed systemd units. If activation fails, it attempts to restore the previous install and verify its health; it reports when it cannot verify recovery.

### Optional panel installation

The panel can check versions without installation access. To enable its CSRF-protected **Install update** action, explicitly start an independently managed, **non-root** Linux installation with `--supervise-updates`. This is for a dedicated account that owns a flat app directory (with `server.mjs`, `package.json`, the shell scripts and runtime modules together) and can write both the directory and its parent for atomic exchange. Do not use a Git checkout, Docker container, or hardened systemd installation for this mode. Use a fixed loopback HTTP listener (`127.0.0.1` or `::1`, port `1024` to `65535`) behind an HTTPS reverse proxy, not native listener TLS or local MITM. For a prepared flat install:

```bash
ENV_FILE=/absolute/path/to/private/.env node /absolute/path/to/flat-app/server.mjs --supervise-updates
```

The supervisor restarts the relay with the staged release and requires an authenticated health response for the expected version. If activation fails it attempts to restore and verify the prior release. A rollback is only reported as verified if that health check passes. Plan for a brief service interruption; a listener health check does not verify Telegram traffic. See the [technical reference](docs/llms-full.txt) for validation and trust limits.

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

Only the first three settings are required for the default WebSocket path. Optional modes may require additional settings as noted below and in [`.env.example`](.env.example).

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
| `OUTBOUND_MODE` | No | `auto` | `auto`, `direct`, `proxy`, `reality`, or `aether`. Auto prefers Reality, Aether, proxy, then direct; no outbound fallback. |
| `UPSTREAM_PROXY` | For `proxy` | none | An ordinary `socks5://`, `socks5h://`, or `http://` CONNECT proxy URL. |
| `UPSTREAM_REALITY_URL` / `UPSTREAM_REALITY_CLEAN_IP` | URL for `reality`; pin optional | none | Private VLESS-Reality share link and optional Reality endpoint pin. |
| `XRAY_BIN` / `XRAY_SOCKS_PORT` | Binary for `reality`; port optional | none | Absolute path to verified Xray; empty port selects an app child, `1024` to `65535` selects the installed systemd service. |
| `AETHER_BIN` / `AETHER_SOCKS_PORT` | Binary for Aether launch; port optional | none | Verified executable's absolute path; empty port selects an app child, `1024` to `65535` selects the managed loopback listener. |
| `AETHER_STATE_DIR` / `AETHER_CLI_STYLE` | No | `.aether` beside `ENV_FILE` / `auto` | Owner-only enrollment state (absolute override only) and `auto`, `pattng`, or `cluvex` CLI style. |
| `AETHER_PROTOCOL` / `AETHER_SCAN` / `AETHER_NOIZE` / `AETHER_FRAGMENT` | No | `masque` / `default` / `auto` / `false` | Aether engine protocol, scan strategy, obfuscation profile, and engine fragmentation. |
| `AETHER_PEER` / `AETHER_GOOL_PEER` | No | none | Literal Aether engine endpoints (`IPv4:port` or `[IPv6]:port`), not Worker pins. |
| `AETHER_QUICK_RECONNECT` / `AETHER_EXIT_NODE` / `AETHER_PSIPHON` / `AETHER_TOR` | No | `false` / `freedom` / `off` / `false` | Engine reconnect and exit/chaining settings, subject to core support. |
| `AETHER_DIAL_MODE` / `AETHER_FINALMASK` | No | blank / blank | `oob.0` or a bounded JSON mask, respectively, only on compatible cores; stock Aether has no native flags for these. |
| `TLS_FRAGMENT_MODE` | No | `off` | `off`, `tcp`, `tls-record`, or `both`; tuned with `TLS_FRAGMENT_LEN` and `TLS_FRAGMENT_DELAY_MS`. |
| `UPDATE_CHECK_ROUTE` | No | `direct` | `direct` checks GitHub separately; `outbound` uses the configured outbound route without Worker pins/pools. |
| `LISTEN_HOST` / `LISTEN_PORT` | No | `127.0.0.1` / `8080` | VPS listener behind Caddy/Nginx by default. Local mode uses `127.0.0.1` / `443` and its explicitly initialized certificate, not `TLS_CERT` / `TLS_KEY`. |

---

## Troubleshooting

**Doctor stages:** Address resolution; active outbound readiness with verified TLS; direct Worker HTTPS and authenticated capability discovery; an active bridge, session, and protocol round-trip (WebSocket application PONG or PONG with HTTP ACK/cursor checks); and clock, egress, and domain sanity. Set `PROXY_SECRET` for the round-trip. A proxy, Reality, Aether, or full hop can pass on the active route even when baseline direct access fails. The Worker's authenticated capability list alone does not prove H2 readiness.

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
|-- scripts/            Development checks (`check.mjs`) & footer seal generator (`seal-footer.mjs`)
|-- src/                Application modules & local panel UI assets
`-- test/               Test suites, helpers, Aether/update/loopback fixtures
```

Run `npm start` or `node server.mjs` from the checkout. The root entry point reads `.env` beside it by default, and the installer, CLI, Dockerfile, and Compose file remain at the root.

### Development checks

From the repository root with Node.js `>= 18.18` (no `npm install` needed):

```bash
npm run check        # JavaScript syntax
npm run test:local   # Self-contained tests; no Worker checkout required
```

Run `npm test` to include the integration suite with a matching ProxyGosha `worker.js` from a sibling checkout, or set `PROXYGOSHA_WORKER` to its path. `npm run test:e2e` runs only that suite. The harness uses real TLS, HTTP/2, HTTP/1.1, and WebSockets on loopback, with a Node Worker/Durable Object shim and an Obfuscated2 mock DC. SOCKS fixtures cover the Xray and Aether routes without running the real engines. This does not verify live Aether protocol/peer reachability, live WARP/Cloudflare Edge, Telegram clients, or Linux systemd deployment. See the [technical reference](docs/llms-full.txt).

GitHub Actions runs the standalone checks and validates the Docker build without a Worker checkout.

### Panel footer seal

To regenerate the panel credit and donation footer, pass JSON on stdin to [`node scripts/seal-footer.mjs`](scripts/seal-footer.mjs), for example `node scripts/seal-footer.mjs < footer.json`. Use an object with a `credit` string and a `wallets` array whose entries contain `label` and `address` strings. Replace `BUILD_SEAL` and `BUILD_SEAL_DIGEST` in `src/build-seal.mjs` with the two emitted declarations. The app verifies the digest; both the digest and decoded payload bytes are bound into its panel HMAC keys, so a changed footer invalidates previously issued panel tokens. The seal obfuscates the footer. It is not encryption, a release signature, or protection against someone who controls the source and can regenerate it.

---

## Honest Notes & Disclaimer

- Check your Iranian VPS provider's terms of service and monthly bandwidth limits before relaying heavy media traffic.
- This project is provided for educational purposes and personal use. You are responsible for how you configure and use it.

---

## Support

TunnelGosha and **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** are free and open source. To support development, star the repositories or donate:

- **USDT (BEP20):** `0xd593ae9D32bEA690EC62460C54BF3951aFFF7803`
- **USDT (TRC20):** `THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M`
