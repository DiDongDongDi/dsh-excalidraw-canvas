/** Keep diagram margins, but never add canvas around photographs or stacked image layers. */
export function exportPadding(elements, diagramPadding = 24) {
  return elements.length && elements.every(element => element.type === 'image') ? 0 : diagramPadding
}

/** Resizing on the canvas should not reduce the resolution of the downloaded original. */
export function canDownloadOriginal(image) {
  return !image.crop && !image.angle && !image.roundness && (image.opacity ?? 100) === 100
    && (!image.scale || image.scale.every(axis => axis === 1))
}

export function exportRoots(elements) {
  const ids = new Set(elements.filter(el => el.type === 'frame').map(el => el.id))
  return elements.filter(el => !ids.has(el.frameId))
}

export function exportKind(elements) {
  const roots = exportRoots(elements)
  if (!roots.length) return 'empty'
  if (roots.every(el => el.type === 'frame')) return roots.length === 1 ? 'frame' : 'frames'
  if (roots.every(el => el.type === 'image')) return roots.length === 1 ? 'image' : 'images'
  return 'mixed'
}

// A tiny high-density logo shouldn't dictate the pixel count of a whole poster.
// For equally large layers prefer the higher resolution.
export function nativeScale(elements, metadata) {
  let largest = 0
  let scale = null
  for (const el of elements) {
    if (el.type !== 'image' || el.opacity === 0 || el.isDeleted) continue
    const meta = metadata[el.fileId]
    if (!meta?.width || !meta.height || !el.width || !el.height) continue
    const area = el.width * el.height
    const { crop } = el
    const width = crop ? meta.width * crop.width / (crop.naturalWidth || meta.width) : meta.width
    const height = crop ? meta.height * crop.height / (crop.naturalHeight || meta.height) : meta.height
    const density = Math.min(width / el.width, height / el.height)
    if (area > largest || (area === largest && density > scale)) {
      largest = area
      scale = density
    }
  }
  return scale
}

export function designSize(base, mode, customWidth, padding = 0) {
  const w = base.width + padding * 2
  const h = base.height + padding * 2
  const scale = mode === 'custom' ? Number(customWidth) / w
    : mode === 'native' ? base.native : mode === 'canvas' ? 1 : Number(mode)
  const width = Math.round(w * scale)
  const height = Math.round(h * scale)
  return {
    width, height, scale,
    valid: width > 0 && height > 0 && width <= 16384 && height <= 16384 && width * height <= 67108864,
    upscale: !!base.native && width > Math.round(w * base.native),
  }
}
