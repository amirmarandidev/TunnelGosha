#!/usr/bin/env bash
# TunnelGosha Control Menu (installed at /usr/local/bin/tunnelgosha)
# Zero-Linux-command management for TunnelGosha on Iranian VPSes.
set -euo pipefail

ENV_PATH="${ENV_FILE:-/etc/tunnelgosha/.env}"
APP_DIR="/opt/tunnelgosha"
SERVER_JS="${APP_DIR}/server.mjs"
INSTALL_SH="${APP_DIR}/install.sh"
NODE_BIN="$(command -v node || echo /usr/bin/node)"

require_root() {
  if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
    echo "Please run with sudo: sudo tunnelgosha $*"
    exit 1
  fi
}

read_env() {
  local key="$1"
  if [[ -f "${ENV_PATH}" ]]; then
    grep -E "^${key}=" "${ENV_PATH}" 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d '\r' || true
  fi
}

set_env_kv() {
  local key="$1"
  local val="$2"
  "${NODE_BIN}" --input-type=module -e "
    import { updateDotEnvFile } from '${SERVER_JS}';
    updateDotEnvFile(process.argv[1], { [process.argv[2]]: process.argv[3] });
  " "${ENV_PATH}" "${key}" "${val}"
  chown tunnelgosha:tunnelgosha "${ENV_PATH}" 2>/dev/null || true
  chmod 600 "${ENV_PATH}" 2>/dev/null || true
}

enable_bbr() {
  echo "[*] Checking Linux kernel support for TCP BBR..."
  modprobe tcp_bbr 2>/dev/null || true
  if grep -qw bbr /proc/sys/net/ipv4/tcp_available_congestion_control 2>/dev/null; then
    cat > /etc/sysctl.d/99-tunnelgosha-bbr.conf <<'EOF'
# TunnelGosha TCP BBR & High-Throughput Media Buffer Tuning
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
net.core.rmem_max = 16777216
net.core.wmem_max = 16777216
net.ipv4.tcp_rmem = 4096 87380 16777216
net.ipv4.tcp_wmem = 4096 65536 16777216
net.ipv4.tcp_mtu_probing = 1
EOF
    sysctl --system >/dev/null 2>&1 || sysctl -p /etc/sysctl.d/99-tunnelgosha-bbr.conf >/dev/null 2>&1 || true
    echo "[ok] TCP BBR enabled ($(sysctl -n net.ipv4.tcp_congestion_control 2>/dev/null || echo bbr)) with 16 MB TCP buffers."
  else
    echo "[!] Your VPS kernel ($(uname -r)) does not expose tcp_bbr (common on OpenVZ/older kernels). Skipped safely."
  fi
}

show_links_and_panel() {
  local dom panel_key link
  dom="$(read_env PUBLIC_DOMAIN | cut -d, -f1)"
  panel_key="$(read_env PANEL_KEY)"
  echo ""
  echo "=== Telegram WEB Proxy Link(s) ==="
  if [[ -n "$(read_env PROXY_SECRET)" ]]; then
    ENV_FILE="${ENV_PATH}" "${NODE_BIN}" "${SERVER_JS}" --print-link || true
    if command -v qrencode >/dev/null 2>&1; then
      link="$(ENV_FILE="${ENV_PATH}" "${NODE_BIN}" "${SERVER_JS}" --print-link 2>/dev/null | head -n1 || true)"
      if [[ -n "${link}" ]]; then
        echo ""
        echo "QR Code (scan with phone):"
        qrencode -t ANSIUTF8 "${link}" || true
      fi
    fi
  else
    echo "(PROXY_SECRET not set in ${ENV_PATH}. Add it to display ready Telegram links.)"
  fi
  echo ""
  echo "=== Secret Web Control Panel (Zero-SSH Browser UI) ==="
  if [[ -n "${panel_key}" && -n "${dom}" ]]; then
    echo "  English: https://${dom}/${panel_key}"
    echo "  Persian: https://${dom}/${panel_key}?lang=fa"
    echo "  (Keep this URL private — visitors to any other path see only the decoy site.)"
  else
    echo "  (PANEL_KEY not set. Run option 7 or add PANEL_KEY in ${ENV_PATH}.)"
  fi
  echo ""
}

