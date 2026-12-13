export const LIBRARY_CSS = `
.dal {
  --paper: #fff; --surface: #f1f1f6; --line: #e2e2ea; --ink: #22232a;
  --soft: #686978; --brand: #5751bd; --tint: #eae9ff; --danger: #b32436;
  color:var(--ink);font:12px/1.5 system-ui,sans-serif;
}
.dal-dark {
  color-scheme:dark;--paper:#202026;--surface:#2d2d36;--line:#40404c;--ink:#ededf4;
  --soft:#b1b1c0;--brand:#c2bfff;--tint:#403e6a;--danger:#ff929a;
}
.dxc-empty .dal { text-align:left }
.dxc-empty .dal-launch { top:16px }
.dxc-empty .dal-panel { top:60px }
.dal * { box-sizing:border-box }
.dal button,.dal select,.dal input { color:inherit;background:transparent;border:0;border-radius:6px;font:inherit }
.dal button { cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:5px 7px;min-height:28px }
.dal button:hover,.dal select:hover { background:var(--surface) }
.dal button:disabled { opacity:.46;cursor:default }
.dal button[aria-pressed=true],.dal button[aria-expanded=true] { color:var(--brand);background:var(--tint) }
.dal button:focus-visible,.dal input:focus,.dal select:focus { outline:2px solid var(--brand);outline-offset:-2px }
.dal .dal-launch { position:absolute;right:16px;top:66px;height:36px;min-width:81px;gap:8px;z-index:5;background:#ececf3 }
.dal-dark .dal-launch { background:#232329 }
.dal-panel {
  position:absolute;right:16px;top:110px;z-index:18;width:min(380px,calc(100% - 32px));height:min(670px,calc(100% - 126px));
  background:var(--paper);border:1px solid var(--line);border-radius:14px;box-shadow:0 14px 44px #0002,0 2px 8px #0001;
  display:flex;flex-direction:column;gap:10px;padding:14px;overflow:auto;overscroll-behavior:contain;
}
.dal small { font-size:11px;color:var(--soft) }
.dal-row { display:flex;align-items:center;gap:4px }
.dal-fill { flex:1;min-width:0 }
.dal .dal-head strong { font-size:15px;margin-right:4px }
.dal-head button:last-child { font-size:20px;line-height:18px }
.dal-head button:not([aria-label]) { color:var(--brand);background:var(--tint) }
.dal input[type=search],.dal form input { background:var(--surface);width:100%;padding:8px 12px }
.dal .dal-filters { flex-wrap:wrap;gap:2px }
.dal .dal-filters button { padding-inline:8px }
.dal select { max-width:52%;padding:4px;cursor:pointer }
.dal option { background:var(--paper);color:var(--ink) }
.dal-grid { display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:max-content;gap:12px;align-content:start;overflow:auto;min-height:92px;flex:1;overscroll-behavior:contain }
.dal-grid article { position:relative;overflow:hidden;border-radius:9px;border:1px solid var(--line) }
.dal article[data-checked=true] { outline:2px solid var(--brand);outline-offset:-2px }
.dal button.dal-card { display:block;padding:0;width:100%;text-align:left;cursor:grab }
.dal-card > span:last-of-type { display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:7px 9px }
.dal-card b,.dal-card small { position:absolute;top:6px;right:6px;background:var(--paper);padding:2px 6px;border-radius:5px;color:var(--brand);display:flex;align-items:center;gap:4px }
.dal-card small { left:6px;right:auto }
.dal-thumb { display:grid;place-items:center;aspect-ratio:1.35;overflow:hidden;background:var(--surface);width:100% }
.dal-thumb[data-diagram] { background:white;grid-template-rows:minmax(0,1fr) }
.dal-thumb img { width:100%;height:100%;object-fit:contain;min-height:0;pointer-events:none }
.dal-grid article .dal-row { position:absolute;bottom:34px;left:4px;right:4px;background:var(--paper);border-radius:7px;gap:0;justify-content:space-evenly;box-shadow:0 2px 8px #0002;visibility:hidden }
.dal-grid article .dal-row button { min-width:0;padding:4px;flex:1 }
.dal-grid article:hover .dal-row,.dal-grid article:focus-within .dal-row { visibility:visible }
.dal .dal-star { font-size:17px;line-height:18px }
.dal .dal-detail { display:flex;flex-direction:column;gap:10px;overflow:auto;overflow-wrap:anywhere }
.dal-detail > * { flex-shrink:0 }
.dal-detail .dal-thumb { aspect-ratio:auto;border-radius:8px;cursor:grab }
.dal-detail .dal-thumb img { max-height:320px;height:auto }
.dal .dal-layer .dal-thumb { width:54px;height:50px }
.dal-layer { cursor:grab }
.dal-prompt { background:var(--surface);border-radius:8px;padding:10px;white-space:pre-wrap }
.dal-prompt button,.dal a { color:var(--brand) }
.dal .dal-danger,.dal [role=alert] { color:var(--danger) }
.dal [role=alert],.dal-panel > small { overflow-wrap:anywhere;max-height:70px;overflow:auto }
.dal-empty { grid-column:1/-1;display:flex;align-items:center;gap:12px;flex-direction:column;color:var(--soft);margin-top:40px }
.dal-more { position:absolute;right:5px;bottom:5px;max-height:calc(100% - 10px);overflow:auto;display:grid;background:var(--paper);border:1px solid var(--line);box-shadow:0 3px 12px #0002;border-radius:8px;padding:3px }
.dal-confirm { padding:12px }
.dal-confirm .dal-row { justify-content:flex-end }
.dal-batch { border-top:1px solid var(--line);padding-top:8px }

`
