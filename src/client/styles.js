/**
 * Panel chrome. Only theme tokens are used, so the panel follows light and dark
 * themes and every future token rename degrades appearance, never layout.
 *
 * @module dsh-excalidraw-canvas/client/styles
 */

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
/* A button plus its format caret: one visual unit, menu anchored to it. */
.dxc-split {
  position: relative;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
}
.dxc-caret {
  width: 12px;
  height: 24px;
  margin-left: -2px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 9px;
  line-height: 1;
  cursor: pointer;
}
.dxc-caret:hover:not(:disabled) {
  color: var(--dsw-alias-label-primary);
}
.dxc-caret:disabled {
  opacity: 0.45;
  cursor: default;
}
.dxc-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 20;
  min-width: 168px;
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 6px 20px rgb(0 0 0 / 18%);
}
.dxc-menu-item {
  height: 26px;
  padding: 0 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}
.dxc-menu-item:hover {
  background: var(--dsw-alias-bg-layer-2);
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
  border: 1px solid var(--dsw-alias-border-default);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 82%, transparent);
  box-shadow: 0 2px 8px rgb(0 0 0 / 12%);
  cursor: crosshair;
  touch-action: none;
  z-index: 4;
}
.dxc-minimap:hover {
  border-color: var(--dsw-alias-border-strong);
}
.dxc-empty {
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
.dxc-empty strong {
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 600;
}
.dxc-empty span {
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
.dxc-ai-anchor {
  position: relative;
  display: inline-flex;
  align-items: center;
}
.dxc-ai-popover {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 30;
  width: 310px;
  max-width: min(340px, 90vw);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 10px 28px rgb(0 0 0 / 24%);
}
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
.dxc-ai-note {
  font-size: 11px;
  color: var(--dsw-alias-state-warn-primary);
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
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  pointer-events: auto;
  animation: dxc-selection-fade 110ms ease-out;
}
.dxc-selection-bar--below {
  transform: translate(-50%, 0);
}
.dxc-selection-capsule {
  display: inline-flex;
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
.dxc-capsule-btn:hover:not(:disabled) {
  background: var(--dsw-alias-bg-layer-2);
}
.dxc-capsule-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.dxc-ai-inline {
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
`
