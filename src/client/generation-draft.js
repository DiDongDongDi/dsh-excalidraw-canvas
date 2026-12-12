import { modelKey, NANO } from './gallery-models.js'
import { GIF_DEFAULTS } from '../shared/gif.js'

/** Parse one-per-line custom layer prompts into structured `items`. */
function parseLayerLines(text, aspectRatio) {
  const lines = String(text ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  return lines.map((line, index) => {
    const match = /^([A-Za-z0-9_-]{1,16})\s*[:：]\s*(.+)$/.exec(line)
    const layerId = match ? match[1] : `L${index + 1}`
    const prompt = match ? match[2].trim() : line
    return {
      layerId,
      label: layerId,
      role: index === 0 ? 'background' : 'layer',
      z: lines.length - index,
      transparent: index > 0,
      aspectRatio,
      prompt,
    }
  })
}

export function newDraft() {
  return {
    prompt: '', mode: 'single', refs: [], ratio: '1:1', profile: '', size: '',
    preset: null, attach: false, includePreview: false,
    ...GIF_DEFAULTS,
  }
}

export function resolutionOptions(selector, mode) {
  if (mode === 'gif' || selector.effectiveProvider !== 'gemini') return []
  const model = modelKey(selector.effectiveModel)
  if (model !== NANO && !/^gemini-3(\.\d+)?-(flash|pro)-image/.test(model)) return []
  return mode === 'svg' ? ['1K', '2K'] : ['1K', '2K', '4K']
}

export function referencePayload({ url, elementId, sourceRef }) {
  if (elementId) return { elementId }
  const [header, dataBase64] = url.split(',')
  return { mimeType: header.slice(5).split(';')[0], dataBase64, ...(sourceRef ? { sourceRef } : {}) }
}

// The job owns a snapshot. Editing the next draft must never change a retry.
export function generationJob(draft, selector, target, session) {
  const { mode, refs, ratio, profile, includePreview, preset, size } = draft
  const prompt = draft.prompt.trim()
  const imageSize = resolutionOptions(selector, mode).includes(size) ? size : undefined
  const targetIds = refs.map(ref => ref.elementId).filter(Boolean)
  const payload = {
    ...(target.path ? { path: target.path } : { name: target.name }),
    session, aspectRatio: ratio,
    ...(profile && selector.isPinned ? { profile } : {}),
    ...(imageSize ? { imageSize } : {}),
    ...(refs.length ? { reference: refs.map(referencePayload) } : {}),
  }
  if (mode === 'layers') {
    payload.items = parseLayerLines(prompt, ratio)
    payload.placement = 'frames'
    payload.includeOriginal = Boolean(refs[0]?.elementId)
    payload.includeComposite = true
  } else if (mode === 'svg') {
    Object.assign(payload, { mode: 'svg_layering', prompt, includePreview })
  } else {
    Object.assign(payload, { prompt, transparent: mode === 'transparent', placement: 'row' })
    if (mode === 'gif') Object.assign(payload, {
      outputFormat: 'gif', frameCount: draft.frameCount, frameDurationMs: draft.frameDurationMs,
    })
    if (preset) payload.galleryCase = preset.record
  }
  return {
    target, payload, prompt, targetIds, imageSize, editPreset: draft,
    mode: mode === 'gif' ? 'gif' : payload.mode || (mode === 'layers' ? 'layers' : 'single'),
    profile: selector.effectiveProfile, profileLabel: selector.effectiveLabel,
    aspectRatio: ratio, layerCount: payload.items?.length || 1,
    anchor: targetIds.length ? 'beside' : 'below',
  }
}
