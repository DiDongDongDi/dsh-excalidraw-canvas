/**
 * Hard Mask detection & lossless binary PNG rasterizer for Gemini Nano Banana 3
 * pixel-locked local editing (`mode: "inpaint"`).
 *
 * Pure detection & coordinate helpers have zero DOM imports so they run
 * directly under Node's test runner; `rasterizeMaskPng` uses Canvas2D in the
 * browser and thresholds every pixel to strictly binary 0 (preserve) or 255
 * (edit) matching the base image's exact natural pixel dimensions.
 *
 * @module dsh-excalidraw-canvas/client/mask-rasterizer
 */

const ANNOTATION_TYPES = new Set(['freedraw', 'rectangle', 'ellipse', 'diamond', 'line'])

/** Rotate a point `(px, py)` around `(cx, cy)` by `angle` radians. */
function rotatePointAround(px, py, cx, cy, angle) {
  if (!Number.isFinite(angle) || Math.abs(angle) <= 1e-6) return { x: px, y: py }
  const dx = px - cx
  const dy = py - cy
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }
}

/** Compute axis-aligned bounding box of one Excalidraw element in scene coordinates (handling rotation). */
function elementBounds(el) {
  const x = Number(el?.x ?? 0)
  const y = Number(el?.y ?? 0)
  const w = Number(el?.width ?? 0)
  const h = Number(el?.height ?? 0)
  const angle = Number(el?.angle ?? 0)
  const cx = x + w / 2
  const cy = y + h / 2

  if ((el?.type === 'freedraw' || el?.type === 'line') && Array.isArray(el.points) && el.points.length > 0) {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const pt of el.points) {
      const p = rotatePointAround(x + Number(pt?.[0] ?? 0), y + Number(pt?.[1] ?? 0), cx, cy, angle)
      if (p.x < minX) minX = p.x
      if (p.x > maxX) maxX = p.x
      if (p.y < minY) minY = p.y
      if (p.y > maxY) maxY = p.y
    }
    return { minX, minY, maxX, maxY }
  }

  const corners = [
    rotatePointAround(x, y, cx, cy, angle),
    rotatePointAround(x + w, y, cx, cy, angle),
    rotatePointAround(x + w, y + h, cx, cy, angle),
    rotatePointAround(x, y + h, cx, cy, angle),
  ]
  return {
    minX: Math.min(...corners.map(c => c.x)),
    minY: Math.min(...corners.map(c => c.y)),
    maxX: Math.max(...corners.map(c => c.x)),
    maxY: Math.max(...corners.map(c => c.y)),
  }
}

function boxesOverlap(a, b) {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
}

/**
 * Detect whether the active selection represents a masked image ready for
 * Hard Mask Inpainting: exactly 1 base image plus 1..N overlapping brush or
 * shape annotations (either multi-selected directly or living inside one
 * selected Frame).
 *
 * @param elements - scene elements from `api.getSceneElements()`.
 * @param selectedIds - array of selected element ids.
 * @returns `{ baseImage, maskElements } | null`.
 */
export function detectMaskSelection(elements, selectedIds) {
  if (!Array.isArray(elements) || !Array.isArray(selectedIds) || selectedIds.length === 0) return null
  const liveById = new Map()
  for (const el of elements) {
    if (el && el.isDeleted !== true) liveById.set(el.id, el)
  }

  let candidates = []
  if (selectedIds.length === 1) {
    const sole = liveById.get(selectedIds[0])
    if (!sole || sole.type !== 'frame') return null
    candidates = elements.filter(el => el && el.isDeleted !== true && el.frameId === sole.id)
  } else {
    for (const id of selectedIds) {
      const el = liveById.get(id)
      if (el && el.type !== 'frame') candidates.push(el)
    }
  }

  const images = candidates.filter(el => el.type === 'image')
  if (images.length !== 1) return null
  const baseImage = images[0]
  const baseBox = elementBounds(baseImage)

  const annotations = candidates.filter(el => ANNOTATION_TYPES.has(el.type))
  if (annotations.length === 0) return null
  const overlapping = annotations.filter(el => boxesOverlap(baseBox, elementBounds(el)))
  if (overlapping.length === 0) return null

  return { baseImage, maskElements: overlapping }
}

