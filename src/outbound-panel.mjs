import { activeOutboundMode, buildProxyUrl, ipLiteral, OUTBOUND_MODES, PROXY_SCHEMES, readProxy } from "./outbound.mjs";
import { AETHER_FIELDS, AETHER_CLI_STYLES, AETHER_DIAL_MODES, AETHER_EXIT_NODES, AETHER_NOIZE_PROFILES, AETHER_PROTOCOLS, AETHER_PSIPHON_REGIONS, AETHER_SCANS, aetherEnv } from "./outbound-aether.mjs";
import { buildRealityUrl, realityFields, REALITY_FINGERPRINTS, REALITY_FLOWS, REALITY_GRPC_MODES, REALITY_TRANSPORTS, REALITY_XHTTP_MODES } from "./outbound-reality.mjs";

export const OUTBOUND_PANEL_CSS = `
.outbound-block{min-inline-size:0;margin:.8rem 0;padding:.85rem 1rem;border:1px solid rgba(148,163,184,.22);border-radius:12px;background:rgba(6,14,31,.45)}
.outbound-block h2{margin:0 0 .55rem;color:#dfe5ff;font-size:1rem}
.outbound-block summary{cursor:pointer;font-weight:650;margin-block:.4rem}
.outbound-block input[type=number]{width:100%;min-height:44px;padding:9px 13px;border:1px solid rgba(148,163,184,.28);border-radius:11px;background:rgba(5,10,24,.78);color:#f1f5f9;font:inherit}
.outbound-block input[type=number]:focus-visible{outline:2px solid #38bdf8;outline-offset:2px}
.outbound-status{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem;margin-block:.4rem}
.outbound-block pre{white-space:pre-wrap;overflow-wrap:anywhere;margin-block:.55rem;font-size:.85rem}
.outbound-priority{display:grid;gap:.45rem;padding-inline-start:1.45rem}
.outbound-priority li>.navbtn{margin-inline-end:.5rem}
.outbound-block code{overflow-wrap:anywhere}
`;

const MODE_LABELS = { auto: ["Automatic", "خودکار"], direct: ["Direct", "مستقیم"], proxy: ["Proxy", "پروکسی"], reality: ["Reality", "Reality"], aether: ["Aether Core", "Aether Core"] };
const PRIORITY = ["reality", "aether", "proxy", "direct"];
const REALITY_CORE = ["XRAY_BIN", "XRAY_SOCKS_PORT"];
const AETHER_CORE = ["AETHER_BIN", "AETHER_SOCKS_PORT", "AETHER_CLI_STYLE"];

