export const NANO = 'gemini-nano-banana-3'
export function modelKey(model) {
  const key = model?.trim().toLowerCase() || ''
  return ['nano banana 3','nano-banana-3'].includes(key) ? NANO : key
}

export function isVerified(item, model) {
  const key = modelKey(model)
  return !!key && (item.verifiedModels.some(m => modelKey(m) === key) ||
    [item, ...item.variants].some(v => v.verified && modelKey(v.model) === key))
}

export function supportsNano(item) {
  return isVerified(item, NANO) || item.recommended.some(m => modelKey(m) === NANO) ||
    [item, ...item.variants].some(v => modelKey(v.model) === NANO)
}

export function variantFor(item, model) {
  const key = modelKey(model)
  return (key && item.variants.find(v => modelKey(v.model) === key)) || item
}

export const ratios = ['1:1', '4:5', '3:4', '4:3', '16:9', '9:16']

export function galleryPreset(item, sample, translated, dimensions) {
  const record = {
    id:item.id, title:item.title, author:item.author, source:item.source, link:item.link,
    prompt:item.prompt, version:sample.id, model:sample.model, versionPrompt:sample.prompt,
    versionSource:sample.source,
  }
  const picture = sample.picture || item.picture
  const size = dimensions.get(picture)
  const distance = ratio => {
    const [w,h] = ratio.split(':')
    return Math.abs(Math.log(size * h / w))
  }
  const verified = [...item.verifiedModels, ...[item,...item.variants].filter(v => v.verified).map(v => v.model)]
  return {
    record, picture, text:translated || sample.prompt,
    ratio:size ? [...ratios].sort((a,b) => distance(a) - distance(b))[0] : null,
    verified:verified.map(modelKey).filter(Boolean),
  }
}