function segmentsIntersect(a1, a2, b1, b2) {
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  const d1 = cross(a1, a2, b1)
  const d2 = cross(a1, a2, b2)
  const d3 = cross(b1, b2, a1)
  const d4 = cross(b1, b2, a2)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/**
 * Determine whether a `freedraw` polyline forms a closed or near-closed loop
 * whose interior should be filled solid white when building an edit mask.
 *
 * Detects both near-closed loops (endpoints within 42% of bounding span and
 * path length >= 2× span) and self-crossing loops where the hand stroke
 * overshot its start point.
 *
 * @param points - array of `[dx, dy]` tuples from an Excalidraw `freedraw` element.
 */
export function isClosedFreehandLoop(points) {
  if (!Array.isArray(points) || points.length < 8) return false
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let pathLength = 0
  for (let i = 0; i < points.length; i += 1) {
    const px = Number(points[i]?.[0] ?? 0)
    const py = Number(points[i]?.[1] ?? 0)
    if (px < minX) minX = px
    if (px > maxX) maxX = px
    if (py < minY) minY = py
    if (py > maxY) maxY = py
    if (i > 0) {
      pathLength += Math.hypot(px - Number(points[i - 1]?.[0] ?? 0), py - Number(points[i - 1]?.[1] ?? 0))
    }
  }
  const span = Math.max(maxX - minX, maxY - minY)
  if (!Number.isFinite(span) || span < 24) return false
  const first = points[0]
  const last = points[points.length - 1]
  const gap = Math.hypot((last[0] ?? 0) - (first[0] ?? 0), (last[1] ?? 0) - (first[1] ?? 0))
  if (gap <= span * 0.42 && pathLength >= span * 2.0) return true

  // Subsample to <= 48 points so self-intersection check stays O(1) on long strokes.
  const stride = Math.max(1, Math.floor(points.length / 48))
  const sampled = []
  for (let i = 0; i < points.length; i += stride) sampled.push(points[i])
  if (sampled[sampled.length - 1] !== last) sampled.push(last)
  for (let i = 0; i < sampled.length - 3; i += 1) {
    for (let j = i + 2; j < sampled.length - 1; j += 1) {
      if (i === 0 && j === sampled.length - 2) continue
      if (segmentsIntersect(sampled[i], sampled[i + 1], sampled[j], sampled[j + 1])) return true
    }
  }
  return false
}

/**
 * Map a Canvas scene point `(px, py)` into the base image's natural pixel space
 * `[0..naturalWidth, 0..naturalHeight]`, accounting for `baseImage.angle`.
 */
export function scenePointToImagePixel(px, py, baseImage, naturalWidth, naturalHeight) {
  const bx = Number(baseImage?.x ?? 0)
  const by = Number(baseImage?.y ?? 0)
  const bw = Math.max(1e-6, Number(baseImage?.width ?? 1))
  const bh = Math.max(1e-6, Number(baseImage?.height ?? 1))
  const angle = Number(baseImage?.angle ?? 0)

  let lx = px - bx
  let ly = py - by
  if (Math.abs(angle) > 1e-6) {
    const cx = bw / 2
    const cy = bh / 2
    const dx = lx - cx
    const dy = ly - cy
    const cos = Math.cos(-angle)
    const sin = Math.sin(-angle)
    lx = dx * cos - dy * sin + cx
    ly = dx * sin + dy * cos + cy
  }

  return {
    x: (lx / bw) * naturalWidth,
    y: (ly / bh) * naturalHeight,
  }
}

/**
 * Rasterize Excalidraw brush/shape mask annotations into a strict lossless
 * binary PNG Blob (white `#ffffff` = edit region, black `#000000` = strictly
 * preserved region) matching `(naturalWidth, naturalHeight)` pixel-for-pixel.
 */
export async function rasterizeMaskPng(baseImage, maskElements, naturalWidth, naturalHeight, options = {}) {
  const w = Math.max(1, Math.round(naturalWidth))
  const h = Math.max(1, Math.round(naturalHeight))
  const fillClosedLoops = options.fillClosedLoops !== false
  const dilationPx = Number.isFinite(options.dilationPx) ? Math.max(0, options.dilationPx) : 6

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas 2D context unavailable for mask rasterization')

  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, w, h)

  const scaleX = w / Math.max(1e-6, Number(baseImage.width ?? 1))
  const scaleY = h / Math.max(1e-6, Number(baseImage.height ?? 1))
  const avgScale = (scaleX + scaleY) / 2

  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#ffffff'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const el of maskElements ?? []) {
    if (!el || el.isDeleted === true) continue
    const strokePx = Math.max(2, (Number(el.strokeWidth ?? 4) * 3) * avgScale) + dilationPx * 2

    if (el.type === 'freedraw' || el.type === 'line') {
      const pts = Array.isArray(el.points) ? el.points : []
      if (pts.length === 0) continue
      const ex = Number(el.x ?? 0)
      const ey = Number(el.y ?? 0)
      const ecx = ex + Number(el.width ?? 0) / 2
      const ecy = ey + Number(el.height ?? 0) / 2
      const eAngle = Number(el.angle ?? 0)
      const mapped = pts.map((pt) => {
        const world = rotatePointAround(ex + Number(pt?.[0] ?? 0), ey + Number(pt?.[1] ?? 0), ecx, ecy, eAngle)
        return scenePointToImagePixel(world.x, world.y, baseImage, w, h)
      })
      ctx.beginPath()
      ctx.moveTo(mapped[0].x, mapped[0].y)
      for (let i = 1; i < mapped.length; i += 1) {
        ctx.lineTo(mapped[i].x, mapped[i].y)
      }
      const shouldFill = el.type === 'freedraw'
        ? (fillClosedLoops && isClosedFreehandLoop(pts))
        : (el.polygon === true || (fillClosedLoops && isClosedFreehandLoop(pts)))
      if (shouldFill) {
        ctx.closePath()
        ctx.fill()
      }
      ctx.lineWidth = strokePx
      ctx.stroke()
      continue
    }

    const ex = Number(el.x ?? 0)
    const ey = Number(el.y ?? 0)
    const ew = Number(el.width ?? 0)
    const eh = Number(el.height ?? 0)
    const eAngle = Number(el.angle ?? 0)
    const ecx = ex + ew / 2
    const ecy = ey + eh / 2
    const rotPt = (rx, ry) => {
      if (Math.abs(eAngle) <= 1e-6) return scenePointToImagePixel(ecx + rx, ecy + ry, baseImage, w, h)
      const cos = Math.cos(eAngle)
      const sin = Math.sin(eAngle)
      return scenePointToImagePixel(ecx + rx * cos - ry * sin, ecy + rx * sin + ry * cos, baseImage, w, h)
    }

    if (el.type === 'rectangle') {
      const corners = [
        rotPt(-ew / 2, -eh / 2),
        rotPt(ew / 2, -eh / 2),
        rotPt(ew / 2, eh / 2),
        rotPt(-ew / 2, eh / 2),
      ]
      ctx.beginPath()
      ctx.moveTo(corners[0].x, corners[0].y)
      for (let i = 1; i < corners.length; i += 1) ctx.lineTo(corners[i].x, corners[i].y)
      ctx.closePath()
      ctx.fill()
      ctx.lineWidth = dilationPx * 2
      ctx.stroke()
    } else if (el.type === 'diamond') {
      const verts = [
        rotPt(0, -eh / 2),
        rotPt(ew / 2, 0),
        rotPt(0, eh / 2),
        rotPt(-ew / 2, 0),
      ]
      ctx.beginPath()
      ctx.moveTo(verts[0].x, verts[0].y)
      for (let i = 1; i < verts.length; i += 1) ctx.lineTo(verts[i].x, verts[i].y)
      ctx.closePath()
      ctx.fill()
      ctx.lineWidth = dilationPx * 2
      ctx.stroke()
    } else if (el.type === 'ellipse') {
      const steps = 48
      ctx.beginPath()
      for (let i = 0; i <= steps; i += 1) {
        const theta = (i / steps) * Math.PI * 2
        const p = rotPt((ew / 2) * Math.cos(theta), (eh / 2) * Math.sin(theta))
        if (i === 0) ctx.moveTo(p.x, p.y)
        else ctx.lineTo(p.x, p.y)
      }
      ctx.closePath()
      ctx.fill()
      ctx.lineWidth = dilationPx * 2
      ctx.stroke()
    }
  }

  // Enforce strict binary pixels (0 or 255) with zero anti-aliased fringe.
  const imgData = ctx.getImageData(0, 0, w, h)
  const data = imgData.data
  for (let i = 0; i < data.length; i += 4) {
    const v = data[i] > 127 ? 255 : 0
    data[i] = v
    data[i + 1] = v
    data[i + 2] = v
    data[i + 3] = 255
  }
  ctx.putImageData(imgData, 0, 0)

  const blob = await new Promise((resolveBlob, rejectBlob) => {
    canvas.toBlob(b => (b ? resolveBlob(b) : rejectBlob(new Error('Failed to encode binary mask PNG'))), 'image/png')
  })
  return blob
}
