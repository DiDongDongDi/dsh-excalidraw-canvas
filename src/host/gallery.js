import { diagramTemplates } from './diagram-templates.js'
import { mkdir, readFile, writeFile, rename, readdir, unlink } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { storageSettingsPath } from './storage-settings.js'
import { translationService, translatePrompt } from './gallery-translation.js'

import { sourceList, readIndex, readPicture, parseIndex, mergeIndexes } from './gallery-sources.js'

const digest = value => createHash('sha256').update(value).digest('hex')

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback
    throw error
  }
}

async function save(path, content) {
  await mkdir(dirname(path), { recursive: true })
  const temp = path + '.' + randomUUID()
  await writeFile(temp, content, { mode: 0o600 })
  await rename(temp, path)
}

export function createGallery({ ctx, lock, sniff }) {
  const folder = join(dirname(storageSettingsPath()), 'gallery')
  const stars = join(folder, 'bookmarks.json')
  const checked = join(folder, 'checked.json')
  const pictures = join(folder, 'images')
  let catalog
  let epoch = 0
  async function build(refresh = false) {
    const warnings = []
    const unavailable = []
    const config = await readJson(join(dirname(folder), 'gallery-sources.json'), {}).catch(() => {
      warnings.push('Invalid gallery-sources.json')
      unavailable.push('*')
      return {}
    })
    const indexes = await Promise.all(sourceList(dirname(folder), config, warnings, unavailable).map(async source => {
      const cache = join(folder, 'indexes', digest([source.id,source.index].join(':')))
      const remote = /^https?:/i.test(source.index)
      // Open from disk immediately. The panel requests an update in the background.
      if (refresh || !remote) {
        try {
          const data = await readIndex(source)
          const parsed = parseIndex(source, data)
          await save(cache, JSON.stringify(data))
          return parsed
        } catch (err) {
          warnings.push(source.title + ' · ' + err.message)
        }
      }
      try {
        const saved = await readJson(cache, null)
        if (saved) return parseIndex(source, saved)
      } catch (err) {
        warnings.push(source.title + ' · ' + err.message)
      }
      if (source.bundled) return parseIndex(source, await readJson(source.bundled))
      unavailable.push(source.id)
      return null
    }))
    return { ...mergeIndexes(indexes.filter(Boolean), warnings), unavailable }
  }
  function list() {
    return catalog ??= build().catch(error => { catalog = null; throw error })
  }
  async function request(input) {
    if (input.action === 'clear') {
      epoch++
      await mkdir(pictures, { recursive:true })
      for (const name of await readdir(pictures)) {
        if (/^[a-f0-9]{64}$/.test(name)) await unlink(join(pictures, name))
      }
      return { cleared:true }
    }
    if (input.action === 'refresh') {
      return lock(checked, async () => {
        const today = new Date().toDateString()
        if (input.daily && await readJson(checked, null) === today) return { unchanged:true }
        const updated = await build(true)
        await save(checked, JSON.stringify(today))
        catalog = Promise.resolve(updated)
        return request({ action:'list', lang:input.lang })
      })
    }
    const { items, warnings, unavailable } = await list()
    const templates = diagramTemplates(typeof input.lang === 'string' ? input.lang : 'zh')
    if (input.action === 'list') return { items: [...items, ...templates], warnings, unavailable, translator:translationService(ctx).name, bookmarks: await readJson(stars, []) }
    if (input.action === 'translate') {
      const entry = items.find(i => i.id === input.id) ?? items.flatMap(i => i.variants).find(v => v.id === input.id)
      if (!entry?.public) fail(403, 'Only public cases can be translated')
      const hash = digest(entry.prompt)
      const path = join(folder, 'zh-CN', hash)
      return lock(path, async () => {
        const saved = await readJson(path, null)
        if (saved) return saved
        const service = translationService(ctx)
        if (input.provider && input.provider !== service.name) fail(409, 'Translation service changed')
        const result = { text:await translatePrompt(entry.prompt, service) }
        await save(path, JSON.stringify(result))
        return result
      })
    }
    if (input.action === 'bookmark') {
      return lock(stars, async () => {
        const bookmarks = (await readJson(stars, [])).filter(b => b.id !== input.id)
        if (input.value) {
          const item = items.find(i => i.id === input.id) ?? templates.find(i => i.id === input.id)
          if (!item) fail(404, 'Unknown case')
          bookmarks.unshift({ id: item.id, title: item.title })
        }
        await save(stars, JSON.stringify(bookmarks))
        return { bookmarks }
      })
    }
    fail(400, 'Unknown gallery action')
  }
  async function image(id) {
    const location = (await list()).images.get(id)
    if (!location) fail(404, 'Unknown image')
    const path = join(pictures, digest(id))
    const generation = epoch
    return lock(path, async () => {
      const cached = await readFile(path).catch(() => null)
      if (cached && sniff(cached)) return { bytes:cached, type:sniff(cached) }
      const bytes = await readPicture(location)
      const type = sniff(bytes)
      if (!type) fail(422, 'Invalid image')
      if (generation === epoch) await save(path, bytes)
      return { bytes, type }
    })
  }
  return { request, image }
}
