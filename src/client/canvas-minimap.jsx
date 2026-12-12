import { useLayoutEffect, useRef } from 'react'
import { CaptureUpdateAction, getCommonBounds } from '@excalidraw/excalidraw'
import { MINIMAP_WIDTH, MINIMAP_HEIGHT, minimapLayout, minimapScroll } from './minimap.js'
import { reportToHost } from './report.js'

// Rasterize a centered overview once per changed scene. Its CSS scale and the
// viewport's transform can subsequently change without repainting any strokes.
function drawOverview(canvas, elements, bounds, ratio) {
  const [left, top, right, bottom] = bounds
  const scale = Math.min(MINIMAP_WIDTH / Math.max(1, right - left), MINIMAP_HEIGHT / Math.max(1, bottom - top))
  const width = Math.round(MINIMAP_WIDTH * ratio)
  const height = Math.round(MINIMAP_HEIGHT * ratio)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return scale
  ctx.resetTransform()
  ctx.clearRect(0, 0, width, height)
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.scale(scale * width / MINIMAP_WIDTH, scale * height / MINIMAP_HEIGHT)
  ctx.translate(-(left + right) / 2, -(top + bottom) / 2)
  ctx.fillStyle = ctx.strokeStyle = 'rgba(120, 130, 150, 0.85)'
  ctx.lineWidth = 1 / scale
  for (const element of elements) {
    const { type, x, y, angle, points } = element
    const w = Math.max(element.width, 1 / scale)
    const h = Math.max(element.height, 1 / scale)
    if (angle) {
      ctx.save()
      ctx.translate(x + w / 2, y + h / 2)
      ctx.rotate(angle)
      ctx.translate(-x - w / 2, -y - h / 2)
    }
    if (type === 'text') {
      ctx.globalAlpha = 0.5
      ctx.fillRect(x, y + h * 0.2, w, h * 0.6)
    } else if (type === 'ellipse' || type === 'diamond') {
      ctx.globalAlpha = 0.35
      ctx.beginPath()
      if (type === 'ellipse') {
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
      } else {
        ctx.moveTo(x + w / 2, y)
        ctx.lineTo(x + w, y + h / 2)
        ctx.lineTo(x + w / 2, y + h)
        ctx.lineTo(x, y + h / 2)
      }
      ctx.fill()
    } else if (points?.length) {
      ctx.beginPath()
      for (const [px, py] of points) ctx.lineTo(x + px, y + py)
      ctx.stroke()
    } else if (type === 'frame') {
      ctx.globalAlpha = 0.25
      ctx.fillRect(x, y, w, h)
      ctx.strokeRect(x, y, w, h)
    } else {
      ctx.fillRect(x, y, w, h)
    }
    if (angle) ctx.restore()
    ctx.globalAlpha = 1
  }
  return scale
}

export function CanvasMinimap({ apiRef, syncRef }) {
  const canvasRef = useRef(null)
  const viewRef = useRef(null)
  const mapRef = useRef(null)
  const dragRef = useRef(null)

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const viewport = viewRef.current
    const root = canvas.parentElement
    let bounds, bitmapScale, lastStamp, lastRatio
    let reported = false

    function sync(elements, app, stamp) {
      const ratio = window.devicePixelRatio || 1
      const changed = stamp !== lastStamp || ratio !== lastRatio
      if (changed) {
        // onChange includes deleted elements retained by Excalidraw for Undo.
        const live = elements.filter(element => !element.isDeleted)
        bounds = live.length ? getCommonBounds(live) : null
        if (bounds) bitmapScale = drawOverview(canvas, live, bounds, ratio)
        lastStamp = stamp
        lastRatio = ratio
      }
      if (!bounds || !app.width || !app.height || app.zoom?.value <= 0) {
        if (!root.hidden) root.hidden = true
        mapRef.current = null
        dragRef.current = null
        if (root.dataset.dragging) delete root.dataset.dragging
        return
      }
      const prev = mapRef.current
      const map = minimapLayout(bounds, app, dragRef.current?.map.scale)
      if (!prev) root.hidden = false
      if (changed || prev?.scale !== map.scale) canvas.style.transform = `scale(${map.scale / bitmapScale})`
      if (prev?.width !== map.width) viewport.style.width = `${map.width}px`
      if (prev?.height !== map.height) viewport.style.height = `${map.height}px`
      if (prev?.x !== map.x || prev?.y !== map.y) {
        viewport.style.transform = `translate3d(${map.x}px, ${map.y}px, 0)`
      }
      mapRef.current = map
      if (!reported) {
        reported = true
        reportToHost('minimap-painted', null, { elements: elements.length })
      }
    }
    syncRef.current = sync
    const api = apiRef.current
    if (api) sync(api.getSceneElements(), api.getAppState())
    return () => { syncRef.current = null }
  }, [apiRef, syncRef])

  function move(event) {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    const point = { x: event.clientX - drag.left, y: event.clientY - drag.top }
    const next = minimapScroll(drag.map, drag.start, point)
    const current = mapRef.current
    if (!current || (next.scrollX === current.scrollX && next.scrollY === current.scrollY)) return
    apiRef.current?.updateScene({ appState: next, captureUpdate: CaptureUpdateAction.NEVER })
  }

  function begin(event) {
    if (event.button !== 0 || dragRef.current || !mapRef.current) return
    event.preventDefault()
    const root = event.currentTarget
    const { left, top } = root.getBoundingClientRect()
    const start = { x: event.clientX - left, y: event.clientY - top }
    dragRef.current = { id: event.pointerId, left, top, start, map: mapRef.current }
    root.setPointerCapture(event.pointerId)
    root.dataset.dragging = 'true'
    move(event)
  }

  function end(event) {
    if (event.pointerId !== dragRef.current?.id) return
    dragRef.current = null
    delete event.currentTarget.dataset.dragging
  }

  return (
    <div className="dxc-minimap" hidden style={{ width: MINIMAP_WIDTH, height: MINIMAP_HEIGHT }}
      onPointerDown={begin} onPointerMove={move} onPointerUp={end}
      onPointerCancel={end} onLostPointerCapture={end}>
      <canvas ref={canvasRef} />
      <div className="dxc-minimap-view" ref={viewRef} />
    </div>
  )
}
