#!/usr/bin/env bash
# TunnelGosha Control Menu (installed at /usr/local/bin/tunnelgosha)
# Zero-Linux-command management for TunnelGosha on Iranian VPSes.
set -euo pipefail

DEFAULT_ENV_PATH="/etc/tunnelgosha/.env"
ENV_PATH="${ENV_FILE:-${DEFAULT_ENV_PATH}}"
APP_DIR="/opt/tunnelgosha"
SERVER_JS="${APP_DIR}/server.mjs"
INSTALL_SH="${APP_DIR}/install.sh"
NODE_BIN="$(command -v node || echo /usr/bin/node)"
SYSTEM_PATH="/usr/local/bin:/usr/bin:/bin"
ADMIN_LOCK="/run/tunnelgosha-admin.lock"
ADMIN_LOCK_FD=""
BYEDPI_SERVICE="tunnelgosha-byedpi.service"
BYEDPI_UNIT="/etc/systemd/system/${BYEDPI_SERVICE}"
XRAY_SERVICE="tunnelgosha-xray.service"
XRAY_UNIT="/etc/systemd/system/${XRAY_SERVICE}"
AETHER_SERVICE="tunnelgosha-aether.service"
UPDATE_SERVICE="tunnelgosha-update.service"
UPDATE_TIMER="tunnelgosha-update.timer"

require_root() {
  if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
    echo "Please run with sudo: sudo tunnelgosha $*"
    exit 1
  fi
}

system_node() {
  local candidate
  for candidate in /usr/bin/node /usr/local/bin/node; do
    if [[ -x "${candidate}" ]] && /usr/bin/env -i "${candidate}" -e '
      const [major, minor] = process.versions.node.split(".").map(Number);
      process.exitCode = major > 18 || (major === 18 && minor >= 18) ? 0 : 1;
    ' >/dev/null 2>&1; then
      printf '%s\n' "${candidate}"
      return 0
    fi
  done
  echo "[!] TunnelGosha needs Node.js 18.18+ in /usr/bin or /usr/local/bin." >&2
  return 1
}

with_admin_lock() (
  local mask
  mask="$(umask)"
  umask 077
  exec {ADMIN_LOCK_FD}<>"${ADMIN_LOCK}" || return
  umask "${mask}"
  if ! /usr/bin/flock -n "${ADMIN_LOCK_FD}"; then
    echo "[!] Another TunnelGosha maintenance operation is running." >&2
    return 1
  fi
  "$@"
)

installed_private_env() {
  [[ "${ENV_PATH}" == "${DEFAULT_ENV_PATH}" && -f "${ENV_PATH}" && ! -L "${ENV_PATH}" &&
    "$(stat -c '%a:%U' -- "${ENV_PATH}" 2>/dev/null)" == 600:tunnelgosha ]]
}

read_env() {
  local key="$1"
  if [[ -f "${ENV_PATH}" ]]; then
    grep -E "^${key}=" "${ENV_PATH}" 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d '\r' || true
  fi
}

write_settings() {
  local expected_proxy="" guard=0
  local -a runner=("${NODE_BIN}")
  if [[ "$1" == "--if-proxy" ]]; then
    expected_proxy="$2"
    shift 2
  elif [[ "$1" == "--if-current" ]]; then
    guard=1
    runner=(run_relay_node)
    shift
  fi
  # Pipe settings so credentials do not appear in process arguments or the environment.
  builtin printf '%s\0' "$@" | "${runner[@]}" --input-type=module -e '
    import { readFileSync } from "node:fs";
    import { loadConfig, parseDotEnv, updateDotEnvFile } from "/opt/tunnelgosha/server.mjs";
    const [file, expectedProxy, guard] = process.argv.slice(1);
    const fields = readFileSync(0, "utf8").split("\0");
    try {
      const current = parseDotEnv(file);
      const updates = {};
      const stride = guard === "1" ? 3 : 2;
      for (let i = 0; i + stride <= fields.length - 1; i += stride) {
        if (stride === 3 && (current[fields[i]] ?? "") !== fields[i + 2]) {
          console.error("[!] Settings changed during maintenance. Refusing to overwrite newer values.");
          process.exit(2);
        }
        updates[fields[i]] = fields[i + 1];
      }
      if (expectedProxy && current.UPSTREAM_PROXY !== expectedProxy) process.exit(2);
      if (expectedProxy && updates.UPSTREAM_PROXY === "" && current.OUTBOUND_MODE?.trim().toLowerCase() === "proxy") {
        updates.OUTBOUND_MODE = "direct";
      }
      const cfg = loadConfig({ ...current, ...updates, ENV_FILE: file });
      if (guard === "1" && cfg.upstreamReality && cfg.xraySocksPort && cfg.aetherBin && cfg.xraySocksPort === cfg.aetherSocksPort) {
        console.error("[!] Aether and Reality must use distinct managed SOCKS ports.");
        process.exit(1);
      }
      updateDotEnvFile(file, updates);
    } catch {
      console.error("[!] Invalid or unwritable configuration. No settings were saved.");
      process.exitCode = 1;
    }
  ' "${ENV_PATH}" "${expected_proxy}" "${guard}"
}

apply_settings() {
  write_settings "$@" || return
  systemctl restart tunnelgosha || return
  echo "[ok] Configuration saved and TunnelGosha restarted."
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
        printf '%s' "${link}" | qrencode -t ANSIUTF8 || true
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
  write_settings TUNNEL_PROFILE "${prof}" TCP_BUFFER_KB '' || return
  systemctl restart tunnelgosha || return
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
  local new_ip=""
  local -a settings=(UPSTREAM_FAMILY "${fam}")
  read -rp "Optional clean Cloudflare UPSTREAM_IP (Enter to keep current, '-' to clear): " new_ip || true
  if [[ "${new_ip}" == "-" ]]; then
    settings+=(UPSTREAM_IP '')
  elif [[ -n "${new_ip}" ]]; then
    settings+=(UPSTREAM_IP "${new_ip}")
  fi
  write_settings "${settings[@]}" || return
  systemctl restart tunnelgosha || return
  echo "[ok] Updated UPSTREAM_FAMILY=${fam} and restarted TunnelGosha."
}

