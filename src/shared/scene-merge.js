/**
 * Element-level three-way merge for Excalidraw scenes.
 *
 * Pure JS with zero React/Excalidraw imports so both the browser panel and
 * Node tests can run it directly. When the document on disk moves underneath
 * an editor with unsaved changes (for example, an agent wrote new nodes while
 * the user moved an existing box), this merges by element id rather than
 * forcing a whole-file overwrite.
 *
 * @module dsh-excalidraw-canvas/shared/scene-merge
 */

/** The canvas settings persisted in a `.excalidraw` file; volatile UI state stays out. */
export const SAVED_APP_STATE = ['viewBackgroundColor', 'gridModeEnabled', 'gridSize', 'gridStep']

/**
 * Pick only the persisted `appState` keys so scroll, zoom and selection never
 * dirty the saved file or produce spurious merge conflicts.
 * @param appState - raw Excalidraw appState.
 * @returns a plain object containing only known persisted keys present in `appState`.
 */
export function pickSavedAppState(appState = {}) {
  if (appState === null || typeof appState !== 'object') return {}
  const picked = {}
  for (const key of SAVED_APP_STATE) {
    if (key in appState && appState[key] !== undefined) {
      picked[key] = appState[key]
    }
  }
  return picked
}

/** Return the element when live, or undefined when absent or soft-deleted. */
const live = element => (element && element.isDeleted !== true ? element : undefined)

/**
 * Whether two live elements represent the exact same revision.
 *
 * Comparing `versionNonce` alongside `version` catches two independent edits
 * that happen to increment `version` to the same integer.
 * @param a - live element or undefined.
 * @param b - live element or undefined.
 * @returns true when both are absent or carry the same version pair.
 */
export function sameElement(a, b) {
  if (a === b) return true
  if (a === undefined || b === undefined) return false
  if (typeof a.version === 'number' && typeof b.version === 'number') {
    if (a.version !== b.version) return false
    if (typeof a.versionNonce === 'number' && typeof b.versionNonce === 'number') {
      return a.versionNonce === b.versionNonce
    }
    return a.versionNonce === b.versionNonce
  }
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Three-way merge of Excalidraw scenes by element id.
 *
 * - Elements changed only locally (`mine`) keep `mine`'s version (including deletions).
 * - Elements changed only externally (`outside`) take `outside`'s version (including additions/deletions).
 * - Elements changed differently on both sides keep `mine`'s version (the user's active edit wins)
 *   and record their id in `stats.conflicts`.
 * - Persisted `appState` keys merge field-by-field across `SAVED_APP_STATE`.
 * - Embedded `files` merge as `{ ...outside.files, ...mine.files }`.
 *
 * @param base - common ancestor scene (last revision this panel loaded or saved).
 * @param outside - latest scene currently on disk.
 * @param mine - local unsaved scene from the editor.
 * @returns `{ ok: true, scene, stats }` or `{ ok: false, scene: null, stats: null }`.
 */
export function mergeScenes(base, outside, mine) {
  if (!Array.isArray(base?.elements) || !Array.isArray(outside?.elements) || !Array.isArray(mine?.elements)) {
    return { ok: false, scene: null, stats: null }
  }

  const byId = scene => {
    const map = new Map()
    for (const element of scene.elements) {
      if (element && typeof element.id === 'string') map.set(element.id, element)
    }
    return map
  }

  const was = byId(base)
  const theirs = byId(outside)
  const ours = byId(mine)

  // Preserve disk ordering first, then append ids introduced only locally.
  const orderedIds = []
  const seen = new Set()
  for (const element of outside.elements) {
    if (element && typeof element.id === 'string' && !seen.has(element.id)) {
      seen.add(element.id)
      orderedIds.push(element.id)
    }
  }
  for (const element of mine.elements) {
    if (element && typeof element.id === 'string' && !seen.has(element.id)) {
      seen.add(element.id)
      orderedIds.push(element.id)
    }
  }

  const elements = []
  let keptMine = 0
  let tookOutside = 0
  const conflicts = []

  for (const id of orderedIds) {
    const baseEl = live(was.get(id))
    const outsideEl = live(theirs.get(id))
    const mineEl = live(ours.get(id))

    const mineChanged = !sameElement(baseEl, mineEl)
    const outsideChanged = !sameElement(baseEl, outsideEl)

    let chosen
    if (mineChanged && !outsideChanged) {
      chosen = mineEl
      keptMine += 1
    } else if (!mineChanged && outsideChanged) {
      chosen = outsideEl
      tookOutside += 1
    } else if (mineChanged && outsideChanged) {
      chosen = mineEl
      if (!sameElement(mineEl, outsideEl)) {
        conflicts.push(id)
      }
      keptMine += 1
    } else {
      chosen = outsideEl
    }

    if (chosen !== undefined) {
      elements.push(chosen)
    }
  }

  // Drop orphaned bound text whose container was removed during the merge.
  const liveIds = new Set(elements.map(element => element.id))
  const cleaned = elements.filter(element => (
    element.type !== 'text'
    || typeof element.containerId !== 'string'
    || element.containerId === ''
    || liveIds.has(element.containerId)
  ))

  const baseApp = pickSavedAppState(base.appState)
  const outsideApp = pickSavedAppState(outside.appState)
  const mineApp = pickSavedAppState(mine.appState)
  const appState = { ...outsideApp }
  for (const key of SAVED_APP_STATE) {
    if (key in mineApp && mineApp[key] !== baseApp[key]) {
      appState[key] = mineApp[key]
    }
  }

  const files = {
    ...(outside.files && typeof outside.files === 'object' ? outside.files : {}),
    ...(mine.files && typeof mine.files === 'object' ? mine.files : {}),
  }

  const scene = {
    ...outside,
    type: 'excalidraw',
    version: 2,
    source: outside.source ?? mine.source ?? 'dsh-excalidraw-canvas',
    elements: cleaned,
    appState,
    files,
  }

  return {
    ok: true,
    scene,
    stats: { keptMine, tookOutside, conflicts },
  }
}
