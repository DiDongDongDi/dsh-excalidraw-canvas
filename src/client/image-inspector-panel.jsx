/**
 * Portal-hosted Image Inspector embedded at the bottom of Excalidraw's left
 * properties panel (right below "操作 / Actions") whenever a single image
 * element is selected.
 *
 * Displays:
 * - Canvas rendered dimensions (live as resized)
 * - Original source file pixel dimensions (+ format / byte size)
 * - Exact disk path (sidecar original in `.excalidraw-assets/` or inline `.excalidraw`)
 *   with one-click copy to clipboard.
 *
 * @module dsh-excalidraw-canvas/client/image-inspector-panel
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DownloadIcon } from './icons.jsx'
import { formatInspectorBytes, formatMimeTag, resolveSelectedImageInfo } from './image-inspector.js'

const POLL_MS = 80
const COPY_FEEDBACK_MS = 1600

function infoSignature(info) {
  if (!info) return ''
  return [
    info.elementId,
    info.fileId ?? '',
    info.canvasWidth,
    info.canvasHeight,
    info.sourceWidth ?? '',
    info.sourceHeight ?? '',
    info.byteLength ?? '',
    info.mimeType ?? '',
    info.storage ?? '',
    info.displayPath ?? '',
    info.diskPath ?? '',
  ].join('|')
}

/** Locate Excalidraw's `.panelColumn` inside `.App-menu__left`. */
function findInspectorColumn(canvasRoot) {
  if (!canvasRoot) return null
  const menu = canvasRoot.querySelector('.App-menu__left')
  if (!menu) return null
  const column = menu.querySelector('.panelColumn')
  if (!column) return null
  // Excalidraw uses 操作 for both zh-CN and ja-JP. Avoid matching the Layers button list.
  const legend = Array.from(column.querySelectorAll('fieldset > legend'))
    .find(node => /^(操作|Actions)$/i.test(node.textContent.trim()))
  return { menu, column, actions: legend?.parentElement.querySelector('.buttonList') ?? null }
}

/**
 * Portal-hosted Image Inspector panel.
 * @param props - `{ apiRef, canvasRef, fileMetaRef, documentFileRef, onDownload, t }`.
 */
