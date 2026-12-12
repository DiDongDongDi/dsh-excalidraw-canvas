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
import { CaptureUpdateAction, exportToBlob, FONT_FAMILY, restoreElements } from '@excalidraw/excalidraw'
import { findActionButtons, InspectorDownload } from './inspector-download.jsx'
import { DownloadIcon, EyeIcon, EyeOffIcon, GripIcon, LayersIcon, LockIcon, UnlockIcon } from './icons.jsx'
import { editFrameText, reorderFrameLayer, resolveActiveFrame, toggleLayerLock, toggleLayerVisibility } from './frame-layers.js'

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
    state.frame.locked,
    ...state.layers.filter(l => l.type === 'text').map(l => JSON.stringify([l.id,l.role,l.value,l.overflow,l.fontFamily,l.svgText?.originalFontFamily,l.svgText?.originalFontWeight])),
    state.frame.svgSource?.assetPath ?? '',
    state.frameSelected ? '1' : '0',
    state.selectedIds.join(','),
    state.layers.map(l => `${l.id}:${l.label}:${l.fileId ?? ''}:${l.hidden ? 1 : 0}:${l.locked ? 1 : 0}:${l.selected ? 1 : 0}`).join('|'),
  ]
  return parts.join('::')
}

function fieldLabel(layer, t) {
  return layer.role ? t('layers.' + layer.role) + ' · ' + layer.value.slice(0, 24) : layer.label
}

// Render a snapshot only. Never toggle layer visibility in the saved scene.
function PlatePreview({ frameId, apiRef, t, close }) {
  const dialog = useRef(null)
  const [url, setUrl] = useState(null)
  useEffect(() => {
    const node = dialog.current
    node.showModal()
    let disposed = false
    let src
    const render = async () => {
      const api = apiRef.current
      const elements = api.getSceneElements()
      const frame = elements.find(el => el.id === frameId)
      const art = elements.filter(el => el.frameId === frameId && el.type !== 'text' && el.opacity > 0)
      if (!frame || !art.length || art.some(el => el.type === 'image' && !api.getFiles()[el.fileId])) {
        throw new Error('Missing artwork')
      }
      const scale = 1600 / Math.max(frame.width, frame.height, 1)
      const blob = await exportToBlob({
        elements: [...art, frame], files: api.getFiles(), exportingFrame: frame, exportPadding: 0,
        mimeType: 'image/png', appState: { exportBackground: false, exportWithDarkMode: false,
          frameRendering: { enabled: true, name: false, outline: false, clip: true } },
        getDimensions: () => ({ width: Math.max(1, Math.round(frame.width * scale)),
          height: Math.max(1, Math.round(frame.height * scale)), scale }),
      })
      if (disposed) return
      src = URL.createObjectURL(blob)
      setUrl(src)
    }
    void render().catch(() => { if (!disposed) setUrl('') })
    return () => {
      disposed = true
      node.close()
      if (src) URL.revokeObjectURL(src)
    }
  }, [apiRef, frameId])

  return <dialog ref={dialog} className="dxc-plate" aria-label={t('layers.plate')}
    onCancel={close} onKeyDown={e => e.stopPropagation()} onClick={e => { if (e.target === dialog.current) close() }}>
    <header>{t('layers.plate')}<button type="button" aria-label={t('layers.close')} onClick={close}>×</button></header>
    {url ? <img src={url} alt={t('layers.plate')} /> : <span>{url === '' ? t('layers.plateFailed') : '…'}</span>}
    <p>{t('layers.plateHint')}</p>
  </dialog>
}

