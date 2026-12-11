/**
 * Pure helpers for identifying, normalizing, and comparing Excalidraw canvas
 * targets (`{ name }` vs `{ path }`) so external navigation or session-metadata
 * updates for the already-open document never unmount and reload Excalidraw.
 *
 * @module dsh-excalidraw-canvas/client/canvas-target
 */

/**
 * Identity of one document selection: a picker name or a workspace path.
 * @param target - `{ name }`, `{ path }`, or null.
 * @returns a comparable string.
 */
export function targetKey(target) {
  if (target === null || target === undefined) return ''
  if (typeof target.path === 'string' && target.path !== '') return `path:${target.path}`
  return `name:${target.name ?? ''}`
}

/**
 * The name a tab chip and the picker show for one selection.
 * @param target - `{ name }` or `{ path }`.
 * @returns the canvas name without its extension.
 */
export function targetLabel(target) {
  if (target === null || target === undefined) return ''
  if (typeof target.name === 'string' && target.name !== '') return target.name
  const file = String(target.path ?? '').split('/').pop() ?? ''
  return file.replace(/\.excalidraw$/i, '')
}

/**
 * Normalize a workspace-relative or absolute canvas path for equality checks.
 * @param value - raw path string.
 * @returns normalized forward-slash path without leading `./`.
 */
export function normalizeCanvasPath(value) {
  if (typeof value !== 'string') return ''
  return value.trim().replace(/\\/g, '/').replace(/^\.\//, '')
}

/**
 * Decode a `dsh-resource://file/...` address into a workspace path.
 *
 * This is the address the Conversation and the Files tree hand to
 * `ctx.sidebarRight.openResource`, and the reason a `.excalidraw` link opens in
 * this panel rather than a text preview.
 * @param address - the tab's content address.
 * @returns `{ sessionId, path }` for a file address, or null.
 */
export function parseFileAddress(address) {
  const prefix = 'dsh-resource://file/'
  if (typeof address !== 'string' || !address.startsWith(prefix)) return null
  const parts = address.slice(prefix.length).split('/')
  const decode = segment => {
    try {
      return decodeURIComponent(segment)
    } catch {
      return segment
    }
  }
  if (parts[0] === 'session' && parts.length >= 3) {
    const rawSession = decode(parts[1])
    const sessionId = rawSession !== '' && rawSession !== 'null' && rawSession !== 'undefined'
      ? rawSession
      : undefined
    return { sessionId, path: parts.slice(2).map(decode).join('/') }
  }
  if (parts[0] === 'absolute' && parts.length >= 2) {
    return { sessionId: undefined, path: `/${parts.slice(1).map(decode).join('/')}` }
  }
  return null
}

/**
 * Resolve the canonical path of one target using the known canvas inventory
 * and an optional already-loaded path hint.
 * @param target - `{ name }` or `{ path }`.
 * @param canvases - current inventory entries (`{ name, path }`).
 * @param fallbackPath - canonical path already returned by `/api/scene` for this target.
 * @returns normalized path, or empty string when unknown.
 */
function resolveTargetPath(target, canvases, fallbackPath = '') {
  if (target === null || target === undefined) return ''
  if (typeof target.path === 'string' && target.path.trim() !== '') {
    return normalizeCanvasPath(target.path)
  }
  if (typeof target.name === 'string' && target.name.trim() !== '') {
    const entry = Array.isArray(canvases)
      ? canvases.find(item => item && item.name === target.name)
      : undefined
    if (typeof entry?.path === 'string' && entry.path.trim() !== '') {
      return normalizeCanvasPath(entry.path)
    }
    const hint = normalizeCanvasPath(fallbackPath)
    if (hint !== '') return hint
  }
  return ''
}

/**
 * Whether two target descriptors refer to the same canvas document on disk.
 *
 * Handles the common case where the panel opened a canvas via picker/localStorage
 * as `{ name: 'canvas-3' }` and an external navigation later arrives as
 * `{ path: 'excalidraw/canvas-3.excalidraw' }`.
 * @param a - current target (may be null).
 * @param b - incoming target (may be null).
 * @param canvases - known inventory entries (`{ name, path }`).
 * @param loadedPath - canonical path returned by `/api/scene` for `a`, if known.
 * @returns true when both targets refer to the same document.
 */
export function isSameCanvasTarget(a, b, canvases = [], loadedPath = null) {
  if (a == null && b == null) return true
  if (a == null || b == null) return false
  if (targetKey(a) === targetKey(b)) return true

  const pathA = resolveTargetPath(a, canvases, typeof loadedPath === 'string' ? loadedPath : '')
  const pathB = resolveTargetPath(b, canvases)
  if (pathA !== '' && pathB !== '') {
    return pathA === pathB
  }

  // Only when one side is `{ name }` and inventory hasn't loaded yet, match
  // against the filename if the path sits inside the default canvas folder.
  const named = a.path === undefined && typeof a.name === 'string' && a.name !== ''
    ? a
    : (b.path === undefined && typeof b.name === 'string' && b.name !== '' ? b : null)
  const pathed = typeof a.path === 'string' && a.path !== ''
    ? a
    : (typeof b.path === 'string' && b.path !== '' ? b : null)
  if (named !== null && pathed !== null && (!Array.isArray(canvases) || canvases.length === 0)) {
    const norm = normalizeCanvasPath(pathed.path)
    const label = targetLabel({ path: norm })
    return label !== '' && label === named.name
  }

  return false
}

/**
 * Decide whether the editor must clear (`setScene(null)`) and re-fetch a
 * document from Host when `[canvas, sessionId]` updates.
 * @param options - `{ prevLoaded, nextTarget, nextSessionId, canvases }`.
 * @returns true when a fresh load is genuinely required.
 */
export function shouldReloadDocument({ prevLoaded, nextTarget, nextSessionId, canvases = [] }) {
  if (nextTarget === null || nextTarget === undefined) return true
  if (prevLoaded === null || prevLoaded === undefined) return true
  if (!isSameCanvasTarget(prevLoaded.target, nextTarget, canvases, prevLoaded.path)) return true

  const prevSession = typeof prevLoaded.session === 'string' && prevLoaded.session !== '' ? prevLoaded.session : null
  const nextSession = typeof nextSessionId === 'string' && nextSessionId !== '' ? nextSessionId : null
  if (prevSession !== null && nextSession !== null && prevSession !== nextSession) {
    return true
  }
  return false
}