export function ImageInspectorPanel(props) {
  const { apiRef, canvasRef, fileMetaRef, documentFileRef, onDownload, t } = props
  const [info, setInfo] = useState(null)
  const [portalHost, setPortalHost] = useState(null)
  const [actionsHost, setActionsHost] = useState(null)
  const [copied, setCopied] = useState(false)
  const sigRef = useRef('')
  const hostRef = useRef({ menu: null, column: null, host: null })
  const decodedSizesRef = useRef({})
  const decodingRef = useRef(new Set())
  const copyTimerRef = useRef(null)

  const detachHost = useCallback(() => {
    const prev = hostRef.current
    if (prev.menu) {
      prev.menu.removeAttribute('data-dxc-image-info-menu')
    }
    if (prev.host && prev.host.parentNode) {
      prev.host.parentNode.removeChild(prev.host)
    }
    hostRef.current = { menu: null, column: null, host: null }
    setPortalHost(null)
    setActionsHost(null)
  }, [])

  const syncNow = useCallback(() => {
    const api = apiRef.current
    const root = canvasRef.current
    if (!api || !root) {
      if (sigRef.current !== '') {
        sigRef.current = ''
        setInfo(null)
        detachHost()
      }
      return
    }

    const files = api.getFiles?.() ?? {}
    const next = resolveSelectedImageInfo(
      api.getSceneElements(),
      api.getAppState(),
      files,
      fileMetaRef?.current ?? {},
      documentFileRef?.current ?? null,
      decodedSizesRef.current,
    )

    // Fallback: decode natural pixel dimensions in browser if Host fileMeta hasn't arrived yet.
    if (next && next.fileId && (next.sourceWidth === null || next.sourceHeight === null)) {
      const dataURL = files[next.fileId]?.dataURL
      if (typeof dataURL === 'string' && dataURL !== '' && !decodingRef.current.has(next.fileId)) {
        const fid = next.fileId
        decodingRef.current.add(fid)
        const img = new window.Image()
        img.onload = () => {
          decodingRef.current.delete(fid)
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            decodedSizesRef.current = {
              ...decodedSizesRef.current,
              [fid]: { width: img.naturalWidth, height: img.naturalHeight },
            }
          }
        }
        img.onerror = () => {
          decodingRef.current.delete(fid)
        }
        img.src = dataURL
      }
    }

    const sig = infoSignature(next)
    if (sig !== sigRef.current) {
      sigRef.current = sig
      setInfo(next)
      setCopied(false)
    }

    if (!next) {
      if (hostRef.current.host !== null) detachHost()
      return
    }

    const found = findInspectorColumn(root)
    if (!found) {
      if (hostRef.current.host !== null) detachHost()
      return
    }

    const { menu, column, actions } = found
    if (hostRef.current.actions !== actions) setActionsHost(actions)
    if (hostRef.current.column !== column || !hostRef.current.host || !column.contains(hostRef.current.host)) {
      if (hostRef.current.menu && hostRef.current.menu !== menu) {
        hostRef.current.menu.removeAttribute('data-dxc-image-info-menu')
      }
      if (hostRef.current.host && hostRef.current.host.parentNode) {
        hostRef.current.host.parentNode.removeChild(hostRef.current.host)
      }
      menu.setAttribute('data-dxc-image-info-menu', 'true')
      const host = document.createElement('fieldset')
      host.className = 'dxc-image-info-host'
      column.appendChild(host)
      hostRef.current = { menu, column, host }
      setPortalHost(host)
    } else if (column.lastElementChild !== hostRef.current.host) {
      // Keep the image info section pinned right below "操作 / Actions".
      column.appendChild(hostRef.current.host)
    }
    hostRef.current.actions = actions
  }, [apiRef, canvasRef, detachHost, documentFileRef, fileMetaRef])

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
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
      detachHost()
    }
  }, [detachHost, syncNow])

  const copyPath = useCallback(() => {
    if (!info?.diskPath) return
    void (async () => {
      try {
        await navigator.clipboard?.writeText?.(info.diskPath)
        setCopied(true)
        if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
        copyTimerRef.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS)
      } catch {
        // Clipboard write is best-effort.
      }
    })()
  }, [info])

  if (!info || !portalHost) return null

  const mimeTag = formatMimeTag(info.mimeType)
  const sizeTag = formatInspectorBytes(info.byteLength)
  const sourceDetail = info.sourceWidth !== null && info.sourceHeight !== null
    ? `${info.sourceWidth} × ${info.sourceHeight} px`
    : '—'
  const sourceExtras = [mimeTag, sizeTag].filter(Boolean).join(' · ')

  return createPortal(
    <>
      {actionsHost && createPortal(
        <button
          type="button"
          className="ToolIcon ToolIcon_type_button ToolIcon_size_medium ToolIcon_type_button--show"
          title={t('imgInfo.download')}
          aria-label={t('imgInfo.download')}
          disabled={!info.fileId}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); void onDownload(info) }}
        >
          <span className="ToolIcon__icon"><DownloadIcon /></span>
        </button>,
        actionsHost,
      )}
      <legend>{t('imgInfo.title')}</legend>
      <div
        className="dxc-image-info"
        onPointerDown={e => e.stopPropagation()}
        onWheel={e => e.stopPropagation()}
      >
        <div className="dxc-image-info-row">
          <span className="dxc-image-info-label">{t('imgInfo.canvasSize')}</span>
          <span className="dxc-image-info-value">{`${info.canvasWidth} × ${info.canvasHeight} px`}</span>
        </div>
        <div className="dxc-image-info-row">
          <span className="dxc-image-info-label">{t('imgInfo.sourceSize')}</span>
          <span className="dxc-image-info-value" title={sourceExtras ? `${sourceDetail} (${sourceExtras})` : sourceDetail}>
            {sourceDetail}
            {sourceExtras && <span className="dxc-image-info-sub">{` · ${sourceExtras}`}</span>}
          </span>
        </div>
        <div className="dxc-image-info-path-block">
          <div className="dxc-image-info-row">
            <span className="dxc-image-info-label">
              {t('imgInfo.diskPath')}
              {info.storage === 'inline' && (
                <span className="dxc-image-info-tag">{t('imgInfo.inlineTag')}</span>
              )}
            </span>
            {info.diskPath && (
              <button
                type="button"
                className="dxc-image-info-copy"
                onClick={copyPath}
                title={t('imgInfo.copyPath')}
              >
                {copied ? t('imgInfo.copied') : t('imgInfo.copy')}
              </button>
            )}
          </div>
          <div className="dxc-image-info-path" title={info.diskPath || ''}>
            {info.displayPath || t('imgInfo.unsaved')}
          </div>
        </div>
      </div>
    </>,
    portalHost,
  )
}