function TextInput({ layer, apiRef, frameId, t, syncNow }) {
  const [draft, setDraft] = useState(layer.value)
  const composing = useRef(false)
  useEffect(() => {
    if (!composing.current) setDraft(layer.value)
  }, [layer.value])

  const apply = (value, family) => {
    const api = apiRef.current
    const state = api?.getAppState()
    if (!state?.selectedElementIds?.[layer.id] || state.editingTextElement || state.viewModeEnabled) return
    const elements = api.getSceneElementsIncludingDeleted()
    const next = editFrameText(elements, frameId, layer.id, value, el =>
      restoreElements([el], null, { repairBindings: true, refreshDimensions: true })[0], family)
    if (next === elements) return
    api.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    syncNow()
  }

  const source = layer.svgText?.originalFontFamily
  const sourceName = source?.split(',')[0].trim().replace(/^['"]|['"]$/g, '')
  const matched = sourceName && Object.entries(FONT_FAMILY).some(([name, id]) =>
    id === layer.fontFamily && name.toLowerCase() === sourceName.toLowerCase())
  const fontInfo = [sourceName, layer.svgText?.originalFontWeight].filter(Boolean).join(' · ')
  return <>
    <textarea rows={2} aria-label={t('layers.edit')} value={draft}
      placeholder={t('layers.emptyText')}
      onCompositionStart={() => { composing.current = true }}
      onCompositionEnd={e => { composing.current = false; apply(e.currentTarget.value) }}
      onChange={e => {
        setDraft(e.target.value)
        if (!composing.current) apply(e.target.value)
      }}
      onBlur={() => { if (!draft.trim()) setDraft(layer.value) }}
      onKeyDown={e => {
        e.stopPropagation()
        if (!composing.current && e.key === 'Escape') e.currentTarget.blur()
      }}
      onCopy={e => e.stopPropagation()} onCut={e => e.stopPropagation()} onPaste={e => e.stopPropagation()} />
    {layer.svgText && <>
      {fontInfo && <div className="dxc-font-info" title={source}>
        {t('layers.svgFont')} {fontInfo}
      </div>}
      <label>
        <span>{t(sourceName && !matched ? 'layers.fontSubstitute' : 'layers.font')}</span>
        <select aria-label={t('layers.font')} value={layer.fontFamily}
          onKeyDown={e => e.stopPropagation()}
          onChange={e => apply(layer.value, Number(e.target.value))}>
          {Object.entries(FONT_FAMILY).map(([name, id]) => <option key={id} value={id}>
            {name}{[6, 7, 9].includes(id) ? ' · ' + t('layers.font' + id) : ''}
          </option>)}
        </select>
      </label>
    </>}
    {layer.overflow && <small role="status">{t('layers.overflow')}</small>}
  </>
}

/**
 * Portal-hosted Frame Layers inspector panel.
 * @param props - `{ apiRef, canvasRef, t }`.
 */
export function FrameLayersPanel(props) {
  const { apiRef, canvasRef, t, target = null, sessionId = undefined } = props
  const [active, setActive] = useState(null)
  const [portalHost, setPortalHost] = useState(null)
  const [preview, setPreview] = useState(null)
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
      if (!next || activeRef.current?.frame.id !== next.frame.id) setPreview(null)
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

  const fields = active.layers.filter(l => l.type === 'text' && !l.hidden && !l.locked)
  const selected = active.selectedIds.length === 1 && fields.find(l => l.selected)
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
        {active.layers.some(l => l.type === 'text') && active.layers.some(l => l.type === 'image' && !l.hidden) && (
          <button type="button" className="dxc-frame-svg-btn" onClick={() => setPreview(active.frame.id)}>
            {t('layers.plate')}
          </button>
        )}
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

      {preview === active.frame.id && <PlatePreview apiRef={apiRef} frameId={preview} t={t} close={() => setPreview(null)} />}
      {!active.frame.locked && fields.length > 0 && (active.frameSelected || selected) && (
        <div className="dxc-frame-copy">
          <label>
            <span>{t('layers.copy')} · {fields.length}</span>
            <select aria-label={t('layers.pickText')} value={selected?.id || ''}
              onKeyDown={e => e.stopPropagation()} onChange={e => selectLayer(e.target.value)}>
              <option disabled value="">{t('layers.pickText')}</option>
              {fields.map(l => <option value={l.id} key={l.id}>{fieldLabel(l, t)}</option>)}
            </select>
          </label>
          {selected && <TextInput key={selected.id} layer={selected} frameId={active.frame.id}
            apiRef={apiRef} t={t} syncNow={syncNow} />}
        </div>
      )}
      {active.frame.svgSource && !active.layers.some(l => l.type === 'text') &&
        <div className="dxc-frame-layers-empty">{t('layers.noText')}</div>}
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
                <span className="dxc-layer-name" title={fieldLabel(layer, t)}>{fieldLabel(layer, t)}</span>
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
