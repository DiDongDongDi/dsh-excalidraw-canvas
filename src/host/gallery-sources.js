import { readFile, realpath } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

export const upstream = 'https://raw.githubusercontent.com/freestylefly/awesome-gpt-image-2/main/data/'
const officialIndex = 'https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/gallery.json'
const assets = fileURLToPath(new URL('../../assets/gallery/', import.meta.url))
const key = /^[a-zA-Z0-9_-]+$/
const remote = path => /^https?:\/\//i.test(path)
const strings = list => Array.isArray(list) ? list.filter(v => typeof v === 'string') : []
const text = v => typeof v === 'string' ? v.trim() : ''
const link = v => remote(text(v)) ? text(v) : undefined

export function sourceList(folder, config, warnings, unavailable) {
  const sources = [
    { id:'community', title:'awesome-gpt-image-2', index:upstream + 'cases.json', bundled:resolve(assets, 'cases.json'), public:true },
    { id:'official', title:'DSH', index:officialIndex, bundled:resolve(assets, 'official.json'), public:true },
  ]
  const ids = new Set(sources.map(s => s.id))
  if (!Array.isArray(config?.sources)) {
    if (config?.sources !== undefined) warnings.push('Invalid sources list')
    return sources
  }
  for (const s of config.sources) {
    const id = text(s?.id)
    try {
      if (!key.test(id) || ids.has(id) || !text(s.index)) throw new Error()
      const index = remote(s.index) ? new URL(s.index).href : resolve(folder, s.index)
      sources.push({ id, title:text(s.title) || id, public:s.public === true, index })
      ids.add(id)
    } catch {
      if (!ids.has(id)) unavailable.push(id)
      warnings.push('Invalid or duplicate source · ' + id)
    }
  }
  return sources
}

export async function fetchBytes(url, limit, options = {}) {
  const res = await fetch(url, { ...options, redirect:'error', signal:AbortSignal.timeout(15000) })
  if (!res.ok || !res.body) throw new Error('HTTP ' + res.status)
  const chunks = []
  let total = 0
  for await (const chunk of res.body) {
    total += chunk.length
    if (total > limit) throw new Error('Response too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export async function readIndex(source) {
  const bytes = remote(source.index) ? await fetchBytes(source.index, 12 * 1024 * 1024) : await readFile(source.index)
  return JSON.parse(bytes.toString())
}

// An index may name images from its own origin or its own local directory only.
function imagePath(source, path, revision) {
  if (source.id === 'official') {
    if (!/^images\/[\w-]+\.(?:png|jpe?g|webp)$/i.test(path) || !/^[a-f0-9]{16}$/.test(revision)) {
      throw new Error('Invalid official image or revision')
    }
    return { root:assets, file:resolve(assets, path), url:new URL(path, source.index).href, revision }
  }
  if (source.id === 'community') {
    if (!/^\/images\/[\w.-]+$/.test(path)) throw new Error('Invalid community image')
    return upstream + path.slice(1)
  }
  if (remote(source.index)) {
    const url = new URL(path, source.index)
    if (url.origin !== new URL(source.index).origin || url.username || url.password) throw new Error('Invalid image origin')
    return url.href
  }
  const root = dirname(source.index)
  const file = resolve(root, path)
  if (!file.startsWith(root + sep) || !/\.(png|jpe?g|webp|gif)$/i.test(file)) throw new Error('Invalid image path')
  return { root, file }
}

async function readLocalPicture(location) {
  const [root, file] = await Promise.all([realpath(location.root), realpath(location.file)])
  if (!file.startsWith(root + sep)) throw new Error('Invalid image path')
  return readFile(file)
}

export async function readPicture(location) {
  const limit = 25 * 1024 * 1024
  if (typeof location === 'string') return fetchBytes(location, limit)
  if (!location.url) return readLocalPicture(location)
  // A refreshed catalog can replace a bundled example without a plugin update.
  const matches = bytes => createHash('sha256').update(bytes).digest('hex').startsWith(location.revision)
  const local = await readLocalPicture(location).catch(() => null)
  if (local && matches(local)) return local
  const bytes = await fetchBytes(location.url, limit)
  if (!matches(bytes)) throw new Error('Gallery image revision mismatch')
  return bytes
}

export function parseIndex(source, data) {
  const community = source.id === 'community'
  if ((!Array.isArray(data.cases) && !Array.isArray(data.variants)) ||
      (community && !data.cases?.length) ||
      (source.id === 'official' && !Number.isInteger(data.totalCases)) ||
      ((community || data.totalCases != null) && data.totalCases !== data.cases?.length)) {
    throw new Error('Incomplete index')
  }
  const images = new Map()
  const ids = new Set()
  function record(row, variant) {
    const id = source.id + ':' + row.id
    if (row.id == null || !key.test(String(row.id)) || ids.has(id) || !text(row.prompt) ||
        (variant ? !text(row.target) || !text(row.model) : !text(row.title) || !text(row.image))) {
      throw new Error('Invalid case ' + id)
    }
    ids.add(id)
    if (row.published === false) return null
    let picture
    if (text(row.image)) {
      const location = imagePath(source, row.image, row.imageRevision)
      // Keep the original file-based key so existing offline downloads survive migration.
      const identity = source.id === 'official' ? { root:location.root, file:location.file } : location
      const revision = createHash('sha256').update(JSON.stringify([identity,row.imageRevision])).digest('hex').slice(0,20)
      picture = id + '@' + revision
      images.set(picture, location)
    }
    return {
      id, source:source.title, public:source.public, picture,
      author:text(row.author || row.sourceLabel), link:link(row.sourceUrl) || link(row.githubUrl),
      usage:text(row.usage), prompt:row.prompt, model:text(row.model) || undefined, verified:row.verified === true,
      ...(variant ? { target:row.target } : {
        title:row.title, category:text(row.category), styles:strings(row.styles), scenes:strings(row.scenes),
        topics:strings(row.topics), tags:strings(row.tags), variants:[],
        featured:row.featured === true, pinned:row.pinned === true,
        weight:Number.isFinite(row.weight) ? row.weight : 0, date:Date.parse(row.date) || 0,
        recommended:strings(row.recommended), verifiedModels:strings(row.verifiedModels),
      }),
    }
  }
  return {
    items:(data.cases ?? []).map(row => record(row, false)).filter(Boolean),
    variants:(data.variants ?? []).map(row => record(row, true)).filter(Boolean), images,
  }
}

export function mergeIndexes(indexes, warnings) {
  const items = indexes.flatMap(index => index.items)
  const images = new Map(indexes.flatMap(index => [...index.images]))
  const byId = new Map(items.map(item => [item.id, item]))
  for (const index of indexes) {
    for (const variant of index.variants) {
      const item = byId.get(variant.target)
      if (item) item.variants.push(variant)
      else warnings.push(variant.id + ' → ' + variant.target + ' ?')
    }
  }
  items.sort((a,b) => b.pinned - a.pinned || b.weight - a.weight || b.date - a.date)
  return { items, images, warnings }
}
