/**
 * Host half of `dsh-excalidraw-canvas`.
 *
 * Owns canvas documents, image backends and agent tools. The optional Web
 * service connects open panels to the host. Without a panel the host applies
 * changes directly to the workspace document.
 *
 * @module dsh-excalidraw-canvas
 */
import { randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Schema as z, defineTool } from './lib/host-runtime.js'
import { applyEdit as hostApplyEdit, buildDiagram as hostBuildDiagram, computePlaceholderRect, imageElements as hostImageElements, mergeDiagram as hostMergeDiagram, normalizeFrameChildrenOrder } from './lib/host-diagram.js'
import {
  decodeDocumentFile,
  documentFormatOf,
  embedPngScene,
  embedSvgScene,
  encodeDocumentFile,
  isCanvasFile,
  isPng,
  stripCanvasExt,
} from './src/host/excalidraw-image.js'
import { exportSceneHeadless } from './src/host/headless-export.js'
import { commitWithRetry } from './src/host/guarded-write.js'
import { clampConcurrency, publicImageConfig, resolveImageBackend, saveImageConfig, testImageBackend } from './src/host/image-settings.js'
import { gifInfo } from './src/host/gif-info.js'
import { gifError, gifReferenceRatio, supportsGif } from './src/shared/gif.js'
import { repairSceneOrder } from './src/shared/scene-order.js'
import { decomposeImage, generateImagesBatch, generateLayeredSvg, inferGeminiAspectRatio, inpaintWithMask, segmentImage, upscaleImage } from './src/host/image-generator.js'
import { buildLayeredSvgPlacements, parseSvgToLayers } from './src/host/svg-layers.js'
import { readStorageSettings, saveStorageSettings } from './src/host/storage-settings.js'
import {
  collectStorageStats,
  deduplicateSceneFiles,
  dehydrateSceneFiles,
  gcSidecarAssets,
  hydrateSceneFiles,
  parseDataUrl,
  pruneOrphanFiles,
  readSidecarAsset,
  resolveAssetFilePath,
  writeSidecarAsset,
} from './src/host/asset-store.js'
import { createHostDisplayCompressor } from './src/host/image-compress.js'
import { assetLibrary } from './src/host/asset-library.js'
import { createGallery } from './src/host/gallery.js'
import { parseMermaid } from './mermaid.js'

export const name = 'excalidraw'
export const inject = ['tools']

/** Model-facing configuration. */
/**
 * Collect the Canvas elements a generated image was derived from.
 *
 * `reference` may be `"selection"`, `{ elementId }`, `{ elementIds }`, or an array
 * of those; only explicit ids are usable for placement, because a selection
 * resolves to whatever the user happened to have selected.
 * @param reference - the tool's `reference` argument.
 * @returns the unique element ids, in the order they were given.
 */
export function referenceTargetIds(reference) {
  const ids = []
  const collect = (entry) => {
    if (entry === null || typeof entry !== 'object') return
    const elementId = entry.elementId
    if (typeof elementId === 'string' && elementId !== '') ids.push(elementId)
    if (Array.isArray(entry.elementIds)) {
      for (const id of entry.elementIds) {
        if (typeof id === 'string' && id !== '') ids.push(id)
      }
    }
  }
  if (Array.isArray(reference)) reference.forEach(collect)
  else collect(reference)
  return [...new Set(ids)]
}

/**
 * Decide where a generated image lands.
 *
 * An edit belongs next to the image it edited, so a `reference` element is used
 * as the placement target even when the caller gave no `targetId`; without this
 * the result fell through to "below everything on the Canvas", which on a large
 * canvas is nowhere near the source.
 * @param options - `{ anchor?, targetId?, targetIds?, reference? }`.
 * @returns `{ anchor, targetIds }` ready for `planImagePlacements`.
 */
export function resolvePlacementAnchor({ anchor, targetId, targetIds, reference } = {}) {
  const explicit = [
    ...(Array.isArray(targetIds) ? targetIds.map(String).filter(Boolean) : []),
    ...(typeof targetId === 'string' && targetId !== '' ? [targetId] : []),
  ]
  if (explicit.length > 0) {
    return { anchor: anchor ?? 'beside', targetIds: [...new Set(explicit)] }
  }
  const fromReference = referenceTargetIds(reference)
  const wantsBesideSource = anchor === undefined || anchor === 'beside' || anchor === 'replace'
  if (wantsBesideSource && fromReference.length > 0) {
    return { anchor: anchor ?? 'beside', targetIds: fromReference }
  }
  return { anchor: anchor ?? 'below', targetIds: [] }
}

export const Config = z.object({
  /** Directory holding the `.excalidraw` documents, relative to the workspace root. */
  directory: z.string().default('excalidraw'),
  /** Open the canvas panel in the browser after an agent draw. */
  openOnDraw: z.boolean().default(true),
  /** Milliseconds an agent write waits for the open panel to apply it. */
  applyTimeoutMs: z.number().default(20000),
  /** Milliseconds an export waits for the open panel to produce the file. */
  exportTimeoutMs: z.number().default(20000),
  /** Optional fallback Image Backend provider ("openai" | "gemini" | "command"). */
  imageProvider: z.string().default(''),
  /** Optional fallback Image Backend base URL. */
  imageBaseUrl: z.string().default(''),
  /** Optional fallback Image Backend model name. */
  imageModel: z.string().default(''),
  /** Optional fallback Image Backend API key (prefer $DSH_HOME image-settings.json). */
  imageApiKey: z.string().default(''),
  /** Maximum concurrent upstream image requests in a batch (1..6, default 3). */
  imageConcurrency: z.number().default(3),
})

const ROUTE = '/plugins/dsh-excalidraw-canvas'
const FONT_ROUTE = `${ROUTE}/fonts`
const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url))
const FONT_DIR = join(PACKAGE_DIR, 'assets', 'fonts')
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,95}$/u
const SHAPES = ['rect', 'round', 'ellipse', 'diamond', 'text', 'start', 'end']
const COLORS = ['blue', 'green', 'red', 'yellow', 'violet', 'orange', 'teal', 'gray', 'white',
  'tintRed', 'tintYellow', 'tintGreen', 'tintBlue', 'tintOrange', 'tintViolet', 'tintTeal', 'tintGray']
const EDGE_COLORS = ['blue', 'green', 'red', 'yellow', 'violet', 'orange', 'teal', 'gray']
// A Canvas holds its images inline in `scene.files`, so a document with a handful
// of photos is tens of megabytes and the panel posts that whole scene back on every
// save. At 32 MiB the save came back 413 and the panel reported a bare "refused:
// null", which looked like a placement bug. Keep the guard, but size it for images.
const MAX_BODY_BYTES = 96 * 1024 * 1024

/** A failure that carries the HTTP status the route answers with. */
class HttpError extends Error {
  /**
   * @param status - HTTP status code.
   * @param message - diagnostic text returned to the caller.
   */
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/**
 * Resolve the one directory every canvas lives in.
 * @param ctx - plugin context, for the workspace's default directory.
 * @param config - resolved plugin configuration.
 * @returns absolute directory path.
 */
/**
 * The session's workspace root, or the process default when the session cannot be resolved.
 * @param ctx - plugin context.
 * @param sessionId - session whose workspace holds the document.
 * @returns the workspace directory and how it was found.
 */
function workspaceOf(ctx, config, sessionId) {
  const directories = ctx.get('workingDirectory')
  const defaultDirectory = directories?.defaultDirectory ?? process.cwd()
  if (typeof sessionId !== 'string' || sessionId === '' || directories === undefined) {
    return { root: defaultDirectory, source: 'default', detail: 'no session' }
  }
  try {
    const agent = ctx.get('agents')?.get?.(sessionId)
    if (agent === undefined || agent === null) {
      return { root: defaultDirectory, source: 'default', detail: 'no live agent for this session' }
    }
    return { root: directories.get(agent.session), source: 'session', detail: 'resolved' }
  } catch (error) {
    return { root: defaultDirectory, source: 'default', detail: `resolution failed: ${String(error?.message ?? error)}` }
  }
}

/**
 * The configured canvas folder inside one workspace.
 * @param workspace - workspace root.
 * @param config - resolved plugin configuration.
 * @returns the absolute canvas folder.
 */
function canvasFolder(workspace, config) {
  return resolve(workspace, config.directory)
}

/**
 * Resolve the document a browser or tool call means.
 *
 * Two spellings are accepted, because a conversation link carries a
 * workspace-relative path while the tools name a canvas in the canvas folder:
 * - `path` — any `.excalidraw` file inside the workspace, as
 *   `dsh-resource://file/session/<id>/<path>` spells it;
 * - `name` — a canvas in the configured folder, without the extension.
 * @param ctx - plugin context.
 * @param config - resolved plugin configuration.
 * @param request - `{ name }` or `{ path }`, plus the owning session.
 * @returns the resolved workspace, document, display name, and queue key.
 */
function resolveTarget(ctx, config, request) {
  const workspace = workspaceOf(ctx, config, request.session)
  const root = resolve(workspace.root)
  if (typeof request.path === 'string' && request.path.trim() !== '') {
    const raw = request.path.trim().replace(/\\/g, '/')
    // A configured folder may sit outside the workspace (one shared library for
    // every panel), and then its addresses are absolute. Accept those only when
    // they name a document in that folder; everything else stays workspace-relative.
    if (isAbsolute(raw)) {
      const file = resolve(raw)
      const folder = resolve(canvasFolder(root, config))
      if (file !== folder && !file.startsWith(folder + sep)) {
        throw new HttpError(400, 'path leaves the canvas folder')
      }
      const format = documentFormatOf(file)
      if (format === null) throw new HttpError(400, 'not an .excalidraw, .excalidraw.png, or .excalidraw.svg document')
      const base = basename(file)
      return {
        workspace,
        root,
        file,
        format,
        name: format === 'excalidraw' ? base.replace(/\.excalidraw$/i, '') : base,
        path: raw,
        key: file,
        session: request.session ?? null,
      }
    }
    const relative = raw.replace(/^\/+/, '')
    if (relative.split('/').includes('..')) throw new HttpError(400, 'path may not climb out of the workspace')
    const file = resolve(root, relative)
    if (file !== root && !file.startsWith(root + sep)) throw new HttpError(400, 'path leaves the workspace')
    const format = documentFormatOf(file)
    if (format === null) throw new HttpError(400, 'not an .excalidraw, .excalidraw.png, or .excalidraw.svg document')
    const base = basename(file)
    return {
      workspace,
      root,
      file,
      format,
      name: format === 'excalidraw' ? base.replace(/\.excalidraw$/i, '') : base,
      path: relative,
      key: file,
      session: request.session ?? null,
    }
  }
  const rawName = String(request.name ?? '').trim()
  const explicitFormat = documentFormatOf(rawName)
  const format = explicitFormat === 'excalidraw.png' || explicitFormat === 'excalidraw.svg'
    ? explicitFormat
    : 'excalidraw'
  const stem = stripCanvasExt(rawName)
  if (!NAME_PATTERN.test(stem) || stem.includes('..')) {
    throw new HttpError(400, `invalid canvas name "${String(request.name)}"`)
  }
  const filename = `${stem}.${format}`
  const displayName = format === 'excalidraw' ? stem : filename
  const folder = canvasFolder(root, config)
  return {
    workspace,
    root,
    file: join(folder, filename),
    format,
    name: displayName,
    path: `${config.directory}/${filename}`.replace(/\\/g, '/'),
    key: join(folder, filename),
    session: request.session ?? null,
  }
}

/** Stat-keyed metadata cache for `listCanvases` so large scenes are never re-parsed when unchanged. */
const canvasListCache = new Map()

/**
 * List the canvases in one workspace's canvas folder.
 * @param ctx - plugin context.
 * @param config - resolved plugin configuration.
 * @param sessionId - owning session.
 * @returns the folder plus one entry per document.
 */
async function listCanvases(ctx, config, sessionId) {
  const workspace = workspaceOf(ctx, config, sessionId)
  const root = resolve(workspace.root)
  const folder = canvasFolder(root, config)
  let names = []
  try {
    names = (await readdir(folder)).filter(entry => isCanvasFile(entry))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const canvases = []
  for (const entry of names.sort()) {
    const format = documentFormatOf(entry) ?? 'excalidraw'
    const name = format === 'excalidraw' ? entry.slice(0, -'.excalidraw'.length) : entry
    const file = join(folder, entry)
    try {
      const info = await stat(file)
      const cached = canvasListCache.get(file)
      if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
        canvases.push({
          ...cached.entry,
          name,
          format,
          path: `${config.directory}/${entry}`.replace(/\\/g, '/'),
        })
        continue
      }
      const document = await readDocument(file)
      const liveElements = Array.isArray(document.scene?.elements)
        ? document.scene.elements.filter(element => element?.isDeleted !== true)
        : []
      const count = liveElements.length
      const imageCount = liveElements.filter(element => element?.type === 'image').length
      const filesObj = document.scene?.files && typeof document.scene.files === 'object' ? document.scene.files : {}
      const fileValues = Object.values(filesObj)
      const hasSidecar = fileValues.some(f => typeof f?.assetPath === 'string' && f.assetPath !== '')
      const hasInline = fileValues.some(f => typeof f?.dataURL === 'string' && f.dataURL !== '')
      const storageMode = hasSidecar && !hasInline ? 'sidecar' : (hasInline ? 'inline' : 'empty')
      const record = {
        name,
        format,
        path: `${config.directory}/${entry}`.replace(/\\/g, '/'),
        rev: document.rev,
        updatedAt: document.updatedAt,
        elementCount: count,
        imageCount,
        fileBytes: info.size,
        storageMode,
      }
      canvasListCache.set(file, { mtimeMs: info.mtimeMs, size: info.size, entry: record })
      canvases.push(record)
    } catch {
      // A plain PNG/SVG without an embedded scene in the folder must not break the picker.
    }
  }
  return { workspace, root, folder, canvases }
}

/**
 * The resource address of a canvas document.
 *
 * A tab opened by a file link is keyed by this address, so the agent's open has
 * to name the same address or the sidebar opens a second tab for one file - two
 * editors saving the same document from underneath each other.
 * @param sessionId - the session whose workspace holds the file.
 * @param root - that workspace's root.
 * @param file - absolute document path.
 * @returns the `dsh-resource://file/session/<id>/<path>` address.
 */
function resourceAddressOf(sessionId, root, file) {
  const relative = file === root || !file.startsWith(root + sep) ? file : file.slice(root.length + 1)
  const encoded = relative
    .split(sep)
    .map(segment => encodeURIComponent(segment).replace(/%3A/gi, ':'))
    .join('/')
  return `dsh-resource://file/session/${encodeURIComponent(sessionId)}/${encoded}`
}

/**
 * Read a scene document and the revision that identifies its bytes.
 * @param file - absolute document path.
 * @returns the scene, or `exists: false` when the document is absent.
 */
async function readDocument(file, options = {}) {
  let raw
  try {
    raw = await readFile(file)
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { exists: false, scene: null, format: documentFormatOf(file) ?? 'excalidraw', rev: '0:0', updatedAt: null }
    }
    throw error
  }
  const info = await stat(file)
  let decoded
  try {
    decoded = decodeDocumentFile(file, raw)
  } catch (error) {
    throw new HttpError(500, String(error?.message ?? error))
  }
  let scene = decoded.scene
  if (options.hydrate === true && scene) {
    scene = await hydrateSceneFiles(scene, dirname(file), {
      mode: 'inline',
      preferOriginal: options.preferOriginal === true,
    })
  }
  return {
    exists: true,
    scene,
    format: decoded.format,
    converted: decoded.converted,
    rev: `${Math.round(info.mtimeMs)}:${info.size}`,
    updatedAt: info.mtimeMs,
  }
}

/**
 * One queue per document, so two writers inside this process never interleave:
 * a Host-side (panel-closed) write and a browser save can arrive at once, and
 * the second must see the first's revision rather than race it to the rename.
 */
const documentLocks = new Map()

/**
 * Run one writer alone for a document.
 * @param file - absolute document path.
 * @param run - the write to perform.
 * @returns whatever `run` returns.
 */
async function withDocumentLock(file, run) {
  const prior = documentLocks.get(file) ?? Promise.resolve()
  let release
  const gate = new Promise(resolve => { release = resolve })
  const tail = prior.then(() => gate)
  documentLocks.set(file, tail)
  await prior
  try {
    return await run()
  } finally {
    release()
    tail.then(() => {
      if (documentLocks.get(file) === tail) documentLocks.delete(file)
    })
  }
}

/**
 * Replace a scene document atomically and report the new revision.
 *
 * `expectedRev` is an optimistic guard: the write only happens if the document
 * still looks the way the caller read it. It catches a panel save that lands
 * between a Host-side read and write, and an editor outside DSH altogether.
 * @param file - absolute document path.
 * @param scene - Excalidraw scene envelope.
 * @param expectedRev - revision the caller based its scene on, if it read one.
 * @returns the new revision string.
 */
async function writeDocument(file, scene, expectedRev, renderedBytes = null, writeOpts = {}) {
  return withDocumentLock(file, async () => {
    if (typeof expectedRev === 'string') {
      const current = await readDocument(file)
      const unchanged = expectedRev === '0:0' ? current.exists === false : current.rev === expectedRev
      if (!unchanged) throw new HttpError(409, 'the document changed on disk')
    }
    let imageBytes = renderedBytes
    const format = documentFormatOf(file)
    const canvasDir = dirname(file)
    const storageSettings = writeOpts.storageSettings ?? await readStorageSettings()

    // Safe orphan GC: live autosaves preserve files referenced by soft-deleted
    // undo elements; explicit optimize/migrate (`pruneDeleted: true`) reclaims stale deleted elements too.
    let preparedScene = pruneOrphanFiles(scene, {
      includeDeletedElements: writeOpts.pruneDeleted !== true,
    }).scene

    if (format === 'excalidraw.png' || format === 'excalidraw.svg') {
      // Portable image formats always embed inline files so they open standalone anywhere.
      preparedScene = await hydrateSceneFiles(preparedScene, canvasDir, { mode: 'inline' })
    } else if (storageSettings.storageMode === 'sidecar') {
      const compressDisplay = createHostDisplayCompressor(storageSettings)
      const dehydrated = await dehydrateSceneFiles(preparedScene, canvasDir, {
        compressDisplay,
        restoreLossless: storageSettings.imageCompression === 'lossless' && writeOpts.applyCompressionPolicy === true,
      })
      preparedScene = dehydrated.scene
    } else {
      // `inline` mode: hydrate any sidecar refs back to dataURL and deduplicate identical blobs.
      preparedScene = await hydrateSceneFiles(preparedScene, canvasDir, {
        mode: 'inline',
        preferOriginal: storageSettings.imageCompression === 'lossless',
      })
      preparedScene = deduplicateSceneFiles(preparedScene).scene
    }

    if (imageBytes === null && (format === 'excalidraw.png' || format === 'excalidraw.svg')) {
      try {
        const existing = await readFile(file)
        if (format === 'excalidraw.png' && isPng(existing)) imageBytes = existing
        else if (format === 'excalidraw.svg' && /<svg\b/.test(existing.toString('utf8'))) imageBytes = existing
      } catch {
        // File does not exist yet; encodeDocumentFile will fall back to a valid placeholder.
      }
    }
    const payload = encodeDocumentFile(file, preparedScene, imageBytes)
    await mkdir(canvasDir, { recursive: true })
    const temporary = `${file}.${randomUUID()}.tmp`
    await writeFile(temporary, payload)
    await rename(temporary, file)
    const info = await stat(file)
    canvasListCache.delete(file)
    if (writeOpts && typeof writeOpts === 'object') writeOpts.writtenScene = preparedScene
    return `${Math.round(info.mtimeMs)}:${info.size}`
  })
}

/**
 * Read and parse a JSON request body.
 * @param request - Node incoming message.
 * @returns the parsed body, or `{}` for an empty body.
 */
async function readBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'request body too large')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError(400, 'request body is not valid JSON')
  }
}

/**
 * Answer one request with JSON.
 * @param response - Node server response.
 * @param status - HTTP status code.
 * @param value - JSON-serializable payload.
 */
function sendJson(response, status, value) {
  const body = Buffer.from(JSON.stringify(value), 'utf8')
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
  })
  response.end(body)
}

/**
 * Serve one font file from the package's bundled assets.
 * @param request - Node incoming message.
 * @param response - Node server response.
 */
async function serveFont(request, response) {
  const path = decodeURIComponent((request.url ?? '').split('?')[0])
  const relative = (path.startsWith(FONT_ROUTE) ? path.slice(FONT_ROUTE.length) : path).replace(/^\/+/, '')
  if (relative === '' || relative.includes('..')) {
    response.writeHead(404)
    response.end()
    return
  }
  const file = join(FONT_DIR, relative)
  if (extname(file) !== '.woff2') {
    response.writeHead(404)
    response.end()
    return
  }
  try {
    const bytes = await readFile(file)
    response.writeHead(200, {
      'content-type': 'font/woff2',
      'content-length': String(bytes.length),
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    })
    response.end(bytes)
  } catch {
    response.writeHead(404)
    response.end()
  }
}

/**
 * Describe a scene as the compact summary the model reads.
 * @param scene - Excalidraw scene envelope.
 * @returns nodes, edges, and counts.
 */
function summarize(scene) {
  const elements = Array.isArray(scene?.elements) ? scene.elements.filter(element => element?.isDeleted !== true) : []
  const labels = new Map()
  for (const element of elements) {
    if (element.type === 'text' && element.containerId) {
      labels.set(element.containerId, element.originalText ?? element.text ?? '')
    }
  }
  const nodes = elements
    .filter(element => element.type !== 'text' && element.type !== 'arrow' && element.type !== 'line')
    .map(element => {
      const prov = element.customData?.dshImage
      const fallbackLabel = element.type === 'frame'
        ? (typeof element.name === 'string' ? element.name : '')
        : (prov && typeof prov === 'object'
          ? [prov.layerId, prov.role, prov.prompt].filter(Boolean).join(' · ').slice(0, 80)
          : '')
      return {
        id: element.id,
        type: element.type,
        label: labels.get(element.id) ?? fallbackLabel,
        x: Math.round(element.x ?? 0),
        y: Math.round(element.y ?? 0),
        width: Math.round(element.width ?? 0),
        height: Math.round(element.height ?? 0),
        ...(element.frameId ? { frameId: element.frameId } : {}),
        ...(prov && typeof prov === 'object' ? { provenance: prov } : {}),
      }
    })
  const edges = elements
    .filter(element => element.type === 'arrow' || element.type === 'line')
    .map(element => ({
      id: element.id,
      from: element.startBinding?.elementId ?? null,
      to: element.endBinding?.elementId ?? null,
      label: labels.get(element.id) ?? '',
    }))
  const texts = elements
    .filter(element => element.type === 'text' && !element.containerId)
    .map(element => ({ id: element.id, text: element.originalText ?? element.text ?? '' }))
  return { nodes, edges, texts, elementCount: elements.length }
}

