export const NANO = 'gemini-nano-banana-3'
export function modelKey(model) {
  const key = model?.trim().toLowerCase() || ''
  return ['nano banana 3','nano-banana-3'].includes(key) ? NANO : key
}

export function isVerified(item, model) {
  const key = modelKey(model)
  return !!key && [item, ...item.variants].some(sample => verifiedModels(sample).includes(key))
}

export function verifiedModels(sample) {
  const models = [...(sample.verifiedModels ?? [])]
  if (sample.verified) models.push(sample.model)
  return models.map(modelKey).filter(Boolean)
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

export function nearestRatio(size) {
  const distance = ratio => {
    const [w,h] = ratio.split(':')
    return Math.abs(Math.log(size * h / w))
  }
  return size ? [...ratios].sort((a,b) => distance(a) - distance(b))[0] : null
}

export function galleryPreset(item, sample, translated, dimensions) {
  const record = {
    id:item.id, title:item.title, author:item.author, source:item.source, link:item.link,
    prompt:item.prompt, version:sample.id, model:sample.model, versionPrompt:sample.prompt,
    versionSource:sample.source,
  }
  const picture = sample.picture || item.picture
  return {
    record, picture, text:translated || sample.prompt,
    ratio:nearestRatio(dimensions.get(picture)),
    verified:verifiedModels(sample),
  }
}
