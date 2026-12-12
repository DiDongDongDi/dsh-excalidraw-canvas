/**
 * Pure state resolution and immutable element transforms for the Frame Layers
 * panel embedded inside Excalidraw's left inspector (`图层` / `Layers`).
 *
 * Zero React/DOM imports so unit tests run directly in Node.
 *
 * Conventions:
 * - Visual layer list is ordered **top-to-bottom = front-to-back** (highest
 *   paint order first, matching Figma & Photoshop).
 * - Excalidraw renders `elements[0]` at the back and `elements[n - 1]` at the
 *   front, so reordering maps directly between visual list indices and scene
 *   array slots while preserving strictly monotonic `index` fractional keys.
 * - Visibility is modeled non-destructively via `opacity: 0`, `locked: true`,
 *   and `customData.dshLayerHidden = { opacity, locked }` so hidden layers
 *   become click-through and restore their exact original opacity & lock state
 *   when shown again.
 *
 * @module dsh-excalidraw-canvas/client/frame-layers
 */

function nextVersionNonce(prev) {
  const candidate = Math.floor(Math.random() * 2147483646) + 1
  return candidate === prev ? (candidate % 2147483646) + 1 : candidate
}

function bumpElement(el, patch) {
  return {
    ...el,
    ...patch,
    version: (Number.isInteger(el.version) ? el.version : 1) + 1,
    versionNonce: nextVersionNonce(el.versionNonce),
    updated: Date.now(),
  }
}

/** Whether an element is currently hidden via our layer-visibility toggle. */
export function isLayerHidden(el) {
  if (!el || typeof el !== 'object') return false
  if (el.customData?.dshLayerHidden) return true
  return el.opacity === 0
}

/** Only infer a role from a supplied field id, never from arbitrary copy. */
export function textRole(el) {
  const field = String(el.customData?.dshSvgText?.field || el.customData?.dshImage?.layerId || '').toLowerCase()
  if (/subtitle|sub[-_ ]?(title|copy|head)|副标题/.test(field)) return 'subtitle'
  if (/headline|title|主标题/.test(field)) return 'title'
  if (/price|售价|价格/.test(field)) return 'price'
  if (/spec|规格|参数/.test(field)) return 'spec'
  if (/badge|角标/.test(field)) return 'badge'
  if (/caption|footnote|说明/.test(field)) return 'caption'
  if (/cta|button|按钮/.test(field)) return 'cta'
  return ''
}

// Keep the top-left, top-center or top-right anchor fixed even on rotated copy.
export function editFrameText(elements, frameId, id, value, measure, family) {
  const el = elements.find(item => item.id === id)
  const frame = elements.find(item => item.id === frameId && item.type === 'frame')
  if (!frame || frame.locked || frame.isDeleted || !el || el.frameId !== frameId ||
      el.type !== 'text' || el.containerId || el.isDeleted || el.locked || isLayerHidden(el) ||
      !value.trim()) return elements
  const fontFamily = family ?? el.fontFamily
  if (value === (el.originalText ?? el.text) && fontFamily === el.fontFamily) return elements
  const { width, height, text } = measure({ ...el, originalText: value, text: value, fontFamily })
  if (!Number.isFinite(width) || !Number.isFinite(height) || !text) return elements
  const dw = width - el.width
  const dh = height - el.height
  const offset = el.textAlign === 'center' ? 0 : el.textAlign === 'right' ? -dw / 2 : dw / 2
  const cos = Math.cos(el.angle || 0)
  const sin = Math.sin(el.angle || 0)
  const next = bumpElement(el, {
    text, originalText: value, width, height, fontFamily,
    x: el.x + offset * cos - dh / 2 * sin - dw / 2,
    y: el.y + offset * sin + dh / 2 * cos - dh / 2,
  })
  return elements.map(item => item === el ? next : item)
}

