/**
 * Pure geometry, viewport projection, and job-list merging for non-blocking
 * Canvas generation placeholders (both panel-initiated and Agent-initiated).
 *
 * Zero React/DOM imports so unit tests run directly in Node.
 *
 * @module dsh-excalidraw-canvas/client/generation-jobs
 */

const DEFAULT_GAP = 44
const DEFAULT_SINGLE_HEIGHT = 420
const DEFAULT_SVG_LONG_EDGE = 760
const COMPACT_MIN_WIDTH = 140
// Ring, mode, profile, two lines of prompt, timer and their spacing.
const RUNNING_MIN_HEIGHT = 164
const ERROR_MIN_HEIGHT = 96

function round1(n) {
  return Math.round(n * 10) / 10
}

/** Parse `"W:H"` aspect ratio string into numeric `W / H`, falling back to `fallbackBox` or `1`. */
export function aspectRatioValue(ratio, fallbackBox = null) {
  if (typeof ratio === 'string') {
    const match = /^\s*(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)\s*$/.exec(ratio)
    if (match) {
      const w = Number(match[1])
      const h = Number(match[2])
      if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return w / h
    }
  }
  if (fallbackBox && Number.isFinite(fallbackBox.width) && Number.isFinite(fallbackBox.height) && fallbackBox.height > 0) {
    return fallbackBox.width / fallbackBox.height
  }
  return 1
}

/** Axis-aligned bounding box of a non-empty list of Excalidraw elements, or null. */
export function elementsBoundingBox(elements) {
  if (!Array.isArray(elements) || elements.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const el of elements) {
    if (!el || el.isDeleted === true) continue
    const x1 = Number(el.x ?? 0)
    const y1 = Number(el.y ?? 0)
    const w = Number(el.width ?? 0)
    const h = Number(el.height ?? 0)
    minX = Math.min(minX, Math.min(x1, x1 + w))
    minY = Math.min(minY, Math.min(y1, y1 + h))
    maxX = Math.max(maxX, Math.max(x1, x1 + w))
    maxY = Math.max(maxY, Math.max(y1, y1 + h))
  }
  if (!Number.isFinite(minX)) return null
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  }
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.width - 2
    && a.x + a.width > b.x + 2
    && a.y < b.y + b.height - 2
    && a.y + a.height > b.y + 2
}

/**
 * Compute the Canvas scene rectangle `{ x, y, width, height }` for a new
 * generation placeholder, mirroring Host `resolveBlockOrigin` + `planImagePlacements`
 * and staggering horizontally past any active non-`replace` placeholder on the same Canvas.
 */
export function computePlaceholderRect({
  elements = [],
  targetIds = [],
  anchor = 'below',
  aspectRatio = '',
  mode = 'single',
  existingJobs = [],
  viewport = null,
  gap = DEFAULT_GAP,
  defaultHeight = DEFAULT_SINGLE_HEIGHT,
} = {}) {
  const live = Array.isArray(elements) ? elements.filter(el => el && el.isDeleted !== true) : []
  const targetIdSet = new Set(Array.isArray(targetIds) ? targetIds.map(String).filter(Boolean) : [])
  const targetElements = targetIdSet.size > 0 ? live.filter(el => targetIdSet.has(el.id)) : []
  const targetBox = elementsBoundingBox(targetElements)
  const sceneBox = elementsBoundingBox(live)
  const hasContent = sceneBox !== null

  if (anchor === 'replace' && targetBox !== null) {
    return {
      x: round1(targetBox.x),
      y: round1(targetBox.y),
      width: round1(targetBox.width),
      height: round1(targetBox.height),
    }
  }

  const ratio = aspectRatioValue(aspectRatio, targetBox)
  let height
  if (targetBox !== null && anchor === 'beside') {
    height = Math.min(1200, Math.max(80, Math.round(targetBox.height)))
  } else if (mode === 'svg_layering') {
    height = ratio >= 1 ? Math.round(DEFAULT_SVG_LONG_EDGE / ratio) : DEFAULT_SVG_LONG_EDGE
    height = Math.min(1200, Math.max(180, height))
  } else {
    height = Math.min(1200, Math.max(80, Math.round(defaultHeight)))
  }
  const width = targetBox !== null && anchor === 'beside' && (!aspectRatio || String(aspectRatio).trim() === '')
    ? round1(targetBox.width)
    : round1(height * ratio)

  let x
  let y
  if (anchor === 'beside' && targetBox !== null) {
    x = targetBox.x + targetBox.width + gap
    y = targetBox.y
  } else if (anchor === 'right' && hasContent) {
    x = sceneBox.x + sceneBox.width + 64
    y = sceneBox.y + sceneBox.height / 2 - height / 2
  } else if (anchor === 'origin') {
    x = 0
    y = 0
  } else if (!hasContent) {
    const vw = Number(viewport?.width ?? 0)
    const vh = Number(viewport?.height ?? 0)
    const zoom = Number(viewport?.zoom?.value ?? 1)
    if (vw > 0 && vh > 0 && Number.isFinite(zoom) && zoom > 0) {
      const scrollX = Number(viewport?.scrollX ?? 0)
      const scrollY = Number(viewport?.scrollY ?? 0)
      // Reserve ~56px for Excalidraw's floating top toolbar so the placeholder
      // and finished image land centered in the unobstructed canvas area.
      const topInset = Math.min(56, vh * 0.12)
      const centerSceneX = -scrollX + vw / (2 * zoom)
      const centerSceneY = -scrollY + (vh + topInset) / (2 * zoom)
      x = centerSceneX - width / 2
      y = centerSceneY - height / 2
    } else {
      x = 0
      y = 0
    }
  } else {
    x = sceneBox.x + sceneBox.width / 2 - width / 2
    y = sceneBox.y + sceneBox.height + 64
  }

  // Stagger rightward past any active non-replace placeholders so concurrent tasks never overlap.
  const rect = { x: round1(x), y: round1(y), width, height }
  const blockers = (Array.isArray(existingJobs) ? existingJobs : [])
    .filter(job => job && job.anchor !== 'replace' && job.rect && Number.isFinite(job.rect.x))
  let guard = 0
  while (guard < 24) {
    const hit = blockers.find(job => rectsOverlap(rect, job.rect))
    if (!hit) break
    rect.x = round1(hit.rect.x + hit.rect.width + gap)
    guard += 1
  }
  return rect
}

