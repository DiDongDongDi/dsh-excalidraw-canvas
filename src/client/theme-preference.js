/**
 * Independent canvas theme preference (`system` | `light` | `dark`).
 *
 * Stored in `localStorage` and synchronized across open tabs via the `storage`
 * event so the user can view a canvas in light mode inside a dark IDE (or vice
 * versa) without mutating the saved document or export look.
 *
 * Pure JS with zero React/Excalidraw imports so unit tests run directly in Node.
 *
 * @module dsh-excalidraw-canvas/client/theme-preference
 */

/** Storage key shared across every canvas panel tab in this origin. */
export const THEME_STORAGE_KEY = 'dsh-excalidraw-canvas.theme'
/** Same-window event name so changes in Plugin Settings update open panels immediately. */
export const THEME_CHANGE_EVENT = 'dsh-excalidraw-canvas:theme-change'

/** Allowed preference values in toolbar cycle order. */
export const THEME_PREFERENCES = ['system', 'light', 'dark']

/**
 * Read the stored canvas theme preference, falling back to `'system'`.
 * @param storage - Web Storage implementation (defaults to `globalThis.localStorage`).
 * @returns `'system' | 'light' | 'dark'`.
 */
export function readThemePreference(storage = globalThis.localStorage) {
  try {
    const saved = storage?.getItem?.(THEME_STORAGE_KEY)
    return THEME_PREFERENCES.includes(saved) ? saved : 'system'
  } catch {
    return 'system'
  }
}

/**
 * Persist a canvas theme preference; `'system'` clears the override key.
 * @param preference - `'system' | 'light' | 'dark'`.
 * @param storage - Web Storage implementation (defaults to `globalThis.localStorage`).
 */
export function storeThemePreference(
  preference,
  storage = globalThis.localStorage,
  target = globalThis.window,
) {
  if (!THEME_PREFERENCES.includes(preference)) return
  try {
    if (preference === 'system') {
      storage?.removeItem?.(THEME_STORAGE_KEY)
    } else {
      storage?.setItem?.(THEME_STORAGE_KEY, preference)
    }
  } catch {
    // Blocked or full storage still lets the current tab apply the theme.
  }
  try {
    if (target && typeof target.dispatchEvent === 'function' && typeof Event === 'function') {
      target.dispatchEvent(new Event(THEME_CHANGE_EVENT))
    }
  } catch {
    // Non-DOM test environments may omit EventTarget.
  }
}

/**
 * Advance to the next preference in toolbar cycle order (`system` -> `light` -> `dark` -> `system`).
 * @param current - current preference.
 * @returns next preference.
 */
export function nextThemePreference(current) {
  const index = THEME_PREFERENCES.indexOf(current)
  return THEME_PREFERENCES[(index + 1) % THEME_PREFERENCES.length]
}

/**
 * Flip between explicit light and dark for the `Shift+Alt+D` shortcut:
 * when following `'system'`, flips to the opposite of the host theme.
 * @param current - current preference.
 * @param hostDark - whether the host DSH chrome is currently dark.
 * @returns `'light' | 'dark'`.
 */
export function toggleLightDark(current, hostDark) {
  const currentlyDark = resolveCanvasDark(current, hostDark)
  return currentlyDark ? 'light' : 'dark'
}

/**
 * Resolve the effective dark-mode boolean for `<Excalidraw theme={...} />`.
 * @param preference - `'system' | 'light' | 'dark'`.
 * @param hostDark - whether the host DSH chrome is currently dark.
 * @returns true for dark theme, false for light theme.
 */
export function resolveCanvasDark(preference, hostDark) {
  if (preference === 'dark') return true
  if (preference === 'light') return false
  return Boolean(hostDark)
}

/**
 * Subscribe to theme preference changes saved by another tab/window.
 * @param onChange - called with the updated preference.
 * @param target - EventTarget (defaults to `globalThis.window`).
 * @param storage - Web Storage passed to `readThemePreference`.
 * @returns cleanup function removing the listener.
 */
export function onThemePreferenceStored(
  onChange,
  target = globalThis.window,
  storage = globalThis.localStorage,
) {
  if (!target || typeof target.addEventListener !== 'function') return () => {}
  const onStorage = (event) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      onChange(readThemePreference(storage))
    }
  }
  const onLocal = () => {
    onChange(readThemePreference(storage))
  }
  target.addEventListener('storage', onStorage)
  target.addEventListener(THEME_CHANGE_EVENT, onLocal)
  return () => {
    target.removeEventListener('storage', onStorage)
    target.removeEventListener(THEME_CHANGE_EVENT, onLocal)
  }
}
