import { isIP } from "node:net";

export const SCANNER_CSS = `
.scan-launch,.scan-panel .scan-button{display:inline-flex;align-items:center;justify-content:center;gap:.48rem;min-block-size:44px;padding:.5rem 1rem;border:1px solid transparent;border-radius:11px;font:inherit;font-size:.86rem;font-weight:700;text-decoration:none;text-align:center;cursor:pointer;transition:background .18s ease,border-color .18s ease,box-shadow .18s ease,transform .15s ease}
.scan-launch,.scan-panel .scan-primary{color:#23131d;background:linear-gradient(125deg,#fde68a 0%,#fdba74 52%,#fb928e 100%);border-color:rgba(254,215,170,.72);box-shadow:0 6px 20px rgba(251,146,60,.24),inset 0 1px 0 rgba(255,255,255,.45)}
.scan-launch{flex:0 0 auto;white-space:nowrap;align-self:stretch;margin:0;padding-inline:.95rem}
.scan-launch:hover,.scan-panel .scan-primary:not(:disabled):hover{color:#1f1019;transform:translateY(-1px);box-shadow:0 0 0 3px rgba(253,186,116,.24),0 10px 24px rgba(251,146,60,.34)}
.scan-launch:active,.scan-panel .scan-primary:not(:disabled):active{transform:translateY(0)}
.scan-launch::before{content:"";inline-size:.95rem;block-size:.95rem;flex:none;border:1.6px solid currentColor;border-radius:50%;background:radial-gradient(circle,currentColor 20%,transparent 26%),linear-gradient(currentColor,currentColor) center/1.2px 100% no-repeat,linear-gradient(currentColor,currentColor) center/100% 1.2px no-repeat}
.scan-overlay{position:fixed;inset:0;z-index:100;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center;padding:clamp(.75rem,3vw,2rem);background:rgba(4,8,20,.82);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
body:has(>.scan-overlay){overflow:hidden}
.scan-panel,.scan-panel *,.scan-panel *::before,.scan-panel *::after{box-sizing:border-box}
.scan-panel{--scan-surface:rgba(20,30,52,.82);--scan-deep:rgba(9,15,31,.88);--scan-line:rgba(148,163,184,.22);--scan-muted:#a8b8d0;--scan-accent:#fcd39d;--scan-good:#6ee7b7;display:flex;flex-direction:column;inline-size:min(100%,66rem);max-block-size:100%;min-block-size:0;overflow:hidden;color:#f4f7fe;background:linear-gradient(180deg,rgba(17,25,44,.97),rgba(11,17,33,.98));border:1px solid rgba(148,163,184,.28);border-radius:22px;box-shadow:0 28px 90px rgba(0,0,0,.72),inset 0 1px 0 rgba(255,255,255,.1);color-scheme:dark;line-height:1.55;text-align:start}
.scan-panel[dir=rtl]{font-family:Tahoma,system-ui,sans-serif}
.scan-head{--scan-glow:15%;flex:none;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.75rem;padding:1.05rem clamp(.95rem,3vw,1.6rem);border-block-start:3px solid #fdba74;border-block-end:1px solid var(--scan-line);background:radial-gradient(ellipse at var(--scan-glow) 0,rgba(251,146,60,.16) 0,transparent 72%),radial-gradient(ellipse at 85% 0,rgba(56,189,248,.12) 0,transparent 68%),rgba(22,31,52,.92)}
.scan-panel[dir=rtl] .scan-head{--scan-glow:85%}
.scan-brand{display:flex;align-items:center;gap:.8rem;min-inline-size:0}
.scan-mark,.scan-nav-icon{position:relative;display:grid;flex:none;place-items:center;inline-size:2.75rem;block-size:2.75rem;border:1px solid rgba(253,186,116,.38);border-radius:13px;color:var(--scan-accent);background:linear-gradient(145deg,rgba(251,146,60,.18),rgba(30,41,59,.75));box-shadow:inset 0 1px 0 rgba(255,255,255,.12)}
.scan-mark::before,.scan-nav-icon.is-clean::before{content:"";inline-size:55%;block-size:55%;border:1.5px solid currentColor;border-radius:50%;background:radial-gradient(circle,currentColor 18%,transparent 24%),linear-gradient(currentColor,currentColor) center/1px 100% no-repeat,linear-gradient(currentColor,currentColor) center/100% 1px no-repeat}
.scan-kicker{margin:0 0 .14rem;color:var(--scan-accent);font-size:.72rem;font-weight:700;text-transform:uppercase;opacity:.92}
.scan-panel[dir=ltr] :is(.scan-kicker,.scan-rail-title){letter-spacing:.12em}
.scan-panel :where(h2,h3,p,form){margin:0}
.scan-panel .scan-kicker{margin-block-end:.14rem}
.scan-panel h2{font-size:clamp(1.28rem,3.2vw,1.85rem);line-height:1.2;font-weight:800;letter-spacing:-.01em;outline:none;border:0;box-shadow:none}
.scan-panel #scan-title:focus,.scan-panel #scan-title:focus-visible{outline:none;border:0;box-shadow:none}
.scan-panel h3{font-size:1.02rem;line-height:1.4}
.scan-panel .scan-button{color:#e9effd;background-color:rgba(36,47,69,.82);border-color:rgba(148,163,184,.3)}
.scan-panel .scan-button:not(.scan-primary,:disabled):hover{background-color:rgba(51,65,92,.92);border-color:rgba(148,163,184,.55);transform:translateY(-1px)}
.scan-panel .scan-primary{color:#23131d;border-color:rgba(254,215,170,.72)}
.scan-panel .scan-danger{color:#fecdd3;border-color:rgba(244,63,94,.45);background-color:rgba(136,19,55,.45)}
.scan-panel .scan-button:disabled{color:#94a3b8;background:rgba(30,41,59,.55);border-color:var(--scan-line);box-shadow:none;cursor:not-allowed;transform:none}
.scan-panel .scan-close{white-space:nowrap}
.scan-panel .scan-close span{font-size:1.22em;line-height:1}
.scan-launch:focus-visible,.scan-panel :is(a,button,input,select,textarea,summary,.scan-body,.scan-table):focus-visible{outline:2px solid #38bdf8;outline-offset:2px}
.scan-layout{display:grid;grid-template-columns:clamp(12.5rem,23vw,14.5rem) minmax(0,1fr);grid-template-rows:minmax(0,1fr);flex:1 1 auto;min-block-size:0}
.scan-rail{min-inline-size:0;overflow:auto;padding:1.1rem .85rem;overscroll-behavior:contain;border-inline-end:1px solid var(--scan-line);background:rgba(8,14,28,.75)}
.scan-rail-title{padding-inline:.35rem;color:var(--scan-muted);font-size:.72rem;font-weight:750;text-transform:uppercase}
.scan-rail-note{display:block;margin-block-start:1rem;padding:.8rem .35rem 0;border-block-start:1px solid var(--scan-line);color:var(--scan-muted);font-size:.78rem}
.scan-nav{display:grid;grid-auto-rows:1fr;gap:.55rem;margin-block-start:.55rem}
.scan-nav-link{display:grid;grid-template-columns:auto minmax(0,1fr);align-content:start;align-items:center;gap:.28rem .58rem;min-inline-size:0;min-block-size:44px;padding:.68rem .65rem;border:1px solid rgba(148,163,184,.2);border-inline-start:3px solid rgba(148,163,184,.28);border-radius:12px;color:#e9effd;background:rgba(20,30,52,.65);text-decoration:none;transition:background-color .16s,border-color .16s,transform .15s}
.scan-nav-link:hover{color:#fff;border-color:rgba(148,163,184,.48);background:rgba(30,41,66,.85);transform:translateY(-1px)}
.scan-nav-link[aria-current=page]{color:#fff4e2;border-color:rgba(253,186,116,.5);border-inline-start-color:var(--scan-accent);background:linear-gradient(135deg,rgba(251,146,60,.16),rgba(30,41,59,.88))}
.scan-nav-icon{grid-row:1/span 2;inline-size:1.9rem;block-size:1.9rem;border-radius:9px;border-color:rgba(148,163,184,.28);color:#93c5fd;background:rgba(15,23,42,.8)}
.scan-nav-link[aria-current=page] .scan-nav-icon{color:var(--scan-accent);border-color:rgba(253,186,116,.45);background:rgba(251,146,60,.18)}
.scan-nav-icon.is-dns::before{content:"";inline-size:.85rem;block-size:.22rem;border:1px solid currentColor;border-radius:2px;box-shadow:0 -.33rem 0 -.055rem currentColor,0 .33rem 0 -.055rem currentColor}
.scan-nav-link strong{font-size:.92rem;line-height:1.3;overflow-wrap:anywhere}
.scan-nav-link small{color:var(--scan-muted);font-size:.73rem;line-height:1.3}
.scan-nav-link .scan-badge{grid-column:2;justify-self:start}
.scan-body{min-inline-size:0;min-block-size:0;overflow:auto;overscroll-behavior:contain;padding:1.05rem clamp(.95rem,3vw,1.6rem) 1.4rem}
.scan-body>*+*,.scan-section>*+*{margin-block-start:.9rem}
.scan-panel :is(.scan-body,.scan-table):focus-visible{outline-offset:-3px}
.scan-panel :is(.scan-rail,.scan-body,.scan-table,textarea){scrollbar-width:thin;scrollbar-color:#475569 rgba(15,23,42,.6)}
.scan-panel ::-webkit-scrollbar{width:8px;height:8px}
.scan-panel ::-webkit-scrollbar-track{background:rgba(15,23,42,.55)}
.scan-panel ::-webkit-scrollbar-thumb{background:rgba(148,163,184,.38);border-radius:9px}
.scan-panel ::-webkit-scrollbar-thumb:hover{background:rgba(148,163,184,.58)}
.scan-intro{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);align-items:start;gap:.6rem 1.05rem;padding-block-end:.9rem;border-block-end:1px solid var(--scan-line)}
.scan-panel .scan-intro h3{font-size:clamp(1.22rem,2.5vw,1.52rem);line-height:1.25}
.scan-intro .scan-hint{margin-block-start:.28rem}
.scan-target{display:grid;gap:.2rem;min-inline-size:0;max-inline-size:18rem;justify-self:end;color:var(--scan-muted);font-size:.78rem}
.scan-panel code{color:#7dd3fc;font-family:ui-monospace,Consolas,monospace;overflow-wrap:anywhere}
.scan-target code{display:block;padding:.24rem .58rem;border:1px solid var(--scan-line);border-radius:8px;background:var(--scan-deep)}
.scan-note{padding:.72rem .9rem;border:1px solid var(--scan-line);border-inline-start:3px solid #38bdf8;border-radius:11px;color:#e4edff;background:var(--scan-surface);font-size:.87rem}
.scan-warning{color:#ffebc8;background:rgba(120,53,15,.36);border-color:rgba(251,191,36,.35);border-inline-start-color:var(--scan-accent)}
.scan-note>strong{display:block;margin-block-end:.16rem}
.scan-note .scan-button{margin-block-start:.55rem}
.scan-controls{display:flex;flex-wrap:wrap;align-items:center;gap:.55rem}
.scan-heading{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.45rem}
.scan-badge{display:inline-block;padding:.15rem .56rem;border:1px solid rgba(148,163,184,.32);border-radius:999px;color:#d9e4fa;background:rgba(30,41,59,.75);font-size:.74rem;font-weight:700;line-height:1.35}
.scan-badge.is-verified,.scan-badge.is-done{color:var(--scan-good);border-color:rgba(52,211,153,.42);background:rgba(6,78,59,.45)}
.scan-badge.is-failed,.scan-badge.is-error{color:#fecdd3;border-color:rgba(244,63,94,.42);background:rgba(136,19,55,.42)}
.scan-badge.is-running,.scan-badge.is-answered{color:#fde68a;border-color:rgba(245,158,11,.42);background:rgba(120,53,15,.42)}
.scan-subline{display:flex;flex-wrap:wrap;gap:.36rem .48rem}
.scan-chip{padding:.18rem .52rem;border:1px solid var(--scan-line);border-radius:7px;color:var(--scan-muted);background:var(--scan-deep);font-size:.77rem}
.scan-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.65rem}
.scan-metrics.is-single{grid-template-columns:minmax(0,1fr)}
.scan-count{padding:.7rem .82rem;background:var(--scan-deep);border:1px solid var(--scan-line);border-radius:13px}
.scan-count div{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:.15rem .55rem;margin-block-end:.42rem;color:var(--scan-muted);font-size:.84rem}
.scan-count b{color:#edf6ff;font-variant-numeric:tabular-nums}
.scan-count :is(progress,.scan-track){display:block;appearance:none;inline-size:100%;block-size:.5rem;overflow:hidden;border:0;border-radius:99px;background:rgba(30,41,59,.85);color:#34d399}
.scan-count progress::-webkit-progress-bar{background:rgba(30,41,59,.85)}
.scan-count progress:indeterminate{background:repeating-linear-gradient(135deg,#1e293b 0 7px,#334155 7px 14px)}
.scan-count progress:indeterminate::-webkit-progress-bar{background:inherit}
.scan-count progress::-webkit-progress-value{border-radius:99px;background:linear-gradient(90deg,#38bdf8,#34d399)}
.scan-count progress::-moz-progress-bar{border-radius:99px;background:linear-gradient(90deg,#38bdf8,#34d399)}
.scan-settings,.scan-source{min-inline-size:0;margin:0;padding:0;border:0}
.scan-settings{padding:.9rem 1rem 1.05rem;border:1px solid var(--scan-line);border-radius:15px;background:var(--scan-surface)}
.scan-settings>legend{padding-inline:.45rem;color:#fde68a;font-weight:700;font-size:.9rem}
.scan-source>legend{padding:0;margin-block-end:.4rem;font-size:.86rem;font-weight:700}
.scan-panel .scan-hint{color:var(--scan-muted);font-size:.82rem}
.scan-settings>*+*{margin-block-start:.8rem}
.scan-start-options,.scan-inputs,.scan-source-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.7rem}
.scan-start-options{align-items:start}
.scan-field{display:grid;align-content:start;gap:.32rem;min-inline-size:0}
.scan-field label{font-size:.86rem;font-weight:700;color:#e2e8f0}
.scan-select{position:relative}
.scan-select::after{content:"";position:absolute;inset-block-start:calc(50% - .3rem);inset-inline-end:.95rem;inline-size:.46rem;block-size:.46rem;border:solid var(--scan-accent);border-width:0 2px 2px 0;transform:rotate(45deg);pointer-events:none}
.scan-panel :is(select,textarea){display:block;inline-size:100%;margin:0;padding:.56rem .78rem;border:1px solid rgba(148,163,184,.3);border-radius:11px;background:var(--scan-deep);color:#eef5ff;font:inherit;font-size:.92rem;transition:border-color .16s,box-shadow .16s}
.scan-panel :is(select,textarea):hover:not(:disabled){border-color:rgba(148,163,184,.52)}
.scan-panel :is(select,textarea):focus{outline:none;border-color:#38bdf8;box-shadow:0 0 0 3px rgba(56,189,248,.22)}
.scan-panel select{appearance:none;min-block-size:44px;padding-inline-end:2.2rem}
.scan-panel textarea{min-block-size:4.6rem;resize:vertical;font-family:ui-monospace,Consolas,monospace;font-size:.84rem}
.scan-panel textarea::placeholder{color:#64748b;opacity:1}
.scan-source-card,.scan-check{display:flex;align-items:center;gap:.55rem;min-inline-size:0;min-block-size:44px;font-size:.86rem;font-weight:650;cursor:pointer;transition:border-color .16s,background .16s}
.scan-check{align-self:end;padding:.4rem .65rem;border:1px solid rgba(148,163,184,.24);border-radius:11px;background:var(--scan-deep)}
.scan-check:hover,.scan-check:has(input:checked){border-color:rgba(253,186,116,.5);background:rgba(251,146,60,.1)}
.scan-source-card{padding:.6rem .72rem;border:1px solid rgba(148,163,184,.28);border-radius:11px;background:var(--scan-deep)}
.scan-source-card:hover,.scan-source-card:has(input:checked){border-color:rgba(253,186,116,.6);background:rgba(251,146,60,.12)}
.scan-source-card:has(input:disabled){border-color:var(--scan-line);background:var(--scan-deep);color:var(--scan-muted);cursor:not-allowed}
.scan-source-card small{display:block;margin-block-start:.12rem;color:var(--scan-muted);font-size:.73rem;font-weight:400}
.scan-panel :is(.scan-check,.scan-source-card) input{display:grid;place-items:center;appearance:none;flex:none;inline-size:1.2rem;block-size:1.2rem;margin:0;border:1.5px solid rgba(148,163,184,.55);border-radius:6px;background:var(--scan-deep);cursor:inherit;transition:background .15s,border-color .15s}
.scan-panel .scan-source-card input{border-radius:50%}
.scan-panel :is(.scan-check,.scan-source-card) input:checked{background:#fdba74;border-color:#fdba74}
.scan-panel .scan-check input:checked::before{content:"";inline-size:.38rem;block-size:.64rem;border:solid #23131d;border-width:0 2px 2px 0;transform:translateY(-1px) rotate(45deg)}
.scan-panel .scan-source-card input:checked::before{content:"";inline-size:.46rem;block-size:.46rem;border-radius:50%;background:#23131d}
.scan-panel :is(select,textarea,.scan-check input,.scan-source-card input):disabled{opacity:.65;cursor:not-allowed}
.scan-settings:has(#scan-source-manual:checked) .scan-cloudflare-only{display:none}
.scan-import{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.45rem .85rem;padding:.75rem .9rem;border:1px solid rgba(52,211,153,.35);border-radius:13px;background:linear-gradient(125deg,rgba(6,78,59,.42),rgba(15,23,42,.82))}
.scan-import strong{display:block;margin-block-end:.1rem}
.scan-table{max-block-size:23rem;overflow:auto;overscroll-behavior-inline:contain;scroll-padding-block:3.2rem .75rem;border:1px solid var(--scan-line);border-radius:12px;background:var(--scan-deep)}
.scan-panel .scan-table table{inline-size:100%;margin:0;border-collapse:collapse;font-size:.84rem}
.scan-panel .scan-table :is(th,td){padding:.58rem .7rem;border-block-end:1px solid rgba(148,163,184,.14);text-align:start;vertical-align:middle}
.scan-panel .scan-table thead th{position:sticky;inset-block-start:0;z-index:1;background:#1a253b;color:#e0eaff;font-size:.78rem}
.scan-table tbody tr:nth-child(even){background:rgba(30,41,59,.35)}
.scan-panel .scan-table tbody tr:last-child>*{border-block-end:0}
.scan-panel .scan-table tbody th{min-inline-size:8.5rem;font-weight:650}
.scan-table :is(code,small){display:block}
.scan-table small{color:var(--scan-muted);font-size:.78rem;font-weight:400}
.scan-table .scan-number{font-variant-numeric:tabular-nums}
.scan-panel .scan-pick{white-space:nowrap;font-size:.8rem;padding-inline:.65rem}
.scan-results,.scan-results form{display:grid;grid-template-columns:minmax(0,1fr);gap:.72rem}
.scan-details>summary{display:flex;align-items:center;justify-content:space-between;gap:.65rem;min-block-size:44px;padding:.52rem .88rem;border:1px solid rgba(148,163,184,.28);border-radius:11px;background:rgba(30,41,59,.72);color:#e9effd;font-weight:700;cursor:pointer;list-style:none;transition:background .15s}
.scan-details>summary:hover{background:rgba(51,65,85,.82)}
.scan-details>summary::-webkit-details-marker{display:none}
.scan-details>summary::after{content:"";flex:none;inline-size:.48rem;block-size:.48rem;margin-inline:.15rem;border:solid var(--scan-accent);border-width:0 2px 2px 0;transform:translateY(-.12rem) rotate(45deg)}
.scan-details[open]>summary::after{transform:translateY(.12rem) rotate(225deg)}
.scan-details>summary .scan-badge{margin-inline-start:auto}
.scan-panel .scan-details[open]>:not(summary){margin-block-start:.65rem}
@media(max-width:47rem){.scan-layout{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}.scan-rail{overflow:visible;padding:.58rem clamp(.9rem,3vw,1.55rem);border-inline-end:0;border-block-end:1px solid var(--scan-line)}.scan-rail-title,.scan-rail-note,.scan-nav-link small{display:none}.scan-nav{grid-template-columns:repeat(2,minmax(0,1fr));margin:0}.scan-nav-link{align-content:center;gap:.21rem .52rem;padding:.45rem .55rem}}
@media(max-width:34rem){.scan-overlay{padding:0}.scan-panel{block-size:100%;inline-size:100%;border:0;border-radius:0}.scan-head{padding-block:.7rem}.scan-mark{inline-size:2.2rem;block-size:2.2rem;border-radius:10px}.scan-body{padding-block-end:max(1rem,env(safe-area-inset-bottom))}.scan-intro,.scan-inputs,.scan-import{grid-template-columns:minmax(0,1fr)}.scan-target{justify-self:start;grid-template-columns:auto minmax(0,1fr);align-items:baseline;max-inline-size:100%}}
@media(max-width:24rem){.scan-panel .scan-close{padding-inline:.62rem}.scan-source-card{padding-inline:.45rem;gap:.32rem}.scan-start-options{grid-template-columns:minmax(0,1fr)}}
@media(prefers-reduced-motion:reduce){.scan-launch,.scan-panel :is(.scan-button,.scan-nav-link){transition:none}}
@media(forced-colors:active){.scan-overlay{background:Canvas}.scan-panel :is(.scan-check,.scan-source-card) input,.scan-panel select,.scan-count progress{appearance:auto}.scan-panel :is(.scan-check,.scan-source-card) input::before,.scan-select::after{display:none}.scan-nav-link[aria-current=page]{border-inline-start-color:Highlight}}
`;

