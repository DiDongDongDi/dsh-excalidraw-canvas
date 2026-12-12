/**
 * Interactive Frame Layers list embedded directly inside Excalidraw's left
 * inspector (`图层` / `Layers`) whenever a Frame or any element inside a Frame
 * is selected.
 *
 * Supports:
 * - Local scrollable layer list (front-to-back) without zooming the canvas on wheel
 * - Click to select an individual layer (or Shift/Cmd-click for multi-select),
 *   and click the Frame header to re-select the whole Frame
 * - Pointer-based vertical drag-and-drop reordering synced to Excalidraw z-order
 * - Per-layer non-destructive visibility toggle (Eye) and lock toggle (Padlock)
 *
 * @module dsh-excalidraw-canvas/client/frame-layers-panel
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import { findActionButtons, InspectorDownload } from './inspector-download.jsx'
import { DownloadIcon, EyeIcon, EyeOffIcon, GripIcon, LayersIcon, LockIcon, UnlockIcon } from './icons.jsx'
import { reorderFrameLayer, resolveActiveFrame, toggleLayerLock, toggleLayerVisibility } from './frame-layers.js'

const POLL_MS = 80
const DRAG_THRESHOLD_PX = 4

/** Locate Excalidraw's `图层` / `Layers` fieldset inside `.App-menu__left`. */
function findLayersFieldset(canvasRoot) {
  if (!canvasRoot) return null
  const menu = canvasRoot.querySelector('.App-menu__left')
  if (!menu) return null
  const fieldsets = menu.querySelectorAll('fieldset')
  for (const fs of fieldsets) {
    const buttons = fs.querySelectorAll('.buttonList button')
    if (buttons.length === 4) {
      const hints = Array.from(buttons)
        .map(btn => `${btn.getAttribute('title') ?? ''} ${btn.getAttribute('aria-label') ?? ''}`)
        .join(' ')
      if (/[\[\]]|back|front|forward|backward|顶层|底层|上移|下移/i.test(hints)) {
        return fs
      }
    }
    const legend = fs.querySelector('legend')?.textContent?.trim() ?? ''
    if (/^(图层|圖層|layers|レイヤー)$/i.test(legend)) {
      return fs
    }
  }
  return null
}

/** Compact glyph for non-image element types inside the layer list. */
function typeGlyph(type) {
  if (type === 'text') return 'T'
  if (type === 'ellipse') return '○'
  if (type === 'diamond') return '◇'
  if (type === 'arrow') return '→'
  if (type === 'line') return '╱'
  if (type === 'freedraw') return '✎'
  return '□'
}

/** Build a compact equality stamp so polling never re-renders while nothing changed. */
function frameSignature(state) {
  if (!state) return ''
  const parts = [
    state.frame.id,
    state.frame.name,
    state.frame.svgSource?.assetPath ?? '',
    state.frameSelected ? '1' : '0',
    state.selectedIds.join(','),
    state.layers.map(l => `${l.id}:${l.label}:${l.fileId ?? ''}:${l.hidden ? 1 : 0}:${l.locked ? 1 : 0}:${l.selected ? 1 : 0}`).join('|'),
  ]
  return parts.join('::')
}

/**
 * Portal-hosted Frame Layers inspector panel.
 * @param props - `{ apiRef, canvasRef, t }`.
 */
