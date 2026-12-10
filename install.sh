#!/usr/bin/env bash
# TunnelGosha v1.2.0 installer and reconfigurator for Ubuntu/Debian VPS
# Supports:
#   sudo bash install.sh                  (interactive install / reconfigure)
#   sudo bash install.sh --pair=<TOKEN>   (1-line zero-typing install from ProxyGosha Tunnel Mode!)
#   sudo bash install.sh --from-env       (apply ./.env non-interactively)
#   sudo bash install.sh --reset          (clean reset & reconfigure)
#   Optional flags: --domain=<host> --profile=<video|balanced|mobile> --family=<4|6|auto> --bbr --no-bbr
set -euo pipefail

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "Please run as root (e.g. sudo bash install.sh ...)"
  exit 1
fi

RAW_BASE="${TUNNELGOSHA_RAW_BASE:-https://raw.githubusercontent.com/amirmarandidev/TunnelGosha/main}"
APP_DIR="/opt/tunnelgosha"
ENV_PATH="/etc/tunnelgosha/.env"
XRAY_SERVICE="tunnelgosha-xray.service"
XRAY_UNIT="/etc/systemd/system/${XRAY_SERVICE}"
AETHER_SERVICE="tunnelgosha-aether.service"
AETHER_UNIT="/etc/systemd/system/${AETHER_SERVICE}"

PAIR_TOKEN=""
FROM_ENV=0
RESET_FIRST=0
ARG_DOMAIN=""
ARG_PROFILE=""
ARG_FAMILY=""
ARG_BBR=""

for arg in "$@"; do
  case "${arg}" in
    --pair=*) PAIR_TOKEN="${arg#--pair=}" ;;
    --from-env) FROM_ENV=1 ;;
    --reset) RESET_FIRST=1 ;;
    --domain=*) ARG_DOMAIN="${arg#--domain=}" ;;
    --profile=*) ARG_PROFILE="${arg#--profile=}" ;;
    --family=*) ARG_FAMILY="${arg#--family=}" ;;
    --bbr) ARG_BBR="yes" ;;
    --no-bbr) ARG_BBR="no" ;;
    -h|--help)
      echo "Usage: sudo bash install.sh [--pair=<TOKEN>] [--from-env] [--reset] [--domain=<dom>] [--profile=video|balanced|mobile] [--family=4|6|auto] [--bbr|--no-bbr]"
      exit 0
      ;;
  esac
done

# Serialize reconfiguration with managed Aether changes and release activation.
LOCK_UMASK="$(umask)"
umask 077
exec {ADMIN_LOCK_FD}<>/run/tunnelgosha-admin.lock
umask "${LOCK_UMASK}"
if ! /usr/bin/flock -n "${ADMIN_LOCK_FD}"; then
  echo "[!] Another TunnelGosha maintenance operation is running." >&2
  exit 1
fi