show_ips() {
  echo ""
  echo "[*] Detecting outbound IPs as seen by Cloudflare..."
  local v4 v6
  v4="$(curl -4 -sS --max-time 5 https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null | awk -F= '/^ip=/{print $2}' || true)"
  v6="$(curl -6 -sS --max-time 5 https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null | awk -F= '/^ip=/{print $2}' || true)"
  echo "  Outbound IPv4: ${v4:-none}"
  echo "  Outbound IPv6: ${v6:-none}"
  if [[ -n "${v4}" && -n "${v6}" ]]; then
    echo "  Copy for ProxyGosha RELAY_IP: ${v4}, ${v6}"
  elif [[ -n "${v4}" ]]; then
    echo "  Copy for ProxyGosha RELAY_IP: ${v4}"
  elif [[ -n "${v6}" ]]; then
    echo "  Copy for ProxyGosha RELAY_IP: ${v6}"
  fi
  echo ""
}

change_profile() {
  local choice="${1:-}"
  if [[ -z "${choice}" ]]; then
    echo ""
    echo "Choose Network / Media Profile:"
    echo "  1) video     — High-Throughput Video Downloads (512 KB buffer, 5m idle)"
    echo "  2) balanced  — General Purpose (256 KB buffer, 3m idle)"
    echo "  3) mobile    — Mobile / Irancell & Lossy Links (64 KB buffer, fast keepalive)"
    read -rp "Select [1-3]: " choice
  fi
  local prof=""
  case "${choice}" in
    1|video) prof="video" ;;
    2|balanced) prof="balanced" ;;
    3|mobile) prof="mobile" ;;
    *) echo "Invalid selection."; return 1 ;;
  esac
  set_env_kv "TUNNEL_PROFILE" "${prof}"
  set_env_kv "TCP_BUFFER_KB" ""
  systemctl restart tunnelgosha
  echo "[ok] Switched profile to '${prof}' and restarted TunnelGosha."
}

change_family() {
  local fam="${1:-}"
  if [[ -z "${fam}" ]]; then
    echo ""
    echo "Choose Upstream IP Stack (Iran VPS -> Cloudflare):"
    echo "  1) 4     — IPv4 Only (recommended — avoids RELAY_IP IPv6 mismatches)"
    echo "  2) auto  — Auto (system IPv4 / IPv6)"
    echo "  3) 6     — IPv6 Only"
    read -rp "Select [1-3]: " fam
  fi
  case "${fam}" in
    1|4|ipv4) fam="4" ;;
    2|auto) fam="auto" ;;
    3|6|ipv6) fam="6" ;;
    *) echo "Invalid selection."; return 1 ;;
  esac
  set_env_kv "UPSTREAM_FAMILY" "${fam}"
  read -rp "Optional clean Cloudflare UPSTREAM_IP (Enter to keep current, '-' to clear): " new_ip || true
  if [[ "${new_ip:-}" == "-" ]]; then
    set_env_kv "UPSTREAM_IP" ""
  elif [[ -n "${new_ip:-}" ]]; then
    set_env_kv "UPSTREAM_IP" "${new_ip}"
  fi
  systemctl restart tunnelgosha
  echo "[ok] Updated UPSTREAM_FAMILY=${fam} and restarted TunnelGosha."
}

uninstall_or_reset() {
  echo ""
  echo "  1) Reset config only (wipe .env and re-run installer)"
  echo "  2) Full Uninstall (remove TunnelGosha service, /opt/tunnelgosha, /etc/tunnelgosha)"
  echo "  0) Cancel"
  read -rp "Select [0-2]: " c
  case "${c}" in
    1)
      systemctl stop tunnelgosha 2>/dev/null || true
      rm -f "${ENV_PATH}"
      if [[ -f "${INSTALL_SH}" ]]; then
        bash "${INSTALL_SH}"
      else
        echo "[ok] Config cleared. Run install.sh to set up fresh."
      fi
      ;;
    2)
      read -rp "Type YES to confirm full uninstall: " confirm
      if [[ "${confirm}" == "YES" ]]; then
        systemctl disable --now tunnelgosha 2>/dev/null || true
        rm -f /etc/systemd/system/tunnelgosha.service /usr/local/bin/tunnelgosha /etc/sysctl.d/99-tunnelgosha-bbr.conf
        rm -rf /opt/tunnelgosha /etc/tunnelgosha
        systemctl daemon-reload
        echo "[ok] TunnelGosha completely removed (Caddy left installed in case other sites use it)."
        exit 0
      fi
      ;;
    *) echo "Cancelled." ;;
  esac
}