export function FrameLayersPanel(props) {
  const { apiRef, canvasRef, t, target = null, sessionId = undefined } = props
  const [active, setActive] = useState(null)
  const [portalHost, setPortalHost] = useState(null)
  const [actionsHost, setActionsHost] = useState(null)
  const [drag, setDrag] = useState(null) // { id, fromIndex, overIndex } | null
  const listRef = useRef(null)
  const sigRef = useRef('')
  const hostRef = useRef({ menu: null, fieldset: null, host: null, actions: null })
  const activeRef = useRef(null)
  activeRef.current = active

  const detachHost = useCallback(() => {
    const prev = hostRef.current
    if (prev.menu) {
      prev.menu.removeAttribute('data-dxc-frame-layers-menu')
    }
    if (prev.fieldset) {
      prev.fieldset.removeAttribute('data-dxc-frame-layers')
    }
    if (prev.host && prev.host.parentNode) {
      prev.host.parentNode.removeChild(prev.host)
    }
    hostRef.current = { menu: null, fieldset: null, host: null, actions: null }
    setPortalHost(null)
    setActionsHost(null)
  }, [])

  const syncNow = useCallback(() => {
    const api = apiRef.current
    const root = canvasRef.current
    if (!api || !root) {
      if (sigRef.current !== '') {
        sigRef.current = ''
        setActive(null)
        detachHost()
      }
      return
    }
    const next = resolveActiveFrame(api.getSceneElements(), api.getAppState())
    const sig = frameSignature(next)
    if (sig !== sigRef.current) {
      sigRef.current = sig
      setActive(next)
    }
    if (!next) {
      if (hostRef.current.host !== null) detachHost()
      return
    }
    const fieldset = findLayersFieldset(root)
    if (!fieldset) {
      if (hostRef.current.host !== null) detachHost()
      return
    }
    const column = next.frameSelected && fieldset.closest('.panelColumn')
    const actions = column ? findActionButtons(column) : null
    if (hostRef.current.actions !== actions) setActionsHost(actions)
    if (hostRef.current.fieldset !== fieldset || !hostRef.current.host || !fieldset.contains(hostRef.current.host)) {
      if (hostRef.current.menu) {
        hostRef.current.menu.removeAttribute('data-dxc-frame-layers-menu')
      }
      if (hostRef.current.fieldset && hostRef.current.fieldset !== fieldset) {
        hostRef.current.fieldset.removeAttribute('data-dxc-frame-layers')
      }
      if (hostRef.current.host && hostRef.current.host.parentNode) {
        hostRef.current.host.parentNode.removeChild(hostRef.current.host)
      }
      const menu = fieldset.closest('.App-menu__left')
      if (menu) menu.setAttribute('data-dxc-frame-layers-menu', 'true')
      const host = document.createElement('div')
      host.className = 'dxc-frame-layers-host'
      fieldset.setAttribute('data-dxc-frame-layers', 'true')
      fieldset.appendChild(host)
      hostRef.current = { menu, fieldset, host }
      setPortalHost(host)
    }
    hostRef.current.actions = actions
  }, [apiRef, canvasRef, detachHost])

  useEffect(() => {
    let frame = 0
    let disposed = false
    let last = 0
    const tick = (now) => {
      if (disposed) return
      if (now - last >= POLL_MS) {
        last = now
        syncNow()
      }
      frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    return () => {
      disposed = true
      window.cancelAnimationFrame(frame)
      detachHost()
    }
  }, [detachHost, syncNow])

  const downloadSourceSvg = useCallback(async () => {
    const current = activeRef.current
    const assetRef = current?.frame?.svgSource?.assetPath ?? current?.frame?.svgSource?.filename
    if (!assetRef) return
    try {
      const params = new URLSearchParams({ ref: assetRef })
      if (typeof sessionId === 'string' && sessionId !== '') params.set('session', sessionId)
      if (typeof target?.path === 'string' && target.path !== '') params.set('path', target.path)
      const inline = current.frame.svgSource.dataURL
      const res = await fetch(typeof inline === 'string' && inline.startsWith('data:image/svg+xml;base64,')
        ? inline
        : `plugins/dsh-excalidraw-canvas/api/asset-file?${params.toString()}`)
      if (!res.ok) return
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const safeName = String(current.frame.name || 'layered-poster').replace(/[\\/:*?"<>|]/g, '_').trim() || 'layered-poster'
      const link = document.createElement('a')
      link.href = url
      link.download = `${safeName}.svg`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch {
      // Download is best-effort.
    }
  }, [sessionId, target])

  const selectFrame = useCallback(() => {
    const api = apiRef.current
    const current = activeRef.current
    if (!api || !current) return
    api.updateScene({
      appState: { selectedElementIds: { [current.frame.id]: true } },
      captureUpdate: CaptureUpdateAction.NEVER,
    })
    syncNow()
  }, [apiRef, syncNow])

  const selectLayer = useCallback((layerId, additive = false) => {
    const api = apiRef.current
    const current = activeRef.current
    if (!api || !current) return
    const nextSelected = {}
    if (additive) {
      const existing = api.getAppState()?.selectedElementIds ?? {}
      for (const [id, flag] of Object.entries(existing)) {
        if (flag === true && id !== current.frame.id) nextSelected[id] = true
      }
      if (nextSelected[layerId]) delete nextSelected[layerId]
      else nextSelected[layerId] = true
      if (Object.keys(nextSelected).length === 0) nextSelected[current.frame.id] = true
    } else {
      nextSelected[layerId] = true
    }
    api.updateScene({
      appState: { selectedElementIds: nextSelected },
      captureUpdate: CaptureUpdateAction.NEVER,
    })
    syncNow()
  }, [apiRef, syncNow])

  const handleToggleVisibility = useCallback((layerId) => {
    const api = apiRef.current
    if (!api) return
    const nextElements = toggleLayerVisibility(api.getSceneElementsIncludingDeleted(), layerId)
    api.updateScene({ elements: nextElements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    syncNow()
  }, [apiRef, syncNow])

  const handleToggleLock = useCallback((layerId) => {
    const api = apiRef.current
    if (!api) return
    const nextElements = toggleLayerLock(api.getSceneElementsIncludingDeleted(), layerId)
    api.updateScene({ elements: nextElements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    syncNow()
  }, [apiRef, syncNow])

  const handleRowPointerDown = useCallback((event, layer, index) => {
    if (event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('button') !== null) return
    event.stopPropagation()
    const startY = event.clientY
    const additive = event.shiftKey || event.metaKey || event.ctrlKey
    let dragging = false
    let overIndex = index

    const computeOverIndex = (clientY) => {
      const container = listRef.current
      if (!container) return index
      // Gentle auto-scroll near the top/bottom edge of the scrollable list.
      const rect = container.getBoundingClientRect()
      if (clientY < rect.top + 18) container.scrollTop = Math.max(0, container.scrollTop - 8)
      else if (clientY > rect.bottom - 18) container.scrollTop += 8

      const rows = container.querySelectorAll('[data-dxc-layer-index]')
      let best = index
      for (const row of rows) {
        const idx = Number(row.getAttribute('data-dxc-layer-index'))
        const box = row.getBoundingClientRect()
        if (clientY >= box.top && clientY <= box.bottom) return idx
        if (clientY < box.top) return idx
        best = idx
      }
      return best
    }

    const onMove = (moveEvent) => {
      if (!dragging && Math.abs(moveEvent.clientY - startY) >= DRAG_THRESHOLD_PX) {
        dragging = true
      }
      if (!dragging) return
      overIndex = computeOverIndex(moveEvent.clientY)
      setDrag({ id: layer.id, fromIndex: index, overIndex })
    }

    const onEnd = () => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onEnd, true)
      window.removeEventListener('pointercancel', onEnd, true)
      setDrag(null)
      if (!dragging) {
        selectLayer(layer.id, additive)
        return
      }
      if (overIndex !== index) {
        const api = apiRef.current
        const current = activeRef.current
        if (api && current) {
          const nextElements = reorderFrameLayer(
            api.getSceneElementsIncludingDeleted(),
            current.frame.id,
            layer.id,
            overIndex,
          )
          api.updateScene({ elements: nextElements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
          syncNow()
        }
      }
    }

    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onEnd, true)
    window.addEventListener('pointercancel', onEnd, true)
  }, [apiRef, selectLayer, syncNow])

  if (!active) return null
  const files = apiRef.current?.getFiles?.() ?? {}
  const downloadLabel = t(active.layers.length > 1 ? 'layers.downloadZip' : 'layers.download')
  const disabled = props.downloading || !active.layers.length
  const downloadFrame = () => props.onDownload(active.frame.id)

  const content = (
    <div
      className="dxc-frame-layers"
      onPointerDown={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      onWheel={e => e.stopPropagation()}
    >
      <div className="dxc-frame-layers-head-row">
        {active.frameSelected && (actionsHost
          ? <InspectorDownload host={actionsHost} label={downloadLabel} disabled={disabled} onClick={downloadFrame} />
          : <button type="button" className="dxc-frame-svg-btn" title={downloadLabel} aria-label={downloadLabel}
              disabled={disabled} onClick={downloadFrame}><DownloadIcon size={12} /></button>)}
        <button
          type="button"
          className={`dxc-frame-layers-head ${active.frameSelected ? 'dxc-frame-layers-head--active' : ''}`}
          title={t('layers.selectFrame')}
          onClick={selectFrame}
        >
          <LayersIcon size={12} />
          <span className="dxc-frame-layers-title">{active.frame.name}</span>
          <span className="dxc-frame-layers-count">{active.layers.length}</span>
        </button>
        {active.frame.svgSource?.assetPath && (
          <button
            type="button"
            className="dxc-frame-svg-btn"
            title={t('layers.downloadSvg')}
            aria-label={t('layers.downloadSvg')}
            onClick={() => void downloadSourceSvg()}
          >
            <DownloadIcon size={11} />
            <span>SVG</span>
          </button>
        )}
      </div>

      {active.layers.length === 0 ? (
        <div className="dxc-frame-layers-empty">{t('layers.empty')}</div>
      ) : (
        <div ref={listRef} className="dxc-frame-layers-list" role="listbox" aria-label={active.frame.name}>
          {active.layers.map((layer, index) => {
            const thumb = layer.fileId ? files[layer.fileId]?.dataURL : null
            const isDragging = drag?.id === layer.id
            const dropBefore = drag !== null && drag.id !== layer.id && drag.overIndex === index && drag.fromIndex > index
            const dropAfter = drag !== null && drag.id !== layer.id && drag.overIndex === index && drag.fromIndex < index
            return (
              <div
                key={layer.id}
                role="option"
                aria-selected={layer.selected}
                data-dxc-layer-index={index}
                className={[
                  'dxc-layer-row',
                  layer.selected ? 'dxc-layer-row--selected' : '',
                  layer.hidden ? 'dxc-layer-row--hidden' : '',
                  isDragging ? 'dxc-layer-row--dragging' : '',
                  dropBefore ? 'dxc-layer-row--drop-before' : '',
                  dropAfter ? 'dxc-layer-row--drop-after' : '',
                ].filter(Boolean).join(' ')}
                onPointerDown={e => handleRowPointerDown(e, layer, index)}
              >
                <span className="dxc-layer-grip" title={t('layers.dragHint')}>
                  <GripIcon size={11} />
                </span>
                {thumb ? (
                  <span className="dxc-layer-thumb">
                    <img src={thumb} alt="" draggable={false} />
                  </span>
                ) : (
                  <span
                    className="dxc-layer-glyph"
                    style={layer.strokeColor ? { borderColor: layer.strokeColor } : undefined}
                  >
                    {typeGlyph(layer.type)}
                  </span>
                )}
                <span className="dxc-layer-name" title={layer.label}>{layer.label}</span>
                <span className="dxc-layer-actions">
                  <button
                    type="button"
                    className={`dxc-layer-act ${layer.hidden ? 'dxc-layer-act--on' : ''}`}
                    title={layer.hidden ? t('layers.show') : t('layers.hide')}
                    aria-label={layer.hidden ? t('layers.show') : t('layers.hide')}
                    onClick={e => { e.stopPropagation(); handleToggleVisibility(layer.id) }}
                  >
                    {layer.hidden ? <EyeOffIcon size={12} /> : <EyeIcon size={12} />}
                  </button>
                  <button
                    type="button"
                    className={`dxc-layer-act ${layer.locked ? 'dxc-layer-act--on' : ''}`}
                    title={layer.locked ? t('layers.unlock') : t('layers.lock')}
                    aria-label={layer.locked ? t('layers.unlock') : t('layers.lock')}
                    onClick={e => { e.stopPropagation(); handleToggleLock(layer.id) }}
                  >
                    {layer.locked ? <LockIcon size={12} /> : <UnlockIcon size={12} />}
                  </button>
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )

  if (portalHost) return createPortal(content, portalHost)
  return (
    <div className="dxc-frame-layers-dock">
      {content}
    </div>
  )
}
