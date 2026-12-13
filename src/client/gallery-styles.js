export const GALLERY_CSS = `
.dal .dg-launch { top:112px;z-index:6 }
.dxc-empty .dal .dg-launch { top:62px }
.dg-launch[hidden],.dg-dialog [hidden] { display:none!important }
.dg-shade { position:absolute;inset:0;z-index:40;background:#10102377;display:grid;place-items:center;container-type:inline-size }
.dg-dialog { width:86%;height:86%;background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:18px;box-shadow:0 18px 70px #0004;overflow:hidden;display:flex;flex-direction:column;font:13px/1.5 system-ui,sans-serif;text-align:left }
.dg-bar,.dg-tools,.dg-actions,.dg-tabs { display:flex;align-items:center;gap:6px;flex-wrap:wrap }
.dg-bar { padding:14px 20px;border-bottom:1px solid var(--line);gap:10px }
.dg-bar strong { font-size:17px;letter-spacing:.2px }
.dg-bar button { min-width:30px }
.dg-bar .dg-close { font-size:21px;line-height:20px }
.dg-dialog button { border-radius:8px;white-space:nowrap }
.dg-dialog button:focus-visible,.dg-dialog input:focus { outline:2px solid var(--brand);outline-offset:-2px }
.dg-tools { padding:12px 20px;gap:8px }
.dg-tools input,.dg-tools select { background:var(--surface);padding:8px 10px;min-width:0;border-radius:8px }
.dg-tools input { flex:1 1 180px }
.dg-tools select { max-width:18%;text-overflow:ellipsis }
.dg-tabs { padding-left:14px }
.dg-tabs button { font-weight:550;padding:6px 12px }
.dg-feed { flex:1;display:flex;gap:14px;padding:0 20px 20px;overflow-y:auto;overscroll-behavior:contain;align-items:flex-start }
.dg-col { min-width:0;flex:1 }
.dg-card { margin-bottom:16px;position:relative }
.dg-dialog button.dg-photo { display:block;width:100%;padding:0;text-align:left;white-space:normal;overflow:hidden }
.dg-photo img,.dg-art img { display:block;width:100%;height:auto;border-radius:11px;background:var(--surface);min-height:72px }
.dg-diagram .dal-thumb { background:#fff;cursor:grab;border-radius:10px;border:1px solid var(--line) }
.dg-diagram .dg-photo .dal-thumb { aspect-ratio:1.8;grid-template-rows:minmax(0,1fr);padding:6px }
.dg-diagram .dal-thumb img { width:100%;height:100%;object-fit:contain;background:white;min-height:0;border-radius:0 }
.dg-diagram .dg-art .dal-thumb { aspect-ratio:auto;height:100%;min-height:0;grid-template-rows:minmax(0,1fr) }
.dg-diagram .dg-art img { max-height:100%;object-fit:contain }
.dg-diagram .dg-art { position:relative }
.dg-viewport { position:absolute;inset:14px;overflow:auto;overscroll-behavior:contain;container-type:size }
.dg-sheet { width:100%;height:100% }
.dg-sheet[data-zoom] { width:max(100%,min(250cqw,250cqh * var(--ratio)));height:max(100%,min(250cqh,250cqw / var(--ratio))) }
.dg-dialog button.dg-zoom { position:absolute;bottom:28px;right:28px;background:var(--paper);border:1px solid var(--line);box-shadow:0 2px 8px #0002 }
.dg-card.dg-diagram .dg-actions { margin-top:6px;gap:2px }
.dg-card.dg-diagram .dg-actions button { font-size:12px;padding:5px 8px }
.dg-name { padding:7px 4px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block;font-weight:600 }
.dg-photo small { padding:2px 4px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis }
.dg-card .dg-star { position:absolute;right:8px;top:8px;background:var(--paper);border-radius:50%;font-size:17px;width:30px;height:30px;box-shadow:0 2px 8px #0002 }
.dg-card .dg-quick { display:none;position:absolute;left:6px;right:6px;bottom:56px;justify-content:space-evenly;border-radius:9px;background:var(--paper);padding:3px;box-shadow:0 2px 12px #0003;gap:0 }
.dg-card:hover .dg-quick,.dg-card:focus-within .dg-quick { display:flex }
.dg-quick button { font-size:12px;padding:5px }
.dg-dialog .dg-quick button { padding-inline:5px }
.dg-card .dg-quick:has([aria-expanded=true]) { display:flex;bottom:4px;flex-wrap:wrap;max-height:calc(100% - 8px);overflow:auto }
.dg-quick .dg-actions { width:100%;flex-wrap:wrap;justify-content:center;gap:0 }
.dg-quick .dg-actions button { flex:1 }
.dg-detail { display:grid;grid-template-columns:minmax(0,1.4fr) minmax(320px,1fr);overflow:auto;flex:1;overscroll-behavior:contain }
.dg-art { display:grid;place-items:center;background:var(--surface);overflow:auto;padding:16px;min-height:150px }
.dg-art img { max-height:100%;height:100%;object-fit:contain;min-height:0 }
.dg-dialog img { cursor:grab }
.dg-info { display:flex;flex-direction:column;padding:22px;gap:14px;overflow:auto;overflow-wrap:anywhere }
.dg-info > * { flex:none }
.dg-prompt { border-top:1px solid var(--line);padding-top:12px }
.dg-prompt button:last-child { color:var(--brand);background:var(--tint) }
.dg-info h2 { font-size:19px;line-height:1.4;margin:0 }
.dg-info a { color:var(--brand);text-decoration:underline }
.dg-info pre { margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.75 system-ui,sans-serif;background:var(--surface);border-radius:10px;padding:14px;user-select:text;cursor:text }
.dg-info small,.dg-notice { color:var(--soft);font-size:12px }
.dg-notice { margin:6px 20px;overflow:auto;max-height:65px;overflow-wrap:anywhere }
.dg-gap { flex:1 }
.dg-confirm { position:absolute;inset:0;z-index:1;background:#10102366;display:grid;place-items:center }
.dg-confirm > div { padding:24px;border-radius:12px;background:var(--paper);box-shadow:0 8px 36px #0003 }
.dg-confirm .dg-actions { margin-top:16px;justify-content:flex-end }
.dg-dialog button.dg-primary { background:var(--brand);color:var(--paper);font-weight:600;padding-inline:12px }
.dg-missing { padding:35px 8px;text-align:center;display:block;background:var(--surface);border-radius:9px;color:var(--soft);cursor:pointer;overflow-wrap:anywhere }
.dg-empty { margin:60px auto;text-align:center;color:var(--soft) }
@container (max-width:940px) {
  .dg-dialog { width:96%;height:96%;border-radius:12px }
  .dg-tabs { padding:0;order:2;width:100%;gap:2px;flex-wrap:nowrap;overflow-x:auto }
  .dg-tabs button { padding:5px 7px }
  .dg-tools,.dg-bar { padding:9px 12px;gap:6px }
  .dg-feed { padding:0 12px;gap:10px }
  .dg-tools input { flex-basis:100% }
  .dg-tools select { max-width:26% }
}
@container (max-width:720px) {
  .dg-detail { display:block }
  .dg-info { overflow:visible;padding:14px }
  .dg-art { height:34vh;padding:8px }
  .dg-dialog { font-size:12px }
  .dg-quick button { padding:3px }
}
`
