/**
 * Browser-side non-destructive WebP display derivative encoder.
 *
 * Uses native `<canvas>.toBlob('image/webp', quality)` (preserving alpha
 * channels) so macOS/Windows/Linux users get fast display compression with zero
 * native dependencies, while the untouched original image bytes are always
 * preserved in `.excalidraw-assets/`.
 *
 * @module dsh-excalidraw-canvas/client/image-compress
 */

/**
 * Compute target dimensions clamped to `maxDimension` while keeping aspect ratio.
 * Pure helper so it can be unit-tested in Node without DOM APIs.
 */
export function fitDimensions(width, height, maxDimension = 0) {
  const w = Math.max(1, Math.round(Number(width) || 1))
  const h = Math.max(1, Math.round(Number(height) || 1))
  const cap = Math.round(Number(maxDimension) || 0)
  if (cap <= 0 || (w <= cap && h <= cap)) return { width: w, height: h, resized: false }
  const scale = cap / Math.max(w, h)
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    resized: true,
  }
}

/**
 * Encode a lightweight WebP display derivative from a source `data:` URL in the
 * browser. Returns `null` when compression is disabled, unsupported, or not
 * strictly smaller than the original.
 *
 * @param dataURL - original image data URL.
 * @param options - `{ quality?: number, maxDimension?: number }`.
 * @returns `{ displayDataURL, displayMimeType, displaySuffix } | null`.
 */
export async function createClientWebpDerivative(dataURL, options = {}) {
  if (typeof dataURL !== 'string' || !dataURL.startsWith('data:image/')) return null
  if (dataURL.startsWith('data:image/svg+xml') || dataURL.startsWith('data:image/gif')) return null
  if (typeof document === 'undefined' || typeof fetch !== 'function') return null

  const quality = Math.min(0.98, Math.max(0.5, Number(options.quality ?? 0.9)))
  const maxDimension = Math.max(0, Math.round(Number(options.maxDimension ?? 0)))
  if (dataURL.startsWith('data:image/webp') && maxDimension === 0) return null

  try {
    const sourceBlob = await (await fetch(dataURL)).blob()
    const bitmap = typeof createImageBitmap === 'function'
      ? await createImageBitmap(sourceBlob)
      : await new Promise((resolve, reject) => {
          const img = new Image()
          img.onload = () => resolve(img)
          img.onerror = reject
          img.src = dataURL
        })
    try {
      const dims = fitDimensions(bitmap.width, bitmap.height, maxDimension)
      const canvas = document.createElement('canvas')
      canvas.width = dims.width
      canvas.height = dims.height
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.drawImage(bitmap, 0, 0, dims.width, dims.height)
      const webpBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality))
      if (!webpBlob || webpBlob.type !== 'image/webp') return null
      if (webpBlob.size === 0 || webpBlob.size >= sourceBlob.size) return null
      const displayDataURL = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error ?? new Error('failed to read webp blob'))
        reader.readAsDataURL(webpBlob)
      })
      const qInt = Math.round(quality * 100)
      const displaySuffix = maxDimension > 0 ? `disp_q${qInt}_d${maxDimension}` : `disp_q${qInt}`
      return { displayDataURL, displayMimeType: 'image/webp', displaySuffix }
    } finally {
      if (typeof bitmap.close === 'function') bitmap.close()
    }
  } catch {
    return null
  }
}
