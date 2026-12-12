/**
 * Panel chrome. Only theme tokens are used, so the panel follows light and dark
 * themes and every future token rename degrades appearance, never layout.
 *
 * @module dsh-excalidraw-canvas/client/styles
 */

import { DOCK_CSS } from './generation-dock-styles.js'

/** Stylesheet for the canvas panel. */
export const PANEL_CSS = `
.dxc-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base));
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  line-height: 1.4;
}
.dxc-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dxc-select {
  flex: 0 1 auto;
  max-width: 42%;
  height: 24px;
  padding: 0 4px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
}
.dxc-select:focus-visible,
.dxc-input:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 1px;
}
.dxc-create {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.dxc-create-inline {
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 4px;
}
.dxc-create-inline .dxc-input {
  width: 180px;
}
.dxc-input {
  width: 130px;
  height: 24px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
}
.dxc-icon-button {
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dxc-icon-button:hover:not(:disabled) {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
}
.dxc-icon-button:disabled {
  opacity: 0.45;
  cursor: default;
}
.dxc-button {
  flex: 0 0 auto;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dxc-button:hover:not(:disabled) {
  background: var(--dsw-alias-bg-layer-2);
}
.dxc-button:disabled {
  opacity: 0.45;
  cursor: default;
}
.dxc-button.dxc-primary {
  border-color: transparent;
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-base));
}
.dxc-button.dxc-primary:hover:not(:disabled) {
  background: var(--dsw-alias-brand-primary);
  opacity: 0.9;
}
.dxc-button.dxc-quiet {
  border-color: transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
}
.dxc-button.dex-launch {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  color: inherit;
  padding: 0 6px;
}
.dex {
  --surface: #fff;
  --soft: #f2f3f8;
  --edge: #e0e2eb;
  --muted: #666b7d;
  --accent: #5850b8;
  --primary: #625bd0;
  color: #222335;
  background: var(--surface);
  font: 13px/1.5 system-ui, sans-serif;
  border: 1px solid var(--edge);
  border-radius: 16px;
  padding: 0;
  width: min(688px, 94vw);
  max-width: none;
  max-height: 94dvh;
  margin: auto;
  box-shadow: 0 16px 72px #0003;
  color-scheme: light;
}
.dex[data-dark=true] {
  --surface: #222229;
  --soft: #2e2e38;
  --edge: #41414d;
  --muted: #b2b2c3;
  --accent: #c2bfff;
  --primary: #645dd2;
  color: #f0f0f6;
  color-scheme: dark;
}
.dex::backdrop { background: #10111b66; }
.dex * { box-sizing: border-box; }
.dex header, .dex footer, .dex-caption, .dex-field, .dex-flags, .dex-dims, .dex-dims label {
  display: flex; align-items: center; gap: 10px;
}
.dex header { padding: 14px 20px; font-size: 16px; justify-content: space-between; }
.dex fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
.dex section { display:grid; grid-template-columns: 1fr 286px; gap: 22px; padding: 0 20px 18px; }
.dex-art, .dex-settings { display:flex; flex-direction:column; min-width:0; }
.dex-art { gap: 10px; }
.dex-preview {
  display: grid; place-items: center; flex:1;
  min-height: 280px; padding: 18px; border-radius: 10px;
  border: 1px solid var(--edge);
  background: conic-gradient(var(--soft) 25%, var(--surface) 0 50%, var(--soft) 0 75%, var(--surface) 0) 0 0 / 16px 16px;
}
.dex-preview img { width:100%; height:100%; max-height: 310px; min-height:0; object-fit:contain; }
.dex-caption { font-size:12px; color:var(--muted); justify-content:space-between; }
.dex-caption span { white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
.dex-caption b { font-weight:500; font-variant-numeric:tabular-nums; color:var(--accent); white-space:nowrap; }
.dex-settings { gap: 13px; }
.dex button, .dex select, .dex input { font: inherit; color:inherit; margin:0; }
.dex button, .dex select, .dex-dims label {
  background:var(--surface); border:1px solid var(--edge); border-radius:8px; padding: 7px 12px;
}
.dex button, .dex select { cursor:pointer; }
.dex button { display:inline-flex; align-items:center; justify-content:center; gap:6px; font-weight:500; }
.dex button:hover:not(:disabled) { background:var(--soft); }
.dex button:disabled { opacity:.55; cursor:default; }
.dex header button { width:30px; height:30px; background:none; border:0; font-size:22px; color:var(--muted); }
.dex-choices { display:flex; gap:3px; padding:3px; border-radius:9px; background:var(--soft); }
.dex-choices button { flex:1 0 auto; padding:5px 4px; background:transparent; border:0; border-radius:6px; color:var(--muted); font-size:12px; }
.dex-choices button[aria-pressed=true] { background:var(--surface); color:var(--accent); box-shadow:0 1px 4px #1514291c; }
.dex-field { justify-content:space-between; }
.dex select { min-width:60%; max-width:75%; padding:6px 8px; }
.dex-dims, .dex p { margin:0; font-size:12px; color:var(--muted); }
.dex-dims label { flex:1; gap:6px; padding:6px 8px; min-width:0; }
.dex-dims input { padding:0; width:0; flex:1; min-width:0; color:var(--accent); background:transparent; border:0; }
.dex-label { margin-bottom:-6px; }
.dex-flags { gap:14px; flex-wrap:wrap; }
.dex-flags:empty { display:none; }
.dex-flags label { display:flex; gap:6px; align-items:center; cursor:pointer; font-size:12px; }
.dex-flags input { accent-color:var(--primary); }
.dex p.dex-warning { color:#b85b0e; }
.dex[data-dark=true] p.dex-warning { color:#ffb86d; }
.dex footer { padding:14px 20px; border-top:1px solid var(--edge); justify-content:flex-end; flex-wrap:wrap; }
.dex button.dex-primary { color:white; background:var(--primary); border-color:transparent; padding:8px 15px; }
.dex button.dex-primary:hover:not(:disabled) { background:#514ab4; }
@media (max-width:680px) {
  .dex section { grid-template-columns:minmax(0,1fr); gap:15px; padding:0 14px 14px; }
  .dex-preview { height:clamp(100px,24vh,210px); min-height:0; flex:none; padding:10px; }
  .dex-preview img { max-height:calc(clamp(100px,24vh,210px) - 22px); }
  .dex footer { padding:12px; gap:6px; }
}
.dxc-status {
  margin-left: auto;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
}
.dxc-status-error { color: var(--dsw-alias-state-error-primary); }
.dxc-status-conflict { color: var(--dsw-alias-state-warn-primary); }
.dxc-status-saving { color: var(--dsw-alias-label-secondary); }
.dxc-status-saved { color: var(--dsw-alias-state-success-primary); }
.dxc-banner-error {
  background: var(--dsw-alias-bg-layer-2);
  border-bottom-color: var(--dsw-alias-state-error-primary);
}
.dxc-banner {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
}
.dxc-banner-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  color: var(--dsw-alias-label-secondary);
}
.dxc-banner-text strong {
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.dxc-canvas {
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
}
/* Excalidraw forces its onboarding overlay onto an empty scene; inside a dock
   pane it is a branded wall covering the canvas the user just created. */
.dxc-canvas .welcome-screen-center,
.dxc-canvas .welcome-screen-decor {
  display: none !important;
}
.dxc-canvas > .excalidraw {
  height: 100%;
}
.dxc-gif-player {
  position:absolute; inset:0; z-index:var(--zIndex-canvas,1); pointer-events:none; overflow:hidden;
}
.dxc-gif-player > div { position:absolute; top:0; left:0; overflow:hidden }
.dxc-gif-player img { position:absolute; display:block; max-width:none; max-height:none }
.excalidraw button.dxc-gif-toggle {
  position:absolute; left:0; top:0; z-index:var(--zIndex-canvasButtons,3);
  display:flex; align-items:center; gap:5px; padding:4px 8px; border-radius:12px;
  border:1px solid #ffffff40; color:white; background:#191a24da; font:600 11px/14px system-ui;
}
.dxc-gif-toggle::before { content:''; border:4px solid transparent; border-left:6px solid; border-right:none }
.dxc-gif-toggle[aria-pressed=true]::before { width:7px; height:7px; border:none; background:currentColor }
.excalidraw button.dxc-gif-toggle:is(:hover,:focus-visible,[aria-pressed=true]) { background:#5850bf }
/* Fullscreen is the canvas element itself, so the browser paints its own black
   backdrop; give it the panel background instead of a transparent hole. */
.dxc-root:fullscreen {
  background: var(--dsw-alias-bg-layer-1);
}
/* Fallback for a shell that refuses element fullscreen: cover the viewport. */
/* The fullscreen exit is a word, not a glyph, so it reads as an action. */
.dxc-exit-fullscreen {
  border-color: var(--dsw-alias-border-strong);
}
.dxc-root--maximised {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  width: 100vw;
  height: 100vh;
  background: var(--dsw-alias-bg-layer-1);
}
/* Navigator thumbnail: a pointer target floating over the canvas, small enough
   to stay out of the drawing area of a narrow pane. */
.dxc-minimap {
  position: absolute;
  right: 10px;
  /* clear of Excalidraw's own footer buttons, which own the bottom edge */
  bottom: 48px;
  border-radius: 6px;
  overflow: hidden;
  outline: 1px solid var(--dsw-alias-border-default, #8884);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, Canvas) 94%, transparent);
  box-shadow: 0 2px 8px rgb(0 0 0 / 12%);
  cursor: crosshair;
  touch-action: none;
  user-select: none;
  z-index: 4;
}
.dxc-minimap:hover {
  outline-color: var(--dsw-alias-border-strong);
}
.dxc-minimap canvas {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.dxc-minimap-view {
  position: absolute;
  top: 0;
  left: 0;
  box-sizing: border-box;
  border: 1px solid #4385fa;
  border-radius: 2px;
  background: rgb(63 131 248 / 10%);
  cursor: grab;
}
.dxc-minimap[data-dragging], .dxc-minimap[data-dragging] .dxc-minimap-view {
  cursor: grabbing;
}
.dxc-minimap-view:hover, .dxc-minimap[data-dragging] .dxc-minimap-view {
  background: rgb(63 131 248 / 20%);
}
.dxc-empty {
  position: relative;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  text-align: center;
  color: var(--dsw-alias-label-secondary);
}
.dxc-empty > strong {
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 600;
}
.dxc-empty > span {
  max-width: 260px;
}
.dxc-handoff {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
  color: var(--dsw-alias-label-secondary);
}
.dxc-handoff span {
  max-width: 280px;
}
${DOCK_CSS}
.dxc-ai-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.dxc-ai-header strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
}
.dxc-ai-tabs {
  display: inline-flex;
  gap: 4px;
}
.dxc-ai-tab {
  height: 22px;
  padding: 0 7px;
  border-radius: 5px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.dxc-ai-tab--active {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  border-color: var(--dsw-alias-border-l2);
  font-weight: 600;
}
.dxc-ai-textarea {
  width: 100%;
  min-height: 68px;
  resize: vertical;
  padding: 6px 8px;
  box-sizing: border-box;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
}
.dxc-ai-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.dxc-ai-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dxc-ai-modal-backdrop {
  position: absolute;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(0 0 0 / 38%);
  padding: 12px;
}
.dxc-ai-modal {
  width: 360px;
  max-width: 100%;
  max-height: 90%;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 12px 32px rgb(0 0 0 / 30%);
}
.dxc-ai-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dxc-ai-field label {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
}
.dxc-ai-field .dxc-input,
.dxc-ai-field .dxc-select {
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
}
@keyframes dxc-selection-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}
.dxc-selection-bar {
  position: absolute;
  z-index: 16;
  transform: translate(-50%, -100%);
  width: max-content;
  max-width: calc(100% - 8px);
  pointer-events: auto;
  animation: dxc-selection-fade 110ms ease-out;
}
.dxc-canvas:has(.dxc-frame-copy:focus-within) .dxc-selection-bar { visibility: hidden; }
.dxc-selection-bar--below {
  transform: translate(-50%, 0);
}
.dxc-selection-capsule {
  display: flex;
  overflow-x: auto;
  scrollbar-width: none;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 6px 18px rgb(0 0 0 / 20%);
}
.dxc-capsule-btn {
  height: 24px;
  padding: 0 8px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  cursor: pointer;
}
.dxc-capsule-btn:hover:not(:disabled),
.dxc-capsule-btn[aria-expanded="true"] {
  background: var(--dsw-alias-bg-layer-2);
}
.dxc-capsule-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.dxc-ai-inline {
  position: absolute;
  top: calc(100% + 6px);
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
  width: 290px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 8px 24px rgb(0 0 0 / 24%);
}
.dxc-ai-inline > * { flex-shrink: 0; }
.dxc-ai-inline--above { top: auto; bottom: calc(100% + 6px); }
.dxc-ai-inline.dxc-split {
  width: 254px;
  gap: 3px;
  padding: 6px;
}
.dxc-split button, .dxc-split summary {
  box-sizing: border-box;
  width: 100%;
  padding: 7px 10px;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  border: 0;
  text-align: left;
}
.dxc-split button:hover, .dxc-split summary:hover {
  background: var(--dsw-alias-bg-layer-2);
}
.dxc-split-choice {
  display: grid;
  grid-template-columns: 18px 1fr auto;
  align-items: center;
  gap: 2px 8px;
}
.dxc-split-choice small, .dxc-split-choice span:last-of-type, .dxc-split summary {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
}
.dxc-split-choice small { grid-column: 2 / -1; }
.dxc-split-choice strong { font-size: 13px; }
.dxc-split-choice .dxc-split-type { text-align: center; font: bold 17px Georgia, serif; }
.dxc-split details { border-top: 1px solid var(--dsw-alias-border-l2); padding-top: 3px; }
.dxc-ai-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dxc-settings-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
  box-sizing: border-box;
  font-size: 13px;
  color: var(--dsw-alias-label-primary);
}
.dxc-settings-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dxc-settings-section-head {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dxc-settings-section-head strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
}
.dxc-settings-section-head span {
  font-size: 12px;
  line-height: 1.45;
  color: var(--dsw-alias-label-secondary);
}
.dxc-settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.dxc-settings-label {
  font-size: 13px;
  color: var(--dsw-alias-label-primary);
}
.dxc-segmented {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  gap: 2px;
}
.dxc-segmented-btn {
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dxc-segmented-btn:hover {
  color: var(--dsw-alias-label-primary);
}
.dxc-segmented-btn--active {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.dxc-settings-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dxc-settings-form .dxc-ai-field label {
  font-size: 12px;
}
.dxc-settings-form .dxc-input,
.dxc-settings-form .dxc-select {
  height: 30px;
  font-size: 12.5px;
}
.dxc-settings-form .dxc-button {
  height: 28px;
  padding: 0 12px;
  font-size: 12.5px;
}
.dxc-settings-probe {
  font-size: 12px;
  line-height: 1.4;
  color: var(--dsw-alias-label-secondary);
  word-break: break-word;
}
.dxc-settings-stats {
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.dxc-roles-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
}
.dxc-roles-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 8px;
}
.dxc-profile-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 2px;
}
.dxc-profile-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dxc-profile-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
}
.dxc-profile-card--editing {
  border-color: var(--color-primary, #6965db);
}
.dxc-profile-meta {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1 1 auto;
}
.dxc-profile-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.dxc-profile-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
}
.dxc-profile-sub {
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dxc-profile-badge {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 500;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
}
.dxc-profile-badge--role {
  border-color: color-mix(in srgb, var(--color-primary, #6965db) 45%, transparent);
  background: color-mix(in srgb, var(--color-primary, #6965db) 15%, transparent);
}
.dxc-profile-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
}
.dxc-profile-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-base);
}
.dxc-ai-select-compact {
  max-width: 175px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dxc-ai-warn {
  font-size: 11px;
  line-height: 1.4;
  color: #d97706;
}
.dxc-job-profile {
  display: inline-flex;
  align-items: center;
  max-width: 120px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 500;
  border: 1px solid var(--dxc-gen-border, var(--dsw-alias-border-l2));
  background: var(--dxc-gen-surface-2, var(--dsw-alias-bg-layer-2));
  color: var(--dxc-gen-text-muted, var(--dsw-alias-label-secondary));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* Frame Layers panel & Image Inspector embedded inside Excalidraw's left inspector. */
.dxc-canvas .App-menu__left[data-dxc-frame-layers-menu="true"],
.dxc-canvas .App-menu__left[data-dxc-image-info-menu="true"] {
  width: 268px !important;
  max-width: calc(100% - 24px);
  overflow-x: hidden !important;
}
.dxc-canvas .App-menu__left[data-dxc-frame-layers-menu="true"] .panelColumn,
.dxc-canvas .App-menu__left[data-dxc-image-info-menu="true"] .panelColumn {
  min-width: 0;
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
}
.dxc-image-info-host {
  min-width: 0 !important;
  min-inline-size: 0 !important;
  width: 100%;
  max-width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  box-sizing: border-box;
}
.dxc-image-info {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px 8px;
  border-radius: 8px;
  border: 1px solid var(--color-border-outline-variant, var(--dsw-alias-border-l1));
  background: var(--color-surface-low, var(--dsw-alias-bg-base));
  color: var(--color-on-surface, var(--dsw-alias-label-primary));
  font-size: 11px;
  line-height: 1.4;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
}
.dxc-image-info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
.dxc-image-info-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  color: var(--color-gray-60, var(--dsw-alias-label-secondary));
}
.dxc-image-info-value {
  flex: 1 1 auto;
  min-width: 0;
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dxc-image-info-sub {
  font-weight: 400;
  color: var(--color-gray-60, var(--dsw-alias-label-secondary));
}
.dxc-image-info-tag {
  padding: 0 4px;
  border-radius: 4px;
  font-size: 9.5px;
  background: var(--color-surface-high, var(--dsw-alias-bg-layer-2));
  color: var(--color-on-surface, var(--dsw-alias-label-primary));
}
.dxc-image-info-path-block {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-top: 4px;
  border-top: 1px solid var(--color-border-outline-variant, var(--dsw-alias-border-l1));
  min-width: 0;
}
.dxc-image-info-path {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 10px;
  line-height: 1.35;
  color: var(--color-gray-60, var(--dsw-alias-label-secondary));
  word-break: break-all;
  user-select: text;
  max-height: 54px;
  overflow-y: auto;
}
.dxc-image-info-copy {
  height: 18px;
  padding: 0 6px;
  border-radius: 4px;
  border: 1px solid var(--color-border-outline-variant, var(--dsw-alias-border-l2));
  background: var(--color-surface-high, var(--dsw-alias-bg-layer-2));
  color: var(--color-on-surface, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 10px;
  cursor: pointer;
}
.dxc-image-info-copy:hover {
  border-color: var(--color-primary, #6965db);
}
.dxc-canvas fieldset[data-dxc-frame-layers="true"] {
  min-width: 0 !important;
  min-inline-size: 0 !important;
  width: 100%;
  max-width: 100%;
  overflow: hidden;
  box-sizing: border-box;
}
.dxc-canvas fieldset[data-dxc-frame-layers="true"] > .buttonList {
  display: none !important;
}
.dxc-frame-layers-host {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
}
.dxc-frame-layers {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  user-select: none;
}
.dxc-frame-layers-head {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  min-width: 0;
  height: 24px;
  padding: 0 6px;
  box-sizing: border-box;
  border-radius: 6px;
  border: 1px solid transparent;
  background: var(--color-surface-high, var(--dsw-alias-bg-layer-2));
  color: var(--color-on-surface, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.dxc-frame-layers-head:hover {
  border-color: var(--color-primary, var(--dsw-alias-border-l2));
}
.dxc-frame-layers-head--active {
  border-color: var(--color-primary, #6965db);
  background: color-mix(in srgb, var(--color-primary, #6965db) 16%, transparent);
}
.dxc-frame-layers-title {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dxc-frame-layers-count {
  flex: 0 0 auto;
  font-size: 10px;
  opacity: 0.7;
}
.dxc-frame-layers-empty {
  padding: 8px 6px;
  font-size: 11px;
  color: var(--color-gray-50, var(--dsw-alias-label-secondary));
  text-align: center;
}
.dxc-plate {
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  padding: 14px;
  font: 13px/1.5 system-ui, sans-serif;
  max-width: 88vw;
  margin: auto;
}
.dxc-plate::backdrop { background: #0007; }
.dxc-plate header { display: flex; align-items: center; justify-content: space-between; font-weight: 600; }
.dxc-plate button { color: inherit; background: transparent; border: 0; cursor: pointer; font-size: 20px; }
.dxc-plate img { display: block; margin: 8px auto; max-width: 82vw; max-height: 70vh; background: #eee; }
.dxc-plate p { margin: 8px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dxc-frame-copy {
  display: grid;
  gap: 5px;
  min-width: 0;
  font-size: 11px;
}
.dxc-font-info { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; opacity: .8; }
.dxc-frame-copy label { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dxc-frame-copy label span { flex-shrink: 0; }
.dxc-frame-copy select, .dxc-frame-copy textarea {
  min-width: 0;
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--default-border-color, #8886);
  background: var(--color-surface-low, var(--dsw-alias-bg-layer-1));
  color: var(--color-on-surface, var(--dsw-alias-label-primary));
  border-radius: 6px;
  font: inherit;
  padding: 5px;
}
.dxc-frame-copy textarea {
  user-select: text;
  font-size: 13px;
  line-height: 1.45;
  resize: vertical;
  max-height: 144px;
}
.dxc-frame-copy textarea:focus { outline: 1px solid var(--color-primary, #6965db); }
.dxc-frame-copy small { color: var(--color-danger, #ce5620); font-size: 11px; }
.dxc-frame-layers-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  max-height: 220px;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 2px 1px;
  box-sizing: border-box;
  overscroll-behavior: contain;
}
.dxc-layer-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  height: 28px;
  padding: 0 4px;
  border-radius: 6px;
  border: 1px solid transparent;
  color: var(--color-on-surface, var(--dsw-alias-label-primary));
  font-size: 11px;
  cursor: grab;
  box-sizing: border-box;
}
.dxc-layer-row:hover {
  background: var(--color-surface-high, var(--dsw-alias-bg-layer-2));
}
.dxc-layer-row--selected {
  background: color-mix(in srgb, var(--color-primary, #6965db) 18%, transparent);
  border-color: color-mix(in srgb, var(--color-primary, #6965db) 55%, transparent);
}
.dxc-layer-row--hidden .dxc-layer-name,
.dxc-layer-row--hidden .dxc-layer-thumb,
.dxc-layer-row--hidden .dxc-layer-glyph {
  opacity: 0.4;
}
.dxc-layer-row--hidden .dxc-layer-name {
  text-decoration: line-through;
}
.dxc-layer-row--dragging {
  opacity: 0.45;
  cursor: grabbing;
}
.dxc-layer-row--drop-before::before,
.dxc-layer-row--drop-after::after {
  content: '';
  position: absolute;
  left: 4px;
  right: 4px;
  height: 2px;
  border-radius: 2px;
  background: var(--color-primary, #6965db);
  pointer-events: none;
}
.dxc-layer-row--drop-before::before { top: -2px; }
.dxc-layer-row--drop-after::after { bottom: -2px; }
.dxc-layer-grip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  opacity: 0.45;
}
.dxc-layer-row:hover .dxc-layer-grip {
  opacity: 0.85;
}
.dxc-layer-thumb {
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  border-radius: 4px;
  overflow: hidden;
  border: 1px solid var(--color-border-outline, var(--dsw-alias-border-l1));
  background-color: #ffffff;
  background-image:
    linear-gradient(45deg, #d8d8d8 25%, transparent 25%),
    linear-gradient(-45deg, #d8d8d8 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #d8d8d8 75%),
    linear-gradient(-45deg, transparent 75%, #d8d8d8 75%);
  background-size: 8px 8px;
  background-position: 0 0, 0 4px, 4px -4px, -4px 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.dxc-layer-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.dxc-layer-glyph {
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  border-radius: 4px;
  border: 1px solid var(--color-border-outline, var(--dsw-alias-border-l1));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  opacity: 0.85;
}
.dxc-layer-name {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dxc-layer-actions {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 1px;
}
.dxc-layer-act {
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  opacity: 0.4;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.dxc-layer-row:hover .dxc-layer-act,
.dxc-layer-act--on {
  opacity: 0.95;
}
.dxc-layer-act:hover {
  background: var(--color-surface-mid, var(--dsw-alias-bg-layer-1));
}
.dxc-layer-act--on {
  color: var(--color-primary, #6965db);
}
.dxc-frame-layers-head-row {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
}
.dxc-frame-layers-head-row .dxc-frame-layers-head {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
}
.dxc-frame-svg-btn {
  flex: 0 0 auto;
  height: 24px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid var(--color-border-outline, var(--dsw-alias-border-l1));
  background: var(--color-surface-low, var(--dsw-alias-bg-layer-1));
  color: inherit;
  font: inherit;
  font-size: 10px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  cursor: pointer;
}
.dxc-frame-svg-btn:hover {
  background: var(--color-surface-high, var(--dsw-alias-bg-layer-2));
}
.dxc-frame-layers-dock {
  position: absolute;
  left: 16px;
  top: 68px;
  z-index: 6;
  width: 268px;
  max-width: calc(100% - 32px);
  padding: 10px;
  box-sizing: border-box;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 4px 16px rgb(0 0 0 / 20%);
}
/* Non-blocking Canvas generation placeholder overlay */
@keyframes dxc-gen-spin {
  to { transform: rotate(360deg); }
}
.dxc-gen-overlay {
  position: absolute;
  inset: 0;
  /* Sit above Excalidraw's drawing canvases (z-index 1..2) and strictly below its UI layer (z-index 4). */
  z-index: 3;
  pointer-events: none;
  overflow: hidden;
  --dxc-gen-surface: #f8f9fc;
  --dxc-gen-surface-2: #eef0f6;
  --dxc-gen-border: rgba(15, 23, 42, 0.14);
  --dxc-gen-text: #1e293b;
  --dxc-gen-text-muted: #64748b;
}
.dxc-gen-overlay--dark {
  --dxc-gen-surface: #232329;
  --dxc-gen-surface-2: #2d2d36;
  --dxc-gen-border: rgba(255, 255, 255, 0.14);
  --dxc-gen-text: #f1f5f9;
  --dxc-gen-text-muted: #94a3b8;
}
.dxc-gen-card {
  position: absolute;
  top: 0;
  left: 0;
  box-sizing: border-box;
  border-radius: 10px;
  border: 1.5px dashed color-mix(in srgb, var(--color-primary, #6965db) 60%, transparent);
  background: linear-gradient(
    110deg,
    color-mix(in srgb, var(--dxc-gen-surface) 90%, transparent) 25%,
    color-mix(in srgb, var(--color-primary, #6965db) 12%, var(--dxc-gen-surface)) 50%,
    color-mix(in srgb, var(--dxc-gen-surface) 90%, transparent) 75%
  );
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  overflow: hidden;
  box-shadow: 0 4px 18px rgb(0 0 0 / 8%);
}
.dxc-gen-card--replace {
  background: color-mix(in srgb, var(--dxc-gen-surface) 64%, transparent);
}
.dxc-gen-card--error {
  border-style: solid;
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e03131) 70%, transparent);
  background: color-mix(in srgb, var(--dxc-gen-surface) 92%, var(--dsw-alias-state-error-primary, #e03131) 8%);
}
.dxc-gen-card[hidden],
.dxc-gen-card[data-compact] .dxc-gen-error-text,
.dxc-gen-card[data-compact]:not(.dxc-gen-card--error) .dxc-gen-body > :not(.dxc-gen-spinner) {
  display: none;
}
.dxc-gen-card[data-compact] {
  padding: 0;
}
.dxc-gen-card[data-tiny]:not(.dxc-gen-card--error) {
  overflow: visible;
}
.dxc-gen-card[data-tiny] .dxc-gen-close {
  top: calc(50% - 11px);
  left: calc(100% + 4px);
  right: auto;
}
.dxc-gen-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  max-width: 100%;
  text-align: center;
}
.dxc-gen-spinner {
  display: block;
  width: 24px;
  height: 24px;
  color: var(--color-primary, #6965db);
  flex: 0 0 auto;
}
.dxc-gen-card[data-compact] .dxc-gen-spinner {
  width: 18px;
  height: 18px;
}
.dxc-gen-spinner circle:last-child {
  transform-origin: 50% 50%;
  animation: dxc-gen-spin 0.8s linear infinite;
}
@media (prefers-reduced-motion: reduce) {
  .dxc-gen-spinner circle:last-child { animation: none; }
}
.dxc-gen-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: var(--dxc-gen-text);
  background: color-mix(in srgb, var(--dxc-gen-surface-2) 92%, transparent);
  border: 1px solid var(--dxc-gen-border);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dxc-gen-badge--error {
  color: var(--dsw-alias-state-error-primary, #e03131);
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e03131) 45%, transparent);
}
.dxc-gen-prompt {
  margin: 0;
  font-size: 11px;
  line-height: 1.35;
  color: var(--dxc-gen-text-muted);
  max-width: 240px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}
.dxc-gen-error-text {
  margin: 0;
  font-size: 11px;
  line-height: 1.35;
  color: var(--dsw-alias-state-error-primary, #e03131);
  max-width: 260px;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}
.dxc-gen-timer {
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  color: var(--dxc-gen-text-muted);
}
.dxc-gen-close {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid var(--dxc-gen-border);
  border-radius: 999px;
  background: color-mix(in srgb, var(--dxc-gen-surface) 94%, transparent);
  color: var(--dxc-gen-text-muted);
  font-size: 14px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  pointer-events: auto;
}
.dxc-gen-close:hover {
  color: var(--dxc-gen-text);
  background: var(--dxc-gen-surface-2);
}
.dxc-gen-actions {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  pointer-events: auto;
}
`
