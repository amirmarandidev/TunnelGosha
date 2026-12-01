import { isIP } from "node:net";
import { panelIcon, PANEL_ICON_CSS } from "./panel-icons.mjs";

export const SCANNER_CSS = `${PANEL_ICON_CSS}
.scan-mark::before,.scan-nav-icon.is-clean::before,.scan-nav-icon.is-dns::before{display:none}

.scan-launch,.scan-panel .scan-button{display:inline-flex;align-items:center;justify-content:center;gap:.48rem;min-block-size:44px;padding:.5rem 1rem;border:1px solid transparent;border-radius:11px;font:inherit;font-size:.86rem;font-weight:700;text-decoration:none;text-align:center;cursor:pointer;transition:background .18s ease,border-color .18s ease,box-shadow .18s ease,transform .15s ease}
.scan-launch,.scan-panel .scan-primary{color:#1c193b;background:linear-gradient(125deg,#ede9fe,#c4b5fd 66%,#a5b4fc);border-color:rgba(221,214,254,.82);box-shadow:0 5px 18px rgba(139,92,246,.25),inset 0 1px 0 rgba(255,255,255,.52)}
.scan-launch{flex:0 0 auto;white-space:nowrap;align-self:stretch;margin:0;padding-inline:.95rem}
.scan-launch:hover,.scan-panel .scan-primary:not(:disabled):hover{color:#15112f;text-decoration:none;transform:translateY(-1px);box-shadow:0 0 0 3px rgba(196,181,253,.26),0 10px 24px rgba(139,92,246,.32)}
.scan-launch:active,.scan-panel .scan-primary:not(:disabled):active{transform:translateY(0)}
.scan-launch::before{content:"";inline-size:.95rem;block-size:.95rem;flex:none;border:1.6px solid currentColor;border-radius:50%;background:radial-gradient(circle,currentColor 20%,transparent 26%),linear-gradient(currentColor,currentColor) center/1.2px 100% no-repeat,linear-gradient(currentColor,currentColor) center/100% 1.2px no-repeat}
.clean-ip-label,.clean-ip-row{display:flex;align-items:center;gap:.5rem;min-inline-size:0}
.clean-ip-label>span{margin-inline-start:auto;padding:.1rem .52rem;border-radius:999px;color:#d9fbe8;background:#123c37;font-size:.73rem;font-weight:700}
.clean-ip-row input{flex:1 1 0;min-inline-size:0;font-family:ui-monospace,Consolas,monospace}
.clean-ip-row .scan-launch{min-block-size:40px;padding:.35rem .68rem;font-size:.8rem}
.clean-ip-row .scan-launch::before{inline-size:.8rem;block-size:.8rem}
.clean-ip.is-draft{padding:.72rem;border:1px solid rgba(110,231,183,.48);border-radius:14px;background:linear-gradient(135deg,rgba(16,185,129,.12),rgba(14,23,43,.45))}
.clean-ip.is-draft input{scroll-margin-block-start:8rem;border-color:rgba(110,231,183,.6)}
.clean-ip-note{margin:.1rem 0 0;color:#bfe8d9;font-size:.8rem}
.clean-ip .clean-ip-save{justify-self:start;margin:0;min-block-size:44px}
.clean-ip-preview{inline-size:min(100%,40rem);padding:clamp(1rem,4vw,2rem);padding-block-start:clamp(1rem,8vh,4.5rem);text-align:start}
.clean-ip-preview .clean-ip-card{padding:clamp(1rem,4vw,1.6rem);border-radius:22px;background:radial-gradient(ellipse at top,rgba(167,139,250,.17),transparent 80%),#111b30}
.clean-ip-preview[dir=rtl]{font-family:Tahoma,system-ui,sans-serif}
.clean-ip-card header{margin-block-end:.9rem}
.clean-ip-card header p{margin:0;color:#d7ccff;font-size:.78rem;font-weight:700}
.clean-ip-card h1{margin:.18rem 0 0;font-size:clamp(1.38rem,4vw,1.9rem);line-height:1.3}
.scan-overlay{position:fixed;inset:0;z-index:100;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center;padding:clamp(.75rem,3vw,2rem);background:rgba(4,8,20,.82);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
body:has(>.scan-overlay){overflow:hidden}
.scan-panel,.scan-panel *,.scan-panel *::before,.scan-panel *::after{box-sizing:border-box}
.scan-panel{--scan-surface:rgba(24,31,56,.8);--scan-deep:rgba(11,16,33,.9);--scan-line:rgba(160,177,223,.22);--scan-muted:#afbdd3;--scan-accent:#d7ccff;--scan-good:#6ee7b7;display:flex;flex-direction:column;inline-size:min(100%,64rem);max-block-size:100%;min-block-size:0;overflow:hidden;color:#f4f7fe;background:linear-gradient(150deg,#161c38,#10192c 56%,#0d1425);border:1px solid rgba(174,185,232,.3);border-radius:26px;box-shadow:0 30px 100px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.09);color-scheme:dark;line-height:1.55;text-align:start}
.scan-panel[dir=rtl]{font-family:Tahoma,system-ui,sans-serif}
.scan-head{--scan-glow:15%;flex:none;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.75rem;padding:1.1rem clamp(.95rem,3vw,1.6rem);border-block-end:1px solid var(--scan-line);background:radial-gradient(ellipse at var(--scan-glow) 0,rgba(167,139,250,.24),transparent 70%),linear-gradient(110deg,rgba(99,102,241,.14),rgba(45,212,191,.07))}
.scan-panel[dir=rtl] .scan-head{--scan-glow:85%}
.scan-brand{display:flex;align-items:center;gap:.8rem;min-inline-size:0}
.scan-mark,.scan-nav-icon{position:relative;display:grid;flex:none;place-items:center;inline-size:2.85rem;block-size:2.85rem;border:1px solid rgba(196,181,253,.42);border-radius:14px;color:var(--scan-accent);background:linear-gradient(145deg,rgba(167,139,250,.22),rgba(30,41,59,.75));box-shadow:inset 0 1px 0 rgba(255,255,255,.14)}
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
.scan-panel .scan-primary{color:#1c193b;border-color:rgba(221,214,254,.82)}
.scan-panel .scan-danger{color:#fecdd3;border-color:rgba(244,63,94,.45);background-color:rgba(136,19,55,.45)}
.scan-panel .scan-button:disabled{color:#94a3b8;background:rgba(30,41,59,.55);border-color:var(--scan-line);box-shadow:none;cursor:not-allowed;transform:none}
.scan-head-actions{display:flex;align-items:center;gap:.55rem}
.scan-head-actions .scan-button{white-space:nowrap}
@media(max-width:34rem){.scan-head{grid-template-columns:minmax(0,1fr)}.scan-head-actions{justify-content:flex-end}}
.scan-panel .scan-close span{font-size:1.22em;line-height:1}
.scan-launch:focus-visible,.scan-panel :is(a,button,input,select,textarea,summary,.scan-body,.scan-table):focus-visible{outline:2px solid #b5d7ff;outline-offset:2px}
.scan-layout{display:grid;grid-template-columns:clamp(12.5rem,23vw,14.5rem) minmax(0,1fr);grid-template-rows:minmax(0,1fr);flex:1 1 auto;min-block-size:0}
.scan-rail{min-inline-size:0;overflow:auto;padding:1.1rem .85rem;overscroll-behavior:contain;border-inline-end:1px solid var(--scan-line);background:rgba(9,13,29,.58)}
.scan-rail-title{padding-inline:.35rem;color:var(--scan-muted);font-size:.72rem;font-weight:750;text-transform:uppercase}
.scan-rail-note{display:block;margin-block-start:1rem;padding:.8rem .35rem 0;border-block-start:1px solid var(--scan-line);color:var(--scan-muted);font-size:.78rem}
.scan-nav{display:grid;grid-auto-rows:1fr;gap:.55rem;margin-block-start:.55rem}
.scan-nav-link{display:grid;grid-template-columns:auto minmax(0,1fr);align-content:start;align-items:center;gap:.28rem .58rem;min-inline-size:0;min-block-size:44px;padding:.68rem .65rem;border:1px solid rgba(160,177,223,.2);border-radius:14px;color:#e9effd;background:rgba(20,30,52,.65);text-decoration:none;transition:background-color .16s,border-color .16s,transform .15s}
.scan-nav-link:hover{color:#fff;border-color:rgba(160,177,223,.48);background:rgba(30,41,66,.85);text-decoration:none;transform:translateY(-1px)}
.scan-nav-link[aria-current=page]{color:#f1ebff;border-color:rgba(196,181,253,.55);background:linear-gradient(135deg,rgba(139,92,246,.23),rgba(30,41,59,.88));box-shadow:inset 0 1px 0 rgba(237,233,254,.12)}
.scan-nav-icon{grid-row:1/span 2;inline-size:1.9rem;block-size:1.9rem;border-radius:9px;border-color:rgba(148,163,184,.28);color:#93c5fd;background:rgba(15,23,42,.8)}
.scan-nav-link[aria-current=page] .scan-nav-icon{color:var(--scan-accent);border-color:rgba(196,181,253,.45);background:rgba(167,139,250,.18)}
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
.scan-intro{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);align-items:center;gap:.7rem 1rem;padding:clamp(.9rem,2.6vw,1.3rem);border:1px solid rgba(167,139,250,.3);border-radius:18px;background:radial-gradient(ellipse at top,rgba(129,140,248,.21),transparent 78%),linear-gradient(135deg,rgba(30,38,62,.88),rgba(22,32,55,.7));box-shadow:inset 0 1px 0 rgba(221,214,254,.12)}
.scan-panel .scan-intro h3{font-size:clamp(1.22rem,2.5vw,1.52rem);line-height:1.25}
.scan-intro .scan-hint{margin-block-start:.28rem}
.scan-target{display:grid;gap:.2rem;min-inline-size:0;max-inline-size:18rem;justify-self:end;color:var(--scan-muted);font-size:.78rem}
.scan-panel code{color:#7dd3fc;font-family:ui-monospace,Consolas,monospace;overflow-wrap:anywhere}
.scan-target code{display:block;padding:.24rem .58rem;border:1px solid var(--scan-line);border-radius:8px;background:var(--scan-deep)}
.scan-route{margin-block-start:.55rem}
.scan-note{padding:.72rem .9rem;border:1px solid var(--scan-line);border-inline-start:3px solid #38bdf8;border-radius:11px;color:#e4edff;background:var(--scan-surface);font-size:.87rem}
.scan-warning{color:#ffebc8;background:rgba(120,53,15,.36);border-color:rgba(251,191,36,.35);border-inline-start-color:#fcd39d}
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
.scan-settings>legend{padding-inline:.45rem;color:var(--scan-accent);font-weight:700;font-size:.9rem}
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
.scan-check:hover,.scan-check:has(input:checked){border-color:rgba(196,181,253,.5);background:rgba(167,139,250,.12)}
.scan-source-card{padding:.6rem .72rem;border:1px solid rgba(148,163,184,.28);border-radius:11px;background:var(--scan-deep)}
.scan-source-card:hover,.scan-source-card:has(input:checked){border-color:rgba(196,181,253,.6);background:rgba(167,139,250,.15)}
.scan-source-card:has(input:disabled){border-color:var(--scan-line);background:var(--scan-deep);color:var(--scan-muted);cursor:not-allowed}
.scan-source-card small{display:block;margin-block-start:.12rem;color:var(--scan-muted);font-size:.73rem;font-weight:400}
.scan-panel :is(.scan-check,.scan-source-card) input{display:grid;place-items:center;appearance:none;flex:none;inline-size:1.2rem;block-size:1.2rem;margin:0;border:1.5px solid rgba(148,163,184,.55);border-radius:6px;background:var(--scan-deep);cursor:inherit;transition:background .15s,border-color .15s}
.scan-panel .scan-source-card input{border-radius:50%}
.scan-panel :is(.scan-check,.scan-source-card) input:checked{background:#d8ccff;border-color:#d8ccff}
.scan-panel .scan-check input:checked::before{content:"";inline-size:.38rem;block-size:.64rem;border:solid #1c193b;border-width:0 2px 2px 0;transform:translateY(-1px) rotate(45deg)}
.scan-panel .scan-source-card input:checked::before{content:"";inline-size:.46rem;block-size:.46rem;border-radius:50%;background:#1c193b}
.scan-panel :is(select,textarea,.scan-check input,.scan-source-card input):disabled{opacity:.65;cursor:not-allowed}
.scan-settings:has(#scan-source-manual:checked) .scan-cloudflare-only{display:none}
.scan-import{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.45rem .85rem;padding:.75rem .9rem;border:1px solid var(--scan-line);border-radius:13px;background:linear-gradient(125deg,rgba(49,46,96,.36),rgba(15,23,42,.82))}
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
.scan-row-actions{display:flex;align-items:center;justify-content:flex-end;gap:.25rem}
.scan-row-select{display:grid;place-items:center;flex:none;inline-size:44px;block-size:44px;border-radius:9px;cursor:pointer}
.scan-row-select:is(:hover,:focus-within,:has(:checked)){background:rgba(167,139,250,.16)}
.scan-panel .scan-row-select input{appearance:auto;inline-size:1.2rem;block-size:1.2rem;margin:0;padding:0;accent-color:#c4b5fd;cursor:inherit}
.scan-panel .scan-pick{white-space:nowrap;font-size:.8rem;padding-inline:.65rem}
.scan-panel .scan-pick.is-pin{min-inline-size:3.25rem;color:#d0fae5;background:rgba(6,78,59,.42);border-color:rgba(110,231,183,.38)}
.scan-panel .scan-pick.is-pin:hover{background:rgba(6,78,59,.82);border-color:var(--scan-good)}
.scan-results,.scan-results form{display:grid;grid-template-columns:minmax(0,1fr);gap:.72rem}
.scan-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem .8rem}
.scan-sort{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem;padding:.22rem;border:1px solid var(--scan-line);border-radius:14px;background:var(--scan-deep)}
.scan-sort a{display:grid;place-items:center;min-block-size:42px;padding:.3rem .68rem;border:1px solid transparent;border-radius:10px;color:var(--scan-muted);font-size:.8rem;font-weight:730;text-align:center;text-decoration:none}
.scan-sort a:hover{color:#fff;background:rgba(167,139,250,.13);text-decoration:none}
.scan-sort a[aria-current=true]{color:#f1ebff;background:rgba(167,139,250,.2);border-color:rgba(196,181,253,.45)}
.scan-best{padding:.38rem .64rem;border:1px solid rgba(110,231,183,.27);border-radius:10px;color:#bcead7;background:rgba(6,78,59,.3);font-size:.8rem}
.scan-best b{margin-inline-start:.35rem;color:var(--scan-good);font-variant-numeric:tabular-nums}
.scan-results h3{scroll-margin-block-start:.75rem;outline:none}
.scan-table.is-ip-table th[scope=row]{min-inline-size:0}
.scan-table.is-ip-table th[data-action],.scan-table.is-ip-table td.scan-action{text-align:end}
.scan-table.is-ip-table tr:hover,.scan-table.is-ip-table tr:focus-within{background:rgba(139,92,246,.12)}
.scan-ip-row code{color:#e1e8ff;font-size:.92rem;font-weight:680}
.scan-row-details{display:flex;flex-wrap:wrap;align-items:center;gap:.24rem .42rem;margin-block-start:.25rem}
.scan-table .scan-ping{white-space:nowrap;font-size:.97rem;font-weight:750}
.scan-table .scan-ping small{display:inline;font-size:.7rem}
.scan-ping.is-best{color:var(--scan-good)}
.scan-details>summary{display:flex;align-items:center;justify-content:space-between;gap:.65rem;min-block-size:44px;padding:.52rem .88rem;border:1px solid rgba(148,163,184,.28);border-radius:11px;background:rgba(30,41,59,.72);color:#e9effd;font-weight:700;cursor:pointer;list-style:none;transition:background .15s}
.scan-details>summary:hover{background:rgba(51,65,85,.82)}
.scan-details>summary::-webkit-details-marker{display:none}
.scan-details>summary::after{content:"";flex:none;inline-size:.48rem;block-size:.48rem;margin-inline:.15rem;border:solid var(--scan-accent);border-width:0 2px 2px 0;transform:translateY(-.12rem) rotate(45deg)}
.scan-details[open]>summary::after{transform:translateY(.12rem) rotate(225deg)}
.scan-details>summary .scan-badge{margin-inline-start:auto}
.scan-panel .scan-details[open]>:not(summary){margin-block-start:.65rem}
@media(max-width:47rem){.scan-layout{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}.scan-rail{overflow:visible;padding:.58rem clamp(.9rem,3vw,1.55rem);border-inline-end:0;border-block-end:1px solid var(--scan-line)}.scan-rail-title,.scan-rail-note,.scan-nav-link small{display:none}.scan-nav{grid-template-columns:repeat(2,minmax(0,1fr));margin:0}.scan-nav-link{align-content:center;gap:.21rem .52rem;padding:.45rem .55rem}}
@media(max-width:34rem){.scan-overlay{padding:0}.scan-panel{block-size:100%;inline-size:100%;border:0;border-radius:0}.scan-head{padding-block:.7rem}.scan-mark{inline-size:2.2rem;block-size:2.2rem;border-radius:10px}.scan-body{padding-block-end:max(1rem,env(safe-area-inset-bottom))}.scan-intro,.scan-inputs,.scan-import{grid-template-columns:minmax(0,1fr)}.scan-target{justify-self:start;grid-template-columns:auto minmax(0,1fr);align-items:baseline;max-inline-size:100%}.scan-panel .scan-table.is-ip-table :is(th,td){padding-inline:.45rem}.scan-sort a{padding-inline:.55rem}.clean-ip-row{flex-wrap:wrap}.clean-ip-row input{flex-basis:10rem}}
@media(max-width:24rem){.scan-panel .scan-close{padding-inline:.62rem}.scan-source-card{padding-inline:.45rem;gap:.32rem}.scan-start-options{grid-template-columns:minmax(0,1fr)}.scan-ip-row code{font-size:.83rem}.scan-table .scan-ping small{display:block}.scan-panel .scan-pick.is-pin{padding-inline:.46rem}}
@media(prefers-reduced-motion:reduce){.scan-launch,.scan-panel :is(.scan-button,.scan-nav-link){transition:none}}
@media(forced-colors:active){.scan-overlay{background:Canvas}.scan-panel :is(.scan-check,.scan-source-card) input,.scan-panel select,.scan-count progress{appearance:auto}.scan-panel :is(.scan-check,.scan-source-card) input::before,.scan-select::after{display:none}.scan-nav-link[aria-current=page]{border-inline-start-color:Highlight}}
`;

