// Static, decorative SVGs: no scripts, external assets, or user-controlled markup.
const PATHS = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  network: '<rect x="8" y="3" width="8" height="6" rx="1"/><path d="M12 9v5M5 17v-3h14v3"/><rect x="2" y="17" width="6" height="4" rx="1"/><rect x="16" y="17" width="6" height="4" rx="1"/>',
  clean: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  dns: '<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.01M7 17.5h.01M11 6.5h6M11 17.5h6"/>',
  fragment: '<path d="M4 5h6M4 12h4M4 19h6M14 3v4m0 3v4m0 3v4M18 5h2m-2 7h2m-2 7h2"/>',
  relay: '<path d="M3 7h17l-4-4M21 17H4l4 4M20 7l-4 4M4 17l4-4"/>',
  outbound: '<path d="M14 3h7v7m0-7L10 14M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  doctor: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  compare: '<path d="M8 3v18m8-18v18M4 7l4-4 4 4m0 10 4 4 4-4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  language: '<path d="M3 5h12M9 3v2M5 5c0 6 5 10 9 11M13 5c0 6-5 10-10 12m11 4 4-10 4 10m-6-3h4"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2Z"/><path d="M7 3v6h10V3M7 21v-8h10v8"/>',
  list: '<path d="M9 5h12M9 12h12M9 19h12M3 5h.01M3 12h.01M3 19h.01"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  warning: '<path d="m12 3 10 18H2L12 3Z"/><path d="M12 9v5m0 3h.01"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 6a8 8 0 0 1 14 6M4 12a8 8 0 0 0 14 6"/>',
  pause: '<path d="M8 4v16M16 4v16"/>',
  play: '<path d="m7 3 14 9-14 9V3Z"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  buffer: '<path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  link: '<path d="m10 13 4-4m-6 7-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m0 2 1-1a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0"/>'
};

export function panelIcon(name) {
  const key = Object.hasOwn(PATHS, name) ? name : "settings";
  return `<svg class="panel-icon" data-icon="${key}" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[key]}</svg>`;
}

export const PANEL_ICON_CSS = `
.panel-icon{display:inline-block;inline-size:1.1em;block-size:1.1em;flex:none;vertical-align:-.16em;pointer-events:none;margin-inline-end:.4em}
.panel-page-link .panel-icon{inline-size:1.1rem;block-size:1.1rem;margin:0;color:#cbbaff}
.panel-nav-icon{display:grid;place-items:center;flex:none;inline-size:1.8rem;block-size:1.8rem;border-radius:8px;background:rgba(167,139,250,.12)}
:is(h1,h2,h3)>.panel-icon{color:#cbbaff}
.scan-button>.panel-icon,.scan-nav-icon>.panel-icon,.scan-mark>.panel-icon{margin:0}
.scan-nav-icon>.panel-icon{inline-size:1.1rem;block-size:1.1rem}
.scan-mark>.panel-icon{inline-size:1.5rem;block-size:1.5rem}
`;