# Locate source directory (works both from cloned repo AND via `curl ... | sudo bash -s -- --pair=...`)
SCRIPT_DIR=""
if [[ -n "${BASH_SOURCE[0]:-}" && -f "${BASH_SOURCE[0]:-}" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

install -d -m 755 "${APP_DIR}"
install -d -m 750 /etc/tunnelgosha
RELAY_MODULES=(server.mjs outbound.mjs outbound-reality.mjs reality-runtime.mjs relay.mjs relay-websocket.mjs
  local-ca.mjs scanner.mjs scanner-panel.mjs panel-icons.mjs vazirmatn.woff2 vazirmatn.OFL.txt
  build-seal.mjs update.mjs update-network.mjs update-install.mjs update-control.mjs
  outbound-aether.mjs aether-runtime.mjs aether-warp.mjs aether-scan.mjs outbound-panel.mjs)

# Checkouts store modules in src/; the installed reconfigurator uses the flat app directory.
MODULE_DIR=""
if [[ -n "${SCRIPT_DIR}" && -d "${SCRIPT_DIR}/src" ]]; then
  MODULE_DIR="${SCRIPT_DIR}/src"
elif [[ -n "${SCRIPT_DIR}" && ( "${SCRIPT_DIR}" == "${APP_DIR}" || -f "${SCRIPT_DIR}/server.mjs" ) ]]; then
  MODULE_DIR="${SCRIPT_DIR}"
fi

if [[ -n "${MODULE_DIR}" ]]; then
  for module in "${RELAY_MODULES[@]}"; do
    if [[ ! -f "${MODULE_DIR}/${module}" ]]; then
      echo "Error: ${module} is missing from ${MODULE_DIR}. Use a complete TunnelGosha release." >&2
      exit 1
    fi
  done
  if [[ "${MODULE_DIR}" != "${APP_DIR}" ]]; then
    for module in "${RELAY_MODULES[@]}"; do
      install -m 644 "${MODULE_DIR}/${module}" "${APP_DIR}/${module}"
    done
  fi
  if [[ "${SCRIPT_DIR}" != "${APP_DIR}" ]]; then
    [[ -f "${SCRIPT_DIR}/package.json" ]] && install -m 644 "${SCRIPT_DIR}/package.json" "${APP_DIR}/package.json"
    [[ -f "${SCRIPT_DIR}/tunnelgosha-cli.sh" ]] && install -m 755 "${SCRIPT_DIR}/tunnelgosha-cli.sh" "${APP_DIR}/tunnelgosha-cli.sh"
    install -m 755 "${SCRIPT_DIR}/install.sh" "${APP_DIR}/install.sh"
  fi
else
  echo "[*] Remote one-line install mode — fetching TunnelGosha files from ${RAW_BASE}..."
  if ! command -v curl >/dev/null 2>&1; then
    apt-get update -y && apt-get install -y ca-certificates curl
  fi
  for module in "${RELAY_MODULES[@]}"; do
    curl -fsSL "${RAW_BASE}/src/${module}" -o "${APP_DIR}/${module}"
    chmod 644 "${APP_DIR}/${module}"
  done
  curl -fsSL "${RAW_BASE}/package.json" -o "${APP_DIR}/package.json"
  curl -fsSL "${RAW_BASE}/tunnelgosha-cli.sh" -o "${APP_DIR}/tunnelgosha-cli.sh"
  curl -fsSL "${RAW_BASE}/install.sh" -o "${APP_DIR}/install.sh"
  chmod 644 "${APP_DIR}/package.json"
  chmod 755 "${APP_DIR}/tunnelgosha-cli.sh" "${APP_DIR}/install.sh"
fi

# Ensure Node.js meets the relay's minimum version before loading it.
NODE_BIN=""
for candidate in /usr/bin/node /usr/local/bin/node; do
  if [[ -x "${candidate}" ]] && /usr/bin/env -i "${candidate}" -e '
    const [major, minor] = process.versions.node.split(".").map(Number);
    process.exitCode = major > 18 || (major === 18 && minor >= 18) ? 0 : 1;
  '; then
    NODE_BIN="${candidate}"
    echo "[ok] Node.js $("${NODE_BIN}" -v) already installed."
    break
  fi
done

if [[ -z "${NODE_BIN}" ]]; then
  GLIBC_VER="$(ldd --version 2>/dev/null | head -n1 | grep -oE '[0-9]+\.[0-9]+$' || echo "2.31")"
  GLIBC_MINOR="$(echo "${GLIBC_VER}" | cut -d. -f2)"
  GLIBC_MAJOR="$(echo "${GLIBC_VER}" | cut -d. -f1)"
  ARCH="$(uname -m)"
  if [[ "${GLIBC_MAJOR}" -eq 2 && "${GLIBC_MINOR}" -lt 28 && "${ARCH}" == "x86_64" ]]; then
    echo "[*] Detected older glibc ${GLIBC_VER} (e.g. Ubuntu 18.04). Installing Node.js 22 (glibc-217 compatible build)..."
    rm -f /etc/apt/sources.list.d/nodesource.list /etc/apt/keyrings/nodesource.gpg
    apt-get update -y
    apt-get install -y ca-certificates curl xz-utils
    NODE_VER="v22.14.0"
    curl -fsSL "https://unofficial-builds.nodejs.org/download/release/${NODE_VER}/node-${NODE_VER}-linux-x64-glibc-217.tar.xz" -o /tmp/node.tar.xz
    tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1
    ln -sf /usr/local/bin/node /usr/bin/node
    rm -f /tmp/node.tar.xz
  else
    echo "[*] Installing Node.js 22 LTS..."
    apt-get update -y
    apt-get install -y ca-certificates curl gnupg
    mkdir -p /etc/apt/keyrings
    curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
    echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
    apt-get update -y
    apt-get install -y nodejs
  fi
  NODE_BIN=/usr/bin/node
fi

# The updater requires Linux's atomic directory exchange via Python's standard library.
if [[ ! -x /usr/bin/python3 ]]; then
  echo "[*] Installing Python 3 for atomic release updates..."
  apt-get update -y
  apt-get install -y python3
fi

if [[ "${RESET_FIRST}" -eq 1 ]]; then
  echo "[*] Resetting previous TunnelGosha configuration..."
  if [[ -f "${XRAY_UNIT}" ]]; then
    systemctl disable --now "${XRAY_SERVICE}"
  fi
  if [[ -f "${AETHER_UNIT}" && ! -L "${AETHER_UNIT}" ]] &&
     grep -Fxq '# TunnelGosha-managed unit' "${AETHER_UNIT}"; then
    systemctl disable --now "${AETHER_SERVICE}"
  fi
  systemctl stop tunnelgosha 2>/dev/null || true
  rm -f "${ENV_PATH}"
fi

read_kv_from_file() {
  if [[ -f "$1" ]]; then
    "${NODE_BIN}" --input-type=module -e '
      import { parseDotEnv } from "/opt/tunnelgosha/server.mjs";
      process.stdout.write(parseDotEnv(process.argv[1])[process.argv[2]] || "");
    ' "$1" "$2"
  fi
}

SOURCE_ENV="${ENV_PATH}"
OLD_PUBLIC_DOMAIN="$(read_kv_from_file "${ENV_PATH}" PUBLIC_DOMAIN)"
OLD_UPSTREAM_URL="$(read_kv_from_file "${ENV_PATH}" UPSTREAM_URL)"
OLD_RELAY_KEY="$(read_kv_from_file "${ENV_PATH}" RELAY_KEY)"
OLD_PROXY_SECRET="$(read_kv_from_file "${ENV_PATH}" PROXY_SECRET)"
OLD_UPSTREAM_IP="$(read_kv_from_file "${ENV_PATH}" UPSTREAM_IP)"
OLD_PROFILE="$(read_kv_from_file "${ENV_PATH}" TUNNEL_PROFILE)"
OLD_FAMILY="$(read_kv_from_file "${ENV_PATH}" UPSTREAM_FAMILY)"
OLD_PANEL_KEY="$(read_kv_from_file "${ENV_PATH}" PANEL_KEY)"
SESSION_PATH_VAL="$(read_kv_from_file "${ENV_PATH}" SESSION_PATH)"
WS_PATH_VAL="$(read_kv_from_file "${ENV_PATH}" WS_PATH)"
UP_PATH_VAL="$(read_kv_from_file "${ENV_PATH}" UP_PATH)"
DOWN_PATH_VAL="$(read_kv_from_file "${ENV_PATH}" DOWN_PATH)"

echo "================================================"
echo "  TunnelGosha v1.2.0 Installer (for ProxyGosha)"
echo "================================================"
echo ""

PUBLIC_DOMAIN=""
UPSTREAM_URL=""
RELAY_KEY=""
PROXY_SECRET=""
UPSTREAM_IP="${OLD_UPSTREAM_IP}"
TUNNEL_PROFILE="${ARG_PROFILE:-${OLD_PROFILE:-balanced}}"
UPSTREAM_FAMILY="${ARG_FAMILY:-${OLD_FAMILY:-4}}"
PANEL_KEY="${OLD_PANEL_KEY}"

# Helper to read interactively even when script was piped via `curl ... | sudo bash`
read_tty() {
  local prompt="$1"
  local out=""
  local -a flags=(-r)
  [[ "${2:-0}" -eq 1 ]] && flags+=(-s)
  if [[ -r /dev/tty ]]; then
    IFS= read "${flags[@]}" -p "${prompt}" out </dev/tty
  else
    IFS= read "${flags[@]}" -p "${prompt}" out
  fi
  [[ "${2:-0}" -eq 1 ]] && printf '\n' >&2
  printf '%s' "${out}"
}

prompt_val() {
  local label="$1"
  local current="$2"
  local mask="${3:-0}"
  local input=""
  if [[ -n "${current}" ]]; then
    if [[ "${mask}" -eq 1 ]]; then
      input="$(read_tty "${label} [Enter to keep existing]: " 1)"
    else
      input="$(read_tty "${label} [${current}]: ")"
    fi
    if [[ -z "${input}" ]]; then
      printf '%s' "${current}"
    elif [[ "${input}" == "-" || "${input}" == "none" ]]; then
      printf ''
    else
      printf '%s' "${input}"
    fi
  else
    input="$(read_tty "${label}: " "${mask}")"
    printf '%s' "${input}"
  fi
}

if [[ -n "${PAIR_TOKEN}" ]]; then
  echo "[*] Decoding Pairing Token from ProxyGosha Tunnel Mode..."
  PAIR_LINES="$(printf '%s' "${PAIR_TOKEN}" | "${NODE_BIN}" --input-type=module -e '
    import { readFileSync } from "node:fs";
    import { decodePairingToken } from "/opt/tunnelgosha/server.mjs";
    try {
      for (const [key, value] of Object.entries(decodePairingToken(readFileSync(0, "utf8")))) {
        console.log(`${key}=${value}`);
      }
    } catch (err) {
      console.error(err.message);
      process.exitCode = 1;
    }
  ')"
  while IFS= read -r line; do
    k="${line%%=*}"
    v="${line#*=}"
    case "${k}" in
      UPSTREAM_URL) UPSTREAM_URL="${v}" ;;
      RELAY_KEY) RELAY_KEY="${v}" ;;
      PROXY_SECRET) PROXY_SECRET="${v}" ;;
      PUBLIC_DOMAIN) PUBLIC_DOMAIN="${v}" ;;
      SESSION_PATH) SESSION_PATH_VAL="${v}" ;;
      WS_PATH) WS_PATH_VAL="${v}" ;;
      UP_PATH) UP_PATH_VAL="${v}" ;;
      DOWN_PATH) DOWN_PATH_VAL="${v}" ;;
    esac
  done <<< "${PAIR_LINES}"
  [[ -n "${ARG_DOMAIN}" ]] && PUBLIC_DOMAIN="${ARG_DOMAIN}"
  echo "[ok] Paired with ProxyGosha Worker: ${UPSTREAM_URL}"
  if [[ -z "${PUBLIC_DOMAIN}" ]]; then
    echo ""
    echo "Enter the domain pointing to THIS Iran server (DNS A record, gray cloud / DNS-only):"
    PUBLIC_DOMAIN="$(prompt_val "Iran Server Domain (e.g. ir.yourdomain.ir)" "${OLD_PUBLIC_DOMAIN}")"
  else
    echo "[ok] Iran Server Domain from token: ${PUBLIC_DOMAIN}"
  fi