change_dns() {
  local mode resolvers url bootstrap ips
  local -a settings=()
  echo "DNS modes: 1) system  2) custom resolvers  3) HTTPS DoH  4) static IP pool  0) Cancel"
  echo "A configured UPSTREAM_IP overrides all DNS modes."
  read -rp "Select [0-4]: " mode || return
  case "${mode}" in
    1|system) settings=(UPSTREAM_DNS_MODE system) ;;
    2|custom)
      read -rp "Resolver IPs (max 8, comma-separated, optional IP:port or [IPv6]:port): " resolvers || return
      settings=(UPSTREAM_DNS_MODE custom UPSTREAM_DNS "${resolvers}")
      ;;
    3|doh)
      IFS= read -rsp "HTTPS DoH endpoint (hidden, e.g. https://dns.google/dns-query): " url || return
      printf '\n' >&2
      read -rp "Optional DoH endpoint IP (blank = use system DNS for the endpoint): " bootstrap || return
      settings=(UPSTREAM_DNS_MODE doh UPSTREAM_DOH "${url}" UPSTREAM_DOH_IP "${bootstrap}")
      ;;
    4|pool)
      read -rp "Worker IP pool (max 32 IPv4/IPv6 addresses, comma-separated): " ips || return
      settings=(UPSTREAM_DNS_MODE pool UPSTREAM_IPS "${ips}")
      ;;
    0) return 0 ;;
    *) echo "Invalid DNS mode."; return 1 ;;
  esac
  apply_settings "${settings[@]}"
}

change_fragmentation() {
  local mode length delay
  echo "TLS ClientHello fragmentation: 1) off  2) tcp  3) tls-record  4) both  0) Cancel"
  read -rp "Select [0-4]: " mode || return
  case "${mode}" in
    1|off) apply_settings TLS_FRAGMENT_MODE off; return ;;
    2|tcp) mode=tcp ;;
    3|tls-record) mode=tls-record ;;
    4|both) mode=both ;;
    0) return 0 ;;
    *) echo "Invalid fragmentation mode."; return 1 ;;
  esac
  read -rp "Fragment length in bytes (single value or min-max, default 4-12): " length || return
  read -rp "TCP-write delay in ms (single value or min-max, default 2-8): " delay || return
  apply_settings TLS_FRAGMENT_MODE "${mode}" TLS_FRAGMENT_LEN "${length}" TLS_FRAGMENT_DELAY_MS "${delay}"
}

change_proxy() {
  local scheme authority
  echo "Outbound proxy: 1) direct  2) SOCKS5 (local DNS)  3) SOCKS5h (proxy DNS)  4) HTTP CONNECT  0) Cancel"
  read -rp "Select [0-4]: " scheme || return
  case "${scheme}" in
    1|direct) scheme=direct ;;
    2|socks5) scheme=socks5 ;;
    3|socks5h) scheme=socks5h ;;
    4|http) scheme=http ;;
    0) return 0 ;;
    *) echo "Invalid proxy mode."; return 1 ;;
  esac
  if [[ "${scheme}" == direct ]]; then
    write_settings OUTBOUND_MODE direct UPSTREAM_PROXY '' || return
  else
    IFS= read -rsp "Proxy host:port or user:password@host:port (hidden; percent-encode credentials): " authority || return
    printf '\n' >&2
    write_settings OUTBOUND_MODE proxy UPSTREAM_PROXY "${scheme}://${authority}" || return
  fi
  systemctl restart tunnelgosha || return
  echo "[ok] Configuration saved and TunnelGosha restarted."
}

disable_managed_reality() {
  if [[ -f "${XRAY_UNIT}" ]] && ! systemctl disable --now "${XRAY_SERVICE}" >/dev/null 2>&1; then
    echo "[!] Could not stop and disable the managed Xray service." >&2
    return 1
  fi
}

read_settings() {
  local -a runner=("${NODE_BIN}")
  if [[ "$1" == "--as-relay" ]]; then
    runner=(run_relay_node)
    shift
  fi
  "${runner[@]}" --input-type=module -e '
    import { parseDotEnv } from "/opt/tunnelgosha/server.mjs";
    const [file, ...keys] = process.argv.slice(1);
    const settings = parseDotEnv(file);
    for (const key of keys) process.stdout.write((settings[key] ?? "") + "\0");
  ' "${ENV_PATH}" "$@" 2>/dev/null
}

run_relay_node() (
  local runuser=/usr/sbin/runuser
  if [[ ! -x "${runuser}" ]]; then runuser=/sbin/runuser; fi
  cd "${APP_DIR}" || exit
  ulimit -c 0 || exit
  umask 077
  if [[ -n "${ADMIN_LOCK_FD}" ]]; then exec {ADMIN_LOCK_FD}>&-; fi
  exec -c "${runuser}" -u tunnelgosha -- /usr/bin/env -i PATH="${SYSTEM_PATH}" ENV_FILE="${ENV_PATH}" \
    /usr/bin/setpriv --no-new-privs "${NODE_BIN}" "$@"
)

run_as_relay() { run_relay_node "${SERVER_JS}" "$@" </dev/null; }

run_reality() { run_as_relay "$@" 2>/dev/null; }

diagnose() {
  if [[ "${EUID}" -eq 0 && "${ENV_PATH}" == "${DEFAULT_ENV_PATH}" ]] && id -u tunnelgosha >/dev/null 2>&1; then
    run_as_relay "$@"
  else
    ENV_FILE="${ENV_PATH}" "${NODE_BIN}" "${SERVER_JS}" "$@"
  fi
}

managed_support_unit() {
  local file="/etc/systemd/system/$1" first
  [[ -f "${file}" && ! -L "${file}" ]] && IFS= read -r first < "${file}" &&
    [[ "${first}" == '# TunnelGosha-managed unit' ]]
}

write_support_unit() {
  local unit="$1" file="/etc/systemd/system/$1" tmp
  if ! managed_support_unit "${unit}" &&
     { [[ -e "${file}" || -L "${file}" ]] || systemctl cat "${unit}" >/dev/null 2>&1; }; then
    echo "[!] Refusing to replace unmanaged ${unit}." >&2
    return 1
  fi
  tmp="$(mktemp /etc/systemd/system/.tunnelgosha-unit.XXXXXX)" || return
  if ! cat > "${tmp}" || ! chmod 644 "${tmp}"; then
    rm -f -- "${tmp}"
    return 1
  fi
  if cmp -s "${tmp}" "${file}"; then
    rm -f -- "${tmp}" || return
  elif mv -fT -- "${tmp}" "${file}"; then
    support_changed=1
  else
    rm -f -- "${tmp}"
    return 1
  fi
}