const COPY = {
  en: {
    kicker: "Connection finder",
    title: "IP Scanner",
    close: "Close",
    content: "Scanner contents",
    navigation: "Tools",
    oneAtATime: "You can run one search at a time.",
    idle: "Ready",
    views: {
      dns: { title: "DNS Check", short: "Find a better DNS service", intro: "Compare DNS services and see which ones lead to a working connection.", start: "Check DNS" },
      clean: { title: "Clean IPs", short: "Find a faster route", intro: "Find addresses that actually reach your destination, then compare their connection times.", start: "Find Clean IPs" }
    },
    target: "Destination",
    unknownHost: "Unavailable",
    route: { ws: "WebSocket", auto: "Automatic", "h2-mux": "HTTP/2", "http-relay": "HTTPS relay", hop: "Encrypted hop" },
    proxy: "The test uses your configured proxy route.",
    inputTitle: "Set up your search",
    options: "More options",
    dnsInputs: "Your current DNS services are included. Add more below if you want to compare them.",
    publicOnly: "Enter public IPs and plain HTTPS links, without login details or extra URL parameters.",
    family: "IP version",
    auto: "Both versions",
    catalog: "Include popular public services",
    dnsInput: "Extra DNS addresses",
    dnsHint: "Separate addresses with commas or spaces.",
    dohInput: "Extra secure DNS links",
    dohHint: "Enter one HTTPS link per line.",
    source: "Where to look",
    sources: { cloudflare: "Cloudflare list", manual: "My addresses" },
    cloudflareOn: "Find new addresses",
    cloudflareOff: "Not available for this destination",
    manualSource: "Check the addresses you enter or already use",
    samples: "Search depth",
    depths: { 4: "Quick", 12: "Balanced", 24: "Thorough" },
    coverage: "Deeper searches check more addresses from each range and may take longer.",
    ipsInput: "Add public IPs (optional)",
    ipsHint: "Separate addresses with commas or spaces.",
    newScan: "New search",
    needHttps: "Set a secure destination (HTTPS) to start a search.",
    progress: "Search progress",
    dnsProgress: "Services checked",
    answerProgress: "Addresses tested",
    ipProgress: "Addresses tested",
    planningRanges: "Loading Cloudflare addresses…",
    planningManual: "Getting your list ready…",
    keepOpen: "The search keeps running if you leave this screen.",
    updates: "Results refresh here every few seconds.",
    paused: "Auto-refresh is paused. The search is still running.",
    pause: "Pause auto-update",
    check: "Check progress",
    resume: "Resume auto-update",
    cancel: "Stop search",
    cancelled: "Search stopped. Only results from a completed search can be used.",
    error: "The search could not finish. Start a new search to try again.",
    truncated: "The search limit was reached before every address could be checked.",
    catalogSkipped: "Public services were skipped for this local or numeric destination.",
    otherBusy: "A search is already running in the other tab.",
    viewRunning: "View progress",
    importTitle: "Add to settings",
    poolTitle: "Prefer a list?",
    importHint: "Nothing changes until you save.",
    poolHint: "Use the best addresses as your Clean IP list, then review and save.",
    imports: { pool: "Use best as list", dns: "Use DNS", doh: "Use secure DNS", "pool-selected": "Use selected IPs", "dns-selected": "Use selected DNS" },
    pick: "Use",
    pickHint: "Use fills the Clean IP field without changing your connection.",
    select: "Select",
    selectIps: "Select up to 32 verified addresses for your Clean IP list. Review and save to apply.",
    selectDns: "Select up to 8 verified plain DNS servers that share a verified IP version for your destination.",
    bestPing: "Best ping",
    ping: "Ping",
    sort: "Sort by ping",
    fastest: "Fastest first",
    slowest: "Slowest first",
    unit: "ms",
    resolverResults: "DNS results",
    ipResults: "Working addresses",
    originNote: "Private parts of secure DNS links are hidden.",
    dohNote: "Only one DoH resolver can be used at a time.",
    noVerified: "No working addresses found.",
    noVerifiedYet: "Still looking for a working connection.",
    unverified: "Addresses that didn't connect",
    unfinished: "Other addresses",
    ranges: "Search details by range",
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
    evidence: { https: "HTTPS", websocket: "WebSocket", "h2-mux": "HTTP/2", "http-relay": "HTTPS relay", bootstrap: "Setup only" },
    latency: "Time (ms)",
    import: "Choose",
    stale: "Start a fresh search to use an address.",
    states: { running: "Running", done: "Complete", cancelled: "Cancelled", error: "Failed" },
    statuses: { pending: "Pending", answered: "Answered", verified: "Verified", failed: "Failed" },
    kinds: { system: "System DNS", dns: "DNS", doh: "DoH" },
    providers: { "Configured DNS": "Configured DNS", "Configured DoH": "Configured DoH", "Manual DNS": "Manual DNS", "Manual DoH": "Manual DoH" },
    messages: {
      invalid: "The request was rejected. Check the scan options, public IP inputs, or selected results.",
      selection: "Select one or more verified entries, up to 32 IPs or 8 DNS servers. Selected DNS servers must share a verified IP version.",
      csrf: "The form could not be verified. Try again with the current form.",
      busy: "A scan is already running. Wait for it to finish or cancel it first.",
      expired: "These scan results are no longer available. Start a new scan for current results."
    }
  },
  fa: {
    kicker: "یافتن مسیر بهتر",
    title: "اسکنر آی‌پی",
    close: "بستن",
    content: "محتوای اسکنر",
    navigation: "ابزارها",
    oneAtATime: "هر بار می‌توانید یک جست‌وجو انجام دهید.",
    idle: "آماده",
    views: {
      dns: { title: "سنجش DNS", short: "مقایسهٔ سرویس‌های DNS", intro: "سرویس‌های DNS را مقایسه کنید و ببینید کدام‌یک به اتصال موفق می‌رسند.", start: "سنجش DNS" },
      clean: { title: "آی‌پی تمیز", short: "یافتن مسیر سریع‌تر", intro: "آی‌پی‌هایی را پیدا کنید که واقعاً به مقصد می‌رسند و زمان اتصالشان را مقایسه کنید.", start: "یافتن آی‌پی تمیز" }
    },
    target: "مقصد اتصال",
    unknownHost: "در دسترس نیست",
    route: { ws: "وب‌سوکت", auto: "خودکار", "h2-mux": "HTTP/2", "http-relay": "رلهٔ HTTPS", hop: "واسط رمزنگاری‌شده" },
    proxy: "این آزمون از مسیر پروکسی تنظیم‌شده می‌گذرد.",
    inputTitle: "تنظیم جست‌وجو",
    options: "گزینه‌های بیشتر",
    dnsInputs: "سرویس‌های فعلی بررسی می‌شوند. برای مقایسه می‌توانید سرویس دیگری هم اضافه کنید.",
    publicOnly: "فقط آی‌پی عمومی و لینک HTTPS بدون اطلاعات ورود یا پارامتر اضافه وارد کنید.",
    family: "نسخهٔ آی‌پی",
    auto: "هر دو نسخه",
    catalog: "بررسی سرویس‌های عمومی پرکاربرد",
    dnsInput: "نشانی‌های DNS دیگر",
    dnsHint: "نشانی‌ها را با ویرگول یا فاصله جدا کنید.",
    dohInput: "لینک‌های DNS امن",
    dohHint: "در هر خط یک لینک HTTPS بنویسید.",
    source: "منبع جست‌وجو",
    sources: { cloudflare: "فهرست کلودفلر", manual: "آی‌پی‌های من" },
    cloudflareOn: "پیدا کردن آی‌پی‌های تازه",
    cloudflareOff: "برای این مقصد در دسترس نیست",
    manualSource: "بررسی آی‌پی‌های واردشده یا فعلی",
    samples: "گسترهٔ جست‌وجو",
    depths: { 4: "سریع", 12: "متعادل", 24: "گسترده" },
    coverage: "در جست‌وجوی گسترده‌تر، آی‌پی‌های بیشتری بررسی می‌شوند و نتیجه ممکن است دیرتر آماده شود.",
    ipsInput: "افزودن آی‌پی عمومی (اختیاری)",
    ipsHint: "آی‌پی‌ها را با ویرگول یا فاصله جدا کنید.",
    newScan: "جست‌وجوی تازه",
    needHttps: "برای شروع، مقصد را با نشانی امن HTTPS وارد کنید.",
    progress: "پیشرفت جست‌وجو",
    dnsProgress: "سرویس‌های بررسی‌شده",
    answerProgress: "آی‌پی‌های آزموده‌شده",
    ipProgress: "آی‌پی‌های آزموده‌شده",
    planningRanges: "در حال دریافت آی‌پی‌های کلودفلر…",
    planningManual: "در حال آماده‌سازی فهرست…",
    keepOpen: "اگر از این صفحه خارج شوید، جست‌وجو ادامه دارد.",
    updates: "نتایج هر چند ثانیه به‌روز می‌شوند.",
    paused: "به‌روزرسانی خودکار متوقف است، اما جست‌وجو ادامه دارد.",
    pause: "توقف به‌روزرسانی خودکار",
    check: "بررسی پیشرفت",
    resume: "ادامه به‌روزرسانی خودکار",
    cancel: "توقف جست‌وجو",
    cancelled: "جست‌وجو متوقف شد. فقط از نتایج یک جست‌وجوی کامل می‌توانید استفاده کنید.",
    error: "جست‌وجو کامل نشد. دوباره جست‌وجو کنید.",
    truncated: "جست‌وجو به سقف خود رسید و بعضی آی‌پی‌ها بررسی نشدند.",
    catalogSkipped: "برای مقصد محلی یا عددی، سرویس‌های عمومی بررسی نشدند.",
    otherBusy: "در بخش دیگر یک جست‌وجو در حال اجراست.",
    viewRunning: "دیدن پیشرفت",
    importTitle: "افزودن به تنظیمات",
    poolTitle: "چند آی‌پی می‌خواهید؟",
    importHint: "تا ذخیره نکنید، چیزی تغییر نمی‌کند.",
    poolHint: "بهترین آی‌پی‌ها را به‌عنوان فهرست انتخاب کنید و سپس تنظیمات را ذخیره کنید.",
    imports: { pool: "انتخاب بهترین‌ها", dns: "استفاده از DNS", doh: "استفاده از DNS امن", "pool-selected": "استفاده از آی‌پی‌های انتخاب‌شده", "dns-selected": "استفاده از DNSهای انتخاب‌شده" },
    pick: "استفاده",
    pickHint: "با «استفاده»، آی‌پی وارد فیلد آی‌پی تمیز می‌شود؛ اتصال فعلی تغییر نمی‌کند.",
    select: "انتخاب",
    selectIps: "برای ساخت فهرست آی‌پی تمیز، حداکثر ۳۲ آی‌پی تأییدشده را انتخاب کنید. برای اعمال، تنظیمات را ذخیره کنید.",
    selectDns: "حداکثر ۸ سرور DNS معمولی انتخاب کنید که برای مقصد شما دست‌کم یک نسخهٔ آی‌پی تأییدشدهٔ مشترک دارند.",
    bestPing: "بهترین پینگ",
    ping: "پینگ",
    sort: "مرتب‌سازی بر اساس پینگ",
    fastest: "کمترین پینگ",
    slowest: "بیشترین پینگ",
    unit: "میلی‌ثانیه",
    resolverResults: "نتایج DNS",
    ipResults: "آی‌پی‌های قابل استفاده",
    originNote: "بخش‌های خصوصی لینک‌های DNS امن نمایش داده نمی‌شوند.",
    dohNote: "در تنظیمات فقط می‌توان از یک سرویس DoH استفاده کرد.",
    noVerified: "آی‌پی قابل استفاده‌ای پیدا نشد.",
    noVerifiedYet: "جست‌وجو برای یافتن اتصال موفق ادامه دارد.",
    unverified: "آی‌پی‌های ناموفق",
    unfinished: "سایر آی‌پی‌ها",
    ranges: "جزئیات جست‌وجو در هر بازه",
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
    evidence: { https: "HTTPS", websocket: "وب‌سوکت", "h2-mux": "HTTP/2", "http-relay": "رلهٔ HTTPS", bootstrap: "فقط آغاز نشست" },
    latency: "زمان (میلی‌ثانیه)",
    import: "انتخاب",
    stale: "برای انتخاب آی‌پی، دوباره جست‌وجو کنید.",
    states: { running: "در حال اسکن", done: "کامل شد", cancelled: "لغو شد", error: "ناموفق" },
    statuses: { pending: "در انتظار", answered: "پاسخ داد", verified: "تأییدشده", failed: "ناموفق" },
    kinds: { system: "DNS سیستم", dns: "DNS", doh: "DoH" },
    providers: { "Configured DNS": "DNS تنظیم‌شده", "Configured DoH": "DoH تنظیم‌شده", "Manual DNS": "DNS دستی", "Manual DoH": "DoH دستی" },
    messages: {
      invalid: "درخواست پذیرفته نشد. گزینه‌های اسکن، آی‌پی‌های عمومی واردشده یا نتایج انتخاب‌شده را بررسی کنید.",
      selection: "حداقل یک نتیجهٔ تأییدشده انتخاب کنید؛ حداکثر ۳۲ آی‌پی یا ۸ سرور DNS. سرورهای DNS باید یک نسخهٔ آی‌پی تأییدشدهٔ مشترک داشته باشند.",
      csrf: "فرم تأیید نشد. دوباره از همین فرم استفاده کنید.",
      busy: "اسکن دیگری در حال اجراست. صبر کنید کامل شود یا ابتدا آن را لغو کنید.",
      expired: "این نتایج اسکن دیگر در دسترس نیستند. برای دریافت نتایج تازه، اسکن جدیدی شروع کنید."
    }
  }
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function scannerParams({ tab, poll = true, sort, lang, message }) {
  const query = new URLSearchParams({ scanner: "1" });
  if (tab === "clean") query.set("tab", "clean");
  if (!poll) query.set("poll", "0");
  if (tab === "clean" && sort === "slow") query.set("sort", "slow");
  if (message) query.set("scan_message", message);
  if (lang === "fa") query.set("lang", "fa");
  return query;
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

// Resolver labels are public catalog names or generic labels for configured/manual entries.
const PUBLIC_PROVIDERS = new Set([
  "Cloudflare", "Google Public DNS", "Quad9", "AdGuard DNS", "OpenDNS", "CleanBrowsing", "Control D", "DNS.SB",
  "Mullvad", "AliDNS", "Hurricane Electric", "Yandex DNS", "Shecan"
]);

export function renderScannerPanel({ lang, csrf, job, target, message, https, proxyActive, canImport, poll = true,
  tab, sort, tabStates, busyTab, cloudflareAllowed = false, relayTransport = "ws" }) {
  const locale = lang === "fa" ? "fa" : "en";
  const fa = locale === "fa";
  const t = COPY[locale];
  const activeTab = tab === "clean" ? "clean" : "dns";
  const view = t.views[activeTab];
  const clean = activeTab === "clean";
  const slow = sort === "slow";
  const state = Object.hasOwn(t.states, job?.state) ? job.state : "";
  const running = state === "running";
  const hasJobId = job?.id != null && job.id !== "";
  const importing = state === "done" && canImport && hasJobId;
  const otherBusy = (busyTab === "dns" || busyTab === "clean") && busyTab !== activeTab;
  const scannerUrl = (destination = activeTab, auto = poll, order = sort) =>
    `?${escapeHtml(scannerParams({ tab: destination, poll: auto, sort: order, lang: locale }))}`;
  const viewUrl = scannerUrl();
  const pauseUrl = scannerUrl(activeTab, false);
  const closeUrl = `?section=${activeTab}${fa ? "&amp;lang=fa" : ""}`;
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const count = (n) => Number.isSafeInteger(n) && n > 0 ? n : 0;
  const amount = (n) => format.format(count(n));
  const badge = (key, label = t.states[key] ?? t.statuses[key] ?? t.idle) => `<span class="scan-badge is-${key}">${label}</span>`;
  const nav = ["dns", "clean"].map((name) => {
    const latestState = name === busyTab ? "running" : (name === activeTab && state) || tabStates?.[name];
    const navState = Object.hasOwn(t.states, latestState) ? latestState : "idle";
    return `<a class="scan-nav-link" href="${scannerUrl(name)}"${name === activeTab ? ' aria-current="page"' : ""}>
      <span class="scan-nav-icon is-${name}" aria-hidden="true">${panelIcon(name)}</span><strong>${t.views[name].title}</strong>
      <small>${t.views[name].short}</small>${badge(navState)}
    </a>`;
  }).join("");

  const formFields = (action) => `<input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
    <input type="hidden" name="lang" value="${locale}">
    <input type="hidden" name="scan_action" value="${action}">
    ${action !== "start" ? `<input type="hidden" name="scan_job" value="${escapeHtml(job.id)}">` : ""}`;
  const textarea = (name, label, hint, example, extraHint = "") => `<div class="scan-field">
    <label for="scan-${name}">${panelIcon(name === "doh" ? "lock" : name === "dns" ? "dns" : "clean")}${label}</label>
    <textarea id="scan-${name}" name="scan_${name}" rows="2" dir="ltr" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="scan-${name}-hint${extraHint}" placeholder="${example}"></textarea>
    <small class="scan-hint" id="scan-${name}-hint">${hint}</small>
  </div>`;
  const select = (name, label, options, fieldClass = "") => `<div class="scan-field${fieldClass}">
    <label for="scan-${name}">${panelIcon("settings")}${label}</label>
    <div class="scan-select"><select id="scan-${name}" name="scan_${name}">
      ${options.map(([value, text]) => `<option value="${value}">${text}</option>`).join("")}
    </select></div>
  </div>`;
  const familyInput = select("family", t.family, [["auto", t.auto], ["4", "IPv4"], ["6", "IPv6"]]);
  const source = (name, hint, attrs) => `<label class="scan-source-card">
    <input id="scan-source-${name}" type="radio" name="scan_source" value="${name}" aria-labelledby="scan-source-${name}-label" aria-describedby="scan-source-${name}-hint"${attrs}>
    <span><span id="scan-source-${name}-label">${t.sources[name]}</span><small id="scan-source-${name}-hint">${hint}</small></span>
  </label>`;
  const moreOptions = (content) => `<details class="scan-details"><summary><span>${panelIcon("settings")}${t.options}</span></summary>${content}</details>`;

  const startForm = running || otherBusy ? "" : `<form id="scan-start-form" method="POST" action="${viewUrl}">
    ${formFields("start")}
    <fieldset class="scan-settings"${https ? "" : " disabled aria-describedby=\"scan-need-https\""}>
      <legend>${panelIcon("settings")}${t.inputTitle}</legend>
      ${clean ? `<fieldset class="scan-source"><legend>${t.source}</legend>
        <div class="scan-source-options">
          ${source("cloudflare", cloudflareAllowed ? t.cloudflareOn : t.cloudflareOff, cloudflareAllowed ? " checked" : " disabled")}
          ${source("manual", t.manualSource, cloudflareAllowed ? "" : " checked")}
        </div>
      </fieldset>
      ${textarea("ips", t.ipsInput, t.ipsHint, "104.16.132.229, 2606:4700::6810:84e5")}
      ${moreOptions(`<div class="scan-start-options">
          ${familyInput}
          ${select("samples", t.samples, [4, 12, 24].map((n) => [n, t.depths[n]]), " scan-cloudflare-only")}
        </div><p class="scan-hint scan-cloudflare-only">${t.coverage}</p>`)}` : `<p class="scan-hint">${t.dnsInputs}</p>
      ${moreOptions(`<div class="scan-start-options">
          ${familyInput}
          <label class="scan-check"><input name="scan_catalog" type="checkbox" value="1" checked> ${t.catalog}</label>
        </div>
        <p class="scan-hint" id="scan-public-only">${t.publicOnly}</p>
        <div class="scan-inputs">
          ${textarea("dns", t.dnsInput, t.dnsHint, "1.1.1.1, [2606:4700:4700::1111]:53", " scan-public-only")}
          ${textarea("doh", t.dohInput, t.dohHint, "https://dns.google/dns-query 8.8.8.8", " scan-public-only")}
        </div>`)}`}
      ${https ? "" : `<p class="scan-note scan-warning" id="scan-need-https">${t.needHttps}</p>`}
      <div class="scan-controls"><button type="submit" class="scan-button scan-primary"${https ? "" : " disabled"}>${panelIcon("search")}${view.start}</button></div>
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
      ${poll ? `<a class="scan-button" href="${pauseUrl}">${panelIcon("pause")}${t.pause}</a>` : `<a class="scan-button scan-primary" href="${pauseUrl}">${panelIcon("refresh")}${t.check}</a>
        <a class="scan-button" href="${scannerUrl(activeTab, true)}">${panelIcon("play")}${t.resume}</a>`}
      ${hasJobId ? `<form method="POST" action="${viewUrl}">${formFields("cancel")}
        <button type="submit" class="scan-button scan-danger">${panelIcon("stop")}${t.cancel}</button></form>` : ""}
    </div>` : "";
    progress = `<section class="scan-section" aria-labelledby="scan-progress-title">
      <div class="scan-heading"><h3 id="scan-progress-title">${panelIcon("doctor")}${t.progress}</h3>${badge(state)}</div>
      ${clean && jobSource ? `<div class="scan-subline">
        <span class="scan-chip">${t.sources[jobSource]}</span>
        <span class="scan-chip">${t.family}: ${jobFamily}</span>
        ${cloudflare && [4, 12, 24].includes(job.samples) ? `<span class="scan-chip">${t.samples}: ${t.depths[job.samples]}</span>` : ""}
      </div>` : ""}
      ${running ? `<p class="scan-note" id="scan-running-note">${poll ? `${t.updates} ${t.keepOpen}` : t.paused}</p>` : ""}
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

    const measured = (ms) => Number.isFinite(ms) && ms >= 0;
    const latency = (ms) => measured(ms) ? format.format(ms) : "&ndash;";
    const table = (id, columns, rows, ipTable = false) => `<div class="scan-table${ipTable ? " is-ip-table" : ""}" tabindex="0" role="region" aria-labelledby="${id}">
      <table aria-labelledby="${id}">
        <thead><tr>${columns.map((column, i) => `<th scope="col"${ipTable && i === 1 ? ` aria-sort="${slow ? "descending" : "ascending"}"` : ipTable && i === 2 ? " data-action" : ""}>${column}</th>`).join("")}</tr></thead>
        <tbody>${rows.join("")}</tbody>
      </table>
    </div>`;
    const verified = [];
    const other = [];
    const jobRows = clean ? job.ips : job.resolvers;
    for (const row of Array.isArray(jobRows) ? jobRows : []) {
      if (!row || (clean ? !isIP(row.address) : !Object.hasOwn(t.kinds, row.kind))) continue;
      const status = clean ? (row.ok === true && Object.hasOwn(t.evidence, row.verification) ? "verified"
        : row.ok == null ? "pending" : "failed") : Object.hasOwn(t.statuses, row.status) ? row.status : "pending";
      (status === "verified" ? verified : other).push({ row, status });
    }
    const best = verified.reduce((low, { row }) => measured(row.ms) ? Math.min(low, row.ms) : low, Infinity);
    if (clean) {
      const byPing = (a, b) => {
        const left = a.row.ms;
        const right = b.row.ms;
        if (!measured(left) || !measured(right)) return Number(measured(right)) - Number(measured(left)) || a.row.id - b.row.id;
        return (slow ? right - left : left - right) || a.row.id - b.row.id;
      };
      verified.sort(byPing);
      other.sort(byPing);
    }
    const selectable = (row) => (clean || row.kind !== "system") && /^[1-9]\d{0,5}$/.test(row.id);
    const importKinds = importing ? [...new Set(verified.filter(({ row }) => selectable(row)).map(({ row }) => clean ? "pool" : row.kind))] : [];
    const multiPick = importKinds.includes("pool") ? "pool-selected" : importKinds.includes("dns") ? "dns-selected" : "";
    const use = (value, label, pin = false) => `<button type="submit" name="scan_pick" value="${escapeHtml(value)}"
      class="scan-button scan-pick${pin ? " is-pin" : ""}"${pin ? ` formaction="${viewUrl}#p-ip-${locale}" aria-describedby="scan-pick-hint"` : ""}
      aria-label="${escapeHtml(`${t.pick}: ${label}`)}">${panelIcon("check")}${t.pick}</button>`;
    const rowActions = (row, label) => selectable(row) ? `<div class="scan-row-actions">
      ${clean || row.kind === "dns" ? `<label class="scan-row-select"><input type="checkbox" name="scan_selected" value="${escapeHtml(row.id)}" aria-label="${escapeHtml(`${t.select}: ${label}`)}"></label>` : ""}
      ${use(`${clean ? "pin" : row.kind}:${row.id}`, label, clean)}
    </div>` : "&ndash;";
    const columns = clean ? [t.address, t.ping] : [t.resolver, t.status, t.families, t.latency];
    const renderRow = ({ row, status }, showImport) => {
      if (clean) return `<tr class="scan-ip-row">
        <th scope="row"><code dir="ltr">${escapeHtml(row.address)}</code>
          <div class="scan-row-details">${badge(status)}<small>${family(isIP(row.address))}</small>
            ${status === "verified" ? `<small class="scan-evidence">${t.evidence[row.verification]}</small>` : ""}</div></th>
        <td><span class="scan-number scan-ping${status === "verified" && row.ms === best ? " is-best" : ""}"><bdi dir="ltr">${latency(row.ms)}</bdi>
          ${measured(row.ms) ? `<small>${t.unit}</small>` : ""}</span></td>
        ${showImport ? `<td class="scan-action">${rowActions(row, row.address)}</td>` : ""}
      </tr>`;
      const kind = t.kinds[row.kind];
      const provider = Object.hasOwn(t.providers, row.provider) ? t.providers[row.provider]
        : PUBLIC_PROVIDERS.has(row.provider) && row.trusted !== true ? row.provider : kind;
      const endpoint = displayEndpoint(row);
      return `<tr>
        <th scope="row"><bdi>${escapeHtml(provider)}</bdi>
          ${endpoint ? `<code dir="ltr">${escapeHtml(endpoint)}</code>` : ""}
          ${provider !== kind ? `<small>${kind}</small>` : ""}</th>
        <td>${badge(status)}</td>
        <td><small>${t.answers}: <bdi dir="ltr">${families(row.families)}</bdi></small>
          <small>${t.verified}: <bdi dir="ltr">${families(row.verifiedFamilies)}</bdi></small></td>
        <td class="scan-number" dir="ltr">${latency(row.ms)}</td>
        ${showImport ? `<td>${rowActions(row, endpoint || provider)}</td>` : ""}
      </tr>`;
    };
    const resultId = clean ? "scan-ips-title" : "scan-resolvers-title";
    const verifiedTable = verified.length ? table(resultId, importKinds.length ? [...columns, t.import] : columns,
      verified.map((entry) => renderRow(entry, importKinds.length > 0)), clean) : "";
    const sortLink = (order, text, current) => `<a href="${scannerUrl(activeTab, poll, order)}#${resultId}"${current ? ' aria-current="true"' : ""}>${text}</a>`;
    const pingTools = clean && (verified.length || other.length) ? `<div class="scan-toolbar">
      <div class="scan-sort" role="group" aria-label="${t.sort}">
        ${sortLink("fast", t.fastest, !slow)}${sortLink("slow", t.slowest, slow)}
      </div>
      ${measured(best) ? `<span class="scan-best">${t.bestPing}<b><bdi dir="ltr">${latency(best)}</bdi> ${t.unit}</b></span>` : ""}
    </div>` : "";
    const importArea = `<div class="scan-import">
      <div><strong id="scan-import-title">${clean ? t.poolTitle : t.importTitle}</strong><p class="scan-hint">${clean ? t.poolHint : t.importHint}</p></div>
      <div class="scan-controls">${importKinds.map((kind) => `<button class="scan-button${clean ? "" : " scan-primary"}" type="submit" name="scan_pick" value="${kind}">${panelIcon("list")}${t.imports[kind]}</button>`).join("")}</div>
    </div>`;
    const selectionHint = multiPick ? `<p class="scan-hint" id="scan-selection-hint">${clean ? t.selectIps : t.selectDns}</p>` : "";
    const selectionButton = multiPick ? `<div class="scan-controls"><button class="scan-button scan-primary" type="submit" name="scan_pick" value="${multiPick}"
      aria-describedby="scan-selection-hint">${panelIcon("check")}${t.imports[multiPick]}</button></div>` : "";
    results = `<section class="scan-results" aria-labelledby="${resultId}">
      <div class="scan-heading"><h3 id="${resultId}" tabindex="-1">${clean ? t.ipResults : t.resolverResults}</h3>
        ${badge("verified", `${t.verified}: ${amount(verified.length)}`)}</div>
      ${!clean && [...verified, ...other].some(({ row }) => row.kind === "doh") ? `<p class="scan-hint">${t.originNote} ${t.dohNote}</p>` : ""}
      ${pingTools}
      ${clean && importKinds.length ? `<p class="scan-hint" id="scan-pick-hint">${t.pickHint}</p>` : ""}
      ${importKinds.length ? `<form method="POST" action="${viewUrl}" aria-labelledby="scan-import-title">
        ${formFields("import")}
        ${clean ? "" : importArea}${selectionHint}${verifiedTable}${selectionButton}${clean ? importArea : ""}
      </form>` : `${state === "done" && !canImport && verified.some(({ row }) => selectable(row)) ? `<p class="scan-note">${t.stale}</p>` : ""}
        ${verifiedTable || `<p class="scan-note">${running ? t.noVerifiedYet : t.noVerified}</p>`}`}
      ${other.length ? `<details class="scan-details">
        <summary id="scan-unverified-title">${running ? t.unfinished : t.unverified}${badge("idle", amount(other.length))}</summary>
        ${table("scan-unverified-title", columns, other.map((entry) => renderRow(entry, false)), clean)}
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
      <div class="scan-brand"><span class="scan-mark" aria-hidden="true">${panelIcon("search")}</span>
        <div><p class="scan-kicker">${t.kicker}</p><h2 id="scan-title" tabindex="-1"${running && poll || clean && state ? "" : " autofocus"}>${t.title}</h2></div>
      </div>
      <div class="scan-head-actions">
        ${startForm && state ? `<button type="submit" form="scan-start-form" class="scan-button scan-primary"${https ? "" : " disabled"}>${panelIcon("refresh")}${t.newScan}</button>` : ""}
        <a class="scan-button scan-close" href="${closeUrl}"${running ? ' aria-describedby="scan-running-note"' : ""}>${panelIcon("close")}${t.close}</a>
      </div>
    </header>
    <div class="scan-layout">
      <div class="scan-rail">
        <p class="scan-rail-title" aria-hidden="true">${t.navigation}</p>
        <nav class="scan-nav" aria-label="${t.navigation}">${nav}</nav>
        <small class="scan-rail-note">${t.oneAtATime}</small>
      </div>
      <div class="scan-body" tabindex="0" role="region" aria-label="${t.content}">
        <div class="scan-intro">
          <div><h3>${panelIcon(activeTab)}${view.title}</h3><p class="scan-hint">${view.intro}</p>
            ${Object.hasOwn(t.route, relayTransport) ? `<div class="scan-route"><span class="scan-chip">${t.route[relayTransport]}</span></div>` : ""}</div>
          <div class="scan-target" id="scan-target"><span>${t.target}</span>${host ? `<code dir="ltr">${escapeHtml(host)}</code>` : `<span>${t.unknownHost}</span>`}</div>
        </div>
        ${Object.hasOwn(t.messages, message) ? `<div class="scan-note scan-warning" role="alert">${t.messages[message]}</div>` : ""}
        ${otherBusy ? `<div class="scan-note scan-warning" id="scan-busy-note"><p>${t.otherBusy}</p>
          <a class="scan-button" href="${scannerUrl(busyTab)}">${t.viewRunning}: ${t.views[busyTab].title}</a>
        </div>` : ""}
        ${proxyActive ? `<div class="scan-note">${t.proxy}</div>` : ""}
        ${progress}
        ${results}
        ${startForm && state ? `<details class="scan-details"><summary><span>${panelIcon("refresh")}${t.newScan}</span></summary>${startForm}</details>` : startForm}
        ${ranges}
      </div>
    </div>
  </section>
</div>`;
}