elif [[ "${FROM_ENV}" -eq 1 ]]; then
  LOCAL_ENV="${SCRIPT_DIR:-.}/.env"
  if [[ ! -f "${LOCAL_ENV}" ]]; then
    echo "Error: --from-env specified, but ${LOCAL_ENV} not found."
    exit 1
  fi
  SOURCE_ENV="${LOCAL_ENV}"
  echo "[*] Loading settings from ${LOCAL_ENV}..."
  PUBLIC_DOMAIN="${ARG_DOMAIN:-$(read_kv_from_file "${LOCAL_ENV}" PUBLIC_DOMAIN)}"
  UPSTREAM_URL="$(read_kv_from_file "${LOCAL_ENV}" UPSTREAM_URL)"
  RELAY_KEY="$(read_kv_from_file "${LOCAL_ENV}" RELAY_KEY)"
  PROXY_SECRET="$(read_kv_from_file "${LOCAL_ENV}" PROXY_SECRET)"
  UPSTREAM_IP="$(read_kv_from_file "${LOCAL_ENV}" UPSTREAM_IP)"
  TUNNEL_PROFILE="${ARG_PROFILE:-$(read_kv_from_file "${LOCAL_ENV}" TUNNEL_PROFILE)}"
  UPSTREAM_FAMILY="${ARG_FAMILY:-$(read_kv_from_file "${LOCAL_ENV}" UPSTREAM_FAMILY)}"
  [[ -z "${PANEL_KEY}" ]] && PANEL_KEY="$(read_kv_from_file "${LOCAL_ENV}" PANEL_KEY)"
  SESSION_PATH_VAL="$(read_kv_from_file "${LOCAL_ENV}" SESSION_PATH)"
  WS_PATH_VAL="$(read_kv_from_file "${LOCAL_ENV}" WS_PATH)"
  UP_PATH_VAL="$(read_kv_from_file "${LOCAL_ENV}" UP_PATH)"
  DOWN_PATH_VAL="$(read_kv_from_file "${LOCAL_ENV}" DOWN_PATH)"
  [[ -z "${TUNNEL_PROFILE}" ]] && TUNNEL_PROFILE="balanced"
  [[ -z "${UPSTREAM_FAMILY}" ]] && UPSTREAM_FAMILY="4"
