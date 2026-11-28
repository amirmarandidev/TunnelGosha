# TunnelGosha — Iran Server Relay Companion for ProxyGosha

> The official, optional Iranian VPS bridge for **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**. One install line, zero dependencies, built-in IP & DNS Scanner, Auto-DPI route tester, and a private browser control panel.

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

## ✨ What's New in v1.2.0

- 🔎 **Built-in IP & DNS Scanner right inside the Web Panel:** Click **IP Scanner** next to the DNS mode field in your private panel to test clean DNS/DoH resolvers or scan Cloudflare IP ranges directly from your Iran server. Verified results can be copied into your settings form in one click and only take effect when you click **Save**.
- 🛡️ **Smart Anti-DPI Outbound Engine & Auto-DPI Tester:** Choose how your Iran VPS connects to your **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** Worker — normal DNS, Custom/SmartDNS, DNS over HTTPS (DoH), a Clean IP Pool with automatic failover, TLS handshake splitting (keeping strict certificate verification on), or chaining through a SOCKS5/HTTP proxy. Run **Auto-DPI** from the panel or `sudo tunnelgosha auto-dpi` to compare routes safely before applying.
- 🎨 **Redesigned Responsive Glassmorphism Web Panel (`/<PANEL_KEY>`):** Clean, modern dark glass UI in both English and Persian (Zero-JS, mobile-friendly) with custom inputs, aligned **IP Scanner** button, live profile switching (`video` / `balanced` / `mobile`), 1-click Telegram links, and a 5-stage live Doctor — without ever disconnecting active Telegram users when you save.
- ⚡ **Live Health Sync with [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha):** ProxyGosha's panel now detects TunnelGosha live at the top of the page (Green = Connected with version, ping, profile, and active sessions; Red = Disconnected / Not Configured) and lets you toggle Tunnel Mode on or off in one click.
- 🚀 **1-Line Zero-Typing Install (`--pair=`) & Interactive Menu:** Paste a single command from **ProxyGosha → ⚡ Tunnel Mode** to auto-install Node.js, Caddy Auto-HTTPS (tuned for Iran), TCP BBR, the `sudo tunnelgosha` menu, and your private Web Panel.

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
- **It cannot read your messages.** Telegram encrypts every chat end-to-end; TunnelGosha only passes encrypted traffic to your ProxyGosha Worker.
- **Your admin panel stays isolated.** ProxyGosha strictly blocks its admin routes on traffic coming through TunnelGosha.
- **Zero external packages.** Runs purely on standard Node.js (`>= 18.18`).

---

## Before you start

You need:

1. **A working [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) Worker on Cloudflare (`v1.6.0+`, recommended `v1.7.0+`).** Set it up free in 5 minutes first.
2. **An Iranian VPS (Ubuntu / Debian or Docker).** A small VPS with outbound access to Cloudflare is enough.
3. **A domain name pointed to your Iran VPS IP (required).** Official Telegram WEB Proxy rejects raw IP addresses and requires valid HTTPS on port `443`:
   - Point a DNS **`A` record** (for example `ir.yourdomain.ir`) directly to your **Iran VPS IP**.
   - Keep it **DNS-only** (if using Cloudflare DNS, turn the cloud **gray**, NOT orange — otherwise traffic goes straight to Cloudflare instead of your Iran server).
   - Keep ports **80** and **443** open so **Caddy** can automatically issue a free HTTPS certificate.

---

## Setup — three simple steps

### Step 1 — Copy the 1-Line Install Command from ProxyGosha

1. Open your **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** panel (`https://your-cf-domain.com/<ADMIN_KEY>`).
2. Click **⚡ Tunnel Mode** in the top header.
3. Copy the **1-Line Zero-Typing Install Command** (`--pair=...`). *(It already includes your Worker URL, auto-derived `RELAY_KEY`, and `PROXY_SECRET`!)*

### Step 2 — Run TunnelGosha on your Iran VPS

#### Option A: 1-Line Automatic Install (Fastest — Ubuntu / Debian)

Paste the command you copied from **ProxyGosha → ⚡ Tunnel Mode** into SSH on your Iran VPS:

```bash
curl -fsSL https://raw.githubusercontent.com/amirmarandidev/TunnelGosha/main/install.sh | sudo bash -s -- --pair=<YOUR_PAIR_TOKEN>
```

*(Already cloned TunnelGosha locally? Run `sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>` or `sudo bash install.sh`.)*

The installer automatically sets up Node.js (including Ubuntu 18.04), Caddy Auto-HTTPS, TCP BBR, the `sudo tunnelgosha` menu, and prints your private Web Panel link (`https://ir.yourdomain.ir/<PANEL_KEY>`).

#### Option B: Docker Compose (TunnelGosha + Caddy Auto-HTTPS)

```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
cp .env.example .env
# Paste the ready .env block from ProxyGosha -> Tunnel Mode into .env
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

Place **[Caddy](Caddyfile.example)** (recommended — automatic SSL) or **[Nginx](nginx.conf.example)** in front of `127.0.0.1:8080`.

### Step 3 — Connect & Manage Easily

- **From your Browser (Zero SSH):** Run `sudo tunnelgosha link` once to get your private Web Panel URL (`https://ir.yourdomain.ir/<PANEL_KEY>`, add `?lang=fa` for Persian). Open it on your phone or computer to copy Telegram links, switch profiles (`video` / `balanced` / `mobile`), use the **IP Scanner**, or run **Auto-DPI** and the **5-Stage Doctor**.
- **From SSH (`sudo tunnelgosha`):** Open a numbered menu anytime — no Linux commands to remember.
- **Live Status in ProxyGosha:** Enter your Iran domain under `RELAY_DOMAIN` in **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) → ⚡ Tunnel Mode** so ProxyGosha's top status bar turns **Green (Connected)** automatically and lets you switch Tunnel Mode on/off in one click!