# Direct non-interactive subcommands
if [[ $# -gt 0 ]]; then
  case "$1" in
    link|links) show_links_and_panel; exit 0 ;;
    panel) show_links_and_panel; exit 0 ;;
    doctor) ENV_FILE="${ENV_PATH}" "${NODE_BIN}" "${SERVER_JS}" --doctor; exit $? ;;
    ips) show_ips; exit 0 ;;
    bbr) require_root "$@"; enable_bbr; exit 0 ;;
    profile) require_root "$@"; change_profile "${2:-}"; exit 0 ;;
    family) require_root "$@"; change_family "${2:-}"; exit 0 ;;
    restart) require_root "$@"; systemctl restart tunnelgosha caddy; systemctl is-active tunnelgosha caddy; exit 0 ;;
    logs) journalctl -u tunnelgosha -n 40 --no-pager; exit 0 ;;
    status) systemctl status tunnelgosha caddy --no-pager; exit 0 ;;
    *)
      echo "Usage: tunnelgosha [link|panel|doctor|ips|profile <video|balanced|mobile>|family <4|6|auto>|bbr|restart|logs|status]"
      exit 1
      ;;
  esac
fi

require_root

while true; do
  STATUS_STR="STOPPED"
  if systemctl is-active --quiet tunnelgosha 2>/dev/null; then
    STATUS_STR="ACTIVE"
  fi
  CADDY_STR="STOPPED"
  if systemctl is-active --quiet caddy 2>/dev/null; then
    CADDY_STR="ACTIVE"
  fi
  DOM_NOW="$(read_env PUBLIC_DOMAIN)"
  UP_NOW="$(read_env UPSTREAM_URL)"
  PROF_NOW="$(read_env TUNNEL_PROFILE)"
  FAM_NOW="$(read_env UPSTREAM_FAMILY)"
  BBR_NOW="$(sysctl -n net.ipv4.tcp_congestion_control 2>/dev/null || echo unknown)"

  echo ""
  echo "=================================================="
  echo "  TunnelGosha Control Panel (CLI Menu)"
  echo "=================================================="
  echo "  Service : TunnelGosha=${STATUS_STR} | Caddy=${CADDY_STR}"
  echo "  Domain  : ${DOM_NOW:-not configured} -> ${UP_NOW:-?}"
  echo "  Tuning  : profile=${PROF_NOW:-balanced} | IPv${FAM_NOW:-4} | TCP=${BBR_NOW}"
  echo "--------------------------------------------------"
  echo "  1) Show Telegram Links & Secret Web Panel URL"
  echo "  2) Run 5-Stage Live Doctor (Auto Diagnostics)"
  echo "  3) Change Network Profile (Video / Balanced / Mobile)"
  echo "  4) Change Upstream IPv4/IPv6 or Clean Cloudflare IP"
  echo "  5) Enable Linux TCP BBR & Optimize Media Buffers"
  echo "  6) Show Server Public IPv4 & IPv6 (for RELAY_IP)"
  echo "  7) Reconfigure Domain / Worker URL / Keys"
  echo "  8) Restart Services & View Recent Logs"
  echo "  9) Reset Config / Clean Uninstall"
  echo "  0) Exit"
  echo "=================================================="
  read -rp "Choose [0-9]: " opt || exit 0
  case "${opt}" in
    1) show_links_and_panel ;;
    2) ENV_FILE="${ENV_PATH}" "${NODE_BIN}" "${SERVER_JS}" --doctor || true ;;
    3) change_profile || true ;;
    4) change_family || true ;;
    5) enable_bbr ;;
    6) show_ips ;;
    7)
      if [[ -f "${INSTALL_SH}" ]]; then
        bash "${INSTALL_SH}"
      else
        echo "Installer not found at ${INSTALL_SH}. Re-run install.sh from your TunnelGosha folder."
      fi
      ;;
    8)
      systemctl restart tunnelgosha caddy
      sleep 1
      journalctl -u tunnelgosha -n 20 --no-pager || true
      ;;
    9) uninstall_or_reset ;;
    0) exit 0 ;;
    *) echo "Invalid option." ;;
  esac
done
