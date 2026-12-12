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
.dxc-dock-launch { display:flex;align-items:center;padding:4px;gap:2px }
.dxc-dock-launch > span { height:14px;width:1px;background:var(--line);margin:0 3px }
.dxc-dock .dxc-dock-launch button { padding:6px 10px; min-height:32px; border-radius:18px }
.dxc-dock .dxc-dock-launch button:first-child { color:var(--brand);background:var(--tint);font-weight:600;padding:6px 13px }
.dxc-dock .dxc-dock-launch button:first-child:hover { background:var(--brand);color:var(--paper) }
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
  .dxc-dock[data-open=false]:has(~ .dxc-minimap:not([hidden])) { left:calc(50% - 74px) }
  .dxc-dock[data-open=true]:has(~ .dxc-minimap:not([hidden])) {
    bottom:min(156px,45%);max-height:calc(100% - min(156px,45%) - 8px);
    max-width:calc(100% - 20px);left:50%
  }
  .dxc-dock section { padding:10px;gap:6px }
  .dxc-dock footer { gap:4px }
  .dxc-dock-model { max-width:120px }
}
@container dxc (max-width:490px) {
  .dxc-dock[data-open=false]:has(~ .dxc-minimap:not([hidden])) { left:50%;bottom:156px }
}
@container dxc (max-width:390px) {
  .dxc-dock .dxc-dock-launch button { padding-inline:6px }
  .dxc-dock-launch button:not(:first-child) svg { display:none!important }
  .dxc-dock-model { max-width:100% }
}
`
