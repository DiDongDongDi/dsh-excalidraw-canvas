export const GIF_DEFAULTS = { frameCount: 9, frameDurationMs: 200 }

// GIF has a shared pixel budget across frames. Do not use the still-image sizes.
const sizes = new Map([
  ['1:1', '512x512'], ['4:5', '448x560'], ['3:4', '432x576'],
  ['4:3', '576x432'], ['16:9', '768x432'], ['9:16', '432x768'],
])

export function gifSize(ratio) {
  return sizes.get(ratio || '1:1')
}

// Allow for integer rounding when a canvas selection was scaled for preview.
export function gifReferenceRatio(dimensions) {
  if (!(dimensions?.width > 0 && dimensions.height > 0)) return undefined
  const source = dimensions.width / dimensions.height
  for (const ratio of sizes.keys()) {
    const [w, h] = ratio.split(':').map(Number)
    if (Math.abs(source / (w / h) - 1) < 0.01) return ratio
  }
  return undefined
}

export function supportsGif(provider, model) {
  return provider === 'openai' && /^gpt-image-2\.6-(flare|sunburst)(?:-\d{4}-\d{2}-\d{2})?$/i.test(model)
}

export function gifError(backend, item) {
  if (!supportsGif(backend.provider, backend.model)) return 'GIF requires GPT Image 2.6 Flare or Sunburst.'
  if (item.transparent) return 'GIF cannot use a transparent background.'
  if (!item.size && !gifSize(item.aspectRatio)) return 'Unsupported GIF aspect ratio. Specify a frame size.'
  const { frameCount = GIF_DEFAULTS.frameCount, frameDurationMs = GIF_DEFAULTS.frameDurationMs } = item
  if (!Number.isInteger(frameCount) || frameCount < 2 || frameCount > 16) return 'GIF frameCount must be 2–16.'
  if (!Number.isInteger(frameDurationMs) || frameDurationMs < 20 || frameDurationMs > 2000) return 'GIF frameDurationMs must be 20–2000.'
}
