// Follow the editor's own layout switch, including when only the pane resizes.
const mobile = '.dxc-canvas:has(> .excalidraw--mobile .App-bottom-bar)'
const editing = mobile + ':has(.App-toolbar-content > .ToolIcon_type_button--show)'

// Make room for a second row when the native actions fill the footer.
const twoRows = root => `
  ${root} .App-bottom-bar .App-toolbar-content { padding-top:46px;justify-content:space-between }
  ${root} .App-bottom-bar .App-toolbar-content > div:last-child { margin-left:0 }
  ${root} .App-toolbar-content .dropdown-menu--mobile { bottom:93px }
  ${root} > .dal, ${root} > .dxc-minimap {
    --dxc-row-bottom:60px;
    --dxc-footer-clearance:112px;
  }
`

export const DOCK_CSS = `
.dxc-dock {
  position:absolute; left:50%; bottom:20px; transform:translateX(-50%); z-index:12;
  max-width:calc(100% - 24px); width:max-content; border-radius:24px;
  border:1px solid var(--line); background:var(--paper); color-scheme:light;
  box-shadow:0 3px 12px #18153510,0 8px 32px #1815350d;
}
.dxc-dock.dal-dark { color-scheme:dark; box-shadow:0 4px 20px #0005 }
.dxc-dock [hidden] { display:none }
.dal.dxc-dock button { white-space:nowrap; gap:6px; border-radius:9px; color:var(--soft) }
.dal.dxc-dock button:hover { color:var(--ink) }
.dal.dxc-dock .dxc-dock-launch {
  display:flex; min-height:38px; padding:8px 16px; border-radius:24px;
  color:var(--brand); background:var(--tint); font-weight:600
}
.dal.dxc-dock .dxc-dock-launch:hover { background:var(--brand);color:var(--paper) }
.dxc-dock[data-open=true] {
  z-index:17; width:520px; border-radius:18px;max-height:calc(100% - 40px); overflow:auto;
  overscroll-behavior:contain;box-shadow:0 3px 12px #18153510,0 10px 40px #18153518;
}
.dxc-dock section { padding:12px 14px;display:flex;flex-direction:column;gap:9px }
.dxc-dock header,.dxc-dock footer,.dxc-dock label,.dxc-dock-refs,.dxc-dock-case,.dxc-dock strong {
  display:flex;align-items:center;gap:6px;flex-wrap:wrap;
}
.dxc-dock strong { font-size:14px; font-weight:600; margin-right:auto }
.dxc-dock strong svg { color:var(--brand) }
.dal.dxc-dock header select { color:var(--soft);font-size:12px }
.dal.dxc-dock .dxc-dock-add {
  border:1px dashed var(--line);color:var(--brand);padding:4px 10px
}
.dal.dxc-dock .dxc-dock-thumb { width:46px;height:46px;padding:0;position:relative;overflow:hidden;background:var(--surface) }
.dxc-dock-thumb img { width:100%;height:100%;object-fit:cover }
.dxc-dock-thumb span,.dxc-dock-thumb b { position:absolute;left:0;bottom:0;padding:0 5px;background:#111a;color:white;font-size:11px;border-radius:0 6px 0 0 }
.dxc-dock-thumb b { display:none;inset:0;font-size:20px;line-height:46px;border-radius:0 }
.dxc-dock-thumb:is(:focus-visible,:hover) b { display:block }
.dxc-dock textarea {
  display:block; width:100%; min-height:68px; max-height:220px; resize:vertical;
  background:transparent; border:0; color:var(--ink); font:inherit; font-size:14px;line-height:1.6;
  padding:2px; outline:none;
}
.dxc-dock textarea::placeholder { color:var(--soft);opacity:.85 }
.dxc-dock:focus-within { border-color:color-mix(in srgb,var(--brand) 48%,var(--line)) }
.dxc-dock footer { border-top:1px solid var(--line); padding-top:10px }
.dxc-gif-options { display:flex; align-items:center; flex-wrap:wrap; gap:6px 14px; color:var(--soft) }
.dxc-gif-options small { margin-left:auto; font-variant-numeric:tabular-nums }
.dal.dxc-dock select,.dxc-dock-model { cursor:pointer; height:30px; padding:0 6px; border-radius:8px; background:var(--surface); max-width:100% }
.dxc-dock-model { position:relative; padding:0 10px; max-width:160px;flex-wrap:nowrap }
.dxc-dock-model span,.dxc-dock-case span { white-space:nowrap;overflow:hidden;text-overflow:ellipsis }
.dxc-dock-model::after { content:'';width:5px;height:5px;border-right:1.5px solid;border-bottom:1.5px solid;transform:translateY(-1px) rotate(45deg);flex:none }
.dxc-dock-model select { position:absolute;inset:0;width:100%;opacity:0 }
.dxc-dock-model:focus-within { outline:2px solid var(--brand) }
.dal.dxc-dock .dxc-dock-submit { background:#6259cf;color:white;min-height:33px;margin-left:auto;padding:6px 16px;font-size:13px;font-weight:600 }
.dxc-dock .dxc-dock-submit:enabled:hover { background:#5046bd }
.dxc-dock-case { padding:5px 8px;background:var(--surface);border-radius:9px }
.dxc-dock-case span { flex:1 }
.dxc-dock-case small { width:100% }
.dxc-dock label input { accent-color:var(--brand) }
.dxc-dock [role=alert] { color:var(--danger) }
@media (prefers-reduced-motion:no-preference) {
  .dxc-dock section { animation:dxc-dock-enter .15s ease-out }
  @keyframes dxc-dock-enter { from { opacity:.45;transform:translateY(6px) } }
}
.dxc-canvas { container-name:dxc;container-type:inline-size }
@container dxc (max-width:990px) {
  .dxc-dock[data-open=true] { bottom:58px;max-height:calc(100% - 68px) }
}
@container dxc (max-width:840px) {
  .dxc-dock[data-open=true]:has(~ .dxc-minimap:not([hidden])) {
    max-width:calc(100% - 172px);left:calc(50% - 74px)
  }
}
@container dxc (max-width:740px) {
  .dxc-dock { bottom:58px }
}
@container dxc (max-width:590px) {
  .dxc-selection-bar:has(~ .dxc-dock[data-open=true]) { visibility:hidden }
  .dxc-dock[data-open=true]:has(~ .dxc-minimap:not([hidden])) {
    bottom:min(156px,45%);max-height:calc(100% - min(156px,45%) - 8px);
    max-width:calc(100% - 20px);left:50%
  }
  .dxc-dock section { padding:10px;gap:6px }
  .dxc-dock footer { gap:4px }
  .dxc-dock-model { max-width:120px }
}
@container dxc (max-width:440px) {
  .dxc-dock[data-open=false]:has(~ .dxc-minimap:not([hidden])) { bottom:156px }
}
@container dxc (max-width:390px) {
  .dxc-dock-model { max-width:100% }
}

/* The mobile footer has a 32px tool row, 8px padding and a 14px inset.
   Keep the native selection tools together on the left and history on the right. */
${mobile} {
  --dxc-row-bottom:22px;
  --dxc-footer-clearance:74px;
}
${mobile} .App-bottom-bar .App-toolbar-content { justify-content:flex-start;gap:4px }
${mobile} .App-bottom-bar .App-toolbar-content > div:last-child { margin-left:auto }
${mobile} .dal .dal-launch {
  top:auto;bottom:var(--dxc-row-bottom);right:calc(50% + 52px);
  height:32px;min-width:0;padding:0 10px;gap:6px;background:transparent;
  white-space:nowrap;
}
${mobile} .dal .dg-launch { left:calc(50% + 52px);right:auto }
${mobile} .dal .dal-launch:hover { background:var(--surface) }
${mobile} .dal .dal-launch[aria-expanded=true] { background:var(--tint) }
${mobile} .dxc-dock[data-open=false] {
  bottom:var(--dxc-row-bottom);box-shadow:none;border:0;background:transparent;
}
${mobile} .dxc-dock .dxc-dock-launch {
  min-height:32px;height:32px;padding:0 10px;border-radius:7px;
}
${mobile} .dxc-minimap { right:14px;bottom:var(--dxc-footer-clearance) }
${mobile} .dal-panel, ${mobile} .dxc-dock[data-open=true] {
  top:auto;bottom:var(--dxc-footer-clearance);max-height:calc(100% - var(--dxc-footer-clearance) - 12px);
}
${mobile} .dxc-dock[data-open=true] { left:50%;max-width:calc(100% - 28px) }
${mobile}:has(.dxc-dock[data-open=true],.App-mobile-menu,.dropdown-menu--mobile) .dxc-minimap { visibility:hidden }
${mobile}:has(.App-mobile-menu,.dropdown-menu--mobile) :is(.dxc-selection-bar,.dal-panel,.dxc-dock[data-open=true]) { visibility:hidden }
@container dxc (max-width:600px) {
  ${mobile} .dal .dal-launch { width:32px;padding:0 }
  ${mobile} .dal-launch span { display:none }
}
@container dxc (max-width:510px) { ${twoRows(editing)} }
@container dxc (max-width:360px) { ${twoRows(mobile)} }
`