install_support() {
  local target="${1:-all}" node support_changed=0
  node="$(system_node)" || return
  if [[ "${target}" == aether || "${target}" == all ]]; then
    write_support_unit "${AETHER_SERVICE}" <<EOF || return
# TunnelGosha-managed unit
[Unit]
Description=TunnelGosha managed Aether loopback proxy
After=network-online.target
Wants=network-online.target
Before=tunnelgosha.service

[Service]
Type=notify
NotifyAccess=all
User=tunnelgosha
Group=tunnelgosha
WorkingDirectory=${APP_DIR}
Environment=ENV_FILE=${DEFAULT_ENV_PATH}
ExecStart=${node} ${SERVER_JS} --aether-run
Restart=on-failure
RestartSec=3s
TimeoutStartSec=200s
TimeoutStopSec=10s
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
  fi
  if [[ "${target}" == update || "${target}" == all ]]; then
    write_support_unit "${UPDATE_SERVICE}" <<EOF || return
# TunnelGosha-managed unit
[Unit]
Description=TunnelGosha verified release updater
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=root
WorkingDirectory=/
ExecStart=/usr/bin/flock -n -E 75 -F ${ADMIN_LOCK} /usr/bin/env -i PATH=${SYSTEM_PATH} ENV_FILE=${DEFAULT_ENV_PATH} ${node} ${SERVER_JS} --apply-system-update
TimeoutStartSec=6min
TimeoutStopSec=75s
KillMode=mixed
UMask=0077
LimitCORE=0
NoNewPrivileges=true
PrivateDevices=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
EOF
    write_support_unit "${UPDATE_TIMER}" <<EOF || return
# TunnelGosha-managed unit
[Unit]
Description=Automatically update TunnelGosha to verified releases

[Timer]
OnCalendar=daily
RandomizedDelaySec=1h
Persistent=true
Unit=${UPDATE_SERVICE}

[Install]
WantedBy=timers.target
EOF
  fi
  if (( support_changed )); then
    systemctl daemon-reload || return
  fi
}