const COPY = {
  en: {
    kicker: "Upstream diagnostics",
    title: "IP Scanner",
    close: "Close",
    content: "Scanner contents",
    navigation: "Scan mode",
    oneAtATime: "Only one scan runs at a time.",
    idle: "Not run",
    views: {
      dns: { title: "DNS servers", short: "Compare resolvers", intro: "Compare DNS and DoH resolvers for this upstream.", start: "Start DNS scan" },
      clean: { title: "Clean IPs", short: "Verify upstream access", intro: "Test only this exact upstream host over HTTPS or WebSocket. TLS alone does not count.", start: "Start Clean IP scan" }
    },
    target: "Upstream host",
    unknownHost: "Unavailable",
    proxy: "Verification follows the active outbound proxy route.",
    inputTitle: "Scan setup",
    dnsInputs: "System and configured resolvers are included. The scanner checks the upstream against up to 256 distinct answer IPs; DNS verification can include a TLS-only check.",
    publicOnly: "Added IPs must be public. DoH URLs must use HTTPS without credentials, queries, or fragments.",
    family: "Address family",
    auto: "Auto (IPv4 and IPv6)",
    catalog: "Include public resolver catalog",
    dnsInput: "Additional DNS servers",
    dnsHint: "Separate IPs with commas or spaces. A port may follow IPv4 or [IPv6].",
    dohInput: "Additional DoH resolvers",
    dohHint: "One HTTPS URL per line, optionally followed by a space and a bootstrap IP.",
    source: "Candidate source",
    sources: { cloudflare: "Cloudflare ranges", manual: "Manual IPs" },
    cloudflareOn: "Sample published ranges",
    cloudflareOff: "Unavailable for this upstream",
    manualSource: "Use public IPs or the configured pool",
    samples: "Samples per prefix",
    coverage: "Every published prefix in the selected families is sampled, not every individual IP.",
    snapshotHint: "A saved snapshot is used if the live list is unavailable.",
    noDeadline: "There is no fixed overall timeout.",
    ipsInput: "Additional public IPs (optional)",
    ipsHint: "Separate IPs with commas or spaces. Manual scans also use the configured pin and pool when available.",
    newScan: "Start a new scan",
    needHttps: "Scanning requires an HTTPS upstream.",
    progress: "Scan progress",
    dnsProgress: "Resolvers checked",
    answerProgress: "Answer IPs checked",
    ipProgress: "IPs checked",
    planningRanges: "Loading the Cloudflare range list…",
    planningManual: "Preparing candidate IPs…",
    keepOpen: "Keep this page open. Do not close the scanner or manually refresh while the scan is running.",
    updates: "The browser updates progress automatically every few seconds.",
    paused: "Automatic updates are paused. Use Check progress to see the latest results.",
    pause: "Pause auto-update",
    check: "Check progress",
    resume: "Resume auto-update",
    cancel: "Cancel scan",
    cancelled: "The scan was stopped. Partial results cannot be imported.",
    error: "The scan did not finish. Partial results cannot be imported.",
    truncated: "Some candidates were not tested because the scan reached its limit.",
    catalogSkipped: "Public resolvers were skipped because the upstream is an IP address or a local-only hostname.",
    otherBusy: "A scan is running in the other view. Wait for it to finish or cancel it before starting another.",
    viewRunning: "View running scan",
    importTitle: "Prefill DNS settings",
    importHint: "This fills the settings form only. Review and save the form to apply changes.",
    imports: { pool: "Prefill IP pool", dns: "Prefill DNS", doh: "Prefill DoH" },
    pick: "Use",
    resolverResults: "Resolver results",
    ipResults: "Candidate IP results",
    originNote: "DoH results show only the origin and any known bootstrap IP.",
    noVerified: "No verified results.",
    noVerifiedYet: "No verified results yet.",
    unverified: "Unverified results",
    unfinished: "Unverified and pending results",
    ranges: "Cloudflare range report",
    prefixes: "Prefixes",
    prefix: "IP prefix",
    completed: "Checked",
    total: "Total samples",
    rangeSource: "Source",
    provenance: { live: "Live manifest", snapshot: "Snapshot" },
    resolver: "Resolver",
    address: "Address",
    status: "Status",
    families: "Address families",
    answers: "Answers",
    verified: "Verified",
    verification: "Verified with",
    latency: "Time (ms)",
    import: "Prefill",
    stale: "These results can no longer be imported. Start a new scan for current results.",
    states: { running: "Running", done: "Complete", cancelled: "Cancelled", error: "Failed" },
    statuses: { pending: "Pending", answered: "Answered", verified: "Verified", failed: "Failed" },
    kinds: { system: "System DNS", dns: "DNS", doh: "DoH" },
    providers: { "Configured DNS": "Configured DNS", "Configured DoH": "Configured DoH", "Manual DNS": "Manual DNS", "Manual DoH": "Manual DoH" },
    messages: {
      invalid: "The request was rejected. Check the scan options and public IP inputs.",
      csrf: "The form could not be verified. Try again with the current form.",
      busy: "A scan is already running. Wait for it to finish or cancel it first.",
      expired: "These scan results are no longer available. Start a new scan for current results."
    }
  },
  fa: {
    kicker: "عیب‌یابی بالادست",
    title: "اسکنر آی‌پی",
    close: "بستن",
    content: "محتوای اسکنر",
    navigation: "نوع اسکن",
    oneAtATime: "هر بار فقط یک اسکن اجرا می‌شود.",
    idle: "اجرا نشده",
    views: {
      dns: { title: "سرورهای DNS", short: "مقایسهٔ حل‌کننده‌ها", intro: "حل‌کننده‌های DNS و DoH را برای این میزبان بالادست مقایسه کنید.", start: "شروع اسکن DNS" },
      clean: { title: "آی‌پی‌های تمیز", short: "بررسی اتصال به بالادست", intro: "فقط همین میزبان بالادست با HTTPS یا WebSocket بررسی می‌شود. TLS به‌تنهایی کافی نیست.", start: "شروع اسکن آی‌پی تمیز" }
    },
    target: "میزبان بالادست",
    unknownHost: "در دسترس نیست",
    proxy: "بررسی اتصال از مسیر پروکسی خروجی فعال انجام می‌شود.",
    inputTitle: "تنظیمات اسکن",
    dnsInputs: "حل‌کننده‌های سیستم و تنظیم‌شده بررسی می‌شوند. اسکنر اتصال به بالادست را با حداکثر ۲۵۶ آی‌پی متفاوت از پاسخ‌ها می‌سنجد. بررسی DNS ممکن است فقط با TLS انجام شود.",
    publicOnly: "آی‌پی‌های افزوده‌شده باید عمومی باشند. نشانی‌های DoH باید HTTPS و بدون اطلاعات ورود، پارامتر پرس‌وجو یا بخش پس از # باشند.",
    family: "نسخه آی‌پی",
    auto: "خودکار (IPv4 و IPv6)",
    catalog: "استفاده از فهرست حل‌کننده‌های عمومی",
    dnsInput: "سرورهای DNS اضافی",
    dnsHint: "آی‌پی‌ها را با ویرگول یا فاصله جدا کنید. شمارهٔ درگاه می‌تواند پس از IPv4 یا [IPv6] بیاید.",
    dohInput: "حل‌کننده‌های DoH اضافی",
    dohHint: "در هر خط یک نشانی HTTPS وارد کنید. آی‌پی اتصال اولیه را می‌توانید پس از یک فاصله بنویسید.",
    source: "منبع آی‌پی‌ها",
    sources: { cloudflare: "بازه‌های کلودفلر", manual: "آی‌پی‌های دستی" },
    cloudflareOn: "نمونه‌برداری از بازه‌های منتشرشده",
    cloudflareOff: "برای این میزبان در دسترس نیست",
    manualSource: "آی‌پی عمومی یا فهرست تنظیم‌شده",
    samples: "تعداد نمونه در هر بازه",
    coverage: "از هر بازهٔ منتشرشده در نسخه‌های آی‌پی انتخاب‌شده نمونه گرفته می‌شود، نه از تک‌تک آی‌پی‌ها.",
    snapshotHint: "اگر فهرست زنده در دسترس نباشد، نسخهٔ ذخیره‌شده به کار می‌رود.",
    noDeadline: "اسکن سقف زمانی کلی و ثابتی ندارد.",
    ipsInput: "آی‌پی‌های عمومی اضافی (اختیاری)",
    ipsHint: "آی‌پی‌ها را با ویرگول یا فاصله جدا کنید. اسکن دستی آی‌پی ثابت و فهرست تنظیم‌شده را هم بررسی می‌کند.",
    newScan: "شروع اسکن جدید",
    needHttps: "برای شروع اسکن، بالادست باید از HTTPS استفاده کند.",
    progress: "پیشرفت اسکن",
    dnsProgress: "حل‌کننده‌های بررسی‌شده",
    answerProgress: "آی‌پی‌های بررسی‌شده از پاسخ‌ها",
    ipProgress: "آی‌پی‌های بررسی‌شده",
    planningRanges: "در حال دریافت فهرست بازه‌های کلودفلر…",
    planningManual: "در حال آماده‌سازی آی‌پی‌ها…",
    keepOpen: "این صفحه را باز نگه دارید. تا پایان اسکن، اسکنر را نبندید و صفحه را دستی بازخوانی نکنید.",
    updates: "مرورگر هر چند ثانیه پیشرفت را خودکار به‌روز می‌کند.",
    paused: "به‌روزرسانی خودکار متوقف است. برای دیدن آخرین نتایج، «بررسی پیشرفت» را انتخاب کنید.",
    pause: "توقف به‌روزرسانی خودکار",
    check: "بررسی پیشرفت",
    resume: "ادامه به‌روزرسانی خودکار",
    cancel: "لغو اسکن",
    cancelled: "اسکن متوقف شد. نتایج ناقص را نمی‌توان وارد کرد.",
    error: "اسکن کامل نشد. نتایج ناقص را نمی‌توان وارد کرد.",
    truncated: "اسکن به سقف ظرفیت رسید. بعضی از گزینه‌ها بررسی نشدند.",
    catalogSkipped: "چون بالادست یک آی‌پی یا نام میزبان محلی است، حل‌کننده‌های عمومی بررسی نشدند.",
    otherBusy: "در بخش دیگر اسکن در حال اجراست. برای شروع اسکن جدید، منتظر پایان آن بمانید یا لغوش کنید.",
    viewRunning: "دیدن اسکن در حال اجرا",
    importTitle: "پر کردن فرم تنظیمات DNS",
    importHint: "فقط فرم تنظیمات پر می‌شود. برای اعمال تغییرات، فرم را بررسی و ذخیره کنید.",
    imports: { pool: "پر کردن فهرست آی‌پی", dns: "پر کردن DNS", doh: "پر کردن DoH" },
    pick: "انتخاب",
    resolverResults: "نتایج حل‌کننده‌ها",
    ipResults: "نتایج آی‌پی‌های پیشنهادی",
    originNote: "برای DoH فقط پروتکل، میزبان، درگاه و آی‌پی اتصال اولیه (در صورت مشخص بودن) نمایش داده می‌شود.",
    noVerified: "نتیجهٔ تأییدشده‌ای وجود ندارد.",
    noVerifiedYet: "هنوز نتیجه‌ای تأیید نشده است.",
    unverified: "نتایج تأییدنشده",
    unfinished: "نتایج تأییدنشده و در انتظار",
    ranges: "گزارش بازه‌های کلودفلر",
    prefixes: "بازه‌ها",
    prefix: "بازهٔ آی‌پی",
    completed: "بررسی‌شده",
    total: "کل نمونه‌ها",
    rangeSource: "منبع",
    provenance: { live: "فهرست زنده", snapshot: "نسخهٔ ذخیره‌شده" },
    resolver: "حل‌کننده",
    address: "نشانی",
    status: "وضعیت",
    families: "نسخه‌های آی‌پی",
    answers: "پاسخ‌ها",
    verified: "تأییدشده",
    verification: "روش تأیید",
    latency: "زمان (میلی‌ثانیه)",
    import: "پر کردن فرم",
    stale: "این نتایج را دیگر نمی‌توان وارد کرد. برای دریافت نتایج تازه، اسکن جدیدی شروع کنید.",
    states: { running: "در حال اسکن", done: "کامل شد", cancelled: "لغو شد", error: "ناموفق" },
    statuses: { pending: "در انتظار", answered: "پاسخ داد", verified: "تأییدشده", failed: "ناموفق" },
    kinds: { system: "DNS سیستم", dns: "DNS", doh: "DoH" },
    providers: { "Configured DNS": "DNS تنظیم‌شده", "Configured DoH": "DoH تنظیم‌شده", "Manual DNS": "DNS دستی", "Manual DoH": "DoH دستی" },
    messages: {
      invalid: "درخواست پذیرفته نشد. گزینه‌های اسکن و آی‌پی‌های عمومی واردشده را بررسی کنید.",
      csrf: "فرم تأیید نشد. دوباره از همین فرم استفاده کنید.",
      busy: "اسکن دیگری در حال اجراست. صبر کنید کامل شود یا ابتدا آن را لغو کنید.",
      expired: "این نتایج اسکن دیگر در دسترس نیستند. برای دریافت نتایج تازه، اسکن جدیدی شروع کنید."
    }
  }
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function displayEndpoint({ kind, endpoint }) {
  if (typeof endpoint !== "string") return "";
  if (kind === "dns") {
    const port = /^(?:\[([a-f0-9:.]+)\]|([\d.]+)):(\d{1,5})$/i.exec(endpoint);
    return isIP(endpoint) || (port && isIP(port[1] || port[2]) && +port[3] > 0 && +port[3] <= 65535) ? endpoint : "";
  }
  if (kind !== "doh") return "";
  try {
    const [value, pin = ""] = endpoint.split(" @ ");
    const url = new URL(value);
    // A DoH path may contain an account token as well as the query or userinfo.
    return url.protocol === "https:" ? `${url.origin}${isIP(pin) ? ` @ ${pin}` : ""}` : "";
  } catch (_) {
    return "";
  }
}

function cidrFamily(cidr) {
  const match = typeof cidr === "string" && /^([a-f0-9:.]+)\/(\d{1,3})$/i.exec(cidr);
  if (!match) return 0;
  const family = isIP(match[1]);
  return Number(match[2]) <= (family === 4 ? 32 : 128) ? family : 0;
}

const CLEAN_EVIDENCE = { https: "HTTPS", websocket: "WebSocket", "h2-mux": "h2-mux", "http-relay": "http-relay", bootstrap: "HTTPS" };
// Resolver labels are public catalog names or generic labels for configured/manual entries.
const PUBLIC_PROVIDERS = new Set([
  "Cloudflare", "Google Public DNS", "Quad9", "AdGuard DNS", "OpenDNS", "CleanBrowsing", "Control D", "DNS.SB",
  "Mullvad", "AliDNS", "Hurricane Electric", "Yandex DNS", "Shecan"
]);

export function renderScannerPanel({ lang, csrf, job, target, message, https, proxyActive, canImport, poll = true,
  tab, tabStates, busyTab, cloudflareAllowed = false, relayTransport = "ws" }) {
  const locale = lang === "fa" ? "fa" : "en";
  const fa = locale === "fa";
  const t = COPY[locale];
  const activeTab = tab === "clean" ? "clean" : "dns";
  const view = t.views[activeTab];
  const clean = activeTab === "clean";
  const state = Object.hasOwn(t.states, job?.state) ? job.state : "";
  const running = state === "running";
  const hasJobId = job?.id != null && job.id !== "";
  const importing = state === "done" && canImport && hasJobId;
  const otherBusy = (busyTab === "dns" || busyTab === "clean") && busyTab !== activeTab;
  const scannerUrl = (destination = activeTab, auto = poll) =>
    `?scanner=1${destination === "clean" ? "&amp;tab=clean" : ""}${auto ? "" : "&amp;poll=0"}${fa ? "&amp;lang=fa" : ""}`;
  const viewUrl = scannerUrl();
  const pauseUrl = scannerUrl(activeTab, false);
  const closeUrl = fa ? "?lang=fa#dns-settings" : "?#dns-settings";
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const count = (n) => Number.isSafeInteger(n) && n > 0 ? n : 0;
  const amount = (n) => format.format(count(n));
  const badge = (key, label = t.states[key] ?? t.statuses[key] ?? t.idle) => `<span class="scan-badge is-${key}">${label}</span>`;
  const nav = ["dns", "clean"].map((name) => {
    const latestState = name === busyTab ? "running" : (name === activeTab && state) || tabStates?.[name];
    const navState = Object.hasOwn(t.states, latestState) ? latestState : "idle";
    return `<a class="scan-nav-link" href="${scannerUrl(name)}"${name === activeTab ? ' aria-current="page"' : ""}>
      <span class="scan-nav-icon is-${name}" aria-hidden="true"></span><strong>${t.views[name].title}</strong>
      <small>${t.views[name].short}</small>${badge(navState)}
    </a>`;
  }).join("");

  const formFields = (action) => `<input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
    <input type="hidden" name="lang" value="${locale}">
    <input type="hidden" name="scan_action" value="${action}">
    ${action !== "start" ? `<input type="hidden" name="scan_job" value="${escapeHtml(job.id)}">` : ""}`;
  const textarea = (name, label, hint, example, extraHint = "") => `<div class="scan-field">
    <label for="scan-${name}">${label}</label>
    <textarea id="scan-${name}" name="scan_${name}" rows="2" dir="ltr" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="scan-${name}-hint${extraHint}" placeholder="${example}"></textarea>
    <small class="scan-hint" id="scan-${name}-hint">${hint}</small>
  </div>`;
  const select = (name, label, options, fieldClass = "") => `<div class="scan-field${fieldClass}">
    <label for="scan-${name}">${label}</label>
    <div class="scan-select"><select id="scan-${name}" name="scan_${name}">
      ${options.map(([value, text]) => `<option value="${value}">${text}</option>`).join("")}
    </select></div>
  </div>`;
  const familyInput = select("family", t.family, [["auto", t.auto], ["4", "IPv4"], ["6", "IPv6"]]);
  const source = (name, hint, attrs) => `<label class="scan-source-card">
    <input id="scan-source-${name}" type="radio" name="scan_source" value="${name}" aria-labelledby="scan-source-${name}-label" aria-describedby="scan-source-${name}-hint"${attrs}>
    <span><span id="scan-source-${name}-label">${t.sources[name]}</span><small id="scan-source-${name}-hint">${hint}</small></span>
  </label>`;

  const startForm = running || otherBusy ? "" : `<form method="POST" action="${viewUrl}">
    ${formFields("start")}
    <fieldset class="scan-settings"${https ? "" : " disabled aria-describedby=\"scan-need-https\""}>
      <legend>${t.inputTitle}</legend>
      ${clean ? `<fieldset class="scan-source"><legend>${t.source}</legend>
        <div class="scan-source-options">
          ${source("cloudflare", cloudflareAllowed ? t.cloudflareOn : t.cloudflareOff, cloudflareAllowed ? " checked" : " disabled")}
          ${source("manual", t.manualSource, cloudflareAllowed ? "" : " checked")}
        </div>
      </fieldset>
      <div class="scan-start-options">
        ${familyInput}
        ${select("samples", t.samples, [4, 12, 24].map((n) => [n, amount(n)]), " scan-cloudflare-only")}
      </div>
      <p class="scan-hint scan-cloudflare-only">${t.coverage} ${t.snapshotHint}</p>
      ${textarea("ips", t.ipsInput, t.ipsHint, "104.16.132.229, 2606:4700::6810:84e5")}
      <p class="scan-hint">${t.noDeadline}</p>` : `<p class="scan-hint">${t.dnsInputs}</p>
      <div class="scan-start-options">
        ${familyInput}
        <label class="scan-check"><input name="scan_catalog" type="checkbox" value="1" checked> ${t.catalog}</label>
      </div>
      <p class="scan-hint" id="scan-public-only">${t.publicOnly}</p>
      <div class="scan-inputs">
        ${textarea("dns", t.dnsInput, t.dnsHint, "1.1.1.1, [2606:4700:4700::1111]:53", " scan-public-only")}
        ${textarea("doh", t.dohInput, t.dohHint, "https://dns.google/dns-query 8.8.8.8", " scan-public-only")}
      </div>`}
      ${https ? `<p class="scan-note">${t.keepOpen}</p>` : `<p class="scan-note scan-warning" id="scan-need-https">${t.needHttps}</p>`}
      <div class="scan-controls"><button type="submit" class="scan-button scan-primary"${https ? "" : " disabled"}>${view.start}</button></div>
    </fieldset>
  </form>`;

  let progress = "";
  let results = "";
  let ranges = "";
  if (state) {
    const counter = (id, label, done, total, planning = false) => {
      done = count(done);
      total = count(total);
      return `<div class="scan-count">
        <div><span id="${id}">${label}</span>${planning ? "" : ` <b dir="ltr">${amount(done)} / ${amount(total)}</b>`}</div>
        ${planning ? `<progress aria-labelledby="${id}"></progress>` : total
          ? `<progress aria-labelledby="${id}" value="${Math.min(done, total)}" max="${total}"></progress>`
          : `<span class="scan-track" aria-hidden="true"></span>`}
      </div>`;
    };
    const family = (number) => number === 4 || number === 6 ? `IPv${number}` : "&ndash;";
    const families = (list) => (Array.isArray(list) && [4, 6].filter((number) => list.includes(number)).map(family).join(", ")) || "&ndash;";
    const planning = clean && running && job.planning === true;
    const jobSource = Object.hasOwn(t.sources, job.source) ? job.source : "";
    const cloudflare = clean && jobSource === "cloudflare";
    const jobFamily = job.family === "auto" ? t.auto : family(job.family === "4" ? 4 : job.family === "6" ? 6 : job.family);
    const runningControls = running ? `<div class="scan-controls">
      ${poll ? `<a class="scan-button" href="${pauseUrl}">${t.pause}</a>` : `<a class="scan-button scan-primary" href="${pauseUrl}">${t.check}</a>
        <a class="scan-button" href="${scannerUrl(activeTab, true)}">${t.resume}</a>`}
      ${hasJobId ? `<form method="POST" action="${viewUrl}">${formFields("cancel")}
        <button type="submit" class="scan-button scan-danger">${t.cancel}</button></form>` : ""}
    </div>` : "";
    progress = `<section class="scan-section" aria-labelledby="scan-progress-title">
      <div class="scan-heading"><h3 id="scan-progress-title">${t.progress}</h3>${badge(state)}</div>
      ${clean && jobSource ? `<div class="scan-subline">
        <span class="scan-chip">${t.sources[jobSource]}</span>
        <span class="scan-chip">${t.family}: ${jobFamily}</span>
        ${cloudflare && [4, 12, 24].includes(job.samples) ? `<span class="scan-chip">${t.samples}: ${amount(job.samples)}</span>` : ""}
      </div>` : ""}
      ${clean ? `<p class="scan-hint">${cloudflare ? `${t.coverage} ` : ""}${t.noDeadline}</p>` : ""}
      ${running ? `<div class="scan-note scan-warning" id="scan-running-note"><strong>${t.keepOpen}</strong>${poll ? t.updates : t.paused}</div>` : ""}
      <div class="scan-metrics${clean ? " is-single" : ""}">
        ${clean ? "" : counter("scan-dns-progress", t.dnsProgress, job.dnsDone, job.dnsTotal)}
        ${planning ? counter("scan-planning-progress", cloudflare ? t.planningRanges : t.planningManual, 0, 0, true)
          : counter("scan-ip-progress", clean ? t.ipProgress : t.answerProgress, job.ipDone, job.ipTotal)}
      </div>
      ${runningControls}
      ${state === "cancelled" || state === "error" ? `<div class="scan-note">${t[state]}</div>` : ""}
      ${job.truncated ? `<div class="scan-note scan-warning">${t.truncated}</div>` : ""}
      ${!clean && job.catalogSkipped ? `<div class="scan-note">${t.catalogSkipped}</div>` : ""}
    </section>`;

    const latency = (ms) => Number.isFinite(ms) && ms >= 0 ? format.format(ms) : "&ndash;";
    const table = (id, columns, rows) => `<div class="scan-table" tabindex="0" role="region" aria-labelledby="${id}">
      <table aria-labelledby="${id}">
        <thead><tr>${columns.map((column) => `<th scope="col">${column}</th>`).join("")}</tr></thead>
        <tbody>${rows.join("")}</tbody>
      </table>
    </div>`;
    const verified = [];
    const other = [];
    const jobRows = clean ? job.ips : job.resolvers;
    for (const row of Array.isArray(jobRows) ? jobRows : []) {
      if (!row || (clean ? !isIP(row.address) : !Object.hasOwn(t.kinds, row.kind))) continue;
      const status = clean ? (row.ok === true && Object.hasOwn(CLEAN_EVIDENCE, row.verification) ? "verified"
        : row.ok == null ? "pending" : "failed") : Object.hasOwn(t.statuses, row.status) ? row.status : "pending";
      (status === "verified" ? verified : other).push({ row, status });
    }
    const selectable = (row) => (clean || row.kind !== "system") && /^[1-9]\d{0,5}$/.test(row.id);
    const importKinds = importing ? [...new Set(verified.filter(({ row }) => selectable(row)).map(({ row }) => clean ? "pool" : row.kind))] : [];
    const columns = clean ? [t.address, t.status, t.verification, t.latency] : [t.resolver, t.status, t.families, t.latency];
    const renderRow = ({ row, status }, showImport) => {
      const kind = t.kinds[row.kind];
      const provider = Object.hasOwn(t.providers, row.provider) ? t.providers[row.provider]
        : PUBLIC_PROVIDERS.has(row.provider) && row.trusted !== true ? row.provider : kind;
      const endpoint = clean ? row.address : displayEndpoint(row);
      const label = endpoint || provider;
      return `<tr>
        <th scope="row">${clean ? "" : `<bdi>${escapeHtml(provider)}</bdi>`}
          ${endpoint ? `<code dir="ltr">${escapeHtml(endpoint)}</code>` : ""}
          ${clean ? `<small>${family(isIP(row.address))}${cidrFamily(row.prefix) === isIP(row.address) ? ` / <bdi dir="ltr">${escapeHtml(row.prefix)}</bdi>` : ""}</small>`
            : provider !== kind ? `<small>${kind}</small>` : ""}</th>
        <td>${badge(status)}</td>
        <td>${clean ? status === "verified" ? (row.verification === "bootstrap" ? (fa ? "فقط آغاز نشست" : "Bootstrap only") : CLEAN_EVIDENCE[row.verification]) : "&ndash;" : `<small>${t.answers}: <bdi dir="ltr">${families(row.families)}</bdi></small>
          <small>${t.verified}: <bdi dir="ltr">${families(row.verifiedFamilies)}</bdi></small>`}</td>
        <td class="scan-number" dir="ltr">${latency(row.ms)}</td>
        ${showImport ? `<td>${selectable(row) ? `<button type="submit" name="scan_pick" value="${escapeHtml(`${clean ? "pool" : row.kind}:${row.id}`)}"
          class="scan-button scan-pick" aria-label="${escapeHtml(`${t.pick}: ${label}`)}">${t.pick}</button>` : "&ndash;"}</td>` : ""}
      </tr>`;
    };
    const resultId = clean ? "scan-ips-title" : "scan-resolvers-title";
    const verifiedTable = verified.length ? table(resultId, importKinds.length ? [...columns, t.import] : columns,
      verified.map((entry) => renderRow(entry, importKinds.length > 0))) : "";
    results = `<section class="scan-results" aria-labelledby="${resultId}">
      <div class="scan-heading"><h3 id="${resultId}">${clean ? t.ipResults : t.resolverResults}</h3>
        ${badge("verified", `${t.verified}: ${amount(verified.length)}`)}</div>
      ${!clean && [...verified, ...other].some(({ row }) => row.kind === "doh") ? `<p class="scan-hint">${t.originNote}</p>` : ""}
      ${importKinds.length ? `<form method="POST" action="${viewUrl}#dns-settings" aria-labelledby="scan-import-title">
        ${formFields("import")}
        <div class="scan-import">
          <div><strong id="scan-import-title">${t.importTitle}</strong><p class="scan-hint">${t.importHint}</p></div>
          <div class="scan-controls">${importKinds.map((kind) => `<button class="scan-button scan-primary" type="submit" name="scan_pick" value="${kind}">${t.imports[kind]}</button>`).join("")}</div>
        </div>
        ${verifiedTable}
      </form>` : `${state === "done" && !canImport && verified.some(({ row }) => selectable(row)) ? `<p class="scan-note">${t.stale}</p>` : ""}
        ${verifiedTable || `<p class="scan-note">${running ? t.noVerifiedYet : t.noVerified}</p>`}`}
      ${other.length ? `<details class="scan-details">
        <summary id="scan-unverified-title">${running ? t.unfinished : t.unverified}${badge("idle", amount(other.length))}</summary>
        ${table("scan-unverified-title", columns, other.map((entry) => renderRow(entry, false)))}
      </details>` : ""}
    </section>`;

    const prefixes = cloudflare && Array.isArray(job.prefixes) ? job.prefixes.filter((row) => row && (row.family === 4 || row.family === 6)
      && cidrFamily(row.cidr) === row.family && Object.hasOwn(t.provenance, row.source)) : [];
    if (prefixes.length) ranges = `<details class="scan-details scan-range-report">
      <summary id="scan-ranges-title">${t.ranges}${badge("idle", `${t.prefixes}: ${amount(prefixes.length)}`)}</summary>
      ${table("scan-ranges-title", [t.prefix, t.family, t.rangeSource, t.completed, t.total, t.verified], prefixes.map((row) => `<tr>
        <th scope="row"><code dir="ltr">${escapeHtml(row.cidr)}</code></th><td dir="ltr">${family(row.family)}</td>
        <td>${t.provenance[row.source]}</td><td class="scan-number">${amount(row.done)}</td>
        <td class="scan-number">${amount(row.total)}</td><td class="scan-number">${amount(row.verified)}</td>
      </tr>`))}
    </details>`;
  }

  const host = typeof target === "string" && (/^[a-z0-9.-]+$/i.test(target) || isIP(target)
    || (target.startsWith("[") && target.endsWith("]") && isIP(target.slice(1, -1)) === 6)) ? target : "";
  return `<div class="scan-overlay">
  <section class="scan-panel" id="ip-scanner" role="dialog" aria-modal="true" aria-labelledby="scan-title" aria-describedby="scan-target" lang="${locale}" dir="${fa ? "rtl" : "ltr"}">
    <header class="scan-head">
      <div class="scan-brand"><span class="scan-mark" aria-hidden="true"></span>
        <div><p class="scan-kicker">${t.kicker}</p><h2 id="scan-title" tabindex="-1"${running && poll ? "" : " autofocus"}>${t.title}</h2></div>
      </div>
      <a class="scan-button scan-close" href="${closeUrl}"${running ? ' aria-describedby="scan-running-note"' : ""}><span aria-hidden="true">&times;</span>${t.close}</a>
    </header>
    <div class="scan-layout">
      <div class="scan-rail">
        <p class="scan-rail-title" aria-hidden="true">${t.navigation}</p>
        <nav class="scan-nav" aria-label="${t.navigation}">${nav}</nav>
        <small class="scan-rail-note">${t.oneAtATime}</small>
      </div>
      <div class="scan-body" tabindex="0" role="region" aria-label="${t.content}">
        <div class="scan-intro">
          <div><h3>${view.title}</h3><p class="scan-hint">${view.intro}</p>
            <p class="scan-hint">${fa ? "سیاست رله در آزمون:" : "Relay policy under test:"} <code dir="ltr">${escapeHtml(relayTransport)}</code></p></div>
          <div class="scan-target" id="scan-target"><span>${t.target}</span>${host ? `<code dir="ltr">${escapeHtml(host)}</code>` : `<span>${t.unknownHost}</span>`}</div>
        </div>
        ${Object.hasOwn(t.messages, message) ? `<div class="scan-note scan-warning" role="alert">${t.messages[message]}</div>` : ""}
        ${otherBusy ? `<div class="scan-note scan-warning" id="scan-busy-note"><p>${t.otherBusy}</p>
          <a class="scan-button" href="${scannerUrl(busyTab)}">${t.viewRunning}: ${t.views[busyTab].title}</a>
        </div>` : ""}
        ${proxyActive ? `<div class="scan-note">${t.proxy}</div>` : ""}
        ${progress}
        ${startForm && state ? `<details class="scan-details"><summary>${t.newScan}</summary>${startForm}</details>` : startForm}
        ${results}
        ${ranges}
      </div>
    </div>
  </section>
</div>`;
}
