import { useEffect, useRef } from 'react'
import { CaptureUpdateAction, exportToBlob, getCommonBounds, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import { buildDiagram, imageElements } from './diagram.js'
import { canvasApi } from './api.js'

export function dataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(reader.result)
    reader.readAsDataURL(file)
  })
}

export async function loadAsset(item, session) {
  if (item.diagramSpec) return { elements: buildDiagram(item.diagramSpec, 'light'), files: {}, diagram: true }
  if (item.payload) return item.payload
  const response = await fetch(canvasApi.libraryFile(item.id, session))
  if (!response.ok) throw new Error(item.name)
  if (!item.scene) return response.blob()
  return { ...await response.json(), diagram: item.diagram }
}

export async function imageBlob(payload, preview = false) {
  if (payload instanceof Blob) return payload
  const { elements, files } = payload
  if (elements.length === 1 && elements[0].type === 'image' && !elements[0].crop && !elements[0].angle) {
    const file = files[elements[0].fileId]
    if (payload.singleLayer) return (await fetch(file.dataURL)).blob()
  }
  return exportToBlob({
    elements, files, mimeType: 'image/png', exportPadding: payload.diagram ? 24 : 0,
    appState: { exportBackground: !!payload.diagram, exportWithDarkMode: false, exportScale: preview ? 1 : 2 },
    ...(preview ? { maxWidthOrHeight: payload.diagram ? 720 : 420 } : {}),
  })
}