export function outboundPanelSettings(mode, form, cfg, { coreWritable, imported, profileLocked } = {}) {
  const get = (name, fallback) => form.get(name)?.trim() ?? fallback;
  const copy = (keys) => Object.fromEntries(keys.filter((key) => form.has(key.toLowerCase())).map((key) => [key, form.get(key.toLowerCase())]));
  if (mode === "proxy") {
    const pasted = get("upstream_proxy", "");
    if (pasted) return { UPSTREAM_PROXY: readProxy(pasted).value };
    if (!form.has("proxy_host")) return {};
    const saved = cfg.upstreamProxy;
    const scheme = get("proxy_scheme", saved?.scheme || "socks5h");
    const host = get("proxy_host", "");
    const port = get("proxy_port", saved?.port ?? "");
    const user = form.get("proxy_username") || "";
    const password = form.get("proxy_password") || "";
    const clear = form.get("proxy_clear_auth") === "1";
    if (clear && (user || password)) throw new Error("Conflicting proxy credentials.");
    if (!host && !port && !user && !password && !saved) return {};
    const sameEndpoint = (ipLiteral(host) || host.toLowerCase()) === saved?.host.toLowerCase() && String(port) === String(saved.port) && scheme === saved.scheme;
    if (saved?.auth && !sameEndpoint && !user && !clear) throw new Error("Re-enter the proxy credentials or select no authentication when changing the address.");
    const nextUser = clear ? "" : user || (sameEndpoint ? saved.user : "");
    const nextPassword = clear ? "" : password || (sameEndpoint && nextUser === saved.user ? saved.password : "");
    return { UPSTREAM_PROXY: buildProxyUrl({ scheme, host, port, user: nextUser, password: nextPassword }) };
  }
  if (mode === "reality") {
    const updates = coreWritable ? copy(REALITY_CORE) : {};
    if (profileLocked) return updates;
    if (form.has("upstream_reality_clean_ip")) updates.UPSTREAM_REALITY_CLEAN_IP = get("upstream_reality_clean_ip", "");
    const base = realityFields(imported || cfg.upstreamReality);
    if (!form.has("reality_host") && !imported) return updates;
    const fields = Object.fromEntries(Object.entries(base).map(([key, value]) => [key, get(`reality_${key.toLowerCase()}`, value)]));
    for (const key of ["id", "publicKey", "shortId"]) fields[key] ||= base[key];
    if (form.get("clear_reality_shortid") === "1") fields.shortId = "";
    if (fields.host || fields.id || fields.publicKey) {
      const url = buildRealityUrl(fields);
      updates.UPSTREAM_REALITY_URL = cfg.upstreamReality && url === buildRealityUrl(realityFields(cfg.upstreamReality)) ? cfg.upstreamRealityUrl : url;
    }
    return updates;
  }
  if (mode === "aether") {
    const updates = copy(["UPSTREAM_FAMILY", ...AETHER_FIELDS.filter((key) => key !== "AETHER_STATE_DIR" && (coreWritable || !AETHER_CORE.includes(key)))]);
    if (form.has("aether_address") || form.has("aether_port")) {
      const host = get("aether_address", "");
      const port = get("aether_port", "");
      const address = ipLiteral(host);
      if ((host || port) && (!address || !/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535)) throw new Error("An Aether endpoint requires a literal IP address and port.");
      updates.AETHER_PEER = address ? `${address.includes(":") ? `[${address}]` : address}:${port}` : "";
    }
    return updates;
  }
  return {};
}