/**
 * Render a summary as the text the model reads.
 * @param canvas - canvas name and revision.
 * @param summary - result of {@link summarize}.
 * @returns a compact multi-line description.
 */
function formatSummary(canvas, summary) {
  const lines = [`Canvas "${canvas.name}" (revision ${canvas.rev}, ${summary.elementCount} elements)`]
  if (summary.nodes.length > 0) {
    lines.push('nodes:')
    for (const node of summary.nodes) {
      const extra = node.provenance
        ? ` (${[node.provenance.backend, node.provenance.model, node.provenance.layerId].filter(Boolean).join('/')})`
        : ''
      const frameNote = node.frameId ? ` in ${node.frameId}` : ''
      lines.push(`- ${node.id} [${node.type}] "${node.label}" at (${node.x},${node.y}) ${node.width}x${node.height}${frameNote}${extra}`)
    }
  }
  if (summary.edges.length > 0) {
    lines.push('edges:')
    for (const edge of summary.edges) {
      const label = edge.label ? ` "${edge.label}"` : ''
      lines.push(`- ${edge.from ?? '?'} -> ${edge.to ?? '?'}${label}`)
    }
  }
  if (summary.texts.length > 0) {
    lines.push('texts:')
    for (const text of summary.texts) lines.push(`- ${text.id}: "${text.text}"`)
  }
  if (summary.elementCount === 0) lines.push('(empty canvas)')
  return lines.join('\n')
}

/**
 * Plugin entry: canvas storage, browser routes, and agent tools.
 * @param ctx - plugin context.
 * @param config - resolved configuration.
 * @returns when every registration is in place.
 */