/** Build a short human-readable label for a layer element inside a frame. */
export function describeLayerElement(el, boundTextByContainer, indexInType) {
  const imgMeta = el.customData?.dshImage
  if (el.type === 'text') {
    const raw = String(el.originalText ?? el.text ?? '').replace(/\s+/g, ' ').trim()
    if (raw !== '') {
      const snippet = raw.length > 24 ? `${raw.slice(0, 24)}…` : raw
      const layerId = typeof imgMeta?.layerId === 'string' && imgMeta.layerId.trim() !== '' ? imgMeta.layerId.trim() : ''
      return layerId !== '' ? `${layerId} · ${snippet}` : snippet
    }
  }
  if (imgMeta && typeof imgMeta === 'object') {
    const parts = []
    if (typeof imgMeta.layerId === 'string' && imgMeta.layerId.trim() !== '') parts.push(imgMeta.layerId.trim())
    if (typeof imgMeta.label === 'string' && imgMeta.label.trim() !== '' && imgMeta.label.trim() !== imgMeta.layerId) {
      parts.push(imgMeta.label.trim())
    } else if (typeof imgMeta.role === 'string' && imgMeta.role.trim() !== '' && parts.length <= 1) {
      parts.push(imgMeta.role.trim())
    } else if (typeof imgMeta.prompt === 'string' && imgMeta.prompt.trim() !== '' && parts.length === 0) {
      parts.push(imgMeta.prompt.trim().slice(0, 22))
    }
    if (parts.length > 0) return parts.join(' · ')
  }
  const bound = boundTextByContainer.get(el.id)
  if (bound) {
    const clean = bound.replace(/\s+/g, ' ').trim()
    if (clean !== '') return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean
  }
  return `${el.type} #${indexInType}`
}

/**
 * Determine whether the active Excalidraw selection belongs to a single Frame
 * (either the Frame itself is selected, or all selected elements share one
 * `frameId`) and build the front-to-back layer list for that Frame.
 *
 * @param elements - scene elements from `api.getSceneElements()`.
 * @param appState - Excalidraw `appState`.
 * @returns `{ frame, frameSelected, selectedIds, layers } | null`.
 */
export function resolveActiveFrame(elements, appState) {
  if (!Array.isArray(elements) || !appState || typeof appState !== 'object') return null
  if (appState.viewModeEnabled === true) return null

  const selectedMap = appState.selectedElementIds ?? {}
  const selectedIds = Object.keys(selectedMap).filter(id => selectedMap[id] === true)
  if (selectedIds.length === 0) return null

  const liveById = new Map()
  const boundTextByContainer = new Map()
  for (const el of elements) {
    if (!el || el.isDeleted === true) continue
    liveById.set(el.id, el)
    if (el.type === 'text' && typeof el.containerId === 'string' && el.containerId !== '') {
      boundTextByContainer.set(el.containerId, String(el.originalText ?? el.text ?? ''))
    }
  }

  let activeFrameId = null
  let frameSelected = false
  if (selectedIds.length === 1) {
    const sole = liveById.get(selectedIds[0])
    if (!sole) return null
    if (sole.type === 'frame') {
      activeFrameId = sole.id
      frameSelected = true
    } else if (typeof sole.frameId === 'string' && sole.frameId !== '') {
      activeFrameId = sole.frameId
    }
  } else {
    // Multiple selected items: active if they all live inside the same frame (or include that frame + its children).
    const candidateFrameIds = new Set()
    for (const id of selectedIds) {
      const el = liveById.get(id)
      if (!el) continue
      if (el.type === 'frame') {
        candidateFrameIds.add(el.id)
        frameSelected = true
      } else if (typeof el.frameId === 'string' && el.frameId !== '') {
        candidateFrameIds.add(el.frameId)
      } else {
        return null
      }
    }
    if (candidateFrameIds.size === 1) {
      activeFrameId = [...candidateFrameIds][0]
    }
  }

  if (!activeFrameId) return null
  const frame = liveById.get(activeFrameId)
  if (!frame || frame.type !== 'frame') return null

  const selectedSet = new Set(selectedIds)
  // Collect direct live children in paint order (back -> front), excluding container-bound text labels.
  const backToFront = []
  for (const el of elements) {
    if (!el || el.isDeleted === true) continue
    if (el.frameId !== frame.id) continue
    if (el.type === 'text' && typeof el.containerId === 'string' && el.containerId !== '') continue
    backToFront.push(el)
  }

  // Assign friendly per-type numbering bottom-to-top (1 = backmost), then reverse to front-to-back for UI display.
  const typeCounters = new Map()
  const numbered = backToFront.map((el) => {
    const count = (typeCounters.get(el.type) ?? 0) + 1
    typeCounters.set(el.type, count)
    return {
      id: el.id,
      type: el.type,
      label: describeLayerElement(el, boundTextByContainer, count),
      ...(el.type === 'text' ? {
        value: el.originalText ?? el.text ?? '',
        role: textRole(el),
        fontFamily: el.fontFamily,
        svgText: el.customData?.dshSvgText,
        overflow: !el.angle && (el.x < frame.x - 1 || el.y < frame.y - 1 ||
          el.x + el.width > frame.x + frame.width + 1 || el.y + el.height > frame.y + frame.height + 1),
      } : {}),
      fileId: el.type === 'image' && typeof el.fileId === 'string' ? el.fileId : null,
      hidden: isLayerHidden(el),
      locked: el.locked === true,
      selected: selectedSet.has(el.id),
      opacity: typeof el.opacity === 'number' ? el.opacity : 100,
      strokeColor: typeof el.strokeColor === 'string' ? el.strokeColor : null,
      backgroundColor: typeof el.backgroundColor === 'string' ? el.backgroundColor : null,
    }
  })

  return {
    frame: {
      id: frame.id,
      locked: frame.locked === true,
      name: typeof frame.name === 'string' && frame.name.trim() !== '' ? frame.name.trim() : 'Frame',
      svgSource: frame.customData?.dshSvgSource && typeof frame.customData.dshSvgSource === 'object'
        ? frame.customData.dshSvgSource
        : null,
    },
    frameSelected,
    selectedIds,
    // Frontmost layer at index 0 (top of the list), backmost at the bottom.
    layers: numbered.reverse(),
  }
}