else
  if [[ -f "${ENV_PATH}" ]]; then
    echo "[info] Existing TunnelGosha installation detected — reconfiguring in-place."
    echo "       Press Enter to keep any current value shown in [brackets]."
    echo ""
  else
    echo "Tip: Point a DNS A record (DNS-only / gray cloud) from your domain"
    echo "(e.g. ir.yourdomain.ir) to this Iran server's IP before continuing."
    echo ""
  fi
  PUBLIC_DOMAIN="$(prompt_val "1) Iran Server Domain (PUBLIC_DOMAIN, e.g. ir.yourdomain.ir)" "${ARG_DOMAIN:-${OLD_PUBLIC_DOMAIN}}")"
  UPSTREAM_URL="$(prompt_val "2) ProxyGosha Worker URL (UPSTREAM_URL, e.g. https://cf.yourdomain.ir)" "${OLD_UPSTREAM_URL}" 1)"
  RELAY_KEY="$(prompt_val "3) Shared Access Key (RELAY_KEY, from ProxyGosha Tunnel Mode)" "${OLD_RELAY_KEY}" 1)"
  PROXY_SECRET="$(prompt_val "4) Optional Proxy Secret (PROXY_SECRET, '-' to clear)" "${OLD_PROXY_SECRET}" 1)"
  echo ""
  echo "5) Network / Media Profile: [video] (512 KB, best for videos) | [balanced] (256 KB) | [mobile] (64 KB, Irancell/lossy)"
  TUNNEL_PROFILE="$(prompt_val "   TUNNEL_PROFILE (video / balanced / mobile)" "${TUNNEL_PROFILE}")"
  UPSTREAM_FAMILY="$(prompt_val "6) Upstream IP Stack to Cloudflare (4 = IPv4 recommended / 6 / auto)" "${UPSTREAM_FAMILY}")"
  UPSTREAM_IP="$(prompt_val "7) Optional clean Cloudflare IP override (UPSTREAM_IP, '-' to clear)" "${OLD_UPSTREAM_IP}")"
