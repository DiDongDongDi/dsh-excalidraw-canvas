/**
 * Pure coordinate & visibility calculation for the floating selection capsule
 * toolbar rendered above active Excalidraw selections.
 *
 * Zero React/DOM imports so unit tests run directly in Node.
 *
 * @module dsh-excalidraw-canvas/client/selection-toolbar
 */

import { detectMaskSelection } from './mask-rasterizer.js'

const BAR_GAP = 12
const TOP_SAFE_MARGIN = 58
const HORIZONTAL_CLAMP_MARGIN = 96
const BOTTOM_SAFE_MARGIN = 48

/** Position the popup relative to the capsule, without changing its anchor. */
export function selectionPopoverPosition({ width, height, left, top, barHeight, triggerCenter, popupWidth, popupHeight }) {
  const inset = 4
  const gap = 6
  const below = height - top - barHeight - gap - inset
  const above = top - gap - inset
  const x = Math.max(inset, Math.min(left + triggerCenter - popupWidth / 2, width - popupWidth - inset))
  return {
    left: x - left,
    above: popupHeight > below && above > below,
    maxHeight: Math.max(0, above, below),
  }
}

/**
 * Compute floating selection toolbar position and visibility from Excalidraw
 * scene elements and `appState`.
 *
 * @param elements - scene elements from `api.getSceneElements()`.
 * @param appState - Excalidraw `appState`.
 * @returns `{ visible, x, y, placement, selectedIds, singleImageId }`.
 */
export function computeSelectionToolbarState(elements, appState) {
  const hidden = { visible: false, x: 0, y: 0, placement: 'above', selectedIds: [], singleImageId: null, maskContext: null }
  if (!Array.isArray(elements) || !appState || typeof appState !== 'object') return hidden
  if (appState.viewModeEnabled === true) return hidden
  if (
    appState.selectedElementsAreBeingDragged === true
    || appState.isResizing === true
    || appState.isRotating === true
    || appState.newElement
    || appState.draggingElement
    || appState.resizingElement
    || appState.selectionElement
    || appState.editingElement
    || appState.editingTextElement
    || appState.editingLinearElement
    || appState.multiElement
  ) {
    return hidden
  }

  const viewportW = Number(appState.width ?? 0)
  const viewportH = Number(appState.height ?? 0)
  const zoom = Number(appState.zoom?.value ?? 1)
  if (viewportW <= 0 || viewportH <= 0 || !Number.isFinite(zoom) || zoom <= 0) return hidden

  const selectedMap = appState.selectedElementIds ?? {}
  const selectedIds = Object.keys(selectedMap).filter(id => selectedMap[id] === true)
  if (selectedIds.length === 0) return hidden

  const selectedSet = new Set(selectedIds)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const picked = []
  for (const el of elements) {
    if (!el || el.isDeleted === true || !selectedSet.has(el.id)) continue
    picked.push(el)
    const x1 = Number(el.x ?? 0)
    const y1 = Number(el.y ?? 0)
    const w = Number(el.width ?? 0)
    const h = Number(el.height ?? 0)
    minX = Math.min(minX, Math.min(x1, x1 + w))
    minY = Math.min(minY, Math.min(y1, y1 + h))
    maxX = Math.max(maxX, Math.max(x1, x1 + w))
    maxY = Math.max(maxY, Math.max(y1, y1 + h))
  }
  if (!Number.isFinite(minX) || picked.length === 0) return hidden

  const scrollX = Number(appState.scrollX ?? 0)
  const scrollY = Number(appState.scrollY ?? 0)
  const rawCenterX = ((minX + maxX) / 2 + scrollX) * zoom
  const topEdgeY = (minY + scrollY) * zoom
  const bottomEdgeY = (maxY + scrollY) * zoom

  // Hide if selection is scrolled completely off-screen.
  if (bottomEdgeY < 0 || topEdgeY > viewportH) return hidden

  const clampMargin = Math.min(HORIZONTAL_CLAMP_MARGIN, viewportW / 2)
  const x = Math.round(Math.min(viewportW - clampMargin, Math.max(clampMargin, rawCenterX)))

  let placement = 'above'
  let y = Math.round(topEdgeY - BAR_GAP)
  if (y < TOP_SAFE_MARGIN) {
    placement = 'below'
    y = Math.round(Math.min(viewportH - BOTTOM_SAFE_MARGIN, Math.max(TOP_SAFE_MARGIN, bottomEdgeY + BAR_GAP)))
  }

  const nonTextPicked = picked.filter(el => !(el.type === 'text' && el.containerId))
  const singleImageId = nonTextPicked.length === 1 && nonTextPicked[0].type === 'image'
    ? nonTextPicked[0].id
    : null
  const detectedMask = detectMaskSelection(elements, selectedIds)
  const maskContext = detectedMask
    ? {
      baseImageId: detectedMask.baseImage.id,
      maskElementIds: detectedMask.maskElements.map(el => el.id),
    }
    : null

  return {
    visible: true,
    x,
    y,
    placement,
    selectedIds: picked.map(el => el.id),
    singleImageId,
    maskContext,
  }
}