/**
 * Ensure every live Frame sits AFTER all of its own children in `elements`,
 * matching Excalidraw's `Scene.insertElement` invariant (`insertAt(indexOf(frameId))`).
 *
 * Returns the original array reference untouched if every frame is already
 * correctly ordered (zero allocations on healthy scenes). Preserves the exact
 * relative paint order of all children and keeps `index` keys monotonic.
 *
 * @param elements - scene elements array.
 * @returns normalized elements array (or `elements` unchanged).
 */
export function normalizeFrameChildrenOrder(elements) {
  if (!Array.isArray(elements) || elements.length < 2) return elements

  // Quick check: does any live frame sit BEFORE its last live child?
  const framePos = new Map()
  const lastChildPos = new Map()
  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i]
    if (!el || el.isDeleted === true) continue
    if (el.type === 'frame') framePos.set(el.id, i)
    else if (typeof el.frameId === 'string' && el.frameId !== '') lastChildPos.set(el.frameId, i)
  }
  let needsFix = false
  for (const [fid, fIdx] of framePos) {
    const cIdx = lastChildPos.get(fid)
    if (cIdx !== undefined && fIdx < cIdx) {
      needsFix = true
      break
    }
  }
  if (!needsFix) return elements

  const originalIndices = elements.map(el => el?.index)
  const working = [...elements]
  // Move each out-of-order frame immediately after its last child.
  for (const fid of framePos.keys()) {
    const fIdx = working.findIndex(el => el && el.isDeleted !== true && el.type === 'frame' && el.id === fid)
    if (fIdx === -1) continue
    let maxChildIdx = -1
    for (let i = 0; i < working.length; i += 1) {
      const el = working[i]
      if (el && el.isDeleted !== true && el.frameId === fid) maxChildIdx = i
    }
    if (maxChildIdx > fIdx) {
      const [frameEl] = working.splice(fIdx, 1)
      // After splicing fIdx out, maxChildIdx shifted left by 1, so insert at maxChildIdx.
      working.splice(maxChildIdx, 0, frameEl)
    }
  }

  return working.map((el, slot) => {
    if (!el) return el
    const slotIndex = originalIndices[slot]
    const moved = elements[slot]?.id !== el.id
    if (!moved) return el
    return bumpElement(el, slotIndex !== undefined ? { index: slotIndex } : {})
  })
}

/** One entry per layer in paint order, with its attached labels. */
export function frameMemberUnits(elements, frameId) {
  // Group each direct live child of `frameId` with any bound text elements (`containerId === child.id`).
  const boundByContainer = new Map()
  const boundIds = new Set()
  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i]
    if (!el || el.isDeleted === true) continue
    if (el.type === 'text' && typeof el.containerId === 'string' && el.containerId !== '') {
      const list = boundByContainer.get(el.containerId) ?? []
      list.push(el)
      boundByContainer.set(el.containerId, list)
      boundIds.add(el.id)
    }
  }

  // Collect all slots occupied by frame children (and their bound texts) in paint order (back -> front).
  const memberUnits = [] // each unit: { id, items: [el, ...boundTexts] }

  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i]
    if (!el || el.isDeleted === true) continue
    if (el.frameId === frameId && !boundIds.has(el.id)) {
      const attached = boundByContainer.get(el.id) ?? []
      const items = [el, ...attached]
      memberUnits.push({ id: el.id, items })
    }
  }

  return memberUnits
}

/**
 * Reorder one layer inside `frameId` to `targetVisualIndex` (0 = frontmost/top
 * of the visual layer list). Preserves every element outside the frame in place,
 * keeps bound text elements immediately attached to their containers, and keeps
 * Excalidraw's fractional `index` sequence strictly monotonic.
 *
 * @param elements - full scene elements (including deleted, if present).
 * @param frameId - owning frame id.
 * @param draggedId - id of the moved layer element.
 * @param targetVisualIndex - 0-based destination index in the front-to-back visual list.
 * @returns updated elements array, or the original array if no move is needed.
 */