fi

# Normalize inputs cleanly
PUBLIC_DOMAIN="$(echo "${PUBLIC_DOMAIN}" | tr -d '[:space:]' | sed -E 's|^https?://||Ig; s|/.*$||; s|^,+||; s|,+$||')"
UPSTREAM_URL="$(echo "${UPSTREAM_URL}" | tr -d '[:space:]' | sed -E 's|/*$||')"
RELAY_KEY="$(echo "${RELAY_KEY}" | tr -d '[:space:]')"
PROXY_SECRET="$(echo "${PROXY_SECRET}" | tr -d '[:space:]')"
UPSTREAM_IP="$(echo "${UPSTREAM_IP}" | tr -d '[:space:]')"
TUNNEL_PROFILE="$(echo "${TUNNEL_PROFILE:-balanced}" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
UPSTREAM_FAMILY="$(echo "${UPSTREAM_FAMILY:-4}" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"

if [[ -n "${UPSTREAM_URL}" && ! "${UPSTREAM_URL}" =~ ^https?:// ]]; then
  UPSTREAM_URL="https://${UPSTREAM_URL}"
  echo "[info] Added https:// prefix to UPSTREAM_URL."
fi

if [[ -z "${PUBLIC_DOMAIN}" || -z "${UPSTREAM_URL}" || "${#RELAY_KEY}" -lt 16 ]]; then
  echo "Error: PUBLIC_DOMAIN, UPSTREAM_URL, and RELAY_KEY (min 16 chars) are required."
  exit 1
fi

IFS=',' read -ra DOM_LIST <<< "${PUBLIC_DOMAIN}"
for d in "${DOM_LIST[@]}"; do
  if [[ -z "${d}" || "${d}" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ || "${d}" == *:* ]]; then
    echo "Error: PUBLIC_DOMAIN cannot contain a raw IP address (${d})."
    echo "Telegram WEB Proxy and Caddy HTTPS require a real domain (e.g. ir.yourdomain.ir) with an A record pointing to this server."
    exit 1
  fi
done

# Auto-generate strong secret PANEL_KEY for the built-in Glassmorphism Web Control Panel
if [[ -z "${PANEL_KEY}" ]]; then
  PANEL_KEY="$("${NODE_BIN}" -e 'const c=require("node:crypto");console.log(c.randomBytes(20).toString("base64url").replace(/[-_]/g,"x"));')"
fi

# Pre-flight DNS check: warn immediately if Cloudflare Orange Cloud is accidentally enabled!
PRIMARY_DOM="${DOM_LIST[0]}"
RESOLVED_IP="$(getent ahostsv4 "${PRIMARY_DOM}" 2>/dev/null | awk '{print $1; exit}' || true)"
if [[ -n "${RESOLVED_IP}" ]]; then
  if [[ "${RESOLVED_IP}" =~ ^(104\.(1[6-9]|2[0-9]|3[0-1])\.|172\.(6[4-9]|7[0-1])\.|188\.114\.|162\.15[89]\.|198\.41\.) ]]; then
    echo ""
    echo "[!] WARNING: ${PRIMARY_DOM} currently resolves to a Cloudflare proxy IP (${RESOLVED_IP})!"
    echo "    In Cloudflare DNS, switch ${PRIMARY_DOM} to GRAY CLOUD (DNS-only) pointing to this Iran server IP,"
    echo "    otherwise Caddy cannot issue SSL and traffic won't route through your Iran server."
    echo ""
  else
    echo "[ok] DNS check: ${PRIMARY_DOM} -> ${RESOLVED_IP}"
  fi
fi

# 2. Install Caddy for automatic Let's Encrypt HTTPS on :443
if ! command -v caddy >/dev/null 2>&1; then
  echo "[*] Installing Caddy (automatic HTTPS TLS)..."
  apt-get update -y
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
else
  echo "[ok] Caddy already installed."
fi

# Ensure firewall ports 80 & 443 are open if ufw is active
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -qi "Status: active"; then
  echo "[*] Allowing TCP 80 & 443 in UFW firewall..."
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
fi

# Create unprivileged system user if needed
if ! id -u tunnelgosha >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin tunnelgosha
fi

# Stage in a root-owned directory; the live .env directory is writable by the relay.
TMP_DIR="$(mktemp -d /etc/.tunnelgosha.XXXXXX)"
trap 'rm -rf -- "${TMP_DIR}"' EXIT
TMP_ENV="${TMP_DIR}/.env"
if [[ -f "${SOURCE_ENV}" ]]; then
  install -m 600 "${SOURCE_ENV}" "${TMP_ENV}"
fi

if ! MANAGED_OUTBOUND="$(printf '%s\0' \
  PUBLIC_DOMAIN "${PUBLIC_DOMAIN}" UPSTREAM_URL "${UPSTREAM_URL}" RELAY_KEY "${RELAY_KEY}" \
  PANEL_KEY "${PANEL_KEY}" TUNNEL_PROFILE "${TUNNEL_PROFILE}" UPSTREAM_FAMILY "${UPSTREAM_FAMILY}" \
  LISTEN_HOST 127.0.0.1 LISTEN_PORT 8080 TLS_CERT '' TLS_KEY '' ALLOW_INSECURE_UPSTREAM '' \
  PROXY_SECRET "${PROXY_SECRET}" UPSTREAM_IP "${UPSTREAM_IP}" \
  SESSION_PATH "${SESSION_PATH_VAL}" WS_PATH "${WS_PATH_VAL}" \
  UP_PATH "${UP_PATH_VAL}" DOWN_PATH "${DOWN_PATH_VAL}" |
  "${NODE_BIN}" --input-type=module -e '
    import { accessSync, constants, readFileSync, statSync } from "node:fs";
    import { loadConfig, parseDotEnv, updateDotEnvFile } from "/opt/tunnelgosha/server.mjs";
    import { activeOutboundMode } from "/opt/tunnelgosha/outbound.mjs";
    const file = process.argv[1];
    const fields = readFileSync(0, "utf8").split("\0");
    const updates = {};
    for (let i = 0; i + 1 < fields.length; i += 2) updates[fields[i]] = fields[i + 1];
    try {
      updateDotEnvFile(file, updates);
      const config = loadConfig({ ...parseDotEnv(file), ENV_FILE: file });
      const mode = activeOutboundMode(config);
      const managedReality = Boolean(config.upstreamReality && config.xraySocksPort);
      const managedAether = Boolean(config.aether && config.aetherBin && config.aetherSocksPort);
      const executable = (bin) => {
        if (!bin || !statSync(bin).isFile()) throw new Error();
        accessSync(bin, constants.X_OK);
      };
      if (mode === "reality" || managedReality) executable(config.xrayBin);
      if (config.aether && config.aetherBin) executable(config.aetherBin);
      if (managedReality && managedAether && config.xraySocksPort === config.aetherSocksPort) throw new Error();
      process.stdout.write(`${Number(managedReality)} ${Number(managedAether)} ${mode}`);
    } catch {
      process.exitCode = 1;
    }
  ' "${TMP_ENV}")"; then
  echo "[!] Config validation failed. Check your settings. The live config was not replaced." >&2
  echo "    Use operator-verified executables for XRAY_BIN and AETHER_BIN and distinct managed SOCKS ports." >&2
  exit 1
fi
read -r MANAGED_REALITY MANAGED_AETHER ACTIVE_OUTBOUND <<< "${MANAGED_OUTBOUND}"

# Write support units only after the unprivileged relay account exists. This does not enable the timer.
/bin/bash "${APP_DIR}/tunnelgosha-cli.sh" --install-support

# 4. Stop previous instance & atomically replace config + unit + Caddyfile + CLI menu
echo "[*] Applying configuration and restarting services..."
systemctl stop tunnelgosha 2>/dev/null || true
systemctl reset-failed tunnelgosha 2>/dev/null || true

chown tunnelgosha:tunnelgosha "${TMP_ENV}" /etc/tunnelgosha
mv -fT "${TMP_ENV}" "${ENV_PATH}"
chmod 750 /etc/tunnelgosha

# Install global `tunnelgosha` control menu command
if [[ -f "${APP_DIR}/tunnelgosha-cli.sh" ]]; then
  ln -sf "${APP_DIR}/tunnelgosha-cli.sh" /usr/local/bin/tunnelgosha
  chmod 755 "${APP_DIR}/tunnelgosha-cli.sh"
fi

# Write systemd unit (allows Web Panel to persist live tuning to /etc/tunnelgosha/.env safely)
cat > /etc/systemd/system/tunnelgosha.service <<EOF
[Unit]
Description=TunnelGosha — ProxyGosha Iran Server Relay
After=network-online.target ${XRAY_SERVICE} ${AETHER_SERVICE}
Wants=network-online.target

[Service]
Type=simple
User=tunnelgosha
Group=tunnelgosha
WorkingDirectory=${APP_DIR}
Environment=ENV_FILE=${ENV_PATH}
Environment=TUNNELGOSHA_MANAGED_SYSTEMD=1
ExecStart=${NODE_BIN} ${APP_DIR}/server.mjs
Restart=always
RestartSec=3
LimitNOFILE=65535
LimitCORE=0
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/etc/tunnelgosha
ProtectHome=true

[Install]
WantedBy=multi-user.target
EOF

# The app reads the private file itself; do not export its settings through systemd.
cat > "${XRAY_UNIT}" <<EOF
[Unit]
Description=TunnelGosha managed Reality loopback proxy
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=tunnelgosha
Group=tunnelgosha
WorkingDirectory=${APP_DIR}
Environment=ENV_FILE=${ENV_PATH}
ExecStart=${NODE_BIN} ${APP_DIR}/server.mjs --reality-run
Restart=on-failure
RestartSec=3
UMask=0077
LimitCORE=0
NoNewPrivileges=true
CapabilityBoundingSet=
PrivateDevices=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
StandardOutput=null
StandardError=null

[Install]
WantedBy=multi-user.target
EOF

# Write Iran-optimized Caddyfile (disables HTTP/3 QUIC UDP stalls & removes 180s media write timeout)
CADDY_SITES="$(echo "${PUBLIC_DOMAIN}" | sed 's/,/, /g')"
if [[ -f /etc/caddy/Caddyfile && ! -f /etc/caddy/Caddyfile.orig ]]; then
  cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.orig
fi
cat > /etc/caddy/Caddyfile <<EOF
{
    log {
        exclude http.log.access http.log.error
    }
    servers {
        protocols h1 h2
    }
}

${CADDY_SITES} {
    reverse_proxy 127.0.0.1:8080 {
        flush_interval -1
        header_up Host {http.request.host}
        transport http {
            read_timeout 0
            write_timeout 0
        }
    }
    header -Server
}
EOF

# Optional Linux TCP BBR & media socket buffer tuning
DO_BBR="no"
if [[ "${ARG_BBR}" == "yes" ]]; then
  DO_BBR="yes"
elif [[ "${ARG_BBR}" == "no" ]]; then
  DO_BBR="no"
elif [[ -n "${PAIR_TOKEN}" || "${FROM_ENV}" -eq 1 ]]; then
  DO_BBR="yes"
else
  BBR_ANS="$(read_tty "Enable Linux TCP BBR + 16 MB TCP buffers for smoother video downloads? [Y/n]: ")"
  if [[ -z "${BBR_ANS}" || "${BBR_ANS}" =~ ^[Yy] ]]; then
    DO_BBR="yes"
  fi
fi

if [[ "${DO_BBR}" == "yes" && -x /usr/local/bin/tunnelgosha ]]; then
  /usr/local/bin/tunnelgosha bbr || true
fi

# 5. Start/restart services
configure_managed_outbound() {
  local unit="$1" mode="$2" configured="$3"
  if [[ "${configured}" -eq 0 ]]; then
    systemctl disable --now "${unit}" >/dev/null 2>&1
    return
  fi
  systemctl reset-failed "${unit}" 2>/dev/null || true
  if ! systemctl restart "${unit}" || ! systemctl enable "${unit}" >/dev/null 2>&1; then
    echo "[!] Could not start or enable ${unit}." >&2
    # Keep the selected route available if a saved alternative could not start.
    [[ "${ACTIVE_OUTBOUND}" != "${mode}" ]]
  fi
}

systemctl daemon-reload
configure_managed_outbound "${XRAY_SERVICE}" reality "${MANAGED_REALITY}"
configure_managed_outbound "${AETHER_SERVICE}" aether "${MANAGED_AETHER}"
systemctl enable tunnelgosha >/dev/null 2>&1 || true
systemctl restart tunnelgosha
systemctl reset-failed caddy 2>/dev/null || true
systemctl enable caddy >/dev/null 2>&1 || true
systemctl restart caddy

echo ""
echo "[*] Running local TunnelGosha health check..."
HEALTH_OK=0
for _ in $(seq 1 16); do
  if ! systemctl is-active --quiet tunnelgosha; then
    break
  fi
  if printf 'X-TunnelGosha-Auth: %s\n' "${RELAY_KEY}" | curl -fsS -o /dev/null -H @- http://127.0.0.1:8080/_tg_relay_ping 2>/dev/null; then
    HEALTH_OK=1
    break
  fi
  sleep 0.5
done

if [[ "${HEALTH_OK}" -eq 1 ]]; then
  echo "[ok] Authenticated relay health check passed."
  echo ""
  echo "================================================"
  echo "  TunnelGosha v1.2.0 is UP and running!"
  echo "================================================"
  echo "Run 'sudo tunnelgosha link' to display your private Telegram and Web Panel links."
  echo ""
  echo "For optional RELAY_IP pinning, run 'sudo tunnelgosha ips' in a private terminal."
  echo "Tip: Type  tunnelgosha  anytime in SSH to open the interactive control menu & 5-Stage Doctor!"
else
  echo ""
  echo "[!] TunnelGosha failed to start. Recent logs:"
  echo "------------------------------------------------"
  journalctl -u tunnelgosha -n 20 --no-pager || true
  exit 1
fi