update() {
  local action="${1:-}" NODE_BIN ENV_PATH="${DEFAULT_ENV_PATH}" status
  if [[ $# -gt 1 || ( $# -eq 1 && ! "${action}" =~ ^--(check|auto-enable|auto-disable)$ ) ]]; then
    echo "Usage: sudo tunnelgosha update [--check|--auto-enable|--auto-disable]" >&2
    return 2
  fi
  require_root update "$@"
  if [[ "${action}" == --auto-disable ]]; then
    if managed_support_unit "${UPDATE_TIMER}"; then
      systemctl disable --now "${UPDATE_TIMER}" || return
    elif [[ -e "/etc/systemd/system/${UPDATE_TIMER}" || -L "/etc/systemd/system/${UPDATE_TIMER}" ]] ||
         systemctl cat "${UPDATE_TIMER}" >/dev/null 2>&1; then
      echo "[!] Refusing to disable unmanaged ${UPDATE_TIMER}." >&2
      return 1
    fi
    echo "[ok] Automatic updates disabled. Any in-progress update will finish."
    return 0
  fi
  if ! installed_private_env; then
    echo "[!] Update requires the installed, private ${DEFAULT_ENV_PATH} (0600, owned by tunnelgosha)." >&2
    return 1
  fi
  if [[ "${action}" == --check ]]; then
    NODE_BIN="$(system_node)" || return
    run_as_relay --check-update
    return
  fi
  if [[ ! -x /usr/bin/python3 ]]; then
    echo "[!] Updates require /usr/bin/python3 for atomic installation. Install the python3 package." >&2
    return 1
  fi
  if [[ "${action}" == --auto-enable ]]; then
    install_support update || return
    systemctl enable --now "${UPDATE_TIMER}" || return
    echo "[ok] Automatic updates enabled."
    return 0
  fi
  NODE_BIN="$(system_node)" || return
  if (
    cd / || exit
    ulimit -c 0 || exit
    umask 077
    exec -c /usr/bin/flock -n -E 75 -F "${ADMIN_LOCK}" /usr/bin/env -i \
      PATH="${SYSTEM_PATH}" ENV_FILE="${DEFAULT_ENV_PATH}" "${NODE_BIN}" "${SERVER_JS}" --apply-system-update
  ); then
    return 0
  else
    status=$?
    if [[ "${status}" -eq 75 ]]; then
      echo "[!] Another TunnelGosha maintenance operation is running." >&2
    fi
    return "${status}"
  fi
}

reality_usage() {
  echo "Usage: sudo tunnelgosha reality set [--xray-bin=/absolute/path] [--socks-port=PORT] | test | remove | status" >&2
  echo "Enter the URI at the hidden prompt or pipe it on stdin. Use --socks-port= for app child mode." >&2
}

set_reality() {
  local -a keys=(OUTBOUND_MODE UPSTREAM_REALITY_URL XRAY_BIN XRAY_SOCKS_PORT)
  local -a before=() next=() changes=() undo=()
  local arg i was_active=0 was_enabled=0 xray_changed=0 relay_restarted=0 failed=0
  mapfile -d '' -t before < <(read_settings "${keys[@]}")
  if [[ "${#before[@]}" -ne "${#keys[@]}" ]]; then
    echo "[!] Could not read the current Reality settings." >&2
    return 1
  fi
  next=("${before[@]}")
  next[0]=reality
  for arg in "$@"; do
    case "${arg}" in
      --xray-bin=*) next[2]="${arg#--xray-bin=}" ;;
      --socks-port=*) next[3]="${arg#--socks-port=}" ;;
      *) reality_usage; return 2 ;;
    esac
  done
  if [[ "${next[2]}" != /* || "${next[2]}" == *[[:space:]] || "${next[2]}" == *[$'\r\n']* ||
        ! -f "${next[2]}" || ! -x "${next[2]}" ]]; then
    echo "[!] Set XRAY_BIN or use --xray-bin with an absolute path to an operator-verified Xray executable." >&2
    return 1
  fi
  if [[ -n "${next[3]}" ]]; then
    if [[ ! "${next[3]}" =~ ^[0-9]{4,5}$ ]] || (( 10#${next[3]} < 1024 || 10#${next[3]} > 65535 )); then
      echo "[!] Use a managed SOCKS port from 1024 to 65535, or leave it empty for child mode." >&2
      return 1
    fi
    if [[ ! -f "${XRAY_UNIT}" ]]; then
      echo "[!] The managed Xray unit is missing. Re-run install.sh or use --socks-port= for child mode." >&2
      return 1
    fi
  fi

  if [[ -t 0 ]]; then
    IFS= read -rsp "VLESS-REALITY URI (hidden): " 'next[1]' || next[1]=''
    printf '\n' >&2
  else
    # Read up to the URI size limit plus CRLF, rejecting NUL and oversized input.
    if IFS= read -rn 4099 -d '' 'next[1]'; then
      next[1]=''
    fi
    next[1]="${next[1]%$'\n'}"
    next[1]="${next[1]%$'\r'}"
  fi
  if [[ "${next[1]}" != vless://* || "${next[1]}" == *[[:space:]]* || "${#next[1]}" -gt 4096 ]]; then
    echo "[!] Expected a single VLESS-REALITY URI on stdin, not a command argument." >&2
    return 1
  fi

  for i in "${!keys[@]}"; do
    if [[ "${next[i]}" != "${before[i]}" ]]; then
      changes+=("${keys[i]}" "${next[i]}")
      undo+=("${keys[i]}" "${before[i]}")
    fi
  done
  if [[ -f "${XRAY_UNIT}" ]]; then
    systemctl is-active --quiet "${XRAY_SERVICE}" && was_active=1
    systemctl is-enabled --quiet "${XRAY_SERVICE}" && was_enabled=1
  fi
  if (( ${#changes[@]} )); then
    write_settings "${changes[@]}" || return
  fi

  if [[ -n "${next[3]}" ]]; then
    echo "[*] Testing the change briefly restarts the managed Xray service."
    xray_changed=1
    systemctl reset-failed "${XRAY_SERVICE}" >/dev/null 2>&1 || true
    systemctl restart "${XRAY_SERVICE}" >/dev/null 2>&1 || failed=1
  fi
  if (( ! failed )) && run_reality --reality-test >/dev/null; then
    xray_changed=1
    if [[ -n "${next[3]}" ]]; then
      systemctl enable "${XRAY_SERVICE}" >/dev/null 2>&1 || failed=1
    else
      disable_managed_reality || failed=1
    fi
    if (( ! failed )); then
      relay_restarted=1
      if systemctl restart tunnelgosha >/dev/null 2>&1; then
        echo "[ok] Reality test passed. Configuration saved and TunnelGosha restarted."
        return 0
      fi
    fi
  fi

  echo "[!] Reality could not be tested or activated." >&2
  if (( ${#undo[@]} )) && ! write_settings "${undo[@]}"; then
    echo "[!] Could not restore the previous Reality settings." >&2
    if (( xray_changed )); then disable_managed_reality || true; fi
    return 1
  fi
  local restored=1
  if (( xray_changed )) && [[ -f "${XRAY_UNIT}" ]]; then
    if (( was_enabled )); then
      systemctl is-enabled --quiet "${XRAY_SERVICE}" || systemctl enable "${XRAY_SERVICE}" >/dev/null 2>&1 || restored=0
    elif systemctl is-enabled --quiet "${XRAY_SERVICE}"; then
      systemctl disable "${XRAY_SERVICE}" >/dev/null 2>&1 || restored=0
    fi
    if (( was_active )); then
      systemctl reset-failed "${XRAY_SERVICE}" >/dev/null 2>&1 || true
      systemctl restart "${XRAY_SERVICE}" >/dev/null 2>&1 || restored=0
    else
      systemctl stop "${XRAY_SERVICE}" >/dev/null 2>&1 || restored=0
    fi
  fi
  if (( relay_restarted )); then
    systemctl restart tunnelgosha >/dev/null 2>&1 || restored=0
  fi
  if (( restored )); then
    echo "[!] Previous settings and service state restored." >&2
  else
    echo "[!] Previous settings restored, but service recovery failed. Check unit state." >&2
  fi
  return 1
}

reality() {
  local action="${1:-}" active=inactive enabled=disabled
  case "${action}" in
    set) ;;
    test|remove|status) if [[ $# -ne 1 ]]; then reality_usage; return 2; fi ;;
    *) reality_usage; return 2 ;;
  esac
  require_root reality "${action}"
  if ! installed_private_env; then
    echo "[!] Reality management requires the installed, private ${DEFAULT_ENV_PATH} (0600, owned by tunnelgosha)." >&2
    return 1
  fi
  case "${action}" in
    set) set_reality "${@:2}" ;;
    test)
      if ! run_reality --reality-test >/dev/null; then
        echo "[!] Reality test failed. For managed mode, the configured Xray unit must be running." >&2
        return 1
      fi
      echo "[ok] Reality test passed."
      ;;
    remove)
      local -a current=() settings=(UPSTREAM_REALITY_URL '' UPSTREAM_REALITY_CLEAN_IP '' XRAY_SOCKS_PORT '')
      mapfile -d '' -t current < <(read_settings OUTBOUND_MODE)
      if [[ "${#current[@]}" -ne 1 ]]; then
        echo "[!] Could not read the current outbound mode." >&2
        return 1
      fi
      [[ "${current[0],,}" =~ ^[[:space:]]*reality[[:space:]]*$ ]] && settings+=(OUTBOUND_MODE auto)
      write_settings "${settings[@]}" || return
      disable_managed_reality || return
      systemctl restart tunnelgosha || return
      echo "[ok] Reality removed and TunnelGosha restarted. The Xray executable was left installed."
      ;;
    status)
      if ! run_reality --reality-status; then
        echo "[!] Could not read Reality status." >&2
        return 1
      fi
      if [[ -f "${XRAY_UNIT}" ]]; then
        systemctl is-active --quiet "${XRAY_SERVICE}" && active=active
        systemctl is-enabled --quiet "${XRAY_SERVICE}" && enabled=enabled
        echo "Managed Xray unit: ${active}, ${enabled} at boot."
      else
        echo "Managed Xray unit: not installed."
      fi
      ;;
  esac
}

aether_usage() {
  echo "Usage: sudo tunnelgosha aether set [--aether-bin=/absolute/path] [--socks-port=PORT]" >&2
  echo "       [--protocol=MODE] [--scan=MODE] [--noize=PROFILE] [--fragment=true|false]" >&2
  echo "       [--peer=IP:PORT] [--gool-peer=IP:PORT] [--family=4|6|auto]" >&2
  echo "       sudo tunnelgosha aether test | remove | status" >&2
  echo "Omitted options keep saved values. Use --socks-port= for app child mode." >&2
}

test_aether() {
  local -a settings=()
  mapfile -d '' -t settings < <(read_settings --as-relay AETHER_BIN AETHER_SOCKS_PORT)
  if [[ "${#settings[@]}" -ne 2 ]]; then return 1; fi
  if [[ -n "${settings[0]}" && -n "${settings[1]}" ]] &&
     { ! managed_support_unit "${AETHER_SERVICE}" || ! systemctl is-active --quiet "${AETHER_SERVICE}"; }; then
    return 1
  fi
  run_as_relay --aether-test
}

disable_managed_aether() {
  if managed_support_unit "${AETHER_SERVICE}" && ! systemctl disable --now "${AETHER_SERVICE}" >/dev/null 2>&1; then
    echo "[!] Could not stop and disable the managed Aether service." >&2
    return 1
  fi
}

change_aether() {
  local action="$1"
  shift
  local -a keys=(OUTBOUND_MODE AETHER_BIN AETHER_SOCKS_PORT AETHER_PROTOCOL AETHER_SCAN AETHER_NOIZE
    AETHER_FRAGMENT AETHER_PEER AETHER_GOOL_PEER UPSTREAM_FAMILY)
  local -a before=() next=() changes=() undo=()
  local arg value i was_active=0 was_enabled=0 aether_changed=0 relay_changed=0 failed=0 restored=1
  mapfile -d '' -t before < <(read_settings --as-relay "${keys[@]}")
  if [[ "${#before[@]}" -ne "${#keys[@]}" ]]; then
    echo "[!] Could not read the current Aether settings." >&2
    return 1
  fi
  next=("${before[@]}")
  if [[ "${action}" == set ]]; then
    next[0]=aether
    for arg in "$@"; do
      value="${arg#*=}"
      if [[ "${value}" == *[[:cntrl:]]* || "${value}" == [[:space:]]* || "${value}" == *[[:space:]] ]]; then
        aether_usage
        return 2
      fi
      case "${arg}" in
        --aether-bin=*) next[1]="${value}" ;;
        --socks-port=*) next[2]="${value}" ;;
        --protocol=*) next[3]="${value}" ;;
        --scan=*) next[4]="${value}" ;;
        --noize=*) next[5]="${value}" ;;
        --fragment=*) next[6]="${value}" ;;
        --peer=*) next[7]="${value}" ;;
        --gool-peer=*) next[8]="${value}" ;;
        --family=4|--family=6|--family=auto) next[9]="${value}" ;;
        *) aether_usage; return 2 ;;
      esac
    done
    if [[ "${next[1]}" != /* || "${next[1]}" == *[[:cntrl:]]* || ! -f "${next[1]}" || ! -x "${next[1]}" ]]; then
      echo "[!] Set AETHER_BIN or use --aether-bin with an absolute path to an operator-verified Aether executable." >&2
      return 1
    fi
    if [[ -n "${next[2]}" ]]; then
      if [[ ! "${next[2]}" =~ ^[1-9][0-9]{3,4}$ ]] || (( next[2] < 1024 || next[2] > 65535 )); then
        echo "[!] Use a managed SOCKS port from 1024 to 65535, or leave it empty for child mode." >&2
        return 1
      fi
      install_support aether || return
    fi
  else
    if [[ "${before[0],,}" =~ ^[[:space:]]*aether[[:space:]]*$ ]]; then
      next[0]=auto
    fi
    for i in {1..8}; do next[i]=''; done
  fi

  if managed_support_unit "${AETHER_SERVICE}"; then
    systemctl is-active --quiet "${AETHER_SERVICE}" && was_active=1
    systemctl is-enabled --quiet "${AETHER_SERVICE}" && was_enabled=1
  fi
  for i in "${!keys[@]}"; do
    if [[ "${next[i]}" != "${before[i]}" ]]; then
      changes+=("${keys[i]}" "${next[i]}" "${before[i]}")
      undo+=("${keys[i]}" "${before[i]}" "${next[i]}")
    fi
  done
  if (( ${#changes[@]} )); then
    write_settings --if-current "${changes[@]}" || return
  fi

  if [[ -n "${next[2]}" ]]; then
    echo "[*] Starting the managed Aether service and waiting for its SOCKS listener..."
    aether_changed=1
    systemctl reset-failed "${AETHER_SERVICE}" >/dev/null 2>&1 || true
    systemctl restart "${AETHER_SERVICE}" >/dev/null 2>&1 || failed=1
  fi
  if [[ "${action}" == set ]] && (( ! failed )); then
    run_as_relay --aether-test >/dev/null 2>&1 || failed=1
  fi
  if (( ! failed )); then
    if [[ -n "${next[2]}" ]]; then
      systemctl is-active --quiet "${AETHER_SERVICE}" && systemctl enable "${AETHER_SERVICE}" >/dev/null 2>&1 || failed=1
    elif (( was_active || was_enabled )); then
      aether_changed=1
      disable_managed_aether || failed=1
    fi
  fi
  if (( ! failed )); then
    relay_changed=1
    if systemctl restart tunnelgosha >/dev/null 2>&1 && systemctl is-active --quiet tunnelgosha; then
      if [[ "${action}" == set ]]; then
        echo "[ok] Aether test passed. Configuration saved and TunnelGosha restarted."
      else
        echo "[ok] Aether removed and TunnelGosha restarted. The executable was left installed."
      fi
      return 0
    fi
  fi

  echo "[!] Aether change failed." >&2
  if (( ${#undo[@]} )) && ! write_settings --if-current "${undo[@]}"; then
    echo "[!] Could not restore the previous Aether settings." >&2
    if (( aether_changed )); then disable_managed_aether || true; fi
    return 1
  fi
  if (( aether_changed )); then
    if (( was_enabled )); then
      systemctl is-enabled --quiet "${AETHER_SERVICE}" || systemctl enable "${AETHER_SERVICE}" >/dev/null 2>&1 || restored=0
    elif systemctl is-enabled --quiet "${AETHER_SERVICE}"; then
      systemctl disable "${AETHER_SERVICE}" >/dev/null 2>&1 || restored=0
    fi
    if (( was_active )); then
      systemctl reset-failed "${AETHER_SERVICE}" >/dev/null 2>&1 || true
      systemctl restart "${AETHER_SERVICE}" >/dev/null 2>&1 || restored=0
    else
      systemctl stop "${AETHER_SERVICE}" >/dev/null 2>&1 || restored=0
    fi
  fi
  if (( relay_changed )); then
    systemctl restart tunnelgosha >/dev/null 2>&1 || restored=0
  fi
  if (( restored )); then
    echo "[!] Previous settings and service state restored." >&2
  else
    echo "[!] Previous settings restored, but service recovery failed. Check unit state." >&2
  fi
  return 1
}

aether() {
  local action="${1:-}" active=inactive enabled=disabled NODE_BIN
  case "${action}" in
    set) ;;
    test|remove|status) if [[ $# -ne 1 ]]; then aether_usage; return 2; fi ;;
    *) aether_usage; return 2 ;;
  esac
  require_root aether "${action}"
  if ! installed_private_env; then
    echo "[!] Aether management requires the installed, private ${DEFAULT_ENV_PATH} (0600, owned by tunnelgosha)." >&2
    return 1
  fi
  NODE_BIN="$(system_node)" || return
  case "${action}" in
    set|remove) with_admin_lock change_aether "$@" ;;
    test)
      if ! with_admin_lock test_aether; then
        echo "[!] Aether test failed. For managed mode, verify the Aether unit is running." >&2
        return 1
      fi
      ;;
    status)
      run_as_relay --aether-status || return
      if managed_support_unit "${AETHER_SERVICE}"; then
        systemctl is-active --quiet "${AETHER_SERVICE}" && active=active
        systemctl is-enabled --quiet "${AETHER_SERVICE}" && enabled=enabled
        echo "Managed Aether unit: ${active}, ${enabled} at boot."
      else
        echo "Managed Aether unit: not installed."
      fi
      ;;
  esac
}

auto_dpi() {
  if [[ $# -gt 1 || ( $# -eq 1 && "$1" != "--apply" ) ]]; then
    echo "Usage: tunnelgosha auto-dpi [--apply]" >&2
    return 2
  fi
  if [[ $# -eq 1 ]]; then
    require_root auto-dpi --apply
  fi
  diagnose --auto-dpi "$@" || return
  if [[ $# -eq 1 && "${ENV_PATH}" == "${DEFAULT_ENV_PATH}" ]]; then
    systemctl restart tunnelgosha
  fi
}

managed_byedpi_port() {
  [[ -f "${BYEDPI_UNIT}" && ! -L "${BYEDPI_UNIT}" ]] || return 1
  local port
  port="$(sed -n 's/^# TunnelGosha-managed SOCKS5 port: //p' "${BYEDPI_UNIT}")"
  [[ "${port}" =~ ^[1-9][0-9]{3,4}$ ]] && (( port >= 1024 && port <= 65535 )) || return 1
  printf '%s\n' "${port}"
}

install_byedpi() {
  local preset="${1:-split}" port="${2:-1080}" binary="" candidate path perms tmp old_port pid
  local -a args=()
  case "${preset}" in
    split) args=(--split 1) ;;
    disorder) args=(--disorder 1) ;;
    tlsrec) args=(--tlsrec 3+s) ;;
    *) echo "Choose a ByeDPI preset: split, disorder, or tlsrec." >&2; return 1 ;;
  esac
  if [[ ! "${port}" =~ ^[1-9][0-9]{3,4}$ ]] || (( port < 1024 || port > 65535 )); then
    echo "Use an unused port from 1024 to 65535." >&2
    return 1
  fi
  if ! command -v ss >/dev/null; then
    echo "ByeDPI setup needs ss (the iproute2 package) to verify the loopback listener." >&2
    return 1
  fi

  # Use only an administrator-installed binary on a root-controlled path, not a download or PATH lookup.
  for candidate in /usr/local/bin/ciadpi /usr/bin/ciadpi; do
    [[ -f "${candidate}" && -x "${candidate}" ]] || continue
    path="${candidate}"
    while [[ -n "${path}" ]]; do
      [[ ! -L "${path}" && "$(stat -c %u -- "${path}")" == 0 ]] || break
      perms="$(stat -c %a -- "${path}")" || break
      (( (8#${perms} & 8#22) == 0 )) || break
      path="${path%/*}"
    done
    if [[ -z "${path}" ]]; then
      binary="${candidate}"
      break
    fi
  done
  if [[ -z "${binary}" ]]; then
    echo "Install a verified, root-owned ciadpi executable at /usr/local/bin/ciadpi or /usr/bin/ciadpi first." >&2
    return 1
  fi

  old_port="$(managed_byedpi_port || true)"
  if [[ -z "${old_port}" ]] && { [[ -e "${BYEDPI_UNIT}" || -L "${BYEDPI_UNIT}" ]] || systemctl cat "${BYEDPI_SERVICE}" >/dev/null 2>&1; }; then
    echo "Refusing to replace an unmanaged ${BYEDPI_SERVICE}." >&2
    return 1
  fi

  tmp="$(mktemp /etc/systemd/system/.tunnelgosha-byedpi.XXXXXX)" || return
  if ! cat > "${tmp}" <<EOF
# TunnelGosha-managed SOCKS5 port: ${port}
[Unit]
Description=TunnelGosha local ByeDPI SOCKS5 proxy
After=network.target

[Service]
Type=simple
ExecStart=${binary} --ip 127.0.0.1 --port ${port} --no-udp ${args[*]}
DynamicUser=yes
NoNewPrivileges=yes
CapabilityBoundingSet=
PrivateDevices=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
StandardOutput=null
StandardError=null
Restart=on-failure
RestartSec=2s

[Install]
WantedBy=multi-user.target
EOF
  then
    rm -f -- "${tmp}"
    return 1
  fi

  local backup="" was_active=0 was_enabled=0 ready=0
  if [[ -n "${old_port}" ]]; then
    backup="$(<"${BYEDPI_UNIT}")"
    systemctl is-active --quiet "${BYEDPI_SERVICE}" && was_active=1
    systemctl is-enabled --quiet "${BYEDPI_SERVICE}" && was_enabled=1
  fi
  if ! chmod 644 "${tmp}" || ! mv -fT "${tmp}" "${BYEDPI_UNIT}"; then
    rm -f -- "${tmp}"
    return 1
  fi
  if systemctl daemon-reload && systemctl restart "${BYEDPI_SERVICE}"; then
    for _ in {1..15}; do
      pid="$(systemctl show --property=MainPID --value "${BYEDPI_SERVICE}")" || break
      if [[ "${pid}" =~ ^[1-9][0-9]*$ ]] && ss -H -ltnp "sport = :${port}" | awk -v addr="127.0.0.1:${port}" -v pid="${pid}" '
        $4 == addr && index($0, "pid=" pid ",") { found = 1 }
        END { exit !found }
      '; then
        ready=1
        break
      fi
      sleep 0.2
    done
  fi
  if [[ "${ready}" -eq 1 ]] && systemctl enable "${BYEDPI_SERVICE}" && write_settings OUTBOUND_MODE proxy UPSTREAM_PROXY "socks5h://127.0.0.1:${port}"; then
    systemctl restart tunnelgosha || return
    echo "[ok] ByeDPI ${preset} on 127.0.0.1:${port} is TunnelGosha's outbound SOCKS5 proxy."
    return
  fi

  echo "[!] ByeDPI was not configured. Check: journalctl -u ${BYEDPI_SERVICE} --no-pager" >&2
  if [[ "${was_enabled}" -eq 0 ]]; then
    systemctl disable "${BYEDPI_SERVICE}" 2>/dev/null || true
  fi
  if [[ -n "${backup}" ]]; then
    printf '%s\n' "${backup}" > "${BYEDPI_UNIT}"
  else
    rm -f -- "${BYEDPI_UNIT}"
  fi
  systemctl daemon-reload || true
  if [[ "${was_active}" -eq 1 ]]; then
    systemctl restart "${BYEDPI_SERVICE}" || true
  else
    systemctl stop "${BYEDPI_SERVICE}" 2>/dev/null || true
  fi
  return 1
}

remove_byedpi() {
  local port status
  if ! port="$(managed_byedpi_port)"; then
    echo "No TunnelGosha-managed ByeDPI service was found."
    return 0
  fi
  if [[ "${1:-}" != "uninstall" && -f "${ENV_PATH}" ]]; then
    if write_settings --if-proxy "socks5h://127.0.0.1:${port}" UPSTREAM_PROXY ''; then
      systemctl restart tunnelgosha || return
    else
      status=$?
      [[ "${status}" -eq 2 ]] || return "${status}"
    fi
  fi
  systemctl disable --now "${BYEDPI_SERVICE}" || return
  rm -f -- "${BYEDPI_UNIT}" || return
  systemctl daemon-reload || return
  echo "[ok] Removed the managed ByeDPI unit; the ciadpi executable was left installed."
}

byedpi() {
  case "${1:-}" in
    install|remove)
      if [[ ( "$1" == "install" && $# -gt 3 ) || ( "$1" == "remove" && $# -ne 1 ) ]]; then
        echo "Usage: tunnelgosha byedpi install [split|disorder|tlsrec] [port] | remove" >&2
        return 2
      fi
      require_root byedpi "$1"
      if [[ "${ENV_PATH}" != "${DEFAULT_ENV_PATH}" ]]; then
        echo "ByeDPI management requires the installed service's default ${DEFAULT_ENV_PATH}." >&2
        return 1
      fi
      if [[ "$1" == "install" ]]; then
        install_byedpi "${2:-}" "${3:-}"
      else
        remove_byedpi
      fi
      ;;
    status) systemctl status "${BYEDPI_SERVICE}" --no-pager ;;
    *) echo "Usage: tunnelgosha byedpi install [split|disorder|tlsrec] [port] | remove | status" >&2; return 2 ;;
  esac
}

aether_menu() {
  local opt binary port protocol
  local -a options=()
  echo "1) Configure Aether  2) Test  3) Remove  4) Status  0) Back"
  read -rp "Select [0-4]: " opt || return
  case "${opt}" in
    1)
      read -rp "Verified Aether executable (absolute path; blank keeps saved): " binary || return
      read -rp "Managed SOCKS port (blank keeps saved, '-' uses app child mode): " port || return
      read -rp "Protocol (masque/masque-h2/wg/gool/gool-classic/mim; blank keeps saved): " protocol || return
      if [[ -n "${binary}" ]]; then options+=("--aether-bin=${binary}"); fi
      if [[ "${port}" == '-' ]]; then
        options+=(--socks-port=)
      elif [[ -n "${port}" ]]; then
        options+=("--socks-port=${port}")
      fi
      if [[ -n "${protocol}" ]]; then options+=("--protocol=${protocol}"); fi
      aether set "${options[@]}"
      ;;
    2) aether test ;;
    3) aether remove ;;
    4) aether status ;;
    0) return 0 ;;
    *) echo "Invalid option."; return 1 ;;
  esac
}

update_menu() {
  local opt confirm timer_state=disabled
  if systemctl is-enabled --quiet "${UPDATE_TIMER}" 2>/dev/null; then timer_state=enabled; fi
  echo "Automatic updates: ${timer_state}"
  echo "1) Check for updates  2) Install latest verified release  3) Enable automatic updates  4) Disable automatic updates  0) Back"
  read -rp "Select [0-4]: " opt || return
  case "${opt}" in
    1) update --check ;;
    2)
      read -rp "Install the latest verified release and restart TunnelGosha? [y/N]: " confirm || return
      if [[ "${confirm}" == [Yy] ]]; then update; fi
      ;;
    3) update --auto-enable ;;
    4) update --auto-disable ;;
    0) return 0 ;;
    *) echo "Invalid option."; return 1 ;;
  esac
}

dpi_menu() {
  local opt preset port
  echo "1) DNS / IP pool  2) TLS fragmentation  3) Outbound proxy"
  echo "4) Auto-DPI report  5) Auto-DPI test and apply  6) Configure ByeDPI  7) Remove ByeDPI  8) Aether  0) Back"
  read -rp "Select [0-8]: " opt || return
  case "${opt}" in
    1) change_dns ;;
    2) change_fragmentation ;;
    3) change_proxy ;;
    4) auto_dpi ;;
    5) auto_dpi --apply ;;
    6)
      read -rp "ByeDPI preset (split/disorder/tlsrec, default split): " preset || return
      read -rp "Loopback SOCKS5 port (default 1080): " port || return
      byedpi install "${preset}" "${port}"
      ;;
    7) byedpi remove ;;
    8) aether_menu ;;
    0) return 0 ;;
    *) echo "Invalid option."; return 1 ;;
  esac
}

uninstall_tunnelgosha() {
  local unit
  if managed_support_unit "${UPDATE_TIMER}"; then
    systemctl disable --now "${UPDATE_TIMER}" || return
  fi
  disable_managed_aether || return
  disable_managed_reality || return
  if managed_byedpi_port >/dev/null; then
    remove_byedpi uninstall || return
  fi
  systemctl disable --now tunnelgosha 2>/dev/null || true
  for unit in "${AETHER_SERVICE}" "${UPDATE_TIMER}" "${UPDATE_SERVICE}"; do
    if managed_support_unit "${unit}"; then
      rm -f -- "/etc/systemd/system/${unit}" || return
    fi
  done
  rm -f /etc/systemd/system/tunnelgosha.service "${XRAY_UNIT}" /usr/local/bin/tunnelgosha /etc/sysctl.d/99-tunnelgosha-bbr.conf || return
  rm -rf /opt/tunnelgosha /etc/tunnelgosha || return
  systemctl daemon-reload || return
  echo "[ok] TunnelGosha completely removed (Caddy left installed in case other sites use it)."
}

uninstall_or_reset() {
  echo ""
  echo "  1) Reset config only (wipe .env and re-run installer)"
  echo "  2) Full Uninstall (remove TunnelGosha service, /opt/tunnelgosha, /etc/tunnelgosha)"
  echo "  0) Cancel"
  read -rp "Select [0-2]: " c
  case "${c}" in
    1)
      if [[ -f "${INSTALL_SH}" ]]; then
        bash "${INSTALL_SH}" --reset
      else
        disable_managed_aether || return
        disable_managed_reality || return
        systemctl stop tunnelgosha 2>/dev/null || true
        rm -f "${ENV_PATH}"
        echo "[ok] Config cleared. Run install.sh to set up fresh."
      fi
      ;;
    2)
      read -rp "Type YES to confirm full uninstall: " confirm
      if [[ "${confirm}" == "YES" ]]; then
        with_admin_lock uninstall_tunnelgosha && exit 0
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
    doctor) diagnose --doctor; exit $? ;;
    ca)
      case "${2:-}" in
        init|print) ENV_FILE="${ENV_PATH}" "${NODE_BIN}" "${SERVER_JS}" --local-mitm "--ca-${2}"; exit $? ;;
        *) echo "Usage: tunnelgosha ca init | print"; exit 1 ;;
      esac
      ;;
    auto-dpi) shift; auto_dpi "$@"; exit $? ;;
    dns) require_root dns; change_dns; exit $? ;;
    fragment) require_root fragment; change_fragmentation; exit $? ;;
    proxy) require_root proxy; change_proxy; exit $? ;;
    reality)
      set +x
      set +a
      shift
      require_root reality "$@"
      with_admin_lock reality "$@"
      exit $?
      ;;
    aether)
      set +x
      set +a
      shift
      aether "$@"
      exit $?
      ;;
    update) shift; update "$@"; exit $? ;;
    --install-support)
      require_root --install-support
      [[ $# -eq 1 ]] || exit 2
      install_support
      exit $?
      ;;
    byedpi) shift; byedpi "$@"; exit $? ;;
    ips) show_ips; exit 0 ;;
    bbr) require_root "$@"; enable_bbr; exit 0 ;;
    profile) require_root "$@"; change_profile "${2:-}"; exit 0 ;;
    family) require_root "$@"; change_family "${2:-}"; exit 0 ;;
    restart) require_root "$@"; systemctl restart tunnelgosha caddy; systemctl is-active tunnelgosha caddy; exit 0 ;;
    logs) journalctl -u tunnelgosha -n 40 --no-pager; exit 0 ;;
    status) systemctl status tunnelgosha caddy --no-pager; exit 0 ;;
    *)
      echo "Usage: tunnelgosha [link|panel|doctor|ca|ips|profile|family|bbr|restart|logs|status]"
      echo "Outbound settings: tunnelgosha dns | fragment | proxy | auto-dpi [--apply] | byedpi [install|remove|status]"
      echo "Reality lifecycle: sudo tunnelgosha reality set | test | remove | status"
      echo "Aether lifecycle: sudo tunnelgosha aether set | test | remove | status"
      echo "Release updates: sudo tunnelgosha update [--check|--auto-enable|--auto-disable]"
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
  UP_NOW="${UP_NOW%%[?#]*}"
  [[ "${UP_NOW}" == *@* ]] && UP_NOW="configured"
  PROF_NOW="$(read_env TUNNEL_PROFILE)"
  FAM_NOW="$(read_env UPSTREAM_FAMILY)"
  BBR_NOW="$(sysctl -n net.ipv4.tcp_congestion_control 2>/dev/null || echo unknown)"
  DNS_NOW="$(read_env UPSTREAM_DNS_MODE)"
  FRAG_NOW="$(read_env TLS_FRAGMENT_MODE)"
  PROXY_NOW="direct"
  [[ -n "$(read_env UPSTREAM_PROXY)" ]] && PROXY_NOW="configured"

  echo ""
  echo "=================================================="
  echo "  TunnelGosha Control Panel (CLI Menu)"
  echo "=================================================="
  echo "  Service : TunnelGosha=${STATUS_STR} | Caddy=${CADDY_STR}"
  echo "  Domain  : ${DOM_NOW:-not configured} -> ${UP_NOW:-?}"
  echo "  Tuning  : profile=${PROF_NOW:-balanced} | IPv${FAM_NOW:-4} | TCP=${BBR_NOW}"
  echo "  Outbound: DNS=${DNS_NOW:-system} | fragmentation=${FRAG_NOW:-off} | proxy=${PROXY_NOW}"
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
  echo " 10) Outbound / Anti-DPI Settings"
  echo " 11) Release Updates"
  echo "  0) Exit"
  echo "=================================================="
  read -rp "Choose [0-11]: " opt || exit 0
  case "${opt}" in
    1) show_links_and_panel ;;
    2) diagnose --doctor || true ;;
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
    9) uninstall_or_reset || true ;;
    10) dpi_menu || true ;;
    11) update_menu || true ;;
    0) exit 0 ;;
    *) echo "Invalid option." ;;
  esac
done