export function reorderFrameLayer(elements, frameId, draggedId, targetVisualIndex) {
  if (!Array.isArray(elements) || !frameId || !draggedId) return elements

  const memberUnits = frameMemberUnits(elements, frameId)
  if (memberUnits.length < 2) return elements
  const occupiedSlots = []
  const occupiedIndices = []
  const memberItemIds = new Set(memberUnits.flatMap(unit => unit.items.map(item => item.id)))
  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i]
    if (el && memberItemIds.has(el.id)) {
      occupiedSlots.push(i)
      occupiedIndices.push(el.index)
    }
  }

  // Convert to front-to-back visual order, perform move, then convert back to back-to-front paint order.
  const visual = [...memberUnits].reverse()
  const fromVisual = visual.findIndex(u => u.id === draggedId)
  if (fromVisual === -1) return elements
  const clampedTarget = Math.max(0, Math.min(visual.length - 1, Math.round(targetVisualIndex)))
  if (fromVisual === clampedTarget) return elements

  const [moved] = visual.splice(fromVisual, 1)
  visual.splice(clampedTarget, 0, moved)

  const nextBackToFrontItems = visual.reverse().flatMap(u => u.items)
  if (nextBackToFrontItems.length !== occupiedSlots.length) return elements

  const nextElements = [...elements]
  for (let k = 0; k < occupiedSlots.length; k += 1) {
    const slot = occupiedSlots[k]
    const item = nextBackToFrontItems[k]
    const slotIndex = occupiedIndices[k]
    const changedSlot = nextElements[slot]?.id !== item.id
    nextElements[slot] = changedSlot
      ? bumpElement(item, slotIndex !== undefined ? { index: slotIndex } : {})
      : item
  }
  return normalizeFrameChildrenOrder(nextElements)
}

/**
 * Toggle visibility of one layer (and any bound text attached to it) without
 * deleting it. Hidden layers get `opacity: 0`, `locked: true`, and preserve
 * their previous `{ opacity, locked }` in `customData.dshLayerHidden`.
 */
export function toggleLayerVisibility(elements, layerId) {
  if (!Array.isArray(elements) || !layerId) return elements
  const primary = elements.find(el => el && el.isDeleted !== true && el.id === layerId)
  if (!primary) return elements
  const currentlyHidden = isLayerHidden(primary)

  return elements.map((el) => {
    if (!el || el.isDeleted === true) return el
    if (el.id !== layerId && el.containerId !== layerId) return el

    if (currentlyHidden) {
      const saved = el.customData?.dshLayerHidden
      const restoredOpacity = typeof saved?.opacity === 'number' && saved.opacity > 0 ? saved.opacity : 100
      const restoredLocked = typeof saved?.locked === 'boolean' ? saved.locked : false
      const nextCustomData = el.customData && typeof el.customData === 'object' ? { ...el.customData } : undefined
      if (nextCustomData) delete nextCustomData.dshLayerHidden
      return bumpElement(el, {
        opacity: restoredOpacity,
        locked: restoredLocked,
        customData: nextCustomData && Object.keys(nextCustomData).length > 0 ? nextCustomData : undefined,
      })
    }

    const prevOpacity = typeof el.opacity === 'number' && el.opacity > 0 ? el.opacity : 100
    const prevLocked = el.locked === true
    return bumpElement(el, {
      opacity: 0,
      locked: true,
      customData: {
        ...(el.customData && typeof el.customData === 'object' ? el.customData : {}),
        dshLayerHidden: { opacity: prevOpacity, locked: prevLocked },
      },
    })
  })
}

/**
 * Toggle lock state of one layer (and any bound text attached to it).
 * If the layer is currently hidden, also updates `dshLayerHidden.locked` so
 * unhiding later honours the user's explicit lock choice.
 */
export function toggleLayerLock(elements, layerId) {
  if (!Array.isArray(elements) || !layerId) return elements
  const primary = elements.find(el => el && el.isDeleted !== true && el.id === layerId)
  if (!primary) return elements
  const nextLocked = primary.locked !== true

  return elements.map((el) => {
    if (!el || el.isDeleted === true) return el
    if (el.id !== layerId && el.containerId !== layerId) return el
    const patch = { locked: nextLocked }
    if (el.customData?.dshLayerHidden) {
      patch.customData = {
        ...el.customData,
        dshLayerHidden: { ...el.customData.dshLayerHidden, locked: nextLocked },
      }
    }
    return bumpElement(el, patch)
  })
}