/**
 * Project one generation job's scene rectangle into Excalidraw viewport CSS
 * coordinates. For `replace` jobs, follows live target element coordinates if
 * the user dragged or resized the target mid-flight, falling back to `job.rect`
 * if deleted.
 */
export function projectJobToViewport(job, elements, appState) {
  const hidden = { visible: false, compact: false, left: 0, top: 0, width: 0, height: 0 }
  if (!job?.rect || !appState || typeof appState !== 'object') return hidden
  const viewportW = Number(appState.width ?? 0)
  const viewportH = Number(appState.height ?? 0)
  const zoom = Number(appState.zoom?.value ?? 1)
  if (viewportW <= 0 || viewportH <= 0 || !Number.isFinite(zoom) || zoom <= 0) return hidden

  let sceneRect = job.rect
  if (job.anchor === 'replace' && Array.isArray(job.targetIds) && job.targetIds.length > 0 && Array.isArray(elements)) {
    const idSet = new Set(job.targetIds)
    const liveTargets = elements.filter(el => el && el.isDeleted !== true && idSet.has(el.id))
    const liveBox = elementsBoundingBox(liveTargets)
    if (liveBox !== null) sceneRect = liveBox
  }

  const scrollX = Number(appState.scrollX ?? 0)
  const scrollY = Number(appState.scrollY ?? 0)
  const left = (sceneRect.x + scrollX) * zoom
  const top = (sceneRect.y + scrollY) * zoom
  const width = sceneRect.width * zoom
  const height = sceneRect.height * zoom

  const visible = left + width >= -20 && left <= viewportW + 20 && top + height >= -20 && top <= viewportH + 20
  const minHeight = job.status === 'error' ? ERROR_MIN_HEIGHT : RUNNING_MIN_HEIGHT
  const compact = width < COMPACT_MIN_WIDTH || height < minHeight
  return {
    visible,
    compact,
    left: Math.round(left * 10) / 10,
    top: Math.round(top * 10) / 10,
    width: Math.max(24, Math.round(width * 10) / 10),
    height: Math.max(24, Math.round(height * 10) / 10),
  }
}

/**
 * Combine client-local panel jobs and Host-reported Agent jobs for the active
 * Canvas, isolating by `canvasKey` and deduplicating panel jobs echoed by Host.
 */
export function mergeHostAndLocalJobs(localJobs, hostJobs, activeCanvasKey) {
  if (!activeCanvasKey) return []
  const localForCanvas = (Array.isArray(localJobs) ? localJobs : [])
    .filter(job => job && job.canvasKey === activeCanvasKey)
  const localIds = new Set(localForCanvas.map(job => job.id))
  const hostForCanvas = (Array.isArray(hostJobs) ? hostJobs : [])
    .filter(job => job && (!job.clientJobId || !localIds.has(job.clientJobId)))
  return [...localForCanvas, ...hostForCanvas]
}