export function namedImage(name, blob) {
  const ext = blob.type.split('/')[1]?.split('+')[0] || 'png'
  const stem = name.replace(/[\\/:*?"<>|]/g, '_').replace(/\.(png|jpe?g|gif|webp|svg)$/i, '')
  return new File([blob], stem + '.' + ext, { type: blob.type })
}

export function downloadDiagram(name, { elements, files }) {
  const scene = { type: 'excalidraw', version: 2, source: 'dsh-excalidraw-canvas', elements, files, appState: {} }
  const stem = name.replace(/[\\/:*?"<>|]/g, '_').replace(/\.excalidraw$/i, '')
  download(new File([JSON.stringify(scene)], stem + '.excalidraw', { type: 'application/json' }))
}

export function download(file) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

// Each placement owns its bindings and files. References outside the selection are detached.
function cloneSelection(payload, libraryId) {
  const ids = new Map(payload.elements.map(el => [el.id, crypto.randomUUID()]))
  const groups = new Map()
  const fileIds = new Map()
  const files = Object.values(payload.files).map(file => {
    const id = crypto.randomUUID()
    fileIds.set(file.id, id)
    return { id, dataURL: file.dataURL, mimeType: file.mimeType, created: Date.now() }
  })
  function binding(value) {
    return ids.has(value?.elementId) ? { ...value, elementId: ids.get(value.elementId) } : null
  }
  const elements = payload.elements.map(el => ({
    ...el, id: ids.get(el.id), index: null, isDeleted: false, locked: false,
    customData: { ...el.customData, libraryId },
    groupIds: (el.groupIds ?? []).map(key => {
      if (!groups.has(key)) groups.set(key, crypto.randomUUID())
      return groups.get(key)
    }),
    frameId: ids.get(el.frameId) ?? null,
    ...(el.fileId ? { fileId: fileIds.get(el.fileId) } : {}),
    ...(el.containerId ? { containerId: ids.get(el.containerId) ?? null } : {}),
    ...(el.startBinding ? { startBinding: binding(el.startBinding) } : {}),
    ...(el.endBinding ? { endBinding: binding(el.endBinding) } : {}),
    boundElements: el.boundElements?.filter(b => ids.has(b.id)).map(b => ({ ...b, id: ids.get(b.id) })) ?? null,
  }))
  return { elements, files }
}

export async function placement(item, payload) {
  if (!(payload instanceof Blob)) return { ...cloneSelection(payload, item.id), diagram: payload.diagram }
  const dataURL = await dataUrl(payload)
  const img = new Image()
  img.src = dataURL
  await img.decode()
  const width = Math.min(560, img.naturalWidth)
  const height = width * img.naturalHeight / img.naturalWidth
  const id = crypto.randomUUID()
  const elements = imageElements([{
    id: crypto.randomUUID(), x: 0, y: 0, width, height, fileId: id, customData: item.id ? { libraryId: item.id } : {},
  }])
  return { elements, files: [{ id, dataURL, created: Date.now(), mimeType: payload.type }] }
}

export function placeAssets(api, parts, point, { apiRef, canvasRef, readOnly, t }) {
  if (!api || api !== apiRef.current || readOnly || api.getAppState().viewModeEnabled) {
    throw new Error(t('library.readonly'))
  }
  const state = api.getAppState()
  const center = viewportCoordsToSceneCoords(point ?? {
    clientX: state.offsetLeft + state.width / 2, clientY: state.offsetTop + state.height / 2,
  }, state)
  const boxes = parts.map(part => getCommonBounds(part.elements))
  const total = boxes.reduce((sum, [left, , right]) => sum + right - left, 0) + (parts.length - 1) * 24
  const existing = api.getSceneElements()
  const autoDiagram = !point && parts.some(part => part.diagram)
  let cursor = center.x - total / 2
  // Respect an explicit drop. A click should leave existing work unobscured.
  if (autoDiagram && existing.length) {
    const [left, top, right, bottom] = getCommonBounds(existing)
    const halfHeight = Math.max(...boxes.map(([, y, , end]) => end - y)) / 2
    if (cursor < right && cursor + total > left && center.y - halfHeight < bottom && center.y + halfHeight > top) {
      cursor = right + 96
    }
  }
  const added = parts.flatMap((part, i) => {
    const [left, top, right, bottom] = boxes[i]
    const dx = cursor - left
    const dy = center.y - (top + bottom) / 2
    cursor += right - left + 24
    return part.elements.map(el => ({ ...el, x: el.x + dx, y: el.y + dy }))
  })
  api.addFiles(parts.flatMap(p => p.files))
  api.updateScene({
    elements: [...existing, ...added],
    appState: { selectedElementIds: Object.fromEntries(added.map(el => [el.id, true])), selectedGroupIds: {}, editingGroupId: null },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  })
  if (autoDiagram) {
    const [left, top, right, bottom] = getCommonBounds(added)
    const fitToContent = (right - left) * state.zoom.value > state.width * .65 ||
      (bottom - top) * state.zoom.value > state.height * .75
    if (fitToContent || Math.abs((left + right) / 2 - center.x) > 1) {
      api.scrollToContent(added, { fitToContent, animate: false })
    }
  }
  canvasRef.current?.querySelector('.excalidraw')?.focus({ preventScroll:true })
}

const DRAG_TYPE = 'application/x-dsh-canvas-asset'

// Keep the source in this panel. Only the chosen destination receives real files.
export function useAssetDrag(canvasRef, perform, onDrag) {
  const drag = useRef(null)
  const run = useRef(perform)
  run.current = perform
  useEffect(() => {
    function receive(event) {
      if (!drag.current || !event.dataTransfer?.types.includes(DRAG_TYPE)) return
      event.preventDefault()
      event.stopPropagation()
      const target = event.target
      const dock = target.closest?.('.dxc-dock')
      const reference = dock && canvasRef.current?.contains(dock)
      const chat = target.closest?.('[data-composer-card],[data-composer-seat]')
      const canvas = canvasRef.current?.querySelector('.excalidraw')?.contains(target)
      event.dataTransfer.dropEffect = reference || chat || canvas ? 'copy' : 'none'
      if (event.type !== 'drop') return
      const item = drag.current
      drag.current = null; onDrag?.(false)
      if (reference) void run.current('again', [item])
      else if (chat) void run.current('chat', [item])
      else if (canvas) void run.current('canvas', [item], { clientX: event.clientX, clientY: event.clientY })
    }
    const clear = () => { drag.current = null; onDrag?.(false) }
    window.addEventListener('dragover', receive, true)
    window.addEventListener('drop', receive, true)
    window.addEventListener('dragend', clear, true)
    return () => {
      window.removeEventListener('dragover', receive, true)
      window.removeEventListener('drop', receive, true)
      window.removeEventListener('dragend', clear, true)
    }
  }, [canvasRef, onDrag])
  return (event, item) => {
    drag.current = item
    onDrag?.(true)
    event.dataTransfer.clearData()
    event.dataTransfer.setData(DRAG_TYPE, item.id)
    event.dataTransfer.effectAllowed = 'copy'
  }
}