---

## Built-in Anti-DPI, IP Scanner & Tuning

If your Iran VPS itself faces filtering or slowness on the way to Cloudflare, TunnelGosha includes simple built-in tools (affecting only TunnelGosha's connection to ProxyGosha — never changing your VPS's system DNS):

- **IP Scanner (in your Web Panel):** Click **IP Scanner** right next to **Upstream DNS mode**:
  - **DNS Servers:** Tests your system DNS, custom DNS, DoH servers, and public resolvers to see which ones actually connect to your ProxyGosha Worker.
  - **Clean IPs:** Tests manual IPs or samples Cloudflare IP ranges and verifies real access to your exact Worker (not just a ping). Clicking **Use / Prefill** fills the form so you can review before saving.
- **Auto-DPI (`sudo tunnelgosha auto-dpi` or panel button):** Tests different routes (direct, custom DNS, DoH, clean IP pool, TLS splitting) and shows which one is fastest — without changing settings until you click **Apply** (or pass `--apply`).
- **Speed Profiles:**
  - `video` — Larger `512 KB` buffer and `5m` idle timeout for smooth media/video downloads.
  - `balanced` — Default (`256 KB` buffer, `3m` idle).
  - `mobile` — Smaller `64 KB` buffer and faster keepalive for unstable mobile networks.
- **Optional ByeDPI helper:** On systemd servers, if you place a verified `ciadpi` binary in `/usr/local/bin/ciadpi`, you can run `sudo tunnelgosha byedpi install` to chain TunnelGosha through it safely.

---

## Settings reference (`.env`)

Only the first three settings are required; everything else has safe defaults.

| Variable | Required | Default | Plain-language purpose |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | Yes | — | Your Iran domain(s) pointing to this VPS (`A` record, DNS-only / gray cloud). |
| `UPSTREAM_URL` | Yes | — | Your **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** Cloudflare Worker HTTPS URL. |
| `RELAY_KEY` | Yes | — | Secret key matching `RELAY_KEY` in ProxyGosha (auto-filled by `--pair=`). |
| `PROXY_SECRET` | No | — | Telegram secret from ProxyGosha (enables 1-click links & full 5-Stage Doctor). |
| `PANEL_KEY` | No | *(auto)* | Secret path enabling your private Web Panel at `https://your-domain/<PANEL_KEY>`. |
| `TUNNEL_PROFILE` | No | `balanced` | `video`, `balanced`, or `mobile`. |
| `UPSTREAM_FAMILY` | No | `4` | `4` (IPv4 only — avoids IPv6 `RELAY_IP` mismatches), `6`, or `auto`. |
| `UPSTREAM_IP` | No | — | Optional single pinned Cloudflare IP (takes priority over DNS mode). |
| `UPSTREAM_DNS_MODE` | No | `system` | `system`, `custom` (SmartDNS/custom DNS), `doh` (DNS over HTTPS), or `pool` (Clean IP list). |
| `UPSTREAM_DNS` / `UPSTREAM_DOH` / `UPSTREAM_IPS` | No | — | Custom DNS IPs, HTTPS DoH URL (+ optional `UPSTREAM_DOH_IP`), or up to 32 clean IPs. |
| `TLS_FRAGMENT_MODE` | No | `off` | Split TLS handshake (`off`, `tcp`, `tls-record`, `both`) with `TLS_FRAGMENT_LEN` & `TLS_FRAGMENT_DELAY_MS`. |
| `UPSTREAM_PROXY` | No | — | Optional outbound `socks5://`, `socks5h://`, or `http://` proxy URL. |
| `LISTEN_HOST` / `LISTEN_PORT` | No | `127.0.0.1` / `8080` | Local bind address behind Caddy/Nginx (or `0.0.0.0` / `443` with `TLS_CERT` & `TLS_KEY`). |

---

## Troubleshooting

| What you see | What to do |
|---|---|
| Opening your Iran domain shows an online store | Completely normal! That's ProxyGosha's camouflage working through your server. Add `/<PANEL_KEY>` to open TunnelGosha's panel. |
| Telegram stays on "Connecting…" | Run `sudo tunnelgosha doctor` (or click **Run 5-Stage Doctor** in your panel) to see exactly which stage failed. |
| Doctor says DNS points to a Cloudflare IP | Your Iran domain has the **orange cloud** on in Cloudflare DNS. Switch it to **gray cloud (DNS-only)** so traffic hits your Iran VPS first. |
| ProxyGosha rejects the relay (`auth-reject`) | Check that `RELAY_KEY` matches ProxyGosha, `PUBLIC_DOMAIN` matches `RELAY_DOMAIN`, and if you set `RELAY_IP`, run `sudo tunnelgosha ips` to make sure the exact outgoing IPv4/IPv6 is listed. |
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

<details>
<summary><b>How do I run local automated tests?</b></summary>
With Node.js <code>&gt;= 18.18</code> and zero extra packages, run <code>npm test</code> (runs all 18 live end-to-end tests + IP Scanner unit tests).
</details>

---

## Honest Notes & Disclaimer

- Check your Iranian VPS provider's terms of service and monthly bandwidth limits before relaying heavy media traffic.
- This project is provided for educational purposes and personal use. You are responsible for how you configure and use it.

---

## Support

TunnelGosha and **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** are free and open source. To support development, star the repositories or donate:

- **USDT (BEP20):** `0xd593ae9D32bEA690EC62460C54BF3951aFFF7803`
- **USDT (TRC20):** `THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M`