export function renderOutboundPanel(cfg, view, { href, csrf, lang, html }) {
  const { mode, readiness = {}, coreWritable, profileLocked, writable, draft = cfg, imported, draftToken, warp, command, cli, report, message, binaries } = view;
  const t = (en, fa) => lang === "fa" ? fa : en;
  const label = (key) => t(...MODE_LABELS[key]);
  const action = href("outbound", { mode, save: "1" });
  const hidden = (name, value) => `<input type="hidden" name="${name}" value="${html(value)}">`;
  const form = (body, extra = "") => `<form method="POST" action="${action}">${hidden("_csrf", csrf)}${hidden("lang", lang)}${extra}${body}</form>`;
  const button = (value, name, { primary = false, disabled = false } = {}) =>
    `<button class="${primary ? "btn" : "navbtn"}" type="submit" name="outbound_action" value="${value}"${disabled ? " disabled" : ""}>${name}</button>`;
  const actions = (...items) => `<div class="panel-page-actions">${items.join("")}</div>`;
  const link = (page, title, flags) => `<a class="navbtn" href="${href(page, flags)}">${title}</a>`;
  const badge = (text, ready) => `<span class="gbadge${ready ? " gbadge-ok" : ""}">${text}</span>`;
  const note = (text) => `<p class="muted">${text}</p>`;
  const code = (text) => `<code dir="ltr">${html(text)}</code>`;
  const card = (title, body) => `<section class="outbound-block"><h2>${title}</h2>${body}</section>`;
  const group = (...fields) => `<div class="fgrid">${fields.join("")}</div>`;
  const field = (name, title, input) => `<div class="ffield"><label for="ob-${name}">${title}</label>${input}</div>`;
  const attrs = (name) => `id="ob-${name}" name="${name}"`;
  const text = (name, title, value = "", limit = 255, { placeholder = "", disabled = false, port = false } = {}) => field(name, title,
    `<input ${attrs(name)} type="${port ? "number" : "text"}"${port ? " min=\"1\" max=\"65535\" inputmode=\"numeric\"" : ` maxlength="${limit}"`} dir="ltr" spellcheck="false" value="${html(value)}" placeholder="${html(placeholder)}"${disabled ? " disabled" : ""}>`);
  const secret = (name, title, limit, present = false, placeholder = "") => field(name, `${title}${present ? ` ${badge(t("(Saved)", "(ذخیره‌شده)"), true)}` : ""}`,
    `<input ${attrs(name)} type="password" dir="ltr" autocomplete="new-password" maxlength="${limit}" placeholder="${html(placeholder)}">`);
  const select = (name, title, choices, selected, { disabled = false, disabledValues = [] } = {}) => field(name, title,
    `<select ${attrs(name)}${disabled ? " disabled" : ""}>${choices.map((choice) => {
      const [value, caption] = Array.isArray(choice) ? choice : [choice, choice];
      return `<option value="${html(value)}"${String(selected) === value ? " selected" : ""}${disabledValues.includes(value) ? " disabled" : ""}>${html(caption)}</option>`;
    }).join("")}</select>`);
  const check = (name, title) => `<div class="ffield ffield-chk"><label class="chk-inline"><input type="checkbox" name="${name}" value="1"><span>${title}</span></label></div>`;
  const test = (name) => button("test", name);
  const activate = button("activate", t("Use this route", "استفاده از این مسیر"), { primary: ["auto", "direct"].includes(mode), disabled: !writable });
  const save = button("save", t("Save settings", "ذخیرهٔ تنظیمات"), { primary: true, disabled: !writable || profileLocked });
  const active = activeOutboundMode(cfg);
  const unsaved = draft !== cfg || !!draftToken;
  const draftField = draftToken ? hidden("outbound_draft", draftToken) : "";
  const tablist = `<nav class="panel-choices" aria-label="${t("Connection type", "نوع اتصال")}">${OUTBOUND_MODES.map((key) =>
    `<a class="navbtn" href="${href("outbound", { mode: key })}"${key === mode ? ' aria-current="true"' : ""}>${label(key)}</a>`).join("")}</nav>`;
  const status = (key) => {
    const item = readiness[key];
    return !item?.configured ? badge(t("Not configured", "تنظیم نشده")) : `${badge(t("Configured", "تنظیم‌شده"))} ${item.ready ?
      badge(t("Ready to test", "آمادهٔ آزمون"), true) : badge(t("Not ready", "آماده نیست"))}`;
  };
  const driver = (bin, name, found, port, install, settings) => {
    const fieldName = `${name.toLowerCase()}_bin`;
    const portName = `${name.toLowerCase()}_socks_port`;
    const missing = `${t("Missing: configure", "موجود نیست؛ تنظیم کنید:")} ${code(`${name}_BIN`)} ${t("or run", "یا اجرا کنید:")} ${code(`sudo tunnelgosha ${mode} install-core`)}.`;
    return `<div class="outbound-status">${found ? badge(t("Executable found", "فایل اجرایی یافت شد"), true) : badge(t("Executable missing", "فایل اجرایی موجود نیست"))}
      ${port ? badge(`${t("Managed SOCKS", "SOCKS مدیریت‌شده")} ${code(`127.0.0.1:${port}`)}`) : badge(t("App child", "فرایند فرزند برنامه"))}</div>
      ${found ? "" : note(missing)}${binaries?.[mode] && !bin ? note(`${t("Standard install path detected:", "مسیر استاندارد نصب یافت شد:")} ${code(binaries[mode])}`) : ""}
      ${group(text(fieldName, `${name}_BIN`, coreWritable ? bin : "", 1024, { disabled: !coreWritable,
        placeholder: !coreWritable && bin ? t("Configured by operator", "تنظیم مدیر") : install }),
        text(portName, `${name}_SOCKS_PORT`, port || "", 5, { disabled: !coreWritable, placeholder: t("Blank for child mode", "خالی برای حالت فرزند"), port: true }), settings || "")}`;
  };
  let content;
  switch (mode) {
    case "auto":
      content = card(t("Deterministic priority", "ترتیب اولویت"), `
        <p dir="ltr">${PRIORITY.map(label).join(" &gt; ")}</p>
        <p>${t("Automatic selects:", "انتخاب حالت خودکار:")} <strong>${label(activeOutboundMode({ ...cfg, outboundMode: "auto" }))}</strong> ·
          ${t("Currently active:", "مسیر فعال:")} <strong>${label(active)}</strong></p>
        <ol class="outbound-priority">${PRIORITY.map((key) => `<li>${link("outbound", label(key), { mode: key })} ${status(key)}</li>`).join("")}</ol>
        ${note(t("Automatic chooses the first configured route. A broken preferred route does not fall back or expose traffic on another route.", "حالت خودکار نخستین مسیر تنظیم‌شده را انتخاب می‌کند. در صورت خرابی، ترافیک به مسیر دیگر فرستاده نمی‌شود."))}
        ${form(actions(test(t("Test Active Outbound", "آزمون مسیر فعال")), activate))}`);
      break;
    case "direct":
      content = card(t("Direct route settings", "تنظیمات مسیر مستقیم"), `
        <dl><dt>${t("Address selection", "انتخاب نشانی")}</dt><dd>${cfg.upstreamIp ? `${t("Pinned Clean IP", "آی‌پی تمیز ثابت")}: ${code(cfg.upstreamIp)}` : code(cfg.upstreamDnsMode)}
          ${cfg.upstreamDnsMode === "pool" && !cfg.upstreamIp ? `(${cfg.upstreamIps.length})` : ""}</dd>
        <dt>${t("DNS / DoH", "DNS / DoH")}</dt><dd>${cfg.upstreamDnsMode === "doh" && cfg.upstreamDoh ? code(cfg.upstreamDoh.origin) :
          cfg.upstreamDnsMode === "custom" ? code(cfg.upstreamDns.join(", ")) : t("System unless a Clean IP is selected", "سیستم، مگر آنکه آی‌پی تمیز انتخاب شده باشد")}</dd>
        <dt>${t("TLS ClientHello fragmentation", "فرگمنت ClientHello در TLS")}</dt><dd>${code(cfg.tlsFragmentMode)}${cfg.tlsFragmentMode === "off" ? "" :
          ` · ${code(cfg.tlsFragmentLen.join("-"))} B${["both", "tcp"].includes(cfg.tlsFragmentMode) ? ` · ${code(cfg.tlsFragmentDelayMs.join("-"))} ms` : ""}`}</dd></dl>
        ${actions(link("clean", t("Clean IP", "آی‌پی تمیز")), link("dns", t("DNS settings", "تنظیمات DNS")), link("fragment", t("TLS fragmentation", "فرگمنت TLS")))}
        ${form(actions(test(t("Test Direct Route", "آزمون مسیر مستقیم")), activate))}`);
      break;
    case "proxy": {
      const proxy = draft.upstreamProxy;
      content = card(t("Proxy settings", "تنظیمات پروکسی"), `${status(mode)}
        ${form(`${group(
          select("proxy_scheme", t("Proxy Scheme", "شیوهٔ پروکسی"), PROXY_SCHEMES.map((scheme) => [scheme, `${scheme}://`]), proxy?.scheme || "socks5h"),
          text("proxy_host", t("Host", "میزبان"), proxy?.host, 253), text("proxy_port", t("Port", "درگاه"), proxy?.port, 5, { port: true }),
          secret("proxy_username", t("Username (optional)", "نام کاربری (اختیاری)"), 512, !!proxy?.user),
          secret("proxy_password", t("Password (optional)", "گذرواژه (اختیاری)"), 1024, !!proxy?.password),
          secret("upstream_proxy", t("Quick URL paste (UPSTREAM_PROXY)", "جای‌گذاری سریع نشانی (UPSTREAM_PROXY)"), 2048, false, "socks5h://127.0.0.1:1080"),
          check("proxy_clear_auth", t("Use no authentication", "بدون احراز هویت")))}
          ${note(t("A pasted URL takes priority. Saved credentials stay hidden. Re-enter credentials or choose no authentication when changing the proxy address.", "نشانی جای‌گذاری‌شده اولویت دارد. اطلاعات ورود پنهان می‌ماند؛ هنگام تغییر نشانی، دوباره وارد کنید یا بدون احراز هویت ادامه دهید."))}
          ${actions(save, button("activate", t("Save and use Proxy", "ذخیره و استفاده از پروکسی"), { disabled: !writable }), test(t("Test Proxy Route", "آزمون مسیر پروکسی")),
            button("clear", t("Remove saved proxy", "حذف پروکسی ذخیره‌شده"), { disabled: !cfg.upstreamProxy || !writable }))}`, draftField)}`);
      break;
    }
    case "reality": {
      const data = realityFields(draft.upstreamReality);
      const defined = !!draft.upstreamReality;
      const cliNote = !coreWritable || profileLocked ? note(`${t("Use the operator CLI to control the installed core or change a managed profile:", "برای تغییر موتور نصب‌شده یا پروفایل مدیریت‌شده از خط فرمان استفاده کنید:")}
        ${code("sudo tunnelgosha reality set --xray-bin=/usr/local/bin/xray --socks-port=1080")} ·
        ${code("sudo tunnelgosha reality install-core --file=/path/to/xray --sha256=SHA256")}
        ${draft.xraySocksPort ? `· ${code("tunnelgosha-xray.service")} · ${code("sudo tunnelgosha reality remove")}` : ""}
        ${t("If you used install-core, use the executable path it printed in the set command.", "پس از اجرای install-core، از مسیر چاپ‌شده در فرمان set استفاده کنید.")}`) : "";
      const paths = driver(draft.xrayBin, "XRAY", readiness.reality?.executable, draft.xraySocksPort, "/usr/local/bin/xray");
      const importForm = form(`${group(secret("upstream_reality_url", t("Import vless:// link (optional quick-fill)", "ورود پیوند vless:// (تکمیل سریع اختیاری)"), 4096, false, "vless://..."))}
        ${actions(button("import", t("Import as draft", "ورود به پیش‌نویس")))}`);
      content = `${importForm}${form(`
        ${card(t("Core &amp; Lifecycle Status", "وضعیت هسته و اجرا"), `${paths}${cliNote}`)}
        ${card(t("Reality profile", "پروفایل Reality"), `${group(
          text("reality_host", t("Server Address", "نشانی سرور"), data.host, 253), text("reality_port", t("Port", "درگاه"), data.port, 5, { port: true }),
          text("upstream_reality_clean_ip", t("Clean IP Pin (UPSTREAM_REALITY_CLEAN_IP)", "آی‌پی تمیز ثابت Reality"), draft.realityCleanIp, 47),
          secret("reality_id", "UUID", 36, !imported && defined), select("reality_flow", "Flow", REALITY_FLOWS, data.flow),
          select("reality_network", t("Transport (network)", "حامل شبکه"), REALITY_TRANSPORTS, data.network))}
          <details${data.network === "xhttp" ? " open" : ""}><summary>XHTTP</summary>${group(
            text("reality_xhttppath", t("Path", "مسیر"), data.xhttpPath, 1024), text("reality_xhttphost", t("Host", "میزبان"), data.xhttpHost),
            select("reality_xhttpmode", t("Mode", "حالت"), REALITY_XHTTP_MODES, data.xhttpMode))}</details>
          <details${data.network === "grpc" ? " open" : ""}><summary>gRPC</summary>${group(
            text("reality_grpcservicename", t("Service Name", "نام سرویس"), data.grpcServiceName, 128),
            text("reality_grpcauthority", "Authority", data.grpcAuthority, 260), select("reality_grpcmode", t("Mode", "حالت"), REALITY_GRPC_MODES, data.grpcMode))}</details>`)}
        ${card(t("Reality Security", "امنیت Reality"), `${group(
          text("reality_servername", "SNI (serverName)", data.serverName), select("reality_fingerprint", t("uTLS Fingerprint", "اثر انگشت uTLS"), REALITY_FINGERPRINTS, data.fingerprint),
          secret("reality_publickey", t("Public Key (pbk)", "کلید عمومی (pbk)"), 43, !imported && defined),
          secret("reality_shortid", t("Short ID (sid)", "شناسهٔ کوتاه (sid)"), 16, !imported && !!data.shortId),
          text("reality_spiderx", "SpiderX (spx)", data.spiderX, 1024), check("clear_reality_shortid", t("Clear Short ID", "حذف شناسهٔ کوتاه")))}
          ${note(imported ? t("Imported credentials are held in the private draft. Leave secret fields blank to use them.", "اطلاعات ورود در پیش‌نویس خصوصی نگهداری می‌شود؛ برای استفاده فیلدهای محرمانه را خالی بگذارید.") :
            t("Leave saved secret fields blank to keep them. Vision works only with TCP.", "برای حفظ فیلدهای محرمانهٔ ذخیره‌شده آن‌ها را خالی بگذارید. Vision فقط با TCP کار می‌کند."))}`)}
        ${actions(save, button("activate", profileLocked ? t("Use saved Reality", "استفاده از Reality ذخیره‌شده") : t("Save and use Reality", "ذخیره و استفاده از Reality"), { disabled: !writable }),
          test(t("Test Reality Route", "آزمون مسیر Reality")), button("export", t("Export vless:// link", "دریافت پیوند vless://")),
          button("clear", t("Clear Reality Config", "پاک کردن تنظیمات Reality"), { disabled: !writable || profileLocked }))}`, draftField)}`;
      break;
    }
    case "aether": {
      const values = aetherEnv(draft);
      const chosen = (key) => values[`AETHER_${key.toUpperCase()}`];
      const [, ipv6, ipv4, port] = /^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/.exec(chosen("peer")) || [];
      const found = readiness.aether?.executable;
      const flags = cli?.flags || [];
      const known = !!cli?.detected;
      const options = (key, title, choices, settings) => select(`aether_${key}`, title, choices, chosen(key), settings);
      const tf = [["true", t("On", "روشن")], ["false", t("Off", "خاموش")]];
      const dial = flags.includes("--dial-mode");
      const mask = flags.includes("--finalmask");
      const custom = flags.includes("--exit-node");
      const identity = ({ deviceIdPrefix, ipv4: v4, ipv6: v6 } = {}) => code([deviceIdPrefix && `ID ${deviceIdPrefix}`, v4 && `IPv4 ${v4}`, v6 && `IPv6 ${v6}`].filter(Boolean).join(" · "));
      const warpForm = form(`${note(t("Enroll directly over verified HTTPS, or use the currently active outbound. An optional Zero Trust team requires its short-lived enrollment token; use a WARP+ license only for personal WARP.", "ثبت‌نام از راه HTTPS تأییدشده یا مسیر خروجی فعال انجام می‌شود. تیم Zero Trust به توکن کوتاه‌مدت نیاز دارد؛ مجوز WARP+ فقط برای حساب شخصی است."))}
        ${group(select("warp_via", t("Registration route", "مسیر ثبت‌نام"), [["direct", t("Direct (Auto Anti-DPI + DoH)", "مستقیم (ضدِفیلتر خودکار + DoH)")], ["outbound", t("Active outbound", "مسیر خروجی فعال")]], "direct"),
          secret("warp_team", t("Zero Trust team (optional)", "تیم Zero Trust (اختیاری)"), 63),
          secret("warp_team_token", t("Team enrollment token (optional)", "توکن ثبت‌نام تیم (اختیاری)"), 8192),
          secret("warp_license", t("WARP+ license (optional)", "مجوز WARP+ (اختیاری)"), 128))}
        ${actions(button("enroll", t("Get WARP keys", "دریافت کلیدهای WARP"), { primary: true }), button("clear-warp", t("Clear WARP keys", "پاک کردن کلیدهای WARP")))}`);
      const warpStatus = warp?.enrolled ? `${badge(t("WARP keys: Enrolled", "کلیدهای WARP: ثبت‌شده"), true)}
        ${code(warp.account)}<p>MASQUE P-256 ${warp.masque?.ready ? t("ready", "آماده") : t("renewal required", "نیازمند تمدید")}: ${identity(warp.masque)}<br>
          WG X25519 ${t("ready", "آماده")}: ${identity(warp.wireguard)}</p>` :
        badge(warp?.state === "invalid" ? t("WARP keys: Invalid or inaccessible", "کلیدهای WARP: نامعتبر یا غیرقابل دسترس") : t("WARP keys: Not enrolled", "کلیدهای WARP: ثبت نشده"));
      content = `${form(`
        ${card("Aether Core", `${driver(draft.aetherBin, "AETHER", found, draft.aetherSocksPort, "/usr/local/bin/aether",
          options("cli_style", t("CLI style", "سبک خط فرمان"), AETHER_CLI_STYLES, { disabled: !coreWritable }))}
          ${!coreWritable || profileLocked ? note(`${t("Use the operator CLI for managed settings:", "برای تنظیمات مدیریت‌شده از خط فرمان استفاده کنید:")}
            ${code("sudo tunnelgosha aether set --aether-bin=/usr/local/bin/aether --socks-port=1819 --cli-style=auto")} ·
            ${code("sudo tunnelgosha aether install-core --file=/path/to/aether --sha256=SHA256")}.
            ${t("If you used install-core, use the executable path it printed in the set command.", "پس از اجرای install-core، از مسیر چاپ‌شده در فرمان set استفاده کنید.")}`) : ""}`)}
        ${card(t("Protocol and Endpoint", "پروتکل و مقصد"), `${group(
          options("protocol", t("Protocol", "پروتکل"), AETHER_PROTOCOLS.map((value) => [value, ({ masque: "masque (MASQUE HTTP/3)", "masque-h2": "masque-h2 (MASQUE HTTP/2)", mim: "mim (MASQUE-in-MASQUE)", gool: "gool (WireGuard over MASQUE)", "gool-classic": "gool-classic (WARP-in-WARP)", wg: "wg (WireGuard)" })[value]])),
          select("upstream_family", t("IP Version", "نسخهٔ آی‌پی"), [["4", "IPv4"], ["6", "IPv6"], ["auto", t("Dual", "دوتایی")]], draft.upstreamFamily),
          options("scan", t("Scan mode", "حالت اسکن"), ["default", ...AETHER_SCANS.filter((value) => value !== "default")]),
          text("aether_address", t("Address", "نشانی"), ipv6 || ipv4 || "", 47, { placeholder: t("Leave blank to scan", "برای اسکن خالی بگذارید") }),
          text("aether_port", t("Port", "درگاه"), port || "", 5, { port: true }),
          text("aether_gool_peer", t("Gool inner peer", "مقصد داخلی Gool"), chosen("gool_peer"), 54, { placeholder: "IP:port" }))}
          ${actions(button("scan", t("Scan for an endpoint", "اسکن برای یافتن مقصد")))}`)}
        ${card(t("Reconnect, Obfuscation &amp; Chaining", "اتصال دوباره، مبهم‌سازی و زنجیره"), `${group(
          options("quick_reconnect", t("Quick reconnect", "اتصال دوبارهٔ سریع"), tf),
          options("noize", t("Obfuscation", "مبهم‌سازی"), ["auto", ...AETHER_NOIZE_PROFILES.filter((value) => value !== "auto")]),
          options("fragment", t("Engine Fragmentation", "فرگمنت هسته"), tf),
          options("exit_node", t("Exit node", "گره خروجی"), AETHER_EXIT_NODES, { disabledValues: known && !custom ? ["custom"] : [] }),
          options("psiphon", "Psiphon", AETHER_PSIPHON_REGIONS), options("tor", "Tor", tf),
          options("dial_mode", "exit-node dialMode", [["", t("Engine default", "پیش‌فرض هسته")], ...AETHER_DIAL_MODES.filter(Boolean)], { disabled: known && !dial }),
          field("aether_finalmask", "exit-node finalMask", `<textarea ${attrs("aether_finalmask")} maxlength="4096" rows="3" dir="ltr" spellcheck="false"${known && !mask ? " disabled" : ""}>${html(chosen("finalmask"))}</textarea>`))}
          ${known && (!dial || !mask || !custom) ? note(t("This binary does not advertise all custom exit-node options. Unsupported controls are disabled and their flags are not sent.", "این فایل اجرایی همهٔ گزینه‌های خروجی سفارشی را ندارد. کنترل‌های پشتیبانی‌نشده غیرفعال هستند.")) : ""}`)}
        ${actions(save, button("activate", profileLocked ? t("Use saved Aether", "استفاده از Aether ذخیره‌شده") : t("Save and use Aether", "ذخیره و استفاده از Aether"), { disabled: !writable }),
          test(t("Test Aether Route", "آزمون مسیر Aether")), button("clear", t("Clear Aether Settings", "پاک کردن تنظیمات Aether"), { disabled: !writable || profileLocked }),
          button("preview", t("Update command preview", "تازه‌کردن پیش‌نمایش فرمان")))}`)}
        ${card(t("Aether command", "فرمان Aether"), `${command?.text ? `<pre dir="ltr">${html(command.text)}</pre>` : note(t("No valid command for the selected settings and executable.", "برای این تنظیمات و فایل اجرایی فرمان معتبری وجود ندارد."))}
          ${command?.error ? note(html(command.error)) : ""}${note(t("Refresh after editing to preview the draft. The state path and mask are redacted; app child mode allocates its actual port at launch.", "پس از ویرایش، پیش‌نمایش را تازه کنید. مسیر وضعیت و ماسک پنهان‌اند و درگاه حالت فرزند هنگام اجرا تعیین می‌شود."))}
          ${cli?.style ? badge(`${t("CLI style:", "سبک خط فرمان:")} ${code(cli.style)}${found && !known ? ` (${t("not confirmed", "تأیید نشده")})` : ""}`) : ""}`)}
        ${card(t("WARP enrollment", "ثبت‌نام WARP"), `${warpStatus}${cfg.aetherSocksPort ? note(`${t("Restart the managed unit to load changed keys:", "برای خواندن کلیدهای جدید، سرویس را دوباره راه‌اندازی کنید:")} ${code("sudo systemctl restart tunnelgosha-aether.service")}`) : ""}${warpForm}`)}`;
      break;
    }
  }
  const feedback = report ? card(t("Outbound test result", "نتیجهٔ آزمون مسیر خروجی"), `<p role="status">${badge(report.ok ?
    (report.tls ? t("Verified TLS", "TLS تأییدشده") : t("Connected (HTTP fixture)", "متصل (آزمون HTTP)")) : t("Route test failed", "آزمون مسیر ناموفق بود"), report.ok)}
    ${label(report.mode)} · ${html(report.ms)} ms ${report.reason ? `· ${html(report.reason)}` : ""}</p>`) : "";
  return `${tablist}${unsaved ? `<p class="muted" role="status">${t("Unsaved draft. The active route is unchanged.", "پیش‌نویس ذخیره نشده است. مسیر فعال تغییر نکرده است.")} ${link("outbound", t("Discard draft", "لغو پیش‌نویس"), { mode })}</p>` : ""}
    ${message ? `<p class="outbound-block" role="status">${t(...message)}</p>` : ""}${feedback}
    ${profileLocked && ["reality", "aether"].includes(mode) ? note(t("Managed route tests use the saved service. Draft settings cannot restart it from this panel.", "آزمون مسیر مدیریت‌شده از سرویس ذخیره‌شده استفاده می‌کند؛ پیش‌نویس نمی‌تواند سرویس را از پنل راه‌اندازی کند.")) : ""}${content}`;
}