export async function apply(ctx, config) {
  /** Pending operations per canvas name, with the waiters an agent call is blocked on. */
  const queues = new Map()
  /** Last timestamp an open browser panel polled `/api/ops` for a given canvas key. */
  const panelSeen = new Map()
  /** How recently a panel must have polled to be considered actively open on a canvas. */
  const PANEL_ACTIVE_MS = 3500
  /** Canvas names whose panel an agent asked the browser to open. */
  const openRequests = new Map()
  let webAvailable = false
  /** What the browser half reported about its own activation, newest last. */
  const clientLog = []
  /** Recent requests, so a failing browser call is diagnosable from the Host. */
  const requestLog = []

  /**
   * Record one handled request.
   * @param route - route path suffix.
   * @param detail - request identity and outcome.
   */
  const noteRequest = (route, detail) => {
    requestLog.push({ at: Date.now(), route, ...detail })
    while (requestLog.length > 24) requestLog.shift()
  }

  /**
   * Identity of one canvas: two sessions may each own an `excalidraw/flow` file,
   * so a queue and an open request are keyed by the resolved document, not by
   * the bare name the model used.
   * @param canvas - canvas name.
   * @param sessionId - session that owns the workspace, when known.
   * @returns the resolved root, the document path, and the queue key.
   */
  /**
   * Resolve a request (`{ name }` or `{ path }`) into one document identity.
   * @param request - name or workspace-relative path, plus its session.
   * @returns the resolution, including the queue key.
   */
  const pendingGenerationJobs = new Map()
  const identityOf = request => resolveTarget(ctx, config, request)

  /**
   * Read `name` / `path` / `session` off a query string or a request body.
   * @param source - URL search params or a parsed JSON body.
   * @returns the request shape the resolvers take.
   */
  const requestOf = source => {
    const read = key => (source instanceof URLSearchParams
      ? source.get(key) ?? undefined
      : (typeof source?.[key] === 'string' ? source[key] : undefined))
    return { name: read('name'), path: read('path'), session: read('session') }
  }

  /**
   * The queue record for one canvas key.
   * @param key - queue identity.
   * @returns its queue, created on demand.
   */
  const queueOf = (key) => {
    let queue = queues.get(key)
    if (queue === undefined) {
      queue = { ops: [], waiters: new Map() }
      queues.set(key, queue)
    }
    return queue
  }

  /**
   * Queue one operation for the browser half.
   * @param key - queue identity.
   * @param op - operation envelope for the browser.
   * @returns the operation id.
   */
  const enqueue = (key, op) => {
    const queue = queueOf(key)
    const entry = { id: randomUUID(), op, at: Date.now() }
    queue.ops.push(entry)
    return entry.id
  }

  /**
   * Ask the browser to show one canvas.
   * @param identity - resolved canvas identity.
   */
  const requestOpen = (identity) => {
    if (!webAvailable || config.openOnDraw !== true) return
    const workspace = workspaceOf(ctx, config, identity.session)
    const hasSession = typeof identity.session === 'string' && identity.session !== ''
    const address = identity.file === undefined || !hasSession
      ? null
      : resourceAddressOf(identity.session, resolve(workspace.root), identity.file)
    openRequests.set(identity.key, {
      id: randomUUID(),
      name: identity.name,
      address,
      at: Date.now(),
      session: hasSession ? identity.session : null,
    })
  }

  /**
   * Wait until the browser reports the queued operations handled.
   * @param key - queue identity.
   * @param ids - operation ids to wait for.
   * @param timeoutMs - bound on the wait.
   * @returns whether the browser answered in time, and what it reported.
   */
  const waitForApply = (key, ids, timeoutMs) => {
    if (ids.length === 0) return Promise.resolve({ answered: true, detail: null })
    const queue = queueOf(key)
    return new Promise((resolveWait) => {
      const timer = setTimeout(() => {
        for (const id of ids) queue.waiters.delete(id)
        resolveWait({ answered: false, detail: null })
      }, timeoutMs)
      timer.unref?.()
      for (const id of ids) {
        queue.waiters.set(id, answer => {
          clearTimeout(timer)
          resolveWait({ answered: true, detail: answer?.detail ?? null, applied: answer?.applied !== false })
        })
      }
    })
  }

  /**
   * Record that the browser handled one batch of operations.
   * @param key - queue identity.
   * @param ids - operation ids the browser handled.
   * @param answer - what the browser reported, forwarded to the waiting tool.
   */
  const settle = (key, ids, answer) => {
    const queue = queues.get(key)
    if (queue === undefined) return
    const handled = new Set(ids)
    queue.ops = queue.ops.filter(entry => !handled.has(entry.id))
    for (const id of handled) {
      const waiter = queue.waiters.get(id)
      if (waiter === undefined) continue
      queue.waiters.delete(id)
      waiter(answer)
    }
  }

  // ---------------------------------------------------------------------------
  // The agent tools run in all profiles. Bind just the routes to the lifetime
  // of the optional Web service, including when it starts after this plugin.
  const routes = []
  const webRoute = (route, label) => routes.push({ route, label })
  const gallery = createGallery({ ctx, lock: withDocumentLock, sniff: bytes => sniffImage(bytes) })
  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/gallery`,
    handler: async (request, response) => {
      try {
        const params = new URL(request.url, 'http://localhost').searchParams
        if (request.method === 'GET' && params.has('image')) {
          const { bytes, type } = await gallery.image(params.get('image'))
          response.writeHead(200, { 'content-type': type, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' })
          response.end(bytes)
          return
        }
        if (request.method !== 'POST' && request.method !== 'GET') throw new HttpError(405, 'GET or POST required')
        sendJson(response, 200, await gallery.request(request.method === 'POST' ? await readBody(request) : { action: 'list' }))
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: error.message })
      }
    },
  }, 'dsh-excalidraw-canvas: reference gallery')

  const libraryFor = root => assetLibrary({
    root,
    lock: withDocumentLock,
    directory: config.directory, readDocument,
    inspect: bytes => {
      const mimeType = sniffImage(bytes) ?? (/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(bytes.toString('utf8', 0, 1024)) ? 'image/svg+xml' : null)
      return mimeType ? { mimeType, ...imageSize(bytes, mimeType) } : null
    },
  })

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/library`,
    handler: async (request, response) => {
      try {
        const params = new URL(request.url, 'http://localhost').searchParams
        const session = params.get('session')
        const workspace = workspaceOf(ctx, config, session)
        if (session && workspace.source !== 'session') throw new HttpError(409, 'Workspace unavailable')
        const root = resolve(workspace.root)
        const id = params.get('id')
        const input = request.method === 'GET'
          ? { action: id ? 'file' : 'list', id, scan: params.has('scan') }
          : request.method === 'POST' ? await readBody(request) : null
        if (!input) throw new HttpError(405, 'GET or POST required')
        if (input.action === 'selection') {
          const target = identityOf({ ...requestOf(input.target), session })
          input.source = target.path
          input.folder = dirname(target.file)
        }
        const result = await libraryFor(root).execute(input)
        if (result.bytes) {
          response.writeHead(200, {
            'content-type': result.type, 'Cache-Control': 'private, no-store',
            'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
            'X-Content-Type-Options': 'nosniff',
          })
          response.end(result.bytes)
        } else sendJson(response, 200, result)
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: error.message })
      }
    },
  }, 'dsh-excalidraw-canvas: workspace asset library')

  // A failed library update must not turn a successful canvas save into a conflict.
  // A later scan retries documents whose revisions have not been indexed.
  const collectAssets = async (identity, scene, rev) => {
    if (identity.session && identity.workspace?.source !== 'session') return
    if (!scene?.elements?.some(el => !el.isDeleted && (el.type === 'image' || el.customData?.libraryId || el.customData?.dshSvgSource))) return
    try {
      await libraryFor(identity.root).record(scene, identity.path, dirname(identity.file), rev)
    } catch (error) {
      noteRequest('library', { status: 500, error: error.message })
    }
  }

  // Browser routes
  // ---------------------------------------------------------------------------
  webRoute({
    kind: 'prefix',
    path: FONT_ROUTE,
    handler: (request, response) => serveFont(request, response),
  }, 'dsh-excalidraw-canvas: bundled fonts')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/state`,
    handler: async (request, response) => {
      try {
        const url = new URL(request.url ?? '/', 'http://localhost')
        const session = url.searchParams.get('session') ?? undefined
        const listed = await listCanvases(ctx, config, session)
        sendJson(response, 200, {
          root: listed.folder,
          workspace: listed.root,
          resolution: listed.workspace,
          session: session ?? null,
          canvases: listed.canvases,
          client: clientLog[clientLog.length - 1] ?? null,
          clientLog,
          requestLog,
          open: [...openRequests.values()],
          pending: queues.size,
        })
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: canvas inventory')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/hello`,
    handler: async (request, response) => {
      try {
        if (request.method !== 'POST') throw new HttpError(405, 'POST required')
        const body = await readBody(request)
        clientLog.push({
          at: Date.now(),
          stage: typeof body.stage === 'string' ? body.stage : 'unknown',
          error: typeof body.error === 'string' ? body.error.slice(0, 4000) : null,
          notes: body.notes !== undefined && body.notes !== null ? JSON.stringify(body.notes).slice(0, 2000) : null,
        })
        while (clientLog.length > 40) clientLog.shift()
        sendJson(response, 200, { ok: true })
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: client heartbeat')

  /** Cache immutable sidecar file dimensions/bytes keyed by absolute path. */
  const sidecarFileInfoCache = new Map()

  /** Extract pixel dimensions for raster images or SVG viewBox/width/height. */
  const readImageDimensions = (raw, mimeType) => {
    if (!raw || raw.length < 12) return undefined
    const detected = mimeType || sniffImage(raw)
    if (detected === 'image/svg+xml' || (!detected && raw.subarray(0, 256).toString('utf8').includes('<svg'))) {
      const head = raw.subarray(0, 4096).toString('utf8')
      const vb = /viewBox\s*=\s*["']\s*[-+]?[\d.]+\s+[-+]?[\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i.exec(head)
      if (vb) {
        const w = Math.round(Number(vb[1]))
        const h = Math.round(Number(vb[2]))
        if (w > 0 && h > 0) return { width: w, height: h }
      }
      const wMatch = /\bwidth\s*=\s*["']\s*([\d.]+)/i.exec(head)
      const hMatch = /\bheight\s*=\s*["']\s*([\d.]+)/i.exec(head)
      if (wMatch && hMatch) {
        const w = Math.round(Number(wMatch[1]))
        const h = Math.round(Number(hMatch[1]))
        if (w > 0 && h > 0) return { width: w, height: h }
      }
      return undefined
    }
    try {
      return imageSize(raw, detected)
    } catch {
      return undefined
    }
  }

  /** Collect per-file source dimensions and exact disk locations for the Canvas Image Inspector. */
  const collectFileMeta = async (scene, docFile) => {
    const rawFiles = scene?.files && typeof scene.files === 'object' ? scene.files : {}
    const canvasDir = dirname(docFile)
    const out = {}
    for (const [id, entry] of Object.entries(rawFiles)) {
      if (!entry || typeof entry !== 'object') continue
      const sourceRef = entry.originalAssetPath || entry.assetPath
      if (typeof sourceRef === 'string' && sourceRef !== '') {
        const resolved = resolveAssetFilePath(canvasDir, sourceRef)
        if (resolved) {
          let cached = sidecarFileInfoCache.get(resolved.fullPath)
          if (!cached) {
            const loaded = await readSidecarAsset(canvasDir, sourceRef)
            if (loaded) {
              const dims = readImageDimensions(loaded.buffer, loaded.mimeType)
              cached = {
                mimeType: loaded.mimeType,
                width: dims?.width ?? null,
                height: dims?.height ?? null,
                byteLength: loaded.byteLength,
              }
              sidecarFileInfoCache.set(resolved.fullPath, cached)
            }
          }
          out[id] = {
            storage: 'sidecar',
            diskPath: resolved.fullPath,
            assetPath: resolved.assetPath,
            mimeType: cached?.mimeType ?? entry.mimeType ?? null,
            width: cached?.width ?? null,
            height: cached?.height ?? null,
            byteLength: cached?.byteLength ?? (typeof entry.byteLength === 'number' ? entry.byteLength : null),
          }
          continue
        }
      }
      if (typeof entry.dataURL === 'string' && entry.dataURL !== '') {
        const parsed = parseDataUrl(entry.dataURL)
        const dims = parsed ? readImageDimensions(parsed.buffer, parsed.mimeType || entry.mimeType) : undefined
        out[id] = {
          storage: 'inline',
          diskPath: docFile,
          assetPath: null,
          mimeType: parsed?.mimeType || entry.mimeType || null,
          width: dims?.width ?? null,
          height: dims?.height ?? null,
          byteLength: parsed?.buffer.length ?? null,
        }
      }
    }
    return out
  }

  /** Build a document-relative binary asset URL for one sidecar asset filename. */
  const assetUrlFor = (identity, filename) => {
    const params = new URLSearchParams({ ref: filename })
    if (identity.session) params.set('session', identity.session)
    if (identity.path) params.set('path', identity.path)
    return `plugins/dsh-excalidraw-canvas/api/asset-file?${params.toString()}`
  }

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/scene`,
    handler: async (request, response) => {
      try {
        const url = new URL(request.url ?? '/', 'http://localhost')
        const identity = identityOf(requestOf(url.searchParams))
        const canvas = identity.name
        const hydrateInline = url.searchParams.get('hydrate') === '1'
        const preferOriginal = url.searchParams.get('preferOriginal') === '1'
        const document = await readDocument(identity.file, { hydrate: hydrateInline, preferOriginal })
        let sceneOut = document.scene
        const fileMeta = document.scene ? await collectFileMeta(document.scene, identity.file) : {}
        if (!hydrateInline && sceneOut) {
          sceneOut = await hydrateSceneFiles(sceneOut, dirname(identity.file), {
            mode: 'urls',
            assetUrlBuilder: filename => assetUrlFor(identity, filename),
          })
        }
        sendJson(response, 200, {
          name: canvas,
          path: identity.path ?? null,
          documentFile: identity.file,
          session: identity.session ?? null,
          format: document.format ?? identity.format,
          exists: document.exists,
          rev: document.rev,
          updatedAt: document.updatedAt,
          scene: sceneOut,
          fileMeta,
          ops: (queues.get(identity.key)?.ops ?? []).map(entry => entry.op),
          opIds: (queues.get(identity.key)?.ops ?? []).map(entry => entry.id),
        })
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: scene read')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/asset-file`,
    handler: async (request, response) => {
      try {
        if (request.method !== 'GET') throw new HttpError(405, 'GET required')
        const url = new URL(request.url ?? '/', 'http://localhost')
        const ref = url.searchParams.get('ref') ?? ''
        const session = url.searchParams.get('session') ?? undefined
        const canvasPath = url.searchParams.get('path') ?? undefined
        let dir
        if (typeof canvasPath === 'string' && canvasPath.trim() !== '') {
          const identity = identityOf({ path: canvasPath, session })
          dir = dirname(identity.file)
        } else {
          const workspace = workspaceOf(ctx, config, session)
          dir = canvasFolder(resolve(workspace.root), config)
        }
        const loaded = await readSidecarAsset(dir, ref)
        if (!loaded) throw new HttpError(404, 'asset not found')
        response.writeHead(200, {
          'content-type': loaded.mimeType,
          'content-length': String(loaded.byteLength),
          'cache-control': 'public, max-age=31536000, immutable',
        })
        response.end(loaded.buffer)
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: sidecar asset read')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/save`,
    handler: async (request, response) => {
      try {
        if (request.method !== 'POST') throw new HttpError(405, 'POST required')
        const body = await readBody(request)
        const identity = identityOf(requestOf(body))
        const canvas = identity.name
        const file = identity.file
        const current = await readDocument(file)
        if (body.create === true && current.exists) {
          noteRequest('save', { name: canvas, session: body.session ?? null, status: 409, file, create: true })
          sendJson(response, 409, { error: `canvas "${canvas}" already exists`, exists: true, rev: current.rev })
          return
        }
        if (typeof body.baseRev === 'string' && body.baseRev !== current.rev && current.exists && body.baseRev !== '0:0') {
          noteRequest('save', { name: canvas, session: body.session ?? null, status: 409, file })
          const conflictScene = current.scene
            ? await hydrateSceneFiles(current.scene, dirname(file), {
                mode: 'urls',
                assetUrlBuilder: filename => assetUrlFor(identity, filename),
              })
            : null
          sendJson(response, 409, {
            error: 'the document changed on disk',
            rev: current.rev,
            scene: conflictScene,
          })
          return
        }

        // Incremental delta save: reassemble omitted `knownFileIds` from the
        // existing document on disk so routine edits only transfer kilobytes.
        const incomingScene = body.scene ?? { type: 'excalidraw', version: 2, source: 'dsh-excalidraw-canvas', elements: [], files: {} }
        const mergedFiles = { ...(incomingScene.files && typeof incomingScene.files === 'object' ? incomingScene.files : {}) }
        if (Array.isArray(body.knownFileIds) && body.knownFileIds.length > 0) {
          const existingFiles = current.scene?.files && typeof current.scene.files === 'object' ? current.scene.files : {}
          const missingFileIds = []
          for (const rawId of body.knownFileIds) {
            const id = String(rawId)
            if (mergedFiles[id] !== undefined) continue
            if (existingFiles[id] !== undefined) {
              mergedFiles[id] = existingFiles[id]
            } else {
              missingFileIds.push(id)
            }
          }
          if (missingFileIds.length > 0) {
            sendJson(response, 409, {
              error: 'some referenced files are missing on disk',
              code: 'missing_files',
              missingFileIds,
              rev: current.rev,
            })
            return
          }
        }

        const sceneToWrite = { ...incomingScene, files: mergedFiles }
        // Pass the revision this save was based on: the lock covers an in-process
        // race, this covers a file edited outside DSH between the check and the write.
        const renderedBytes = typeof body.image === 'string' && body.image !== ''
          ? Buffer.from(body.image, 'base64')
          : null
        const writeMeta = {}
        const rev = await writeDocument(
          file,
          sceneToWrite,
          current.rev,
          renderedBytes,
          writeMeta,
        )
        const persistedScene = writeMeta.writtenScene ?? sceneToWrite
        await collectAssets(identity, persistedScene, rev)
        const syncedFileIds = Object.keys(pruneOrphanFiles(persistedScene, { includeDeletedElements: true }).scene.files ?? {})
        const fileMeta = await collectFileMeta(persistedScene, file)
        noteRequest('save', { name: canvas, session: body.session ?? null, status: 200, file })
        sendJson(response, 200, { name: canvas, documentFile: file, rev, syncedFileIds, fileMeta })
      } catch (error) {
        noteRequest('save', { status: error.status ?? 500, error: String(error.message ?? error) })
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: scene save')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/ops`,
    handler: async (request, response) => {
      try {
        if (request.method === 'GET') {
          const url = new URL(request.url ?? '/', 'http://localhost')
          const identity = identityOf(requestOf(url.searchParams))
          panelSeen.set(identity.key, Date.now())
          const queue = queues.get(identity.key)
          sendJson(response, 200, {
            ops: (queue?.ops ?? []).map(entry => ({ id: entry.id, op: entry.op })),
            open: [...openRequests.values()].filter(entry => entry.name === identity.name),
            pendingJobs: [...pendingGenerationJobs.values()].filter(job => job.canvasKey === identity.key),
          })
          return
        }
        if (request.method !== 'POST') throw new HttpError(405, 'GET or POST required')
        const body = await readBody(request)
        const identity = identityOf(requestOf(body))
        if (body.ack === true) {
          settle(identity.key, Array.isArray(body.ids) ? body.ids.map(String) : [], {
            applied: body.applied !== false,
            detail: body.detail ?? null,
          })
          if (Array.isArray(body.openedIds)) {
            const handled = new Set(body.openedIds.map(String))
            for (const [key, value] of openRequests) if (handled.has(value.id)) openRequests.delete(key)
          }
        }
        sendJson(response, 200, { ok: true })
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: operation queue')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/asset`,
    handler: async (request, response) => {
      try {
        if (request.method !== 'POST') throw new HttpError(405, 'POST required')
        const body = await readBody(request)
        const identity = identityOf(requestOf(body))
        const canvas = identity.name
        const root = dirname(identity.file)
        // jpg and jpeg are the same file on disk; the panel asks for `jpg`.
        const wanted = body.format === 'jpeg' ? 'jpg' : body.format
        const format = wanted === 'svg'
          || wanted === 'png'
          || wanted === 'jpg'
          || wanted === 'webp'
          || wanted === 'gif'
          || wanted === 'avif'
          || wanted === 'zip'
          || wanted === 'excalidraw.png'
          || wanted === 'excalidraw.svg'
          ? wanted
          : undefined
        if (format === undefined) throw new HttpError(400, 'unsupported export format')
        const encoded = typeof body.data === 'string' ? body.data : ''
        if (encoded === '') throw new HttpError(400, 'data is empty')
        let bytes = Buffer.from(encoded, 'base64')
        if (format === 'excalidraw.png' || format === 'excalidraw.svg') {
          let scene = body.scene
          if (scene === undefined || scene === null) {
            const current = await readDocument(identity.file)
            scene = current.scene
          }
          if (scene !== null && scene !== undefined) {
            const sceneJson = JSON.stringify(scene)
            bytes = format === 'excalidraw.png'
              ? embedPngScene(bytes, sceneJson)
              : Buffer.from(embedSvgScene(bytes.toString('utf8'), sceneJson), 'utf8')
          }
        }
        const stem = stripCanvasExt(canvas)
        const file = join(root, `${stem}.${format}`)
        await mkdir(root, { recursive: true })
        await writeFile(file, bytes)
        sendJson(response, 200, { path: file, bytes: bytes.length })
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: export asset')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/image-config`,
    handler: async (request, response) => {
      try {
        if (request.method === 'GET') {
          sendJson(response, 200, await publicImageConfig(config))
          return
        }
        if (request.method !== 'POST') throw new HttpError(405, 'GET or POST required')
        const body = await readBody(request)
        sendJson(response, 200, await saveImageConfig(body, config))
      } catch (error) {
        sendJson(response, error.status ?? 400, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: image backend config')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/image-config/test`,
    handler: async (request, response) => {
      try {
        if (request.method !== 'POST') throw new HttpError(405, 'POST required')
        const body = await readBody(request)
        sendJson(response, 200, await testImageBackend(config, body))
      } catch (error) {
        sendJson(response, error.status ?? 400, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: image backend probe')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/generate`,
    handler: async (request, response) => {
      try {
        if (request.method !== 'POST') throw new HttpError(405, 'POST required')
        const body = await readBody(request)
        const abortController = new AbortController()
        request.once?.('close', () => {
          if (!response.writableEnded) abortController.abort(new Error('client cancelled'))
        })
        const result = await runGenerateOntoCanvas(body, body.session, { signal: abortController.signal })
        if (!response.writableEnded) {
          sendJson(response, result.applied ? 200 : (result.status ?? 400), result)
        }
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: image generate')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/storage-config`,
    handler: async (request, response) => {
      try {
        if (request.method === 'GET') {
          sendJson(response, 200, await readStorageSettings())
          return
        }
        if (request.method === 'PUT' || request.method === 'POST') {
          const body = await readBody(request)
          sendJson(response, 200, await saveStorageSettings(body))
          return
        }
        throw new HttpError(405, 'GET or PUT required')
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: storage config')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/storage/stats`,
    handler: async (request, response) => {
      try {
        if (request.method !== 'GET') throw new HttpError(405, 'GET required')
        const url = new URL(request.url ?? '/', 'http://localhost')
        const session = url.searchParams.get('session') ?? undefined
        const workspace = workspaceOf(ctx, config, session)
        const folder = canvasFolder(resolve(workspace.root), config)
        let entries = []
        try {
          entries = (await readdir(folder)).filter(entry => isCanvasFile(entry)).map(entry => join(folder, entry))
        } catch (error) {
          if (error.code !== 'ENOENT') throw error
        }
        const stats = await collectStorageStats(folder, entries, async filePath => (await readDocument(filePath)).scene)
        sendJson(response, 200, { folder, ...stats })
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: storage stats')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/storage/gc`,
    handler: async (request, response) => {
      try {
        if (request.method !== 'POST') throw new HttpError(405, 'POST required')
        const body = await readBody(request)
        const session = typeof body.session === 'string' && body.session !== '' ? body.session : undefined
        const workspace = workspaceOf(ctx, config, session)
        const folder = canvasFolder(resolve(workspace.root), config)
        let entries = []
        try {
          entries = (await readdir(folder)).filter(entry => isCanvasFile(entry)).map(entry => join(folder, entry))
        } catch (error) {
          if (error.code !== 'ENOENT') throw error
        }
        // Optionally prune stale deleted elements in `.excalidraw` documents before sweeping `.excalidraw-assets/`.
        let prunedInlineFiles = 0
        if (body.pruneDocuments !== false) {
          const settings = await readStorageSettings()
          for (const filePath of entries) {
            if (documentFormatOf(filePath) !== 'excalidraw') continue
            try {
              const doc = await readDocument(filePath)
              if (!doc.exists || !doc.scene) continue
              const pruned = pruneOrphanFiles(doc.scene, { includeDeletedElements: false })
              if (pruned.removedCount > 0 || (doc.scene.elements ?? []).length !== pruned.scene.elements.length) {
                await writeDocument(filePath, pruned.scene, doc.rev, null, { storageSettings: settings, pruneDeleted: true })
                prunedInlineFiles += pruned.removedCount
              }
            } catch {
              // Skip any file currently racing an active write.
            }
          }
        }
        const result = await gcSidecarAssets(
          folder,
          entries,
          async filePath => (await readDocument(filePath)).scene,
          { force: body.force === true },
        )
        sendJson(response, 200, { ...result, prunedInlineFiles })
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: storage gc')

  webRoute({
    kind: 'exact',
    path: `${ROUTE}/api/storage/migrate`,
    handler: async (request, response) => {
      try {
        if (request.method !== 'POST') throw new HttpError(405, 'POST required')
        const body = await readBody(request)
        const session = typeof body.session === 'string' && body.session !== '' ? body.session : undefined
        const settings = (body.storageMode !== undefined || body.imageCompression !== undefined || body.maxImageDimension !== undefined || body.webpQuality !== undefined)
          ? await saveStorageSettings(body)
          : await readStorageSettings()
        const workspace = workspaceOf(ctx, config, session)
        const folder = canvasFolder(resolve(workspace.root), config)
        let entries = []
        try {
          entries = (await readdir(folder)).filter(entry => documentFormatOf(entry) === 'excalidraw').map(entry => join(folder, entry))
        } catch (error) {
          if (error.code !== 'ENOENT') throw error
        }
        let migrated = 0
        let beforeBytes = 0
        let afterBytes = 0
        for (const filePath of entries) {
          try {
            const beforeInfo = await stat(filePath)
            beforeBytes += beforeInfo.size
            const doc = await readDocument(filePath)
            if (!doc.exists || !doc.scene) continue
            await writeDocument(filePath, doc.scene, doc.rev, null, {
              storageSettings: settings,
              pruneDeleted: body.pruneDeleted === true,
              applyCompressionPolicy: true,
            })
            const afterInfo = await stat(filePath)
            afterBytes += afterInfo.size
            migrated += 1
          } catch {
            // Skip files currently locked or racing an editor save.
          }
        }
        sendJson(response, 200, { ok: true, settings, migrated, beforeBytes, afterBytes })
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: String(error.message ?? error) })
      }
    },
  }, 'dsh-excalidraw-canvas: storage migrate')

  ctx.inject(['webServer'], web => {
    for (const { route, label } of routes) {
      web.effect(() => web.webServer.register(route), label)
    }
    web.effect(() => {
      webAvailable = true
      return () => {
        webAvailable = false
        panelSeen.clear()
        openRequests.clear()
      }
    }, 'dsh-excalidraw-canvas: web lifecycle')
  })

  // Register the bundled `excalidraw-design` skill through DSH's canonical
  // `skills.registerProvider` API (with `skills.register` fallback for minimal
  // test harnesses). Calling `registerProvider` directly on the injected scope
  // attaches its lifecycle to Cordis automatically without nested effects and
  // makes `/excalidraw-design` both user-invocable and model-invocable.
  ctx.inject(['skills'], (owner) => {
    const skills = owner.skills ?? owner.get?.('skills')
    if (skills === undefined) return
    const skillDir = join(PACKAGE_DIR, 'skills', 'excalidraw-design')
    const skillPath = join(skillDir, 'SKILL.md')
    let initialRaw
    try {
      initialRaw = readFileSync(skillPath, 'utf8')
    } catch {
      return
    }
    const stripFrontmatter = (raw) => raw.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').trim()
    // The bundled skill uses single-line, plain-text catalog fields. Both
    // registration paths advertise the same triggers as the packaged file.
    const header = initialRaw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] ?? ''
    const field = key => header.split(/\r?\n/).find(line => line.startsWith(key + ':'))?.slice(key.length + 1).trim()
    const skillMeta = {
      name: 'excalidraw-design',
      description: field('description'),
      whenToUse: field('whenToUse'),
      invocation: { modelInvocable: true, userInvocable: true },
    }
    if (typeof skills.registerProvider === 'function') {
      const providerName = 'dsh-excalidraw-canvas'
      const candidate = {
        ...skillMeta,
        provider: providerName,
        source: 'bundled',
        rank: 600,
        path: skillPath,
        locator: skillPath,
        resourceBase: { kind: 'directory', path: skillDir },
      }
      skills.registerProvider(() => ({
        name: providerName,
        list: () => Promise.resolve([candidate]),
        async get(entry, options) {
          const { rank: _rank, locator, ...summary } = entry
          const targetPath = typeof locator === 'string' ? locator : skillPath
          const raw = await readFile(targetPath, { encoding: 'utf8', signal: options?.signal })
          return { ...summary, content: stripFrontmatter(raw) }
        },
      }))
    } else if (typeof skills.register === 'function') {
      skills.register({
        ...skillMeta,
        source: 'runtime',
        path: skillPath,
        resourceBase: { kind: 'directory', path: skillDir },
        content: stripFrontmatter(initialRaw),
      })
    }
  })

  // ---------------------------------------------------------------------------
  // Agent tools
  // ---------------------------------------------------------------------------
  const nodeShape = {
    type: 'object',
    additionalProperties: false,
    properties: {
      id: { type: 'string', required: true, description: 'Stable node id, also the element id used by later edits.' },
      label: { type: 'string', required: true, description: 'Text shown inside the node; wrap with \\n for several lines.' },
      shape: { type: 'string', enum: SHAPES, description: 'rect (default), round, ellipse, diamond, or text for a bare label.' },
      color: { type: 'string', enum: COLORS, description: 'Fill accent of the node.' },
      x: { type: 'number', description: 'Explicit x in scene coordinates; omit to place automatically.' },
      y: { type: 'number', description: 'Explicit y in scene coordinates; omit to place automatically.' },
      width: { type: 'number', description: 'Explicit width; omit to size from the label.' },
      height: { type: 'number', description: 'Explicit height; omit to size from the label.' },
      fontSize: {
        type: 'number',
        description: 'Label size in scene units, default 20. Use 28-32 for a hero node and 14-16 for a '
          + 'detail, so typography carries the hierarchy instead of extra boxes.',
      },
      fields: {
        type: 'array',
        description: 'ER layout only (`layout: "er"`): structured columns/attributes shown inside an entity table card.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: { type: 'string', required: true, description: 'Column or attribute name (e.g. "user_id").' },
            type: { type: 'string', description: 'Optional data type right-aligned in the row (e.g. "bigint", "varchar").' },
            key: { type: 'string', enum: ['PK', 'FK', 'UK'], description: 'Optional key badge on the left (PK, FK, or UK).' },
          },
        },
      },
      description: {
        type: 'string',
        description: 'Optional secondary text: state actions in `state` layout (e.g. "entry / 锁定库存"), or right-side metric/explanation callout in `funnel`/`pyramid` layouts.',
      },
      quadrant: {
        type: 'integer',
        description: 'Quadrant layout only (`layout: "quadrant"`): fallback quadrant 1..4 (1 top-right, 2 top-left, 3 bottom-left, 4 bottom-right) when x/y are omitted.',
      },
      start: {
        type: 'string',
        description: 'Gantt layout only (`layout: "gantt"`): task start as a YYYY-MM-DD date or numeric timeline offset (e.g. "0" or "2026-07-01").',
      },
      end: {
        type: 'string',
        description: 'Gantt layout only (`layout: "gantt"`): task end as a YYYY-MM-DD date or numeric timeline offset; equal to `start` (or `shape: "diamond"`) draws a milestone.',
      },
      section: {
        type: 'string',
        description: 'Gantt layout only (`layout: "gantt"`): optional swimlane/track name grouping tasks in the left column.',
      },
      stereotype: {
        type: 'string',
        description: 'Class layout only (`layout: "class"`): optional UML stereotype above the class name (e.g. "interface", "abstract", "service").',
      },
      attributes: {
        type: 'array',
        items: { type: 'string' },
        description: 'Class layout only (`layout: "class"`): attribute rows shown in the middle compartment (e.g. ["- repo: OrderRepo"]).',
      },
      methods: {
        type: 'array',
        items: { type: 'string' },
        description: 'Class layout only (`layout: "class"`): method rows shown in the bottom compartment (e.g. ["+ createOrder(req): Order"]).',
      },
    },
  }

  const edgeShape = {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: { type: 'string', required: true, description: 'Source node id (or left participant id for a sequence note).' },
      to: { type: 'string', required: true, description: 'Target node id (or right participant id for a sequence note).' },
      label: { type: 'string', description: 'Text on the edge.' },
      note: { type: 'string', description: 'Sequence layout only: draw a spanning pastel note pill across from..to instead of an arrow.' },
      phase: { type: 'string', description: 'Sequence layout only: optional phase id (matching an entry in `phases`) grouping contiguous steps inside a soft tinted frame.' },
      cardinality: {
        type: 'string',
        enum: ['1:1', '1:N', 'N:1', 'N:M', '1:0..N', '0..N:1', '1:1..N', '1..N:1', '1..N:1..N'],
        description: 'ER layout only (`layout: "er"`): crow\'s foot cardinality rendered at both ends (defaults to "1:N").',
      },
      relation: {
        type: 'string',
        enum: ['inheritance', 'implementation', 'composition', 'aggregation', 'dependency', 'association'],
        description: 'Class layout only (`layout: "class"`): UML relationship marker (triangle_outline, dashed triangle_outline, filled/outline diamond, dashed/solid arrow).',
      },
      dashed: { type: 'boolean', description: 'Draw the edge dashed (e.g. return arrows in sequence or optional relations in ER).' },
      arrow: { type: 'string', enum: ['end', 'both', 'none'], description: 'Arrowheads; defaults to end.' },
      color: { type: 'string', enum: EDGE_COLORS, description: 'Optional accent colour for the arrow stroke (or note pill fill in sequence layout).' },
    },
  }

  /**
   * Identify an image by its leading bytes.
   *
   * Only the four types DSH accepts as attachments travel: a canvas that holds
   * anything else would render a placeholder for every viewer but the author.
   * @param raw - the file's bytes.
   * @returns the mime type, or undefined when it is not a supported image.
   */
  const sniffImage = (raw) => {
    if (raw.length >= 24 && raw[0] === 0x89 && raw[1] === 0x50 && raw[2] === 0x4e && raw[3] === 0x47) return 'image/png'
    if (raw.length >= 3 && raw[0] === 0xff && raw[1] === 0xd8 && raw[2] === 0xff) return 'image/jpeg'
    if (raw.length >= 6 && raw.subarray(0, 3).toString('latin1') === 'GIF') return 'image/gif'
    if (raw.length >= 16 && raw.subarray(0, 4).toString('latin1') === 'RIFF' && raw.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
    return undefined
  }

  /**
   * Pixel size of a supported image, read from its header.
   *
   * The aspect ratio is all the layout needs, so this reads the smallest amount
   * of header that carries it instead of decoding the picture.
   * @param raw - the file's bytes.
   * @param mimeType - the type `sniffImage` reported.
   * @returns `{ width, height }` in pixels, or undefined when unreadable.
   */
  const imageSize = (raw, mimeType) => {
    if (mimeType === 'image/png') return { width: raw.readUInt32BE(16), height: raw.readUInt32BE(20) }
    if (mimeType === 'image/gif') return { width: raw.readUInt16LE(6), height: raw.readUInt16LE(8) }
    if (mimeType === 'image/jpeg') {
      let offset = 2
      while (offset + 9 < raw.length) {
        if (raw[offset] !== 0xff) {
          offset += 1
          continue
        }
        const marker = raw[offset + 1]
        const length = raw.readUInt16BE(offset + 2)
        // SOF0..SOF3 carry the frame size; the other markers only carry metadata.
        if (marker >= 0xc0 && marker <= 0xc3) {
          return { height: raw.readUInt16BE(offset + 5), width: raw.readUInt16BE(offset + 7) }
        }
        if (length < 2) return undefined
        offset += 2 + length
      }
      return undefined
    }
    // WebP: VP8X stores canvas size - 1, VP8 the visible frame, VP8L a packed pair.
    const chunk = raw.subarray(12, 16).toString('latin1')
    if (chunk === 'VP8X') {
      return { width: raw.readUIntLE(24, 3) + 1, height: raw.readUIntLE(27, 3) + 1 }
    }
    if (chunk === 'VP8 ') {
      return { width: raw.readUInt16LE(26) & 0x3fff, height: raw.readUInt16LE(28) & 0x3fff }
    }
    if (chunk === 'VP8L') {
      const bits = raw.readUInt32LE(21)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
    return undefined
  }

  /**
   * Locate an image a conversation message referenced by its `sha256:` id.
   *
   * DSH stores attachments content-addressed under the profile's attachment
   * root, so the id alone names the file: an image the user pasted is readable
   * without asking them for a path. Both the normalized-image store and the
   * verbatim one are checked, and a miss is reported rather than guessed at.
   * @param attachmentId - `sha256:<hex>` as printed in the conversation.
   * @returns an absolute path, or undefined when nothing is stored under it.
   */
  const attachmentPath = async (attachmentId) => {
    const digest = String(attachmentId).trim().replace(/^sha256:/, '')
    if (!/^[0-9a-f]{64}$/i.test(digest)) return undefined
    const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
    const shard = digest.slice(0, 2)
    const candidates = [
      join(home, 'attachments', 'v1', 'objects', shard, digest),
      join(home, 'attachments', 'v1', 'file-objects', shard, digest),
    ]
    for (const candidate of candidates) {
      try {
        await stat(candidate)
        return candidate
      } catch {
        // Try the next store; a miss is the normal case for the other one.
      }
    }
    return undefined
  }

  /**
   * Place images as a strip or a grid with one gap between every pair.
   *
   * Widths follow from a shared height, so a row of screenshots of different
   * shapes still lines up on both edges. The block is centred on `centreX` and
   * starts at `topY`.
   * @param sizes - `{ width, height }` in pixels, in the wanted order.
   * @param options - `{ height, gap, columns, centreX, topY }`.
   * @returns one `{ x, y, width, height }` per image.
   */
  const layoutImages = (sizes, options) => {
    const height = options.height
    const gap = options.gap
    const columns = Math.max(1, Math.min(sizes.length, options.columns ?? sizes.length))
    const widths = sizes.map(size => Math.round(height * (size.width / size.height) * 10) / 10)
    const rows = []
    for (let index = 0; index < widths.length; index += columns) rows.push(widths.slice(index, index + columns))
    const widest = Math.max(...rows.map(row => row.reduce((sum, width) => sum + width, 0) + gap * (row.length - 1)))
    const boxes = []
    let y = options.topY
    for (const row of rows) {
      let x = options.centreX - (row.reduce((sum, width) => sum + width, 0) + gap * (row.length - 1)) / 2
      for (const width of row) {
        boxes.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, width, height })
        x += width + gap
      }
      y += height + gap
    }
    return { boxes, width: widest, height: rows.length * height + gap * (rows.length - 1) }
  }

  /** Compute top-left `(x, y)` origin for an image block using one shared anchor rule. */
  const resolveBlockOrigin = ({ anchor, bounds, hasContent, targetBox, blockWidth, blockHeight, gap, x, y }) => {
    const originX = Number.isFinite(x)
      ? x
      : (anchor === 'replace' && targetBox !== null)
        ? targetBox.x
        : (anchor === 'beside' && targetBox !== null)
          ? targetBox.x + targetBox.width + gap
          : (anchor === 'right' && hasContent)
            ? bounds.maxX + 64
            : (anchor === 'origin' || !hasContent)
              ? 0
              : (bounds.minX + bounds.maxX) / 2 - blockWidth / 2
    const originY = Number.isFinite(y)
      ? y
      : ((anchor === 'replace' || anchor === 'beside') && targetBox !== null)
        ? targetBox.y
        : (anchor === 'right' && hasContent)
          ? (bounds.minY + bounds.maxY) / 2 - blockHeight / 2
          : (anchor === 'origin' || !hasContent)
            ? 0
            : bounds.maxY + 64
    return { x: originX, y: originY }
  }

  /**
   * Build placements, optional Layer Frames (with shared-fileId stacked
   * composite), and removeIds for inserting raster images onto a Canvas.
   */
  const planImagePlacements = (live, files, sizes, metadataList, options = {}) => {
    const layout = options.layout ?? 'row'
    const anchor = options.anchor ?? 'below'
    const targetIdList = [
      ...(typeof options.targetId === 'string' && options.targetId !== '' ? [options.targetId] : []),
      ...(Array.isArray(options.targetIds) ? options.targetIds.map(String).filter(Boolean) : []),
    ]
    const targetElements = targetIdList.length > 0
      ? live.filter(element => targetIdList.includes(element.id))
      : []
    const targetBox = targetElements.length > 0
      ? (() => {
        const box = targetElements.reduce((acc, el) => ({
          minX: Math.min(acc.minX, el.x ?? 0),
          minY: Math.min(acc.minY, el.y ?? 0),
          maxX: Math.max(acc.maxX, (el.x ?? 0) + (el.width ?? 0)),
          maxY: Math.max(acc.maxY, (el.y ?? 0) + (el.height ?? 0)),
        }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity })
        return { x: box.minX, y: box.minY, width: Math.max(1, box.maxX - box.minX), height: Math.max(1, box.maxY - box.minY) }
      })()
      : null

    const bounds = live.reduce((box, element) => ({
      minX: Math.min(box.minX, element.x ?? 0),
      minY: Math.min(box.minY, element.y ?? 0),
      maxX: Math.max(box.maxX, (element.x ?? 0) + (element.width ?? 0)),
      maxY: Math.max(box.maxY, (element.y ?? 0) + (element.height ?? 0)),
    }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity })
    const hasContent = Number.isFinite(bounds.minX)

    const defaultHeight = targetBox !== null && (anchor === 'replace' || anchor === 'beside')
      ? Math.round(targetBox.height)
      : 420
    const height = Math.min(1200, Math.max(80, Math.round(options.height ?? defaultHeight)))
    const gap = Math.min(400, Math.max(4, Math.round(options.gap ?? 44)))

    const customDataFor = (index) => {
      const prov = metadataList[index]?.provenance
      if (!prov || typeof prov !== 'object') return undefined
      const cleaned = {}
      for (const key of ['prompt', 'profile', 'backend', 'model', 'layerId', 'role', 'z', 'sourceRef', 'createdAt', 'composition', 'compositionPrompt', 'galleryCase']) {
        if (prov[key] !== undefined && prov[key] !== null && prov[key] !== '') cleaned[key] = prov[key]
      }
      if (cleaned.createdAt === undefined) cleaned.createdAt = new Date().toISOString()
      return Object.keys(cleaned).length > 0 ? { dshImage: cleaned } : undefined
    }

    const removeIds = anchor === 'replace' && targetElements.length > 0
      ? targetElements.map(el => el.id)
      : []

    if (layout === 'stack') {
      const boxWidths = sizes.map(size => Math.round(height * (size.width / size.height) * 10) / 10)
      const blockWidth = Math.max(...boxWidths)
      const origin = resolveBlockOrigin({ anchor, bounds, hasContent, targetBox, blockWidth, blockHeight: height, gap, x: options.x, y: options.y })
      const placements = sizes.map((_size, index) => ({
        id: `image-${randomUUID().slice(0, 8)}`,
        fileId: files[index].id,
        x: Math.round(origin.x * 10) / 10,
        y: Math.round(origin.y * 10) / 10,
        width: anchor === 'replace' && targetBox !== null && sizes.length === 1 ? targetBox.width : boxWidths[index],
        height: anchor === 'replace' && targetBox !== null && sizes.length === 1 ? targetBox.height : height,
        ...(customDataFor(index) ? { customData: customDataFor(index) } : {}),
      }))
      return { placements, frames: [], removeIds }
    }

    if (layout === 'layered_frame') {
      const frameName = typeof options.compositeLabel === 'string' && options.compositeLabel.trim() !== ''
        ? options.compositeLabel.trim()
        : 'Layered Poster'
      const cellW = Math.max(...sizes.map(size => Math.round(height * (size.width / size.height) * 10) / 10))
      const origin = resolveBlockOrigin({ anchor, bounds, hasContent, targetBox, blockWidth: cellW, blockHeight: height, gap, x: options.x, y: options.y })
      const frameId = `frame-${randomUUID().slice(0, 8)}`
      const frames = [{ id: frameId, name: frameName, x: Math.round(origin.x * 10) / 10, y: Math.round(origin.y * 10) / 10, width: cellW, height }]

      const combined = []
      for (let index = 0; index < sizes.length; index += 1) {
        const w = Math.round(height * (sizes[index].width / sizes[index].height) * 10) / 10
        const customData = customDataFor(index)
        const meta = metadataList[index] ?? {}
        const z = Number.isFinite(meta.z) ? meta.z : (Number.isFinite(meta.provenance?.z) ? meta.provenance.z : (index + 1) * 10)
        combined.push({
          z,
          order: index,
          placement: {
            id: `image-${randomUUID().slice(0, 8)}`,
            type: 'image',
            fileId: files[index].id,
            frameId,
            x: Math.round((origin.x + (cellW - w) / 2) * 10) / 10,
            y: Math.round(origin.y * 10) / 10,
            width: w,
            height,
            ...(customData ? { customData } : {}),
          },
        })
      }

      const textSpecs = Array.isArray(options.texts) ? options.texts : []
      for (let tIdx = 0; tIdx < textSpecs.length; tIdx += 1) {
        const spec = textSpecs[tIdx]
        if (!spec || typeof spec.text !== 'string' || spec.text.trim() === '') continue
        const fontSize = Math.max(8, Math.round(Number(spec.fontSize ?? Math.round(height * 0.12))))
        const textAlign = spec.textAlign === 'center' || spec.textAlign === 'right' ? spec.textAlign : 'left'
        const xRatio = Number.isFinite(spec.xRatio) ? spec.xRatio : (textAlign === 'center' ? 0.5 : (textAlign === 'right' ? 0.92 : 0.08))
        const yRatio = Number.isFinite(spec.yRatio) ? spec.yRatio : 0.15
        const anchorX = Math.round((origin.x + cellW * xRatio) * 10) / 10
        const y = Math.round((origin.y + height * yRatio) * 10) / 10
        const z = Number.isFinite(spec.z) ? spec.z : 15 + tIdx
        const layerId = typeof spec.layerId === 'string' && spec.layerId.trim() !== '' ? spec.layerId.trim() : `T${tIdx + 1}`
        combined.push({
          z,
          order: sizes.length + tIdx,
          placement: {
            id: `text-${randomUUID().slice(0, 8)}`,
            type: 'text',
            frameId,
            text: spec.text,
            x: anchorX,
            y,
            anchorX,
            fontSize,
            fontFamily: Number.isFinite(spec.fontFamily) ? spec.fontFamily : 7,
            textAlign,
            strokeColor: typeof spec.color === 'string' && spec.color.trim() !== '' ? spec.color.trim() : '#ffffff',
            roughness: 0,
            opacity: Number.isFinite(spec.opacity) ? Math.max(0, Math.min(100, Math.round(spec.opacity))) : 100,
            angle: Number.isFinite(spec.angle) ? spec.angle : 0,
            customData: {
              dshImage: {
                layerId,
                role: 'text',
                z,
                createdAt: new Date().toISOString(),
              },
            },
          },
        })
      }

      combined.sort((a, b) => (a.z - b.z) || (a.order - b.order))
      return {
        placements: combined.map(entry => entry.placement),
        frames,
        removeIds,
      }
    }

    if (layout === 'frames') {
      const includeComposite = options.includeComposite !== false && sizes.length > 1
      const compositeLabel = typeof options.compositeLabel === 'string' && options.compositeLabel.trim() !== ''
        ? options.compositeLabel.trim()
        : 'Composite'
      const cellW = Math.max(...sizes.map(size => Math.round(height * (size.width / size.height) * 10) / 10))
      const totalFrames = sizes.length + (includeComposite ? 1 : 0)
      const totalWidth = totalFrames * cellW + gap * (totalFrames - 1)
      const origin = resolveBlockOrigin({ anchor, bounds, hasContent, targetBox, blockWidth: totalWidth, blockHeight: height, gap, x: options.x, y: options.y })

      const frames = []
      const placements = []
      for (let index = 0; index < sizes.length; index += 1) {
        const fx = Math.round((origin.x + index * (cellW + gap)) * 10) / 10
        const fy = Math.round(origin.y * 10) / 10
        const frameId = `frame-${randomUUID().slice(0, 8)}`
        const meta = metadataList[index] ?? {}
        const name = meta.label || meta.provenance?.layerId || `Layer ${index + 1}`
        frames.push({ id: frameId, name, x: fx, y: fy, width: cellW, height })
        const w = Math.round(height * (sizes[index].width / sizes[index].height) * 10) / 10
        const customData = customDataFor(index)
        placements.push({
          id: `image-${randomUUID().slice(0, 8)}`,
          fileId: files[index].id,
          frameId,
          x: Math.round((fx + (cellW - w) / 2) * 10) / 10,
          y: fy,
          width: w,
          height,
          ...(customData ? { customData } : {}),
        })
      }

      if (includeComposite) {
        const compX = Math.round((origin.x + sizes.length * (cellW + gap)) * 10) / 10
        const compY = Math.round(origin.y * 10) / 10
        const compFrameId = `frame-${randomUUID().slice(0, 8)}`
        frames.push({ id: compFrameId, name: compositeLabel, x: compX, y: compY, width: cellW, height })
        const compositeIndices = sizes
          .map((_s, idx) => idx)
          .filter(idx => metadataList[idx]?.excludeFromComposite !== true)
        for (const index of compositeIndices) {
          const w = Math.round(height * (sizes[index].width / sizes[index].height) * 10) / 10
          const customData = customDataFor(index)
          placements.push({
            id: `image-${randomUUID().slice(0, 8)}`,
            fileId: files[index].id,
            frameId: compFrameId,
            x: Math.round((compX + (cellW - w) / 2) * 10) / 10,
            y: compY,
            width: w,
            height,
            ...(customData ? { customData } : {}),
          })
        }
      }
      return { placements, frames, removeIds }
    }

    // Standard row / grid layouts (plus beside / replace / explicit x,y).
    const columns = layout === 'grid' ? Math.min(6, Math.max(1, Math.round(options.columns ?? 3))) : sizes.length
    const plan = layoutImages(sizes, { height, gap, columns, centreX: 0, topY: 0 })
    const origin = resolveBlockOrigin({ anchor, bounds, hasContent, targetBox, blockWidth: plan.width, blockHeight: plan.height, gap, x: options.x, y: options.y })
    const { boxes } = layoutImages(sizes, { height, gap, columns, centreX: origin.x + plan.width / 2, topY: origin.y })
    const placements = boxes.map((box, index) => {
      const customData = customDataFor(index)
      const replacedSingle = anchor === 'replace' && targetBox !== null && boxes.length === 1
      const replacedTarget = replacedSingle && targetElements.length === 1 ? targetElements[0] : null
      return {
        id: `image-${randomUUID().slice(0, 8)}`,
        fileId: files[index].id,
        x: replacedSingle ? targetBox.x : box.x,
        y: replacedSingle ? targetBox.y : box.y,
        width: replacedSingle ? targetBox.width : box.width,
        height: replacedSingle ? targetBox.height : box.height,
        ...(replacedTarget && typeof replacedTarget.frameId === 'string' && replacedTarget.frameId !== '' ? { frameId: replacedTarget.frameId } : {}),
        ...(replacedTarget && Number.isFinite(replacedTarget.angle) && replacedTarget.angle !== 0 ? { angle: replacedTarget.angle } : {}),
        ...(customData ? { customData } : {}),
      }
    })
    return { placements, frames: [], removeIds }
  }

  /**
   * Queue a diagram operation and report what the browser did.
   * @param canvas - canvas name.
   * @param op - diagram operation.
   * @param timeoutMs - how long to wait for the browser.
   * @returns whether the browser applied it.
   */
  /**
   * Turn a browser answer into the tool's canonical result.
   * @param outcome - `{ answered, applied, detail }` from the browser.
   * @param canvas - canvas name.
   * @param copy - the three sentences for done, refused, and queued.
   * @returns the declared tool value.
   */
  const describeOutcome = (outcome, canvas, copy) => {
    if (outcome?.applied === true) {
      const reconciled = outcome.detail?.reconciled === true
      return {
        applied: true,
        summary: reconciled
          ? `${copy.done} The panel first answered "not applied", but the change had already landed after its save retried.`
          : copy.done,
      }
    }
    if (outcome?.answered === true) {
      // A refusal often carries no message at all (the panel answers `{ error: null }`),
      // and ": null" told the caller nothing, so only a real reason is printed.
      const raw = outcome.detail?.error ?? outcome.detail?.message ?? outcome.detail?.reason
      const reason = typeof raw === 'string' && raw.trim() !== '' && raw.trim() !== 'null' ? `: ${raw.trim()}` : ''
      const hint = reason === ''
        ? ' (it gave no reason — usually a save conflict with another writer, so refresh the panel and retry)'
        : ''
      return {
        applied: false,
        summary: `${copy.failed}${reason}${hint}. Canvas "${canvas}" was not changed.`,
      }
    }
    return { applied: false, summary: copy.queued }
  }

  /** Whether an open browser panel is currently polling this exact canvas. */
  const isPanelActive = key => (Date.now() - (panelSeen.get(key) ?? 0)) < PANEL_ACTIVE_MS

  /**
   * Check whether a refused operation actually landed.
   *
   * The panel can answer "not applied" and still write the scene moments later when
   * its own save retries a conflict, which used to report a failure for an image that
   * was already on the Canvas. Re-read the document and look for the operation's
   * effects before believing the refusal.
   * @param identity - resolved canvas identity.
   * @param op - the dispatched operation.
   * @returns `true` when every expected effect is visible in the saved document.
   */
  const operationLanded = async (identity, op) => {
    const expectPresent = []
    const expectAbsent = []
    if (op?.kind === 'images') {
      for (const placement of op.placements ?? []) {
        if (typeof placement?.id === 'string' && placement.id !== '') expectPresent.push(placement.id)
      }
    } else if (op?.kind === 'edit') {
      for (const node of op.addNodes ?? []) {
        if (typeof node?.id === 'string' && node.id !== '') expectPresent.push(node.id)
      }
      for (const id of op.remove ?? []) {
        if (typeof id === 'string' && id !== '') expectAbsent.push(id)
      }
    }
    const expected = expectPresent.length + expectAbsent.length
    if (expected === 0) return false
    const document = await readDocument(identity.file)
    const live = new Set(
      (document.scene?.elements ?? []).filter(el => el?.isDeleted !== true).map(el => el.id),
    )
    const done = expectPresent.filter(id => live.has(id)).length
      + expectAbsent.filter(id => !live.has(id)).length
    return done === expected
  }

  /**
   * Execute a write operation directly on the Host in pure Node.js when no
   * browser panel is actively open on that canvas.
   * @param identity - resolved canvas identity.
   * @param op - draw / edit / images / clear operation.
   * @returns canonical dispatch outcome.
   */
  const applyOnHost = async (identity, op) => {
    // Read-transform-write with a retry: a panel save or an outside editor can
    // change the file between the read and the write, and its change is merged
    // into rather than replaced (see src/host/guarded-write.js).
    let writtenFiles
    const committed = await commitWithRetry({
      read: () => readDocument(identity.file),
      write: async (scene, rev) => {
        let renderedBytes = null
        if (identity.format === 'excalidraw.png' || identity.format === 'excalidraw.svg') {
          const hydratedScene = await hydrateSceneFiles(scene, dirname(identity.file), { mode: 'inline' })
          const rendered = await exportSceneHeadless({
            scene: hydratedScene,
            format: identity.format === 'excalidraw.svg' ? 'svg' : 'png',
            scale: 2,
            packageDir: PACKAGE_DIR,
            timeoutMs: typeof config.decomposeTimeoutMs === 'number' ? config.decomposeTimeoutMs : Math.max(300_000, config.exportTimeoutMs ?? 0),
          })
          if (rendered.ok === true) renderedBytes = rendered.bytes
        }
        const meta = {}
        const written = await writeDocument(identity.file, scene, rev, renderedBytes, meta)
        if (op.kind === 'images') writtenFiles = meta.writtenScene?.files
        await collectAssets(identity, meta.writtenScene, written)
        return written
      },
      build: existing => applyOnHostOnce(identity, op, existing),
      attempts: 2,
    })
    if (committed.ok === true) {
      return { answered: true, applied: true, detail: committed.detail, writtenFiles, background: true, attempts: committed.attempts }
    }
    return {
      answered: true,
      applied: false,
      detail: { ...(committed.detail ?? {}), error: String(committed.error?.message ?? committed.error) },
      background: true,
      attempts: committed.attempts,
    }
  }

  /**
   * Turn the document on disk into the scene a background operation produces.
   * @param identity - resolved canvas identity.
   * @param op - draw / edit / images / clear operation.
   * @param existing - the document as it was read, with its revision.
   * @returns `{ scene, detail }`, or throws a 409 to ask for a retry.
   */
  const applyOnHostOnce = async (identity, op, existing) => {
    const baseScene = existing.exists && existing.scene !== null
      ? existing.scene
      : {
        type: 'excalidraw',
        version: 2,
        source: 'dsh-excalidraw-canvas',
        elements: [],
        appState: {
          viewBackgroundColor: '#ffffff',
          gridSize: null,
          currentItemFontFamily: 5,
          currentItemRoughness: 1,
          currentItemRoundness: 'round',
        },
        files: {},
      }
    let elements = Array.isArray(baseScene.elements) ? baseScene.elements : []
    const files = { ...(baseScene.files ?? {}) }
    const detail = { changed: 0, matched: 0, removed: 0, added: 0, nodes: 0, arrows: 0, error: null }
    const theme = baseScene.appState?.viewBackgroundColor === '#121212' ? 'dark' : 'light'

    try {
      if (op.kind === 'draw') {
        const live = elements.filter(element => !element?.isDeleted)
        elements = op.mode === 'merge' ? hostMergeDiagram(live, op, theme) : hostBuildDiagram(op, theme)
        detail.nodes = (op.nodes ?? []).length
        detail.arrows = (op.edges ?? []).length
      } else if (op.kind === 'edit') {
        const live = elements.filter(element => !element?.isDeleted)
        const result = hostApplyEdit(live, op, theme)
        elements = result.elements
        detail.changed = result.detail.changed
        detail.matched = result.detail.matched
        detail.removed = result.detail.removed
        detail.added = result.detail.added
        if (typeof result.detail.rerouted === 'number') detail.rerouted = result.detail.rerouted
      } else if (op.kind === 'images') {
        for (const fileEntry of op.files ?? []) {
          if (fileEntry?.id) files[fileEntry.id] = fileEntry
        }
        const removeIds = new Set(Array.isArray(op.removeIds) ? op.removeIds : [])
        if (removeIds.size > 0) {
          elements = elements.filter(element => !removeIds.has(element.id) && !removeIds.has(element.containerId))
          detail.removed = removeIds.size
        }
        const added = hostImageElements(op.placements ?? [], op.frames ?? [])
        elements = repairSceneOrder(normalizeFrameChildrenOrder([...elements, ...added]))
        detail.added = added.length
      } else if (op.kind === 'clear') {
        elements = []
      }
      const nextScene = {
        ...baseScene,
        type: 'excalidraw',
        version: 2,
        source: baseScene.source ?? 'dsh-excalidraw-canvas',
        elements,
        files,
      }
      return { scene: nextScene, detail }
    } catch (error) {
      detail.error = String(error?.message ?? error)
      throw error
    }
  }

  const dispatch = async (targetOrName, op, timeoutMs, session) => {
    const identity = typeof targetOrName === 'string'
      ? identityOf({ name: targetOrName, session })
      : (targetOrName?.key && targetOrName?.file ? targetOrName : identityOf({ name: targetOrName?.name, path: targetOrName?.path, session }))
    // Panel-originated jobs (tagged with `clientJobId`) already belong to the
    // browser panel — never enqueue `requestOpen`, which would ask DSH to
    // re-navigate the open tab (causing a full reload) or hijack the user's
    // view when they switched to another canvas mid-generation.
    const isPanelOriginated = typeof op?.clientJobId === 'string' && op.clientJobId !== ''
    if (isPanelActive(identity.key)) {
      const id = enqueue(identity.key, op)
      if (!isPanelOriginated) requestOpen(identity)
      const outcome = await waitForApply(identity.key, [id], timeoutMs)
      if (outcome.answered === true) {
        if (outcome.applied === true) return outcome
        // A refusal is not proof of failure: the panel may retry its save and win the
        // conflict a moment later. Give that retry a short window, then trust the file.
        for (const delayMs of [400, 800]) {
          await new Promise(resolve => setTimeout(resolve, delayMs))
          if (await operationLanded(identity, op)) {
            return { answered: true, applied: true, detail: { reconciled: true, reported: outcome.detail ?? null } }
          }
        }
        return outcome
      }
      // Panel closed mid-flight: drop the unanswered queue entry and finish on Host.
      settle(identity.key, [id], { applied: false, detail: null })
    }
    const outcome = await applyOnHost(identity, op)
    if (!isPanelOriginated) requestOpen(identity)
    return outcome
  }

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'excalidraw_read',
    description:
      'Read an Excalidraw canvas from the workspace, or list the canvases that exist. '
      + 'Returns every node id, label, shape and position plus the arrows between them, so a later '
      + 'excalidraw_edit can name what it changes. Omit `name` to discover recently polling panels and configured image profiles, including GIF model compatibility. A polling panel may have no selection.',
    parameters: {
      name: { type: 'string', description: 'Canvas name without the .excalidraw extension.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          summary: { type: 'string', required: true },
          canvases: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string', required: true },
                elementCount: { type: 'integer', required: true },
                panelActive: { type: 'boolean' },
              },
            },
          },
          imageProfiles: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string', required: true },
                provider: { type: 'string', required: true },
                model: { type: 'string', required: true },
                gifModel: { type: 'boolean', required: true },
              },
            },
          },
          nodes: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                label: { type: 'string', required: true },
                x: { type: 'integer', required: true },
                y: { type: 'integer', required: true },
              },
            },
          },
          edges: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                from: { type: 'string', required: true },
                to: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.summary }],
    },
    async execute(args, exec) {
      const session = exec?.agent?.session?.id
      if (args.name === undefined || args.name.trim() === '') {
        const listed = await listCanvases(ctx, config, session)
        const canvases = listed.canvases.map(canvas => ({
          name: canvas.name,
          elementCount: canvas.elementCount,
          panelActive: isPanelActive(resolve(listed.root, canvas.path)),
        }))
        let imageProfiles = []
        let summary = canvases.length === 0
          ? `No saved canvases in this workspace.`
          : `Canvases in ${listed.folder}:\n${canvases.map(canvas => `- ${canvas.name} (${canvas.elementCount} elements)${canvas.panelActive ? ' [panel recently active]' : ''}`).join('\n')}`
        if (!canvases.some(canvas => canvas.panelActive)) {
          summary += '\nNo active panel. For a live selection request, stop here and ask for the source. Do not search files or use Computer Use. Explicit files, attachments and saved image IDs still work.'
        }
        try {
          const imgCfg = await publicImageConfig(config)
          imageProfiles = [
            ...(imgCfg.defaultBackend?.configured ? [imgCfg.defaultBackend] : []),
            ...(imgCfg.profiles ?? []).filter(p => p.configured),
          ].map(({ name, provider, model }) => ({
            name, provider, model: model ?? '', gifModel: supportsGif(provider, model),
          }))
          if (imageProfiles.length > 0) {
            const genTarget = imgCfg.resolvedRoles?.generate?.profile ?? 'default'
            const layerTarget = imgCfg.resolvedRoles?.layering?.profile ?? 'default'
            const lines = imageProfiles.map(p =>
              `- ${p.name}: ${p.provider}${p.model ? `/${p.model}` : ''}${p.gifModel ? ' [GIF model, access unverified]' : ''}`)
            summary += `\n\nImage Backends (roles: generate=${genTarget}, layering=${layerTarget}):\n${lines.join('\n')}`
          }
        } catch {
          // Best-effort backend summary.
        }
        if (imageProfiles.length === 0) summary += '\nNo configured image profiles found. Ask the user about host configuration. Do not inspect credentials.'
        return { summary, canvases, imageProfiles, nodes: [], edges: [] }
      }
      const target = resolveTarget(ctx, config, { name: args.name, session })
      const canvas = target.name
      const document = await readDocument(target.file)
      if (!document.exists) {
        return {
          summary: `Canvas "${canvas}" does not exist. Create it with excalidraw_draw.`,
          canvases: [],
          nodes: [],
          edges: [],
        }
      }
      const summary = summarize(document.scene)
      return {
        summary: formatSummary({ name: canvas, rev: document.rev }, summary),
        canvases: [{ name: canvas, elementCount: summary.elementCount }],
        nodes: summary.nodes.map(node => ({ id: node.id, label: node.label, x: node.x, y: node.y })),
        edges: summary.edges.map(edge => ({ from: edge.from ?? '', to: edge.to ?? '' })),
      }
    },
  })), 'dsh-excalidraw-canvas: read tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'excalidraw_draw',
    description:
      'Draw a diagram on an Excalidraw canvas in the DSH right sidebar. Give nodes with ids and labels plus '
      + 'arrows between those ids; the layout, sizing, and arrow attachment are computed automatically in the '
      + 'browser, so do not compute coordinates unless you want to place something precisely. '
      + '`mode: replace` (default) redraws the whole canvas, `merge` adds to what is there. '
      + 'The panel opens by itself and shows the result. '
      + 'Rules that keep the picture readable: never draw a retry loop (a cycle edge is routed around the '
      + 'outside and looks cramped) - end that branch in a node whose label states the action, such as '
      + '"提示：密码错误\\n返回重试"; use `diamond` only for a yes/no question, one short line, with '
      + 'width 320 and height 150; label branch arrows "是"/"否"; leave x/y out so the layout decides.',
    parameters: {
      name: { type: 'string', required: true, description: 'Canvas name, for example "checkout-architecture".' },
      title: { type: 'string', description: 'Optional centered heading drawn above the diagram.' },
      subtitle: { type: 'string', description: 'Optional muted subtitle centered below the title (e.g. "过去的问题 -> 新工作流 -> 最终效果").' },
      direction: { type: 'string', enum: ['TB', 'LR'], description: 'Flow or group direction: TB top-to-bottom (default, stacked bands) or LR left-to-right (side-by-side columns).' },
      mode: { type: 'string', enum: ['replace', 'merge'], description: 'replace clears the canvas first (default); merge keeps existing content.' },
      style: {
        type: 'string',
        enum: ['handdrawn', 'clean'],
        description: 'handdrawn (default) uses Excalidraw sketch lines (roughness 1), rounded cards, and the '
          + 'Excalifont + Xiaolai handwriting typeface for warm, approachable diagrams. Use clean (roughness 0, '
          + 'sans-serif, sharp corners) only when the user explicitly asks for a crisp straight-line diagram.',
      },
      layout: {
        type: 'string',
        enum: ['flow', 'tree', 'radial', 'timeline', 'matrix', 'sequence', 'er', 'swimlane', 'state', 'class', 'mindmap', 'quadrant', 'gantt', 'funnel', 'pyramid'],
        description: 'How to place the nodes: flow (default), tree, radial, timeline, matrix, sequence (participants + lifelines + notes/phases), '
          + 'er (entity table cards + crow\'s foot), swimlane (cross-functional role lanes + orthogonal elbows), state (start/end + bowed bidirectional arrows), '
          + 'class (3-compartment UML cards + native UML arrowheads), mindmap (XMind-style curved branches), quadrant (2x2 axes + scatter pills), '
          + 'gantt (section tracks + timeline bars + milestones), funnel (conversion trapezoids + callouts), pyramid (apex-to-base hierarchy + callouts).',
      },
      quadrants: {
        type: 'array',
        items: { type: 'string' },
        description: 'Quadrant layout only: up to 4 quadrant titles in order [Q1 top-right, Q2 top-left, Q3 bottom-left, Q4 bottom-right].',
      },
      xAxis: {
        type: 'array',
        items: { type: 'string' },
        description: 'Quadrant layout only: [lowLabel, highLabel] for the horizontal X axis.',
      },
      yAxis: {
        type: 'array',
        items: { type: 'string' },
        description: 'Quadrant layout only: [lowLabel, highLabel] for the vertical Y axis.',
      },
      ticks: {
        type: 'array',
        items: { type: 'string' },
        description: 'Gantt layout only: optional timeline header labels (e.g. ["W1", "W2", "W3", "W4", "W5", "W6"]).',
      },
      today: {
        type: 'string',
        description: 'Gantt layout only: optional vertical marker position (YYYY-MM-DD or number) showing current progress.',
      },
      todayLabel: {
        type: 'string',
        description: 'Gantt layout only: optional caption above the `today` marker line (defaults to "当前").',
      },
      phases: {
        type: 'array',
        description: 'Sequence layout only: soft pastel background frames wrapping contiguous steps in `edges` that '
          + 'carry matching `phase` ids, with the phase label shown cleanly at the top-left of each frame.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', required: true, description: 'Phase id referenced by `edges[].phase`.' },
            label: { type: 'string', required: true, description: 'Phase heading shown at top-left (e.g. "阶段1: 初始请求").' },
            color: {
              type: 'string',
              enum: ['tintRed', 'tintYellow', 'tintGreen', 'tintBlue', 'tintOrange', 'tintViolet', 'tintTeal', 'tintGray'],
              description: 'Soft background tint for the phase frame; defaults to tintGray.',
            },
          },
        },
      },
      columns: {
        type: 'integer',
        description: 'Grid width for layout "matrix"; defaults to the square root of the node count.',
      },
      groups: {
        type: 'array',
        description: 'Labelled tinted containers that hold nodes: with direction "TB" (default) bands stack vertically '
          + 'for layered architectures; with direction "LR" columns sit side-by-side of equal height for stage/comparison '
          + 'cards (e.g. Problem -> Workflow -> Result). Chips without an explicit color inherit a soft near-white fill '
          + 'with their container\'s border accent. The container and its chips share one Excalidraw group. An arrow may '
          + 'point at "<id>" or "group:<id>" to land on the container edge.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', required: true, description: 'Group id, referenced as "<id>" or "group:<id>" by arrows.' },
            label: { type: 'string', description: 'Centered heading shown at the top of the container.' },
            children: {
              type: 'array',
              items: { type: 'string' },
              description: 'Node ids inside the container, in reading order (may be omitted on a parent container that only holds nested child groups).',
            },
            parent: {
              type: 'string',
              description: 'Optional parent group id for 2-level nested architecture zones (e.g. a subnet inside a VPC).',
            },
            side: {
              type: 'string',
              enum: ['left', 'right'],
              description: 'Optional full-height spanning sidebar placed beside the main vertical band stack (e.g. Observability / Security).',
            },
            columns: {
              type: 'integer',
              description: 'Chips per row inside the container; defaults to one row in TB mode and 1 column in LR mode.',
            },
            width: {
              type: 'number',
              description: 'Explicit container width. In TB mode, every band shares the widest band\'s width unless pinned.',
            },
            color: {
              type: 'string',
              enum: ['tintRed', 'tintYellow', 'tintGreen', 'tintBlue', 'tintOrange', 'tintViolet', 'tintTeal', 'tintGray'],
              description: 'Soft pastel fill and border of the container; defaults to tintGray.',
            },
            x: { type: 'number', description: 'Explicit container x in scene coordinates.' },
            y: { type: 'number', description: 'Explicit container y in scene coordinates.' },
          },
        },
      },
      animate: {
        type: 'boolean',
        description: 'Write excalidraw-animate order metadata: title first, then one wave per rank, then the '
          + 'arrows. The canvas itself does not play it; it is for exporting through excalidraw-animate.',
      },
      animateDuration: {
        type: 'integer',
        description: 'Milliseconds each animated element takes to appear; default 500.',
      },
      nodes: { type: 'array', required: true, description: 'Boxes to draw.', items: nodeShape },
      edges: { type: 'array', description: 'Arrows between node ids.', items: edgeShape },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          applied: { type: 'boolean', required: true },
          summary: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.summary }],
    },
    async execute(args, exec) {
      const { name: canvas } = resolveTarget(ctx, config, { name: args.name, session: exec?.agent?.session?.id })
      // An arrow may point at a node or at a band, so both names are legal.
      const ids = new Set(args.nodes.map(node => node.id))
      for (const group of args.groups ?? []) {
        ids.add(group.id)
        ids.add(`group:${group.id}`)
      }
      for (const edge of args.edges ?? []) {
        if (!ids.has(edge.from) && !(args.mode === 'merge')) throw new Error(`edge references unknown node "${edge.from}"`)
        if (!ids.has(edge.to) && !(args.mode === 'merge')) throw new Error(`edge references unknown node "${edge.to}"`)
      }
      const outcome = await dispatch(canvas, {
        kind: 'draw',
        mode: args.mode ?? 'replace',
        direction: args.direction ?? (args.layout === 'er' || args.layout === 'swimlane' || args.layout === 'state' ? 'LR' : 'TB'),
        style: args.style ?? null,
        layout: args.layout ?? 'flow',
        ...(args.columns === undefined ? {} : { columns: args.columns }),
        ...((args.groups ?? []).length === 0 ? {} : { groups: args.groups }),
        ...((args.phases ?? []).length === 0 ? {} : { phases: args.phases }),
        ...(args.quadrants === undefined ? {} : { quadrants: args.quadrants }),
        ...(args.xAxis === undefined ? {} : { xAxis: args.xAxis }),
        ...(args.yAxis === undefined ? {} : { yAxis: args.yAxis }),
        ...(args.ticks === undefined ? {} : { ticks: args.ticks }),
        ...(args.today === undefined ? {} : { today: args.today }),
        ...(args.todayLabel === undefined ? {} : { todayLabel: args.todayLabel }),
        animate: args.animate === true,
        ...(args.animateDuration === undefined ? {} : { animateDuration: args.animateDuration }),
        title: args.title ?? null,
        subtitle: args.subtitle ?? null,
        nodes: args.nodes,
        edges: args.edges ?? [],
      }, config.applyTimeoutMs, exec?.agent?.session?.id)
      const nodes = outcome?.detail?.nodes ?? args.nodes.length
      const arrows = outcome?.detail?.arrows ?? (args.edges ?? []).length
      return describeOutcome(outcome, canvas, {
        done: `Drew ${nodes} nodes and ${arrows} arrows on canvas "${canvas}".`,
        failed: 'The open Excalidraw panel refused the operation',
        queued: `Queued the diagram for canvas "${canvas}"; it is drawn as soon as the Excalidraw panel is open.`,
      })
    },
  })), 'dsh-excalidraw-canvas: draw tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'excalidraw_mermaid',
    description:
      'Convert a Mermaid diagram into a hand-drawn Excalidraw diagram on the canvas. Supports all 8 major Mermaid '
      + 'diagram types: `flowchart`/`graph`, `sequenceDiagram`, `erDiagram`, `stateDiagram`/`stateDiagram-v2`, '
      + '`classDiagram`, `mindmap`, `quadrantChart`, and `gantt`. Parsed on the Host so unsupported types return a clear error.',
    parameters: {
      name: { type: 'string', required: true, description: 'Canvas name without the extension.' },
      mermaid: { type: 'string', required: true, description: 'The Mermaid source, code fences allowed.' },
      title: { type: 'string', description: 'Optional heading above the diagram.' },
      direction: {
        type: 'string',
        enum: ['TB', 'LR'],
        description: 'Override the direction written in the Mermaid header.',
      },
      layout: {
        type: 'string',
        enum: ['flow', 'tree', 'radial', 'timeline', 'matrix', 'sequence', 'er', 'swimlane', 'state', 'class', 'mindmap', 'quadrant', 'gantt', 'funnel', 'pyramid'],
        description: 'Placement strategy; automatically inferred from the Mermaid diagram type when omitted.',
      },
      columns: { type: 'integer', description: 'Grid width when layout is "matrix".' },
      style: {
        type: 'string',
        enum: ['handdrawn', 'clean'],
        description: 'Line style; handdrawn (default) gives the Excalidraw sketch look, clean uses straight lines.',
      },
      mode: {
        type: 'string',
        enum: ['replace', 'merge'],
        description: 'replace clears the canvas first (default); merge adds beside what is drawn.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          applied: { type: 'boolean', required: true },
          summary: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.summary }],
    },
    async execute(args, exec) {
      const parsed = parseMermaid(args.mermaid)
      const { name: canvas } = resolveTarget(ctx, config, { name: args.name, session: exec?.agent?.session?.id })
      const outcome = await dispatch(canvas, {
        kind: 'draw',
        mode: args.mode ?? 'replace',
        direction: args.direction ?? parsed.direction,
        style: args.style ?? null,
        layout: args.layout ?? parsed.layout ?? 'flow',
        ...(args.columns === undefined ? {} : { columns: args.columns }),
        ...((parsed.phases ?? []).length === 0 ? {} : { phases: parsed.phases }),
        ...(parsed.quadrants === undefined ? {} : { quadrants: parsed.quadrants }),
        ...(parsed.xAxis === undefined ? {} : { xAxis: parsed.xAxis }),
        ...(parsed.yAxis === undefined ? {} : { yAxis: parsed.yAxis }),
        animate: false,
        title: args.title ?? parsed.title ?? null,
        nodes: parsed.nodes,
        edges: parsed.edges,
      }, config.applyTimeoutMs, exec?.agent?.session?.id)
      const nodes = outcome?.detail?.nodes ?? parsed.nodes.length
      const arrows = outcome?.detail?.arrows ?? parsed.edges.length
      return describeOutcome(outcome, canvas, {
        done: `Read ${nodes} nodes and ${arrows} arrows from Mermaid onto canvas "${canvas}".`,
        failed: 'The open Excalidraw panel refused the operation',
        queued: `Queued the Mermaid diagram for canvas "${canvas}"; it is drawn as soon as the panel is open.`,
      })
    },
  })), 'dsh-excalidraw-canvas: mermaid tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'excalidraw_edit',
    description:
      'Change an existing Excalidraw canvas by element id: rename labels, move or resize nodes, recolor them, '
      + 'delete elements, or add nodes and arrows to what is already drawn. Read the canvas with '
      + 'excalidraw_read first to learn the ids. Rebuilding a label keeps its typeface and size unless fontSize '
      + 'is given, and reroute re-attaches every arrow after a resize.',
    parameters: {
      name: { type: 'string', required: true, description: 'Canvas name without the extension.' },
      style: {
        type: 'string',
        enum: ['clean', 'handdrawn'],
        description: 'Line style for the nodes and arrows this edit adds; existing elements keep their own.',
      },
      edits: {
        type: 'array',
        description: 'Per-element changes, matched by element id.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', required: true, description: 'Element or node id.' },
            label: { type: 'string', description: 'New text for the element.' },
            x: { type: 'number', description: 'New x position.' },
            y: { type: 'number', description: 'New y position.' },
            width: { type: 'number', description: 'New width.' },
            height: { type: 'number', description: 'New height.' },
            color: { type: 'string', enum: COLORS, description: 'New fill accent.' },
            fontSize: { type: 'number', description: 'New label font size.' },
          },
        },
      },
      remove: { type: 'array', description: 'Element ids to delete.', items: { type: 'string' } },
      addNodes: { type: 'array', description: 'Nodes to add, laid out beside the existing content.', items: nodeShape },
      addEdges: { type: 'array', description: 'Arrows to add between existing or added node ids.', items: edgeShape },
      reroute: {
        type: 'boolean',
        description: 'Recompute every arrow so it meets its shapes at the edge instead of running through the '
          + 'label. Use after moving or resizing shapes, and once on a canvas drawn before boundary attachment existed.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          applied: { type: 'boolean', required: true },
          summary: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.summary }],
    },
    async execute(args, exec) {
      const { name: canvas } = resolveTarget(ctx, config, { name: args.name, session: exec?.agent?.session?.id })
      const edits = args.edits ?? []
      const remove = args.remove ?? []
      const addNodes = args.addNodes ?? []
      const addEdges = args.addEdges ?? []
      const reroute = args.reroute === true
      if (edits.length + remove.length + addNodes.length + addEdges.length === 0 && !reroute) {
        return { applied: false, summary: 'Nothing to do: no edits, removals, or additions were given.' }
      }
      const outcome = await dispatch(canvas, {
        kind: 'edit',
        edits,
        remove,
        addNodes,
        addEdges,
        reroute,
        style: args.style ?? null,
      }, config.applyTimeoutMs, exec?.agent?.session?.id)
      const detail = outcome?.detail
      const changed = detail?.changed ?? edits.length
      const matched = detail?.matched ?? edits.length
      const removed = detail?.removed ?? remove.length
      const added = detail?.added ?? addNodes.length
      const missed = Math.max(0, edits.length - matched)
      const rerouted = detail?.rerouted
      return describeOutcome(outcome, canvas, {
        done: `Updated canvas "${canvas}": ${changed} changed, ${removed} removed, ${added} added`
          + (rerouted === undefined ? '' : `, ${rerouted} arrows re-attached to shape edges`)
          + (missed > 0 ? `; ${missed} edit(s) named an id that is not on the canvas.` : '.'),
        failed: 'The open Excalidraw panel refused the operation',
        queued: `Queued the changes for canvas "${canvas}"; they apply as soon as the Excalidraw panel is open.`,
      })
    },
  })), 'dsh-excalidraw-canvas: edit tool')

  const provenanceShape = {
    type: 'object',
    additionalProperties: false,
    properties: {
      prompt: { type: 'string', description: 'Prompt used to produce this image.' },
      backend: { type: 'string', description: 'Image Backend provider name (e.g. "gemini", "openai", "command", or external tool).' },
      model: { type: 'string', description: 'Model identifier.' },
      layerId: { type: 'string', description: 'Layer id such as "L1", "L2", or "Original".' },
      role: { type: 'string', description: 'Semantic role such as "background", "midground", "subject", or "foreground".' },
      z: { type: 'number', description: 'Depth Z value for layer ordering.' },
      sourceRef: { type: 'string', description: 'Reference image or source id.' },
      createdAt: { type: 'string', description: 'ISO timestamp.' },
    },
  }

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'excalidraw_add_images',
    description:
      'Place images - screenshots, photos, AI-generated artwork, or RGBA depth layers - on an Excalidraw Canvas. '
      + 'Reads bytes from workspace files or DSH conversation attachments and embeds them in scene.files so the Canvas '
      + 'stays self-contained. Supports row, grid, frames (one named Layer Frame per image plus optional zero-duplication '
      + 'stacked composite frame), stack, beside/replace targeting an existing element, explicit x/y, and customData Image Provenance.',
    parameters: {
      name: { type: 'string', required: true, description: 'Canvas name (without .excalidraw, or explicit .excalidraw.png/.excalidraw.svg).' },
      images: {
        type: 'array',
        required: true,
        description: 'Images to place, in reading or z-order.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            path: { type: 'string', description: 'png/jpeg/webp/gif file: workspace-relative or absolute.' },
            attachmentId: { type: 'string', description: 'Conversation attachment id ("sha256:..."), instead of a path.' },
            elementId: { type: 'string', description: 'Existing Canvas image element id (reuses its stored image bytes without re-reading disk).' },
            z: { type: 'number', description: 'Explicit Z-order for layout "layered_frame" (smaller = further back, e.g. 10 for background plate, 30 for foreground RGBA subject).' },
            label: { type: 'string', description: 'Optional Layer Frame title when layout is "frames".' },
            excludeFromComposite: { type: 'boolean', description: 'When true in "frames" layout (e.g. Original reference plate), omit from the stacked composite frame.' },
            provenance: provenanceShape,
          },
        },
      },
      texts: {
        type: 'array',
        description: 'For layout "layered_frame": native double-click-editable Excalidraw text layers interleaved by numeric `z` between background and foreground images (e.g. z=20 sits behind a z=30 foreground RGBA cutout for true 3D text-behind-subject posters!).',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            text: { type: 'string', required: true, description: 'Editable text content (use \\n for multi-line).' },
            z: { type: 'number', description: 'Z-order relative to images (e.g. z=20 between L1 z=10 background and L3 z=30 foreground cutout, or z=40 in front of foreground).' },
            xRatio: { type: 'number', description: 'Normalized horizontal anchor inside the Layer Frame (0..1, e.g. 0.5 for center).' },
            yRatio: { type: 'number', description: 'Normalized vertical top offset inside the Layer Frame (0..1, e.g. 0.14 for top headline).' },
            fontSize: { type: 'number', description: 'Font size in scene units (e.g. 72-110 for display headline, 18-26 for subtitle).' },
            fontFamily: { type: 'integer', description: 'Excalidraw font slot: 7 bold display (Smiley Sans CJK), 9 serif (Source Han Serif CJK), 6 clean sans, 5 hand, 3 mono.' },
            textAlign: { type: 'string', enum: ['left', 'center', 'right'], description: 'Horizontal text alignment (default "left").' },
            color: { type: 'string', description: 'Hex/CSS text color sampled from the artwork palette (default "#ffffff").' },
            opacity: { type: 'number', description: 'Opacity 0..100 (default 100).' },
            angle: { type: 'number', description: 'Rotation in radians (default 0).' },
            layerId: { type: 'string', description: 'Friendly layer id shown in the Frame Layers panel (e.g. "L2-Title").' },
          },
        },
      },
      layout: {
        type: 'string',
        enum: ['row', 'grid', 'frames', 'stack', 'layered_frame'],
        description: 'row (default), grid (wraps after columns), frames (one Layer Frame per image + composite), stack (identical coordinates), or layered_frame (ONE hybrid Layer Frame merging `images` + editable `texts` sorted by `z` for 3D text-behind-subject posters).',
      },
      includeComposite: {
        type: 'boolean',
        description: 'For layout "frames": append a rightmost composite Layer Frame stacking all layers via shared fileIds (default true when >1 image).',
      },
      compositeLabel: {
        type: 'string',
        description: 'Optional title for the composite Layer Frame (default "Composite").',
      },
      columns: { type: 'integer', description: 'Images per row for layout "grid", 1 to 6; default 3.' },
      height: { type: 'number', description: 'Shared height in canvas units, default 420; widths follow the aspect ratio.' },
      gap: { type: 'number', description: 'Space between images, frames, or grid rows; default 44.' },
      anchor: {
        type: 'string',
        enum: ['below', 'right', 'origin', 'beside', 'replace'],
        description: 'Where the block starts: below existing content (default), right, origin, beside targetId, or replace targetId.',
      },
      targetId: { type: 'string', description: 'Existing element id for anchor "beside" or "replace".' },
      targetIds: { type: 'array', items: { type: 'string' }, description: 'Multiple element ids whose combined bounding box anchors "beside" or "replace".' },
      x: { type: 'number', description: 'Optional explicit scene x coordinate.' },
      y: { type: 'number', description: 'Optional explicit scene y coordinate.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          applied: { type: 'boolean', required: true },
          summary: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.summary }],
    },
    async execute(args, exec) {
      const session = exec?.agent?.session?.id
      const target = resolveTarget(ctx, config, { name: args.name, session })
      const canvas = target.name
      const document = await readDocument(target.file)
      if (!document.exists) {
        return {
          applied: false,
          summary: `Canvas "${canvas}" does not exist yet. Draw it first with excalidraw_draw, then add images.`,
        }
      }

      const entries = args.images ?? []
      if (entries.length === 0) return { applied: false, summary: 'No images were given.' }
      const limit = 20 * 1024 * 1024
      const files = []
      const sizes = []
      let total = 0
      const hydratedDoc = entries.some(e => typeof e.elementId === 'string' && e.elementId !== '')
        ? await readDocument(target.file, { hydrate: true, preferOriginal: true })
        : document
      const sceneFiles = hydratedDoc.scene?.files ?? {}
      const sceneElements = hydratedDoc.scene?.elements ?? []
      for (const [index, entry] of entries.entries()) {
        let raw
        let sourceName = `image-${index + 1}`
        if (typeof entry.elementId === 'string' && entry.elementId !== '') {
          const el = sceneElements.find(item => item && !item.isDeleted && item.id === entry.elementId)
          const fileObj = el?.fileId ? sceneFiles[el.fileId] : null
          if (!fileObj?.dataURL) {
            return { applied: false, summary: `Cannot find stored image for elementId "${entry.elementId}" on canvas "${canvas}".` }
          }
          const b64 = String(fileObj.dataURL).split(',')[1] ?? ''
          raw = Buffer.from(b64, 'base64')
          sourceName = entry.elementId
        } else {
          let file = undefined
          if (typeof entry.attachmentId === 'string' && entry.attachmentId !== '') {
            file = await attachmentPath(entry.attachmentId)
            if (file === undefined) {
              return {
                applied: false,
                summary: `No stored image for attachment ${entry.attachmentId}. `
                  + 'Pass its file path as "path" instead.',
              }
            }
          } else if (typeof entry.path === 'string' && entry.path !== '') {
            file = resolve(target.root, entry.path)
          } else {
            return { applied: false, summary: `Image ${index + 1} needs a "path", "attachmentId", or "elementId".` }
          }
          sourceName = basename(file)
          try {
            raw = await readFile(file)
          } catch (error) {
            return { applied: false, summary: `Cannot read ${file}: ${error.message}` }
          }
        }
        if (raw.length > limit) {
          return { applied: false, summary: `${sourceName} is larger than 20 MB; use a smaller copy.` }
        }
        const mimeType = sniffImage(raw)
        if (mimeType === undefined) {
          return { applied: false, summary: `${sourceName} is not a png, jpeg, webp, or gif image.` }
        }
        const size = imageSize(raw, mimeType)
        if (size === undefined || size.width === 0 || size.height === 0) {
          return { applied: false, summary: `Cannot read the pixel size of ${sourceName}.` }
        }
        total += raw.length
        if (total > 40 * 1024 * 1024) {
          return { applied: false, summary: 'These images add up to more than 40 MB; add fewer, or smaller copies.' }
        }
        const fileId = `image:${randomUUID().slice(0, 8)}`
        files.push({ id: fileId, mimeType, dataURL: `data:${mimeType};base64,${raw.toString('base64')}`, created: Date.now() })
        sizes.push(size)
      }

      const live = (document.scene?.elements ?? []).filter(element => element.isDeleted !== true)
      const planned = planImagePlacements(live, files, sizes, entries, {
        layout: args.layout,
        texts: args.texts,
        anchor: args.anchor,
        targetId: args.targetId,
        targetIds: args.targetIds,
        x: args.x,
        y: args.y,
        height: args.height,
        gap: args.gap,
        columns: args.columns,
        includeComposite: args.includeComposite,
        compositeLabel: args.compositeLabel,
      })

      const outcome = await dispatch(canvas, {
        kind: 'images',
        files,
        placements: planned.placements,
        frames: planned.frames,
        removeIds: planned.removeIds,
      }, config.applyTimeoutMs, session)
      const textCount = Array.isArray(args.texts) ? args.texts.filter(t => t && typeof t.text === 'string' && t.text.trim() !== '').length : 0
      const layoutLabel = args.layout === 'layered_frame'
        ? `a hybrid Layer Frame (${files.length} image${files.length === 1 ? '' : 's'} + ${textCount} editable text layer${textCount === 1 ? '' : 's'})`
        : args.layout === 'frames'
          ? `${planned.frames.length} Layer Frames`
          : args.layout === 'stack'
            ? 'stacked layers'
            : args.layout === 'grid'
              ? `${Math.min(6, Math.max(1, Math.round(args.columns ?? 3)))}-column grid`
              : 'row'
      return describeOutcome(outcome, canvas, {
        done: `Placed ${files.length} image${files.length === 1 ? '' : 's'} on canvas "${canvas}" as ${layoutLabel}.`,
        failed: 'The open Excalidraw panel refused the operation',
        queued: `Queued ${files.length} images for canvas "${canvas}"; they appear when the panel is open.`,
      })
    },
  })), 'dsh-excalidraw-canvas: images tool')

  /** Expand an element id set with bound text labels and connectors between selected endpoints. */
  const expandScopedElements = (all, idSet) => {
    const wanted = new Set(idSet)
    for (const el of all) {
      if (el?.isDeleted !== true && el.type === 'text' && el.containerId && idSet.has(el.containerId)) {
        wanted.add(el.id)
      }
    }
    for (const el of all) {
      if (el?.isDeleted !== true && (el.type === 'arrow' || el.type === 'line')) {
        const from = el.startBinding?.elementId
        const to = el.endBinding?.elementId
        if (from && to && idSet.has(from) && idSet.has(to)) wanted.add(el.id)
      }
    }
    return all.filter(el => el?.isDeleted !== true && wanted.has(el.id))
  }

  /**
   * Capture a Selection Snapshot on demand: prefers the live open panel via
   * `/api/ops`, falling back to headless Chrome when explicit `elementIds` or
   * `frameId` are requested while the panel is closed.
   */
  const captureSelectionSnapshot = async (identity, options = {}) => {
    const scale = Math.min(4, Math.max(1, Math.round(options.scale ?? 2)))
    const elementIds = Array.isArray(options.elementIds) && options.elementIds.length > 0
      ? options.elementIds.map(String)
      : undefined
    const frameId = typeof options.frameId === 'string' && options.frameId.trim() !== ''
      ? options.frameId.trim()
      : undefined

    if (isPanelActive(identity.key)) {
      const id = enqueue(identity.key, { kind: 'snapshot', scale, elementIds, frameId })
      const outcome = await waitForApply(identity.key, [id], config.exportTimeoutMs)
      if (outcome.answered === true && outcome.applied === true && outcome.detail) {
        // An open panel can only snapshot what the user has selected. A scoped request
        // (explicit elementIds/frameId) must still fall through to the headless renderer
        // below, so shapes and freedraw strokes are referenceable and not just images.
        if (outcome.detail.empty === true && elementIds === undefined && frameId === undefined) {
          return { ok: true, empty: true, panelClosed: false, elements: [] }
        }
        if (outcome.detail.empty !== true && typeof outcome.detail.pngBase64 === 'string' && outcome.detail.pngBase64 !== '') {
          const bytes = Buffer.from(outcome.detail.pngBase64, 'base64')
          const dims = imageSize(bytes, 'image/png')
          return {
            ok: true,
            empty: false,
            bytes,
            mediaType: 'image/png',
            width: outcome.detail.width ?? dims?.width ?? 0,
            height: outcome.detail.height ?? dims?.height ?? 0,
            bounds: outcome.detail.bounds ?? null,
            elements: Array.isArray(outcome.detail.elements) ? outcome.detail.elements : [],
          }
        }
      }
      settle(identity.key, [id], { applied: false, detail: null })
    }

    if (elementIds === undefined && frameId === undefined) {
      return { ok: true, empty: true, panelClosed: true, elements: [] }
    }

    const document = await readDocument(identity.file)
    if (!document.exists || document.scene === null) {
      throw new Error(`canvas "${identity.name}" does not exist`)
    }
    const all = Array.isArray(document.scene.elements) ? document.scene.elements.filter(e => e?.isDeleted !== true) : []
    const requested = new Set()
    if (elementIds !== undefined) {
      for (const id of elementIds) requested.add(id)
    } else if (frameId !== undefined) {
      for (const el of all) {
        if (el.id === frameId || el.frameId === frameId) requested.add(el.id)
      }
    }
    const picked = expandScopedElements(all, requested)
    if (picked.length === 0) {
      return { ok: true, empty: true, panelClosed: true, elements: [] }
    }

    const labels = new Map()
    for (const el of picked) {
      if (el.type === 'text' && el.containerId) labels.set(el.containerId, el.originalText ?? el.text ?? '')
    }
    const elementSummaries = picked
      .filter(el => !(el.type === 'text' && el.containerId))
      .map(el => ({
        id: el.id,
        type: el.type,
        label: el.type === 'frame'
          ? (el.name ?? '')
          : (el.type === 'text' ? (el.originalText ?? el.text ?? '') : (labels.get(el.id) ?? '')),
        ...(el.customData?.dshImage ? { provenance: el.customData.dshImage } : {}),
      }))
    const bounds = picked.reduce((box, el) => ({
      minX: Math.min(box.minX, el.x ?? 0),
      minY: Math.min(box.minY, el.y ?? 0),
      maxX: Math.max(box.maxX, (el.x ?? 0) + (el.width ?? 0)),
      maxY: Math.max(box.maxY, (el.y ?? 0) + (el.height ?? 0)),
    }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity })

    const scopedFiles = {}
    const allFiles = document.scene.files ?? {}
    for (const el of picked) {
      if (el.type === 'image' && el.fileId && allFiles[el.fileId]) scopedFiles[el.fileId] = allFiles[el.fileId]
    }
    const hydratedScoped = await hydrateSceneFiles(
      { ...document.scene, elements: picked, files: scopedFiles },
      dirname(identity.file),
      { mode: 'inline' },
    )
    const rendered = await exportSceneHeadless({
      scene: hydratedScoped,
      format: 'png',
      scale,
      packageDir: PACKAGE_DIR,
      timeoutMs: config.exportTimeoutMs,
    })
    if (rendered.ok !== true) {
      return {
        ok: false,
        empty: false,
        reason: rendered.reason,
        elements: elementSummaries,
        bounds: Number.isFinite(bounds.minX) ? bounds : null,
      }
    }
    const dims = imageSize(rendered.bytes, 'image/png')
    return {
      ok: true,
      empty: false,
      bytes: rendered.bytes,
      mediaType: 'image/png',
      width: dims?.width ?? 0,
      height: dims?.height ?? 0,
      bounds: Number.isFinite(bounds.minX) ? bounds : null,
      elements: elementSummaries,
    }
  }

  /** Format a compact Selection Snapshot text digest for the agent. */
  const formatSnapshotDigest = (canvas, elements, bounds) => {
    const lines = [`Selection Snapshot of "${canvas}" (${elements.length} element${elements.length === 1 ? '' : 's'})`]
    if (bounds) {
      lines.push(`bounds: (${Math.round(bounds.minX)},${Math.round(bounds.minY)}) -> (${Math.round(bounds.maxX)},${Math.round(bounds.maxY)})`)
    }
    for (const el of elements) {
      const prov = el.provenance
        ? ` | provenance: ${[el.provenance.backend, el.provenance.model, el.provenance.layerId, el.provenance.prompt].filter(Boolean).join(' · ')}`
        : ''
      lines.push(`- ${el.id} [${el.type}] "${el.label ?? ''}"${prov}`)
    }
    return lines.join('\n')
  }

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'excalidraw_view_selection',
    description:
      'Capture a fresh Selection Snapshot (rendered PNG image + element/provenance summary) from a Canvas. '
      + 'For a live selection, use the canvas name from context or the sole recently active panel in excalidraw_read({}). Check the returned IDs before editing. '
      + 'Without a panel, rendering explicit elementIds/frameId requires headless Chrome. To edit one saved image, pass its elementId directly to excalidraw_generate_image.',
    parameters: {
      name: { type: 'string', required: true, description: 'Canvas name (without .excalidraw, or explicit .excalidraw.png/.excalidraw.svg).' },
      elementIds: { type: 'array', items: { type: 'string' }, description: 'Optional explicit element ids to snapshot instead of the current selection.' },
      frameId: { type: 'string', description: 'Optional Layer Frame id to snapshot.' },
      scale: { type: 'integer', description: 'PNG scale multiplier 1..4 (default 2).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          hasSnapshot: { type: 'boolean', required: true },
          selectedCount: { type: 'integer', required: true },
          digest: { type: 'string', required: true },
          snapshotPath: { type: 'string' },
          attachment: {
            type: 'object',
            additionalProperties: false,
            properties: {
              attachmentId: { type: 'string', required: true },
              mediaType: { type: 'string', required: true },
              bytes: { type: 'integer', required: true },
              width: { type: 'integer', required: true },
              height: { type: 'integer', required: true },
              name: { type: 'string' },
            },
          },
        },
      },
      render: (_args, value) => {
        if (value.attachment) {
          return [
            { type: 'text', text: `${value.digest}\nThe Selection Snapshot PNG is attached below.` },
            { type: 'image', attachment: value.attachment },
          ]
        }
        return [{ type: 'text', text: value.digest }]
      },
    },
    async execute(args, exec) {
      const session = exec?.agent?.session?.id
      const target = resolveTarget(ctx, config, { name: args.name, session })
      const snapshot = await captureSelectionSnapshot(target, {
        elementIds: args.elementIds,
        frameId: args.frameId,
        scale: args.scale,
      })

      if (snapshot.empty === true) {
        const scoped = args.elementIds?.length || args.frameId
        const msg = scoped
          ? `The requested elements or frame were not found on Canvas "${target.name}". Check their IDs with excalidraw_read.`
          : (snapshot.panelClosed
            ? `Canvas "${target.name}" has no open panel to read an active selection from.`
            : `Nothing is currently selected on Canvas "${target.name}".`)
            + ' STOP: ask the user to select the image or supply a path, attachmentId or image ID. Even a single image on the canvas is not a selection. Do not infer IDs, search files, use Computer Use or generate.'
        return { hasSnapshot: false, selectedCount: 0, digest: msg }
      }

      const digest = formatSnapshotDigest(target.name, snapshot.elements, snapshot.bounds)
      if (snapshot.ok !== true || !snapshot.bytes) {
        return {
          hasSnapshot: false,
          selectedCount: snapshot.elements.length,
          digest: `${digest}\nCould not render PNG (${snapshot.reason ?? 'unknown error'}).`,
        }
      }

      const attachments = ctx.get('attachments')
      if (attachments && typeof attachments.saveImage === 'function') {
        const ref = await attachments.saveImage({
          data: snapshot.bytes,
          mediaType: 'image/png',
          name: `${stripCanvasExt(target.name)}-selection.png`,
        })
        return {
          hasSnapshot: true,
          selectedCount: snapshot.elements.length,
          digest,
          attachment: {
            attachmentId: ref.attachmentId,
            mediaType: ref.mediaType,
            bytes: ref.bytes,
            width: ref.width,
            height: ref.height,
            ...(ref.name ? { name: ref.name } : {}),
          },
        }
      }

      const outFile = join(dirname(target.file), `${stripCanvasExt(target.name)}.selection.png`)
      await mkdir(dirname(outFile), { recursive: true })
      await writeFile(outFile, snapshot.bytes)
      return {
        hasSnapshot: true,
        selectedCount: snapshot.elements.length,
        digest: `${digest}\nSaved snapshot PNG to ${outFile}`,
        snapshotPath: outFile,
      }
    },
  })), 'dsh-excalidraw-canvas: view selection tool')

  /**
   * Resolve a generation reference (`"selection"`, `{ elementId }`, `{ path }`,
   * `{ attachmentId }`, or `{ dataBase64, mimeType }`) into `{ bytes, mimeType, sourceRef }`.
   */
  const resolveGenerationReference = async (target, reference) => {
    if (reference === undefined || reference === null || reference === '') return []
    const list = Array.isArray(reference) ? reference : [reference]
    const out = []
    for (const entry of list) {
      if (entry === 'selection' || entry?.selection === true) {
        const snap = await captureSelectionSnapshot(target, { scale: 2 })
        if (snap.empty || !snap.bytes) {
          throw new Error(`Cannot use "selection" as reference: no active selection on Canvas "${target.name}". Ask for an attachmentId, image path or saved image elementId. Do not use Computer Use.`)
        }
        out.push({ bytes: snap.bytes, mimeType: snap.mediaType ?? 'image/png', sourceRef: 'selection' })
        continue
      }
      if (typeof entry?.dataBase64 === 'string' && entry.dataBase64 !== '') {
        const bytes = Buffer.from(entry.dataBase64, 'base64')
        out.push({ bytes, mimeType: entry.mimeType ?? sniffImage(bytes) ?? 'image/png', sourceRef: entry.sourceRef ?? 'selection' })
        continue
      }
      if (Array.isArray(entry?.elementIds) && entry.elementIds.length > 0) {
        // A hand-drawn sketch is often several strokes; render them as ONE reference
        // image so the model sees the composition instead of loose fragments.
        const ids = entry.elementIds.map(String).filter(id => id !== '')
        if (ids.length === 0) throw new Error('Expected non-empty elementIds.')
        const snap = await captureSelectionSnapshot(target, { elementIds: ids, scale: 2 })
        if (snap.empty || !snap.bytes) {
          const why = snap.reason ? ` (${String(snap.reason)})` : ''
          throw new Error(`Cannot resolve reference elements ${ids.join(', ')} on Canvas "${target.name}".${why}`)
        }
        out.push({ bytes: snap.bytes, mimeType: snap.mediaType ?? 'image/png', sourceRef: `elements:${ids.join(',')}` })
        continue
      }
      if (typeof entry?.elementId === 'string' && entry.elementId !== '') {
        const doc = await readDocument(target.file)
        const el = (doc.scene?.elements ?? []).find(e => e?.isDeleted !== true && e.id === entry.elementId)
        const fileObj = el && el.type === 'image' && el.fileId ? doc.scene?.files?.[el.fileId] : null
        // Always prefer the untouched original binary in `.excalidraw-assets/` when sidecar-backed.
        const sidecarRef = fileObj?.originalAssetPath || fileObj?.assetPath
        if (sidecarRef) {
          const loaded = await readSidecarAsset(dirname(target.file), sidecarRef)
          if (loaded) {
            out.push({ bytes: loaded.buffer, mimeType: loaded.mimeType ?? sniffImage(loaded.buffer) ?? 'image/png', sourceRef: `element:${el.id}` })
            continue
          }
        }
        if (fileObj?.dataURL) {
          const b64 = String(fileObj.dataURL).split(',')[1] ?? ''
          const bytes = Buffer.from(b64, 'base64')
          out.push({ bytes, mimeType: fileObj.mimeType ?? sniffImage(bytes) ?? 'image/png', sourceRef: `element:${el.id}` })
        } else {
          const snap = await captureSelectionSnapshot(target, { elementIds: [entry.elementId], scale: 2 })
          if (snap.empty || !snap.bytes) {
            const why = snap.reason ? ` (${String(snap.reason)})` : ''
            throw new Error(`Cannot resolve reference element "${entry.elementId}" on Canvas "${target.name}": the element is not an image and its snapshot produced no pixels${why}.`)
          }
          out.push({ bytes: snap.bytes, mimeType: snap.mediaType ?? 'image/png', sourceRef: `element:${entry.elementId}` })
        }
        continue
      }
      if (typeof entry?.attachmentId === 'string' && entry.attachmentId !== '') {
        const file = await attachmentPath(entry.attachmentId)
        if (!file) throw new Error(`No stored image for attachment ${entry.attachmentId}.`)
        const raw = await readFile(file)
        const mimeType = sniffImage(raw)
        if (!mimeType) throw new Error(`Attachment ${entry.attachmentId} is not a supported raster image.`)
        out.push({ bytes: raw, mimeType, sourceRef: entry.attachmentId })
        continue
      }
      const rawPath = typeof entry === 'string' ? entry : entry?.path
      if (typeof rawPath === 'string' && rawPath !== '') {
        const file = resolve(target.root, rawPath)
        const raw = await readFile(file)
        const mimeType = sniffImage(raw)
        if (!mimeType) throw new Error(`${basename(file)} is not a supported raster image.`)
        out.push({ bytes: raw, mimeType, sourceRef: rawPath })
        continue
      }
      throw new Error('Invalid image reference. Provide a path, attachmentId, elementId or selection.')
    }
    return out
  }

  /**
   * Prompt recorded for a layer the decomposition returned but nobody described.
   * @param index - zero-based layer index in the response.
   * @returns the prompt text.
   */
  const buildLayerFallbackPrompt = index => (index === 0
    ? 'Inpainted opaque background plate from the layer decomposition request'
    : `Registered transparent layer ${index} from the layer decomposition request`)

  /**
   * Shared Host pipeline for `excalidraw_generate_image` and `POST /api/generate`.
   */
  const runGenerateOntoCanvas = async (args, session, options = {}) => {
    const signal = options.signal ?? null
    const target = resolveTarget(ctx, config, { name: args.name, path: args.path, session })
    const canvas = target.name

    const requestedMode = String(args.mode ?? '').toLowerCase()
    const items = Array.isArray(args.items) && args.items.length > 0
      ? args.items
      : (typeof args.prompt === 'string' && args.prompt.trim() !== ''
        ? [{
          prompt: args.prompt.trim(),
          label: args.label,
          layerId: args.layerId,
          role: args.role,
          z: args.z,
          aspectRatio: args.aspectRatio,
          transparent: args.transparent,
          size: args.size,
          quality: args.quality,
        }]
        : (requestedMode === 'upscale'
          ? [{
            prompt: `Upscale to ${String(args.imageSize ?? '4K').toUpperCase() === '2K' ? '2K' : '4K'}`,
            label: args.label,
            role: 'upscaled',
          }]
          : (requestedMode === 'svg_layering'
            ? [{
              prompt: '',
              label: args.label,
              role: 'svg_layering',
            }]
            : [])))

    const requiresGemini = ['decompose', 'segment', 'svg_layering', 'inpaint', 'upscale'].includes(requestedMode)
    const wantsTransparent = args.transparent === true || items.some(entry => entry?.transparent === true)
    const inferredRole = requiresGemini || wantsTransparent ? 'layering' : 'generate'

    let resolvedBackend
    try {
      resolvedBackend = await resolveImageBackend(config, {
        profile: args.profile ?? null,
        role: inferredRole,
        requiresGemini,
        preferAlpha: wantsTransparent,
      })
    } catch (error) {
      return { applied: false, status: 400, summary: String(error?.message ?? error), placed: [], failed: [] }
    }
    if (!resolvedBackend.configured) {
      return {
        applied: false,
        status: 400,
        summary: 'No Image Backend is configured. Ask the user to configure a provider in DSH Image settings or the host environment. Do not inspect credentials or use Computer Use.',
        placed: [],
        failed: [],
      }
    }

    if (items.length === 0) {
      return { applied: false, status: 400, summary: 'Provide either "prompt" or a non-empty "items" array.', placed: [], failed: [] }
    }

    if (requestedMode !== 'decompose' && requestedMode !== 'segment' && requestedMode !== 'upscale' && requestedMode !== 'svg_layering') {
      const missing = items.findIndex(entry => typeof entry?.prompt !== 'string' || entry.prompt.trim() === '')
      if (missing >= 0) {
        return { applied: false, status: 400, summary: `items[${missing}] has no "prompt"; only mode="decompose" accepts a layer "description" instead.`, placed: [], failed: [] }
      }
    }

    let references = []
    try {
      references = await resolveGenerationReference(target, args.reference)
    } catch (error) {
      return { applied: false, status: 400, summary: String(error?.message ?? error), placed: [], failed: [] }
    }

    const backend = resolvedBackend.backend
    const sourceRef = references.map(r => r.sourceRef).join(', ') || undefined
    const preparedItems = items.map(entry => ({
      ...entry,
      aspectRatio: entry.aspectRatio ?? args.aspectRatio,
      transparent: entry.transparent ?? args.transparent,
      size: entry.size ?? args.size,
      imageSize: entry.imageSize ?? args.imageSize,
      quality: entry.quality ?? args.quality,
      outputFormat: entry.outputFormat ?? args.outputFormat,
      frameCount: entry.frameCount ?? args.frameCount,
      frameDurationMs: entry.frameDurationMs ?? args.frameDurationMs,
    }))
    for (const item of preparedItems) {
      if (item.outputFormat !== 'gif') continue
      if (!item.size && !item.aspectRatio && references.length === 1) {
        const [source] = references
        item.aspectRatio = gifReferenceRatio(readImageDimensions(source.bytes, source.mimeType))
      }
      const error = requiresGemini || args.mask
        ? 'GIF supports ordinary generation and reference edits only.'
        : gifError(backend, item)
      if (error) return { applied: false, status: 400, summary: error, placed: [], failed: [] }
    }

    // `mode: "decompose"` uses the model's own layer decomposition: one request
    // returns 3-6 registered full-canvas layers, so no layer is re-composed on
    // its own. Generating them separately is what enlarged the subject.
    const mode = String(args.mode ?? '').toLowerCase()
    const decomposeMode = mode === 'decompose'
    const segmentMode = mode === 'segment'
    const upscaleMode = mode === 'upscale'
    const svgLayeringMode = mode === 'svg_layering'
    const inpaintMode = mode === 'inpaint'

    // Publish an in-flight placeholder job on Host so any open Canvas panel
    // (including Agent-triggered generations) immediately shows a live loading
    // card in the planned spot and removes it atomically when finished.
    const hostJobId = `job-${randomUUID().slice(0, 10)}`
    const clientJobId = typeof args.clientJobId === 'string' && args.clientJobId.trim() !== '' ? args.clientJobId.trim() : null
    const initialAnchor = resolvePlacementAnchor({
      anchor: args.anchor,
      targetId: args.targetId,
      targetIds: args.targetIds,
      reference: args.reference,
    })
    const initialDoc = await readDocument(target.file)
    const initialLive = (initialDoc.scene?.elements ?? []).filter(el => el && el.isDeleted !== true)
    const existingForCanvas = [...pendingGenerationJobs.values()].filter(job => job.canvasKey === target.key)
    const computedRect = computePlaceholderRect({
      elements: initialLive,
      targetIds: initialAnchor.targetIds,
      anchor: initialAnchor.anchor,
      aspectRatio: args.aspectRatio ?? preparedItems[0]?.aspectRatio ?? '',
      mode: mode || 'single',
      existingJobs: existingForCanvas,
      gap: args.gap,
      defaultHeight: args.height,
    })
    const placeholderRect = Number.isFinite(args.x) && Number.isFinite(args.y)
      ? {
        x: args.x,
        y: args.y,
        width: computedRect.width,
        height: Number.isFinite(args.height) ? args.height : computedRect.height,
      }
      : computedRect

    const effectiveMode = svgLayeringMode
      ? 'svg_layering'
      : inpaintMode
        ? 'inpaint'
        : upscaleMode
          ? 'upscale'
          : decomposeMode
            ? 'decompose'
            : segmentMode
              ? 'segment'
              : (preparedItems.length > 1 ? 'layers' : 'single')

    pendingGenerationJobs.set(hostJobId, {
      id: hostJobId,
      clientJobId,
      canvasKey: target.key,
      source: clientJobId ? 'panel' : 'agent',
      mode: preparedItems[0]?.outputFormat === 'gif' ? 'gif' : effectiveMode,
      profile: resolvedBackend.profile ?? null,
      provider: backend.provider || null,
      imageSize: args.imageSize ?? null,
      prompt: String(args.prompt ?? preparedItems[0]?.prompt ?? preparedItems[0]?.description ?? '').trim().slice(0, 180),
      layerCount: preparedItems.length > 1 ? preparedItems.length : 1,
      anchor: initialAnchor.anchor,
      targetIds: initialAnchor.targetIds,
      rect: placeholderRect,
      status: 'running',
      startedAt: Date.now(),
    })

    try {
      return await executeGenerateOntoCanvas({
        args,
        session,
        signal,
        target,
        canvas,
        backend,
        resolvedBackend,
        references,
        sourceRef,
        preparedItems,
        clientJobId,
        decomposeMode,
        segmentMode,
        upscaleMode,
        svgLayeringMode,
        inpaintMode,
      })
    } finally {
      pendingGenerationJobs.delete(hostJobId)
    }
  }

  const executeGenerateOntoCanvas = async ({
    args,
    session,
    signal,
    target,
    canvas,
    backend,
    resolvedBackend,
    references,
    sourceRef,
    preparedItems,
    clientJobId,
    decomposeMode,
    segmentMode,
    upscaleMode,
    svgLayeringMode,
    inpaintMode,
  }) => {
    if (svgLayeringMode) {
      const svgPrompt = typeof args.prompt === 'string' && args.prompt.trim() !== ''
        ? args.prompt.trim()
        : (typeof preparedItems[0]?.prompt === 'string' ? preparedItems[0].prompt.trim() : '')
      if (svgPrompt === '' && references.length === 0) {
        return { applied: false, status: 400, summary: 'Layered SVG requires a prompt or a reference image.', placed: [], failed: [] }
      }
      // Preserve exact reference aspect ratio when converting an existing image so the model never squashes to 1:1.
      let effectiveAspectRatio = typeof args.aspectRatio === 'string' && args.aspectRatio.trim() !== ''
        ? args.aspectRatio.trim()
        : undefined
      if (!effectiveAspectRatio && references.length > 0) {
        const refMime = references[0].mimeType || sniffImage(references[0].bytes)
        const refDims = refMime ? imageSize(references[0].bytes, refMime) : undefined
        if (refDims) effectiveAspectRatio = inferGeminiAspectRatio(refDims.width, refDims.height)
      }
      const generated = await generateLayeredSvg({
        backend,
        prompt: svgPrompt,
        references,
        aspectRatio: effectiveAspectRatio,
        imageSize: args.imageSize || '2K',
        thinkingLevel: args.thinkingLevel,
        timeoutMs: config.exportTimeoutMs,
        signal,
      })
      if (signal?.aborted) {
        return { applied: false, status: 499, summary: 'Generation cancelled.', placed: [], failed: [] }
      }
      if (generated.ok !== true) {
        return {
          applied: false,
          status: generated.status || 502,
          summary: `Layered SVG generation failed (${generated.error ?? 'unknown error'}). Canvas "${canvas}" was not changed.`,
          placed: [],
          failed: [{ index: 0, prompt: svgPrompt, error: generated.error ?? 'svg_layering failed', status: generated.status ?? 0 }],
        }
      }

      let parsedSvg
      try {
        parsedSvg = parseSvgToLayers(generated.svgBytes)
      } catch (error) {
        return {
          applied: false,
          status: 502,
          summary: `Failed to parse Layered SVG (${String(error?.message ?? error)}). Canvas "${canvas}" was not changed.`,
          placed: [],
          failed: [{ index: 0, prompt: svgPrompt, error: String(error?.message ?? error), status: 502 }],
        }
      }

      // Persist untouched raw `.svg` into `.excalidraw-assets/` for 1-click Figma/Illustrator download.
      const savedRawSvg = await writeSidecarAsset(dirname(target.file), generated.svgBytes, 'image/svg+xml')
      const sourceSvgAsset = {
        assetPath: savedRawSvg.assetPath,
        filename: savedRawSvg.filename,
        viewBox: parsedSvg.viewBox,
      }

      const doc = await readDocument(target.file)
      const live = (doc.scene?.elements ?? []).filter(element => element?.isDeleted !== true)
      const placementTarget = resolvePlacementAnchor({
        anchor: args.anchor,
        targetId: args.targetId,
        targetIds: args.targetIds,
        reference: args.reference,
      })
      const targetElements = placementTarget.targetIds.length > 0
        ? live.filter(el => placementTarget.targetIds.includes(el.id))
        : []
      const targetBox = targetElements.length > 0
        ? (() => {
          const b = targetElements.reduce((acc, el) => ({
            minX: Math.min(acc.minX, el.x ?? 0),
            minY: Math.min(acc.minY, el.y ?? 0),
            maxX: Math.max(acc.maxX, (el.x ?? 0) + (el.width ?? 0)),
            maxY: Math.max(acc.maxY, (el.y ?? 0) + (el.height ?? 0)),
          }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity })
          return { x: b.minX, y: b.minY, width: Math.max(1, b.maxX - b.minX), height: Math.max(1, b.maxY - b.minY) }
        })()
        : null
      const bounds = live.reduce((b, el) => ({
        minX: Math.min(b.minX, el.x ?? 0),
        minY: Math.min(b.minY, el.y ?? 0),
        maxX: Math.max(b.maxX, (el.x ?? 0) + (el.width ?? 0)),
        maxY: Math.max(b.maxY, (el.y ?? 0) + (el.height ?? 0)),
      }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity })
      const hasContent = Number.isFinite(bounds.minX)

      const vbAspect = parsedSvg.viewBox.width / Math.max(1, parsedSvg.viewBox.height)
      const defaultDisplayHeight = targetBox !== null && (placementTarget.anchor === 'replace' || placementTarget.anchor === 'beside')
        ? Math.round(targetBox.height)
        : (vbAspect >= 1 ? Math.round(760 / vbAspect) : 760)
      const displayHeight = Math.min(1200, Math.max(180, Math.round(args.height ?? defaultDisplayHeight)))
      const displayWidth = Math.round(displayHeight * vbAspect * 100) / 100
      const gap = Math.min(400, Math.max(4, Math.round(args.gap ?? 44)))
      const includePreview = args.includePreview === true && Boolean(generated.previewBytes)
      const totalBlockWidth = includePreview ? displayWidth * 2 + gap : displayWidth
      const origin = resolveBlockOrigin({
        anchor: placementTarget.anchor,
        bounds,
        hasContent,
        targetBox,
        blockWidth: totalBlockWidth,
        blockHeight: displayHeight,
        gap,
        x: args.x,
        y: args.y,
      })

      const frameName = typeof args.label === 'string' && args.label.trim() !== ''
        ? args.label.trim()
        : (svgPrompt !== '' ? svgPrompt.slice(0, 28) : 'Editable Layers (SVG)')
      const svgPlan = buildLayeredSvgPlacements({
        parsed: parsedSvg,
        origin,
        displayHeight,
        frameName,
        sourceSvgAsset,
        previewBytes: generated.previewBytes,
        previewMimeType: generated.previewMimeType,
        includePreview,
        gap,
        provenance: {
          prompt: svgPrompt,
          ...(resolvedBackend?.profile ? { profile: resolvedBackend.profile } : {}),
          backend: 'gemini',
          model: generated.model ?? backend.model,
          ...(sourceRef ? { sourceRef } : {}),
        },
      })
      const removeIds = placementTarget.anchor === 'replace' && targetElements.length > 0
        ? targetElements.map(el => el.id)
        : []

      const dispatchOutcome = await dispatch(target, {
        kind: 'images',
        ...(clientJobId ? { clientJobId } : {}),
        files: svgPlan.files,
        placements: svgPlan.placements,
        frames: svgPlan.frames,
        removeIds,
      }, config.applyTimeoutMs, session)

      const svgPath = join(dirname(target.path), savedRawSvg.assetPath).replace(/\\/g, '/')
      const texts = parsedSvg.layers.filter(l => l.kind === 'text')
      const textCount = texts.filter(l => l.opacity > 0 && l.text.trim()).length
      const visualCount = parsedSvg.layers.length - texts.length
      const profileNote = resolvedBackend?.profile
        ? ` via profile "${resolvedBackend.profile}" (gemini/${generated.model ?? backend.model})`
        : ''
      const desc = describeOutcome(dispatchOutcome, canvas, {
        done: `Generated Layered SVG on canvas "${canvas}" inside Layer Frame "${frameName}"${profileNote} (${visualCount} visual slice${visualCount === 1 ? '' : 's'} + ${textCount} editable text layer${textCount === 1 ? '' : 's'}; raw SVG saved at ${svgPath}).`,
        failed: 'The open Excalidraw panel refused the Layered SVG placement',
        queued: `Generated Layered SVG (${parsedSvg.layers.length} layers) and queued placement for canvas "${canvas}".`,
      })
      return {
        applied: desc.applied,
        summary: desc.summary,
        editableTextCount: textCount,
        canvasName: target.name,
        canvasPath: target.path,
        placed: [{
          index: 0,
          path: svgPath,
          fileId: svgPlan.files[0]?.id ?? savedRawSvg.fileId,
          elementId: svgPlan.frameId,
          frameId: svgPlan.frameId,
          layerId: 'LayeredSVG',
          width: Math.round(svgPlan.frameWidth),
          height: Math.round(svgPlan.frameHeight),
          ...(resolvedBackend?.profile ? { profile: resolvedBackend.profile } : {}),
          backend: 'gemini',
          model: generated.model ?? backend.model,
        }],
        failed: [],
      }
    }

    let batchOutcomes
    if (inpaintMode) {
      if (references.length === 0) {
        return { applied: false, status: 400, summary: 'Hard mask inpainting needs a base reference image.', placed: [], failed: [] }
      }
      let maskRefs = []
      try {
        maskRefs = await resolveGenerationReference(target, args.mask)
      } catch (error) {
        return { applied: false, status: 400, summary: String(error?.message ?? error), placed: [], failed: [] }
      }
      if (maskRefs.length === 0) {
        return { applied: false, status: 400, summary: 'Hard mask inpainting needs a binary mask PNG (`mask`).', placed: [], failed: [] }
      }
      const inpainted = await inpaintWithMask({
        backend,
        baseImage: references[0],
        maskImage: maskRefs[0],
        prompt: preparedItems[0]?.prompt ?? args.prompt,
        aspectRatio: args.aspectRatio,
        imageSize: args.imageSize,
        timeoutMs: config.exportTimeoutMs,
        signal,
      })
      batchOutcomes = [{ index: 0, item: preparedItems[0], ...inpainted }]
    } else if (upscaleMode) {
      if (references.length === 0) {
        return { applied: false, status: 400, summary: 'Image upscale needs a reference image (e.g. reference: { elementId }).', placed: [], failed: [] }
      }
      const tier = String(args.imageSize ?? '4K').toUpperCase() === '2K' ? '2K' : '4K'
      const upscaled = await upscaleImage({
        backend,
        reference: references[0],
        imageSize: tier,
        prompt: typeof args.prompt === 'string' ? args.prompt : undefined,
        timeoutMs: config.exportTimeoutMs,
        signal,
      })
      batchOutcomes = [{ index: 0, item: preparedItems[0], ...upscaled }]
    } else if (segmentMode) {
      // One segmentation call per object: the model keeps the source pixels, so
      // the cutouts stack back onto the plate at their original position and
      // scale. Decomposition re-imagines each layer, which is what moved them.
      const specs = preparedItems
      const cap = clampConcurrency(args.concurrency ?? resolvedBackend.concurrency)
      const outcomes = []
      for (let offset = 0; offset < specs.length; offset += cap) {
        if (signal?.aborted) break
        const chunk = specs.slice(offset, offset + cap)
        const chunkResults = await Promise.all(chunk.map(async (item, idx) => {
          const description = item.description ?? item.prompt ?? item.label
          const result = await segmentImage({
            backend,
            description,
            references,
            aspectRatio: item.aspectRatio ?? args.aspectRatio,
            imageSize: args.imageSize,
            timeoutMs: config.exportTimeoutMs,
            signal,
          })
          return { index: offset + idx, item, ...result }
        }))
        outcomes.push(...chunkResults)
        // Fail fast on a rate limit: the remaining objects are skipped, not retried.
        if (chunkResults.some(entry => entry.ok !== true && entry.rateLimited === true)) break
      }
      batchOutcomes = outcomes
    } else if (decomposeMode) {
      const layerSpecs = preparedItems.map((item, index) => ({
        ...item,
        description: item.description ?? item.prompt,
        label: item.label ?? item.layerId ?? `Layer ${index + 1}`,
        layerId: item.layerId ?? `L${index + 1}`,
        role: item.role ?? (index === 0 ? 'background' : 'layer'),
        z: typeof item.z === 'number' ? item.z : index + 1,
        transparent: item.transparent ?? index > 0,
      }))
      const decomposed = await decomposeImage({
        backend,
        layers: layerSpecs,
        references,
        aspectRatio: args.aspectRatio ?? layerSpecs[0]?.aspectRatio,
        imageSize: args.imageSize,
        thinkingLevel: args.thinkingLevel,
        intro: typeof args.prompt === 'string' ? args.prompt : undefined,
        timeoutMs: config.exportTimeoutMs,
        signal,
      })
      if (decomposed.ok !== true) {
        return {
          applied: false,
          status: decomposed.status || 502,
          summary: `Layer decomposition failed (${decomposed.error ?? 'unknown error'}). Canvas "${canvas}" was not changed.`,
          placed: [],
          failed: [{
            index: 0,
            prompt: typeof args.prompt === 'string' ? args.prompt : '',
            error: decomposed.error ?? 'decomposition failed',
            status: decomposed.status ?? 0,
          }],
        }
      }
      // The response is in z order: layer 0 is the opaque plate. Extra images
      // beyond the described layers keep their arrival order and get an id.
      const specs = layerSpecs.length > 0 ? layerSpecs : []
      const width = Math.max(specs.length, decomposed.images.length)
      batchOutcomes = decomposed.images.map((image, index) => {
        const spec = specs[index] ?? {
          prompt: buildLayerFallbackPrompt(index),
          description: buildLayerFallbackPrompt(index),
          label: `Layer ${index + 1}`,
          layerId: `L${index + 1}`,
          role: index === 0 ? 'background' : 'layer',
          z: index + 1,
          transparent: index > 0,
        }
        return {
          index,
          item: spec,
          ok: true,
          bytes: image.bytes,
          mimeType: image.mimeType,
          provider: backend.provider,
          model: decomposed.model ?? backend.model,
        }
      }).slice(0, width)
    } else {
      batchOutcomes = await generateImagesBatch({
        backend,
        items: preparedItems,
        references,
        concurrency: args.concurrency ?? resolvedBackend.concurrency,
        signal,
      })
    }
    if (signal?.aborted) {
      return { applied: false, status: 499, summary: 'Generation cancelled.', placed: [], failed: [] }
    }

    const generatedFiles = []
    const generatedSizes = []
    const metadataList = []
    const placedSummary = []
    const animationReports = []
    const failedSummary = []
    const exportedLayers = []

    const placementLayout = args.placement ?? args.layout ?? 'row'
    const composition = decomposeMode || segmentMode || ['frames', 'stack'].includes(placementLayout)
      ? randomUUID() : null
    let originalOffset = 0
    if (args.includeOriginal === true && placementLayout === 'frames' && references.length > 0) {
      const ref0 = references[0]
      const mimeType = ref0.mimeType || sniffImage(ref0.bytes) || 'image/png'
      const dims = imageSize(ref0.bytes, mimeType) ?? { width: 1024, height: 1024 }
      const fileId = `image:${randomUUID().slice(0, 8)}`
      generatedFiles.push({
        id: fileId,
        mimeType,
        dataURL: `data:${mimeType};base64,${ref0.bytes.toString('base64')}`,
        created: Date.now(),
      })
      generatedSizes.push(dims)
      metadataList.push({
        label: 'Original',
        excludeFromComposite: true,
        provenance: {
          layerId: 'Original',
          role: 'original',
          ...(sourceRef ? { sourceRef } : {}),
          createdAt: new Date().toISOString(),
        },
      })
      originalOffset = 1
    }

    for (const outcome of batchOutcomes) {
      const { index, item } = outcome
      if (!outcome.ok || !outcome.bytes) {
        failedSummary.push({
          index,
          layerId: item.layerId ?? null,
          prompt: item.prompt,
          error: outcome.error ?? 'generation failed',
          status: outcome.status ?? 0,
        })
        continue
      }
      const mimeType = outcome.mimeType || sniffImage(outcome.bytes) || 'image/png'
      const dims = imageSize(outcome.bytes, mimeType) ?? { width: 1024, height: 1024 }
      const fileId = `image:${randomUUID().slice(0, 8)}`
      generatedFiles.push({
        id: fileId,
        mimeType,
        dataURL: `data:${mimeType};base64,${outcome.bytes.toString('base64')}`,
        created: Date.now(),
      })
      generatedSizes.push(dims)
      const provenance = {
        ...(composition ? { composition, compositionPrompt: args.prompt } : {}),
        ...(args.galleryCase ? { galleryCase:args.galleryCase } : {}),
        prompt: item.prompt ?? item.description,
        ...(resolvedBackend?.profile ? { profile: resolvedBackend.profile } : {}),
        backend: outcome.provider ?? backend.provider,
        model: outcome.model ?? backend.model,
        ...(item.layerId ? { layerId: item.layerId } : {}),
        ...(item.role ? { role: item.role } : {}),
        ...(typeof item.z === 'number' ? { z: item.z } : {}),
        ...(sourceRef ? { sourceRef } : {}),
        createdAt: new Date().toISOString(),
      }
      metadataList.push({ label: item.label ?? item.layerId, provenance })
      if (mimeType === 'image/gif') {
        const info = gifInfo(outcome.bytes)
        if (info) {
          const repeat = info.loops === 0 ? 'infinite loop' : info.loops === undefined ? 'no loop extension' : 'loop count ' + info.loops
          animationReports.push(`GIF item ${index}: ${dims.width}×${dims.height}, ${info.frames} frames, ${info.durationMs} ms per cycle, ${repeat}.`)
        }
      }
      placedSummary.push({
        index,
        fileId,
        layerId: item.layerId ?? null,
        width: dims.width,
        height: dims.height,
        ...(provenance.profile ? { profile: provenance.profile } : {}),
        backend: provenance.backend,
        model: provenance.model,
      })
      exportedLayers.push({
        layerId: item.layerId || `L${index + 1}`,
        extension: mimeType === 'image/gif' ? 'gif' : 'png',
        bytes: outcome.bytes,
      })
    }

    if (placedSummary.length === 0) {
      const firstErr = failedSummary[0]?.error ?? 'image generation failed'
      return {
        applied: false,
        status: failedSummary[0]?.status || 502,
        summary: `Image generation failed (${firstErr}). Canvas "${canvas}" was not changed.`,
        placed: [],
        failed: failedSummary,
      }
    }

    // Optional handoff directory compatible with banana3-25d-parallax (layers/L1..LN.png + prompts.json).
    let exportedDirPath = null
    if (typeof args.exportDir === 'string' && args.exportDir.trim() !== '') {
      const rawDir = args.exportDir.trim().replace(/\\/g, '/')
      if (rawDir.split('/').includes('..')) {
        throw new HttpError(400, 'exportDir may not climb out of the workspace')
      }
      const absExportDir = resolve(target.root, rawDir)
      if (absExportDir !== target.root && !absExportDir.startsWith(target.root + sep)) {
        throw new HttpError(400, 'exportDir leaves the workspace')
      }
      const layersDir = join(absExportDir, 'layers')
      await mkdir(layersDir, { recursive: true })
      for (const layer of exportedLayers) {
        const safeId = String(layer.layerId).replace(/[^A-Za-z0-9._-]/g, '_')
        await writeFile(join(layersDir, `${safeId}.${layer.extension}`), layer.bytes)
      }
      const promptsManifest = {
        generatedAt: new Date().toISOString(),
        backend: backend.provider,
        model: backend.model,
        layers: preparedItems.map((item, idx) => ({
          id: item.layerId || `L${idx + 1}`,
          name: item.label || item.layerId || `Layer ${idx + 1}`,
          role: item.role ?? (idx === 0 ? 'background' : 'layer'),
          // 1 = the background plate, matching the order the layers were laid out in.
          z: typeof item.z === 'number' ? item.z : idx + 1,
          transparent: item.transparent ?? (idx > 0),
          prompt: item.prompt,
        })),
      }
      await writeFile(join(absExportDir, 'prompts.json'), `${JSON.stringify(promptsManifest, null, 2)}\n`, 'utf8')
      exportedDirPath = absExportDir
    }

    const doc = await readDocument(target.file)
    const live = (doc.scene?.elements ?? []).filter(element => element?.isDeleted !== true)
    // A generated image belongs next to the image it was derived from, so the
    // reference element doubles as the placement target when none was named.
    const placementTarget = resolvePlacementAnchor({
      anchor: args.anchor,
      targetId: args.targetId,
      targetIds: args.targetIds,
      reference: args.reference,
    })
    const planned = planImagePlacements(live, generatedFiles, generatedSizes, metadataList, {
      layout: placementLayout,
      anchor: placementTarget.anchor,
      targetIds: placementTarget.targetIds,
      x: args.x,
      y: args.y,
      height: args.height,
      gap: args.gap,
      columns: args.columns,
      includeComposite: args.includeComposite,
      compositeLabel: args.compositeLabel,
    })

    const removeIds = [...planned.removeIds]
    if (placementTarget.anchor === 'replace' && Array.isArray(args.removeMaskIds)) {
      for (const maskId of args.removeMaskIds) {
        const cleanId = String(maskId ?? '')
        if (cleanId !== '' && !removeIds.includes(cleanId)) removeIds.push(cleanId)
      }
    }

    const dispatchOutcome = await dispatch(target, {
      kind: 'images',
      ...(clientJobId ? { clientJobId } : {}),
      files: generatedFiles,
      placements: planned.placements,
      frames: planned.frames,
      removeIds,
    }, config.applyTimeoutMs, session)

    // A live panel saves the revision itself. Recover the original paths
    // after its ACK for agent callers, without hydrating image bytes.
    let writtenFiles = dispatchOutcome.writtenFiles
    if (!clientJobId && dispatchOutcome.applied && !writtenFiles) {
      const saved = await readDocument(target.file).catch(() => null)
      writtenFiles = saved?.scene?.files
    }
    const originalPath = fileId => {
      const entry = writtenFiles?.[fileId]
      const asset = resolveAssetFilePath(dirname(target.file), entry?.originalAssetPath || entry?.assetPath)
      return asset ? join(dirname(target.path), asset.assetPath).replace(/\\/g, '/') : undefined
    }
    const placedWithIds = placedSummary.map((item, idx) => ({
      path: originalPath(item.fileId),
      ...item,
      elementId: planned.placements[idx + originalOffset]?.id ?? null,
      frameId: planned.placements[idx + originalOffset]?.frameId ?? null,
    }))

    const arkAlphaNotice = backend.provider === 'ark' && preparedItems.some(entry => entry?.transparent === true)
      ? ' Note: Volcengine Ark / Seedream does not produce native transparent alpha PNGs; use a Gemini (Nano Banana) profile for true RGBA transparency.'
      : ''
    const profileTag = resolvedBackend?.profile ? `profile "${resolvedBackend.profile}" (` : ''
    const profileClose = resolvedBackend?.profile ? ')' : ''
    const desc = describeOutcome(dispatchOutcome, canvas, {
      done: `Generated and placed ${placedSummary.length} image${placedSummary.length === 1 ? '' : 's'} on canvas "${canvas}" via ${profileTag}${backend.provider}/${backend.model}${profileClose}`
        + (exportedDirPath ? ` (layers & prompts.json exported to ${args.exportDir})` : '')
        + (failedSummary.length > 0 ? ` (${failedSummary.length} failed/skipped).` : '.')
        + arkAlphaNotice,
      failed: 'The open Excalidraw panel refused the image placement',
      queued: `Generated ${placedSummary.length} image(s) and queued placement for canvas "${canvas}".`,
    })
    // A refused placement is usually a payload problem, and the bytes are often
    // already on disk: say so instead of leaving the caller with a bare "null".
    const payloadMb = generatedFiles.reduce((sum, file) => sum + (file.dataURL?.length ?? 0), 0) / (1024 * 1024)
    let summary = desc.summary
    if (animationReports.length) summary += '\n' + animationReports.join('\n')
    let canvasMb = 0
    try {
      canvasMb = Math.round(statSync(target.file).size / (1024 * 1024))
    } catch {
      canvasMb = 0
    }
    if (desc.applied !== true && canvasMb > 0 && canvasMb * 1024 * 1024 > MAX_BODY_BYTES * 0.8) {
      summary += ` The Canvas document is already ${canvasMb} MB, which is close to the ${Math.round(MAX_BODY_BYTES / (1024 * 1024))} MB save limit —`
        + ' the panel cannot post the scene back, so the image was generated but not saved. Compact the canvas'
        + ' (delete stale layers/frames) and retry.'
    } else if (desc.applied !== true && exportedDirPath) {
      summary += ` The ${payloadMb.toFixed(1)} MB payload was refused, but the layers are on disk at ${args.exportDir}:`
        + ' place them with excalidraw_add_images, or re-run with a smaller "imageSize".'
    } else if (desc.applied === true && payloadMb > 24) {
      summary += ` The ${payloadMb.toFixed(1)} MB payload is large; a smaller "imageSize" keeps the Canvas document light.`
    }
    return {
      applied: desc.applied,
      summary,
      canvasName: target.name,
      canvasPath: target.path,
      placed: placedWithIds,
      failed: failedSummary,
    }
  }

  const referenceItemShape = {
    type: 'object',
    additionalProperties: false,
    properties: {
      selection: { type: 'boolean', description: 'Use the live Canvas Selection Snapshot as reference.' },
      elementId: { type: 'string', description: 'Existing Canvas element id: an image reuses its stored bytes, a shape or freedraw stroke is rendered as a scoped snapshot.' },
      elementIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Several Canvas element ids rendered as ONE combined reference image, so a sketch made of several strokes keeps its composition.',
      },
      path: { type: 'string', description: 'Workspace-relative or absolute image file path.' },
      attachmentId: { type: 'string', description: 'DSH attachment id ("sha256:...").' },
    },
  }

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'excalidraw_generate_image',
    description:
      'Generate or edit images and looping GIFs with GPT Image, Nano Banana or another configured backend. '
      + 'Works headless. Pass named workspace files directly as reference: {path}. The tool checks dimensions, no shell probes needed. Use excalidraw_read({}) to discover image profiles and recent panels. '
      + 'Match explicit model requests by model ID, pass the corresponding profile name. For GIF use outputFormat="gif" and a GIF model. '
      + 'For a selected image, verify with excalidraw_view_selection and pass its image elementId. If unavailable, ask for a reference. '
      + 'Never use Computer Use or inspect credentials. For depth layers, batch object cutouts in one segment call. '
      + 'Use decompose for reconstructed scenes and svg_layering for editable poster text.',
    parameters: {
      name: { type: 'string', description: 'Omit to create a new background document. Required for selection, element references or target IDs.' },
      prompt: { type: 'string', description: 'Prompt for a single image generation or edit.' },
      items: {
        type: 'array',
        description: 'Batch items (e.g. multiple illustrations or RGBA depth layers).',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            prompt: { type: 'string', description: 'Shot description. Required for single generation; for mode="decompose" the layer description may go here or in "description".' },
            description: { type: 'string', description: 'decompose only: what this layer holds, phrased as a noun phrase ("the seated woman ... on a transparent background").' },
            label: { type: 'string' },
            layerId: { type: 'string' },
            role: { type: 'string' },
            z: { type: 'number' },
            aspectRatio: { type: 'string' },
            transparent: { type: 'boolean' },
            size: { type: 'string' },
            quality: { type: 'string' },
          },
        },
      },
      reference: {
        oneOf: [
          { type: 'string', description: '"selection" or a workspace image path.' },
          referenceItemShape,
          { type: 'array', items: referenceItemShape },
        ],
        description: 'Optional reference image(s) for editing: "selection", { elementId }, { path }, { attachmentId }, or an array.',
      },
      profile: {
        type: 'string',
        description: 'Optional Backend Profile override ("default" or a named profile discovered via excalidraw_read). Omit to auto-route by Backend Role: generate for ordinary artwork/redraws, layering for transparent RGBA / svg_layering / decompose / segment / inpaint / upscale.',
      },
      mode: {
        type: 'string',
        enum: ['single', 'decompose', 'segment', 'svg_layering', 'inpaint', 'upscale'],
        description: 'single (default) generates each item on its own. svg_layering generates or converts posters/cards/infographics via Gemini Nano Banana 3 SVG_LAYERING into a single hybrid Layer Frame with native double-click-editable text elements, pixel-faithful raster/vector slices, and a downloadable raw .svg. inpaint performs pixel-locked Hard Mask Inpainting using reference (base image) + mask (binary white=edit, black=preserve PNG). decompose returns 3-6 full-canvas raster layers in one request. segment cuts each object out at its ORIGINAL position/scale with alpha. upscale enlarges a reference image to 2K or 4K while preserving composition.',
      },
      mask: {
        oneOf: [
          { type: 'string', description: 'Workspace path to a binary white-on-black mask PNG.' },
          referenceItemShape,
        ],
        description: 'inpaint only: binary mask PNG matching the base image dimensions (white = edit, black = strictly preserve).',
      },
      includePreview: {
        type: 'boolean',
        description: 'svg_layering only: when true, also place the flattened preview PNG beside the editable Layer Frame (default false).',
      },
      thinkingLevel: {
        type: 'string',
        enum: ['minimal', 'low', 'medium', 'high'],
        description: 'decompose only: reasoning budget. "high" plans dense layouts and complex occlusions; default "high".',
      },
      imageSize: {
        type: 'string',
        enum: ['1K', '2K', '4K'],
        description: 'Output resolution tier for supported Gemini image generation, SVG layering, decompose / segment / upscale (default 2K for decompose, 4K for upscale).',
      },
      aspectRatio: { type: 'string', description: 'Aspect ratio such as "1:1", "16:9", "9:16", "4:3", "3:4".' },
      transparent: { type: 'boolean', description: 'Request a native RGBA transparent background.' },
      size: { type: 'string', description: 'Optional explicit pixel dimensions (e.g. "1024x1024").' },
      quality: { type: 'string', description: 'Optional provider quality tier.' },
      outputFormat: { type: 'string', enum: ['gif'], description: 'Omit for still images. GIF requires GPT Image 2.6 Flare or Sunburst with GIF access, mode single and no transparency.' },
      frameCount: { type: 'number', description: 'GIF frames, 2–16 (default 9).' },
      frameDurationMs: { type: 'number', description: 'GIF delay per frame in milliseconds, 20–2000 (default 200).' },
      placement: { type: 'string', enum: ['row', 'grid', 'frames', 'stack'], description: 'Batch layout only. Omit for single images. Use anchor for below, beside or replace.' },
      anchor: { type: 'string', enum: ['below', 'right', 'origin', 'beside', 'replace'], description: 'Anchor relative to existing content or targetId.' },
      targetId: { type: 'string', description: 'Existing element id for anchor "beside" or "replace".' },
      targetIds: { type: 'array', items: { type: 'string' }, description: 'Multiple element ids whose combined bounding box anchors "beside" or "replace".' },
      x: { type: 'number', description: 'Optional explicit x coordinate.' },
      y: { type: 'number', description: 'Optional explicit y coordinate.' },
      height: { type: 'number', description: 'Shared display height in scene units.' },
      gap: { type: 'number', description: 'Gap between images or Layer Frames.' },
      columns: { type: 'integer', description: 'Columns for grid placement.' },
      includeOriginal: { type: 'boolean', description: 'For placement="frames" with a reference image: include an "Original" Layer Frame on the left (excluded from Composite).' },
      includeComposite: { type: 'boolean', description: 'Include a rightmost stacked composite Layer Frame for placement="frames" (default true).' },
      compositeLabel: { type: 'string', description: 'Title for the composite Layer Frame.' },
      concurrency: { type: 'integer', description: 'Max simultaneous requests per chunk (1..6, default 3).' },
      exportDir: { type: 'string', description: 'Optional workspace-relative directory to also write layers/<layerId>.png and prompts.json (compatible with banana3-25d-parallax).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          applied: { type: 'boolean', required: true },
          summary: { type: 'string', required: true },
          canvasName: { type: 'string' },
          canvasPath: { type: 'string' },
          placed: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                index: { type: 'integer', required: true },
                path: { type: 'string' },
                fileId: { type: 'string', required: true },
                elementId: { type: 'string' },
                frameId: { type: 'string' },
                layerId: { type: 'string' },
                width: { type: 'integer', required: true },
                height: { type: 'integer', required: true },
                profile: { type: 'string' },
                backend: { type: 'string', required: true },
                model: { type: 'string', required: true },
              },
            },
          },
          failed: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                index: { type: 'integer', required: true },
                layerId: { type: 'string' },
                prompt: { type: 'string', required: true },
                error: { type: 'string', required: true },
                status: { type: 'integer', required: true },
              },
            },
          },
        },
      },
      render: (_args, value) => {
        const lines = [value.summary]
        if (value.applied && value.canvasPath) {
          lines.push(`Canvas: ${value.canvasPath}`)
          for (const p of value.placed) lines.push(`- ${p.elementId ?? p.fileId} (${p.model})${p.path ? ': ' + p.path : ''}`)
        }
        if (value.failed?.length) {
          lines.push('Failed item indices (zero-based): ' + value.failed.map(f => f.index).join(', '))
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      let name = args.name
      if (name == null) {
        const scoped = [args.reference, args.mask].flat().some(ref =>
          ref === 'selection' || ref?.selection || ref?.elementId || ref?.elementIds)
        if (scoped || args.targetId || args.targetIds?.length) {
          return { applied: false, summary: 'Specify the Canvas name for a selection or element ID, or provide an image path or attachmentId. Do not use Computer Use.', placed: [], failed: [] }
        }
        name = `image-${randomUUID().slice(0, 12)}`
      }
      const res = await runGenerateOntoCanvas({ ...args, name }, exec?.agent?.session?.id)
      return {
        applied: res.applied,
        ...(res.applied && res.canvasPath ? { canvasName: res.canvasName, canvasPath: res.canvasPath } : {}),
        summary: res.summary,
        placed: (res.placed ?? []).map(p => ({
          index: p.index,
          fileId: p.fileId,
          ...(p.path ? { path: p.path } : {}),
          ...(p.elementId ? { elementId: p.elementId } : {}),
          ...(p.frameId ? { frameId: p.frameId } : {}),
          ...(p.layerId ? { layerId: p.layerId } : {}),
          width: p.width,
          height: p.height,
          ...(p.profile ? { profile: p.profile } : {}),
          backend: p.backend,
          model: p.model,
        })),
        failed: (res.failed ?? []).map(f => ({
          index: f.index,
          ...(f.layerId ? { layerId: f.layerId } : {}),
          prompt: typeof f.prompt === 'string' ? f.prompt : '',
          error: f.error,
          status: f.status ?? 0,
        })),
      }
    },
  })), 'dsh-excalidraw-canvas: generate image tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'excalidraw_export',
    description:
      'Export a canvas next to its document as PNG or SVG (optionally with the editable Excalidraw scene '
      + 'embedded as .excalidraw.png or .excalidraw.svg), for embedding in documents or chat. '
      + 'Uses the open Excalidraw panel when active, or renders automatically in the background via headless Chrome.',
    parameters: {
      name: { type: 'string', required: true, description: 'Canvas name (without .excalidraw, or explicit .excalidraw.png/.excalidraw.svg).' },
      format: {
        type: 'string',
        required: true,
        enum: ['png', 'svg', 'excalidraw.png', 'excalidraw.svg'],
        description: 'Image format; use excalidraw.png / excalidraw.svg (or set embedScene: true) to embed the editable scene inside the image.',
      },
      embedScene: {
        type: 'boolean',
        description: 'Embed the editable Excalidraw scene inside the exported PNG/SVG and save as <name>.excalidraw.png or <name>.excalidraw.svg.',
      },
      scale: {
        type: 'integer',
        description: 'Pixel multiplier for a PNG, 1 to 4. Defaults to 2; use 3 or 4 for a hand drawing that will be '
          + 'looked at closely or printed. Excalidraw renders at 1x unless told otherwise, which is why a single '
          + 'drawing can look soft.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          exported: { type: 'boolean', required: true },
          summary: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.summary }],
    },
    async execute(args, exec) {
      const target = resolveTarget(ctx, config, { name: args.name, session: exec?.agent?.session?.id })
      const canvas = target.name
      const file = target.file
      const document = await readDocument(file)
      if (!document.exists) throw new Error(`canvas "${canvas}" does not exist`)
      const identity = target
      identity.session = exec?.agent?.session?.id ?? null
      const embedScene = args.embedScene === true
        || args.format === 'excalidraw.png'
        || args.format === 'excalidraw.svg'
      const format = args.format === 'svg' || args.format === 'excalidraw.svg' ? 'svg' : 'png'
      const assetFormat = embedScene ? `excalidraw.${format}` : format
      const scale = Math.min(4, Math.max(1, Math.round(args.scale ?? 2)))
      const quality = format === 'png' ? ` at ${scale}x` : ''
      const label = embedScene ? `editable ${assetFormat.toUpperCase()}` : format.toUpperCase()

      // Fast path: if the browser panel is actively open on this canvas, let it export.
      if (isPanelActive(identity.key)) {
        const id = enqueue(identity.key, { kind: 'export', format: assetFormat, scale, embedScene })
        requestOpen(identity)
        const outcome = await waitForApply(identity.key, [id], config.exportTimeoutMs)
        if (outcome.applied === true) {
          return { exported: true, summary: `Exported canvas "${canvas}" as ${label}${quality} beside its document.` }
        }
        settle(identity.key, [id], { applied: false, detail: null })
      }

      // Background fallback: render directly via headless Chrome using bundled client + fonts.
      const hydratedDocScene = await hydrateSceneFiles(document.scene, dirname(identity.file), { mode: 'inline' })
      const rendered = await exportSceneHeadless({
        scene: hydratedDocScene,
        format,
        scale,
        packageDir: PACKAGE_DIR,
        timeoutMs: config.exportTimeoutMs,
      })
      if (rendered.ok === true) {
        const outDir = dirname(identity.file)
        const stem = stripCanvasExt(canvas)
        const outFile = join(outDir, `${stem}.${assetFormat}`)
        let bytes = rendered.bytes
        if (embedScene) {
          const sceneJson = JSON.stringify(hydratedDocScene)
          bytes = format === 'png'
            ? embedPngScene(bytes, sceneJson)
            : Buffer.from(embedSvgScene(bytes.toString('utf8'), sceneJson), 'utf8')
        }
        await mkdir(outDir, { recursive: true })
        await writeFile(outFile, bytes)
        return {
          exported: true,
          summary: `Exported canvas "${canvas}" as ${label}${quality} beside its document (rendered in background).`,
        }
      }

      return {
        exported: false,
        summary: `Could not export canvas "${canvas}" in background (${rendered.reason}). Open the Excalidraw panel or set EXCALIDRAW_CHROME_PATH and retry.`,
      }
    },
  })), 'dsh-excalidraw-canvas: export tool')
}
