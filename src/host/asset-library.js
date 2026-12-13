/** Workspace-owned originals. Canvas GC can reclaim its own copies independently. */
import { mkdir, readFile, readdir, stat, rename, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { hashImageBytes, parseDataUrl, readSidecarAsset, toDataUrl } from './asset-store.js'
import { isCanvasFile, stripCanvasExt } from './excalidraw-image.js'
import { storageSettingsPath } from './storage-settings.js'

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

async function atomicWrite(path, bytes) {
  const temp = path + '.' + randomUUID() + '.tmp'
  await writeFile(temp, bytes, { mode: 0o600 })
  await rename(temp, path)
}

function markUsed(item, source) {
  if (item && !item.canvases.includes(source)) item.canvases.push(source)
}

function compositionId(group, scene) {
  const first = group.members[0]
  if (first.customData.dshImage.composition) return hashImageBytes('composition:' + group.key)
  const layers = group.members.map(el => {
    const file = scene.files?.[el.fileId]
    const content = file?.originalAssetPath || file?.assetPath || (file?.dataURL && hashImageBytes(file.dataURL))
    return [content, el.text, el.fontSize, el.fontFamily, el.strokeColor, el.x - first.x, el.y - first.y,
      el.width, el.height, el.angle, el.opacity]
  })
  return hashImageBytes(JSON.stringify([group.frame?.customData?.dshSvgSource?.assetPath, layers]))
}

function compositionPrompt(members) {
  const first = members[0].customData.dshImage
  if (typeof first.compositionPrompt === 'string') return first.compositionPrompt
  return typeof first.prompt === 'string' && members.every(el => el.customData.dshImage.prompt === first.prompt)
    ? first.prompt : undefined
}

function title(value) {
  return typeof value === 'string' ? value.trim().slice(0, 180) : ''
}

/** Older scenes have no generation id. Only trust explicit Layer Frames, never timestamps. */
function compositions(elements) {
  const groups = new Map()
  const frames = new Map(elements.filter(el => el.type === 'frame').map(el => [el.id, el]))
  for (const el of elements) {
    if (el.isDeleted || el.customData?.libraryId || !['image', 'text'].includes(el.type)) continue
    const meta = el.customData?.dshImage
    if (!meta || ['preview', 'original'].includes(meta.role)) continue
    const frame = frames.get(el.frameId)
    const key = meta.composition || (frame && (meta.layerId || frame.customData?.dshSvgSource) && frame.id)
    if (!key) continue
    if (!groups.has(key)) groups.set(key, { key, frame, members: [] })
    const group = groups.get(key)
    // Individual frames and their stacked composite share the same files.
    if (meta.composition && group.members.some(child => child.fileId === el.fileId && child.customData.dshImage.layerId === meta.layerId)) continue
    group.members.push(el)
  }
  return [...groups.values()].filter(group => group.members.length > 1 || group.frame?.customData?.dshSvgSource)
}

async function layeredScene({ members, frame }, scene, folder) {
  const files = Object.create(null)
  const elements = []
  const stack = members[0].customData.dshImage.composition
  for (const el of members) {
    if (el.type === 'image') {
      const file = scene.files?.[el.fileId]
      if (!file) return null
      const raw = await readSidecarAsset(folder, file.originalAssetPath || file.assetPath)
      const dataURL = raw ? toDataUrl(raw.buffer, raw.mimeType) : file.dataURL
      if (!dataURL) return null
      files[el.fileId] = { id: el.fileId, dataURL, mimeType: raw?.mimeType || file.mimeType, created: file.created }
    }
    elements.push({ ...el, frameId: null, ...(stack ? { x: (members[0].width - el.width) / 2, y: 0 } : {}) })
  }
  const ref = frame?.customData?.dshSvgSource?.assetPath
  const original = ref && await readSidecarAsset(folder, ref)
  return { elements, files, svg: original ? toDataUrl(original.buffer, 'image/svg+xml') : undefined }
}

const nodeTypes = new Set(['rectangle', 'diamond', 'ellipse'])
const diagramTypes = new Set([...nodeTypes, 'text', 'line', 'arrow'])

// Require structure so a caption, a photo frame or loose brush strokes stay out of Diagrams.
function isDiagram(elements) {
  const nodes = new Set(elements.filter(el => nodeTypes.has(el.type)).map(el => el.id))
  const labels = new Set(elements.filter(el => el.type === 'text' && nodes.has(el.containerId)).map(el => el.containerId))
  if (labels.size >= 2) return true
  // Funnel and pyramid tiers use a closed polygon grouped with free text.
  // Inserting a template remaps group IDs, so only rely on the shared group.
  const textGroups = new Set(elements.filter(el => el.type === 'text').map(el => el.groupIds?.[0]).filter(Boolean))
  if (textGroups.size >= 2) {
    const tiers = new Set()
    for (const { type, groupIds, points } of elements) {
      if (type !== 'line' || !textGroups.has(groupIds?.[0]) || !(points?.length >= 4)) continue
      const first = points[0], last = points[points.length - 1]
      if (first && last && first[0] === last[0] && first[1] === last[1]) tiers.add(groupIds[0])
    }
    if (tiers.size >= 2) return true
  }
  const ids = new Set(elements.map(el => el.id))
  return elements.some(el => el.type === 'arrow' &&
    (nodes.size >= 2 || (ids.has(el.startBinding?.elementId) && ids.has(el.endBinding?.elementId))))
}

function diagramElements(elements) {
  const excluded = new Set(elements.filter(el => el.type === 'frame' && el.customData?.dshSvgSource).map(el => el.id))
  const shapes = elements.filter(el => !el.isDeleted && diagramTypes.has(el.type) &&
    !el.customData?.dshImage && !el.customData?.libraryId && !excluded.has(el.frameId))
  if (!isDiagram(shapes)) return []
  const ids = new Set(shapes.map(el => el.id))
  return shapes.filter(el => !el.containerId || ids.has(el.containerId)).map(el => ({
    ...el, frameId: null,
    boundElements: el.boundElements?.filter(b => ids.has(b.id)) ?? null,
    ...(el.startBinding && !ids.has(el.startBinding.elementId) ? { startBinding: null } : {}),
    ...(el.endBinding && !ids.has(el.endBinding.elementId) ? { endBinding: null } : {}),
  }))
}

function diagramInfo(elements) {
  return {
    diagram: true,
    labels: elements.filter(el => el.type === 'text').map(el => el.text).join(' ').slice(0, 1500),
  }
}

export function assetLibrary({ root, lock, inspect, directory, readDocument }) {
  const dir = join(dirname(storageSettingsPath()), 'libraries', hashImageBytes(root))
  const index = join(dir, 'index.json')
  const blob = id => {
    if (!/^[a-f0-9]{20}$/.test(id)) fail(404, 'Unknown image')
    return join(dir, id)
  }

  async function load() {
    try {
      return JSON.parse(await readFile(index, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      return { items: {}, removed: {}, scanned: {} }
    }
  }

  function change(update) {
    return lock(index, async () => {
      const state = await load()
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const discard = []
      const result = await update(state, discard)
      await atomicWrite(index, JSON.stringify(state))
      for (const path of discard) await unlink(path).catch(() => {})
      return result
    })
  }

  async function store(state, buffer, meta, id = hashImageBytes(buffer)) {
    const existing = state.items[id]
    if (existing && (!existing.degraded || meta.degraded)) return existing
    const info = meta.scene ? { mimeType: 'application/json' } : inspect(buffer)
    if (!info) fail(400, 'Unsupported image')
    await atomicWrite(blob(id), buffer)
    const item = existing
      ? { ...existing, ...info, size: buffer.length, degraded: false }
      : { id, ...info, size: buffer.length, created: Date.now(), canvases: [], ...meta }
    state.items[id] = item
    return item
  }

  // One live snapshot per source. Explicitly saved selections remain independent copies.
  async function captureDiagram(state, scene, source) {
    const id = hashImageBytes('diagram:' + source)
    if (state.removed[id]) return
    const elements = diagramElements(scene.elements ?? [])
    if (!elements.length) return
    const buffer = Buffer.from(JSON.stringify({ elements, files: {} }))
    const revision = hashImageBytes(buffer)
    const previous = state.items[id]
    if (previous?.revision === revision) return
    await atomicWrite(blob(id), buffer)
    state.items[id] = {
      id, scene: true, kind: 'diagram', source, canvases: [source],
      name: stripCanvasExt(basename(source)), mimeType: 'application/json',
      ...previous, ...diagramInfo(elements), revision, size: buffer.length, created: Date.now(),
    }
  }

  async function capture(state, scene, source, folder) {
    await captureDiagram(state, scene, source)
    const seen = new Set()
    let missing = false
    for (const group of compositions(scene.elements ?? [])) {
      const { members, frame } = group
      const prov = members[0].customData.dshImage
      const id = compositionId(group, scene)
      if (!state.items[id] && !state.removed[id]) {
        const payload = await layeredScene(group, scene, folder)
        if (!payload) {
          missing = true
          continue
        }
        await store(state, Buffer.from(JSON.stringify(payload)), {
          scene: true, layers: members.length, kind: 'ai', source, canvases: [source],
          name: title(frame?.name) || basename(source), model: title(prov.model),
          prompt: compositionPrompt(members), generated: title(prov.createdAt),
          created: Date.parse(prov.createdAt) || Date.now(),
        }, id)
      }
      markUsed(state.items[id], source)
      for (const el of members) seen.add(el.fileId)
    }
    for (const element of scene?.elements ?? []) {
      if (element.isDeleted) continue
      const linked = element.customData?.libraryId
      if (linked && (Object.hasOwn(state.items, linked) || state.removed[linked])) {
        markUsed(state.items[linked], source)
        continue
      }
      if (element.type !== 'image' || element.customData?.dshImage?.role === 'preview') continue
      const entry = scene.files?.[element.fileId]
      if (seen.has(element.fileId)) continue
      if (!entry) {
        missing = true
        continue
      }
      seen.add(element.fileId)
      const data = element.customData ?? {}
      const ref = entry.originalAssetPath || entry.assetPath
      const known = ref?.match(/(?:^|\/)([a-f0-9]{20})\.[a-z]+$/)?.[1]
      let item = state.items[known]
      if (!item || item.degraded) {
        if (state.removed[known]) continue
        const original = ref && await readSidecarAsset(folder, ref)
        const image = original || parseDataUrl(entry.dataURL) || (entry.assetPath && await readSidecarAsset(folder, entry.assetPath))
        if (!image || !inspect(image.buffer)) {
          missing = true
          continue
        }
        const degraded = !!entry.originalAssetPath && !original
        if (degraded) missing = true
        const id = degraded && known ? known : hashImageBytes(image.buffer)
        if (state.removed[id]) continue
        item = await store(state, image.buffer, {
          name: title(data.dshImage?.prompt) || basename(source) + ' · ' + id.slice(0, 6),
          kind: 'import', source, created: Number(entry.created) || Date.now(),
          degraded,
        }, id)
      }
      markUsed(item, source)
      const prov = data.dshImage
      if (prov?.model || prov?.backend || prov?.prompt) {
        item.kind = 'ai'
        item.model ||= title(prov.model)
        item.prompt ||= typeof prov.prompt === 'string' ? prov.prompt : ''
        item.generated ||= title(prov.createdAt)
        if (prov.galleryCase?.id && !item.galleryCase) {
          item.galleryCase = prov.galleryCase
          item.prompt = prov.prompt
          item.model = title(prov.model)
        }
        if (Date.parse(item.generated)) item.created = Date.parse(item.generated)
      }
    }
    return !missing
  }

  async function scan() {
    const warnings = []
    const { items, scanned } = await load()
    // Upgrade saved selections once, including ones whose original canvas is gone.
    const legacy = Object.values(items).filter(item => item.kind === 'manual' && item.diagram === undefined)
    if (legacy.length) await change(async state => {
      for (const { id } of legacy) {
        const item = state.items[id]
        if (!item) continue
        try {
          const { elements } = JSON.parse(await readFile(blob(id), 'utf8'))
          Object.assign(item, isDiagram(elements) ? diagramInfo(elements) : { diagram: false })
        } catch {
          warnings.push(item.name)
        }
      }
    })
    const folder = resolve(root, directory)
    let entries
    try {
      entries = await readdir(folder, { withFileTypes: true })
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      return warnings
    }
    for (const entry of entries) {
      if (!entry.isFile() || !isCanvasFile(entry.name)) continue
      const file = join(folder, entry.name)
      const source = join(directory, entry.name).replaceAll('\\', '/')
      try {
        const info = await stat(file)
        if (scanned[source] === 'v3:' + Math.round(info.mtimeMs) + ':' + info.size) continue
        const doc = await readDocument(file)
        const ok = await record(doc.scene, source, folder, doc.rev)
        if (!ok) warnings.push(entry.name)
      } catch {
        warnings.push(entry.name)
      }
    }
    return warnings
  }

  function record(scene, source, folder, rev) {
    return change(async state => {
      const complete = await capture(state, scene, source, folder)
      if (complete) state.scanned[source] = 'v3:' + rev
      else delete state.scanned[source]
      return complete
    })
  }

  async function execute(request) {
    const { action, id } = request
    if (action === 'list') {
      const warnings = request.scan ? await scan() : []
      const { items } = await load()
      return { warnings, items: Object.values(items).sort((a, b) => b.created - a.created) }
    }
    if (action === 'file') {
      const { items } = await load()
      if (!Object.hasOwn(items, id)) fail(404, 'Unknown image')
      return { bytes: await readFile(blob(id)), type: items[id].mimeType }
    }
    return change(async (state, discard) => {
      if (action === 'remove' || action === 'update') {
        if (!Object.hasOwn(state.items, id)) fail(404, 'Unknown image')
        const item = state.items[id]
        if (action === 'remove') {
          delete state.items[id]
          state.removed[id] = true
          discard.push(blob(id))
          return { removed: id }
        }
        if (title(request.name)) item.name = title(request.name)
        if (typeof request.favorite === 'boolean') item.favorite = request.favorite
        return item
      }
      if (action === 'selection') {
        const elements = request.scene?.elements
        if (!Array.isArray(elements) || !elements.length) fail(400, 'Empty selection')
        const files = Object.create(null)
        for (const el of elements) {
          const svg = el.type === 'frame' && el.customData?.dshSvgSource
          if (svg && !svg.dataURL) {
            const original = await readSidecarAsset(request.folder, svg.assetPath || svg.filename)
            if (!original || original.mimeType !== 'image/svg+xml') fail(400, 'Missing SVG source')
            svg.dataURL = toDataUrl(original.buffer, original.mimeType)
          }
          if (el.type !== 'image') continue
          const file = request.scene.files?.[el.fileId]
          const image = parseDataUrl(file?.dataURL)
          if (!image || !inspect(image.buffer)) fail(400, 'Missing selection image')
          files[el.fileId] = { id: el.fileId, dataURL: file.dataURL, mimeType: image.mimeType, created: file.created }
        }
        const buffer = Buffer.from(JSON.stringify({ elements, files }))
        delete state.removed[hashImageBytes(buffer)]
        return store(state, buffer, {
          scene: true, kind: 'manual', ...(isDiagram(elements) ? diagramInfo(elements) : { diagram: false }),
          name: title(request.name) || 'Selection',
          source: request.source, canvases: [request.source],
        })
      }
      if (action === 'upload') {
        const image = parseDataUrl(request.dataURL)
        if (!image) fail(400, 'Invalid image')
        delete state.removed[hashImageBytes(image.buffer)]
        return store(state, image.buffer, { name: title(request.name) || 'Image', kind: 'import' })
      }
      fail(400, 'Unknown library action')
    })
  }
  return { execute, record }
}
