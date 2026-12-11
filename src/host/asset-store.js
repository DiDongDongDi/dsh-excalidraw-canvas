/**
 * Content-addressed sidecar asset store, deduplication, hydration/dehydration,
 * safe orphan GC, and folder-level storage statistics for Excalidraw canvases.
 *
 * Asset layout beside a canvas directory:
 *   `<canvasDir>/.excalidraw-assets/<sha256-20hex>.<ext>`              (untouched original)
 *   `<canvasDir>/.excalidraw-assets/<sha256-20hex>.disp_<tag>.webp`    (optional display derivative)
 *
 * Pure Node.js with zero external dependencies.
 *
 * @module dsh-excalidraw-canvas/host/asset-store
 */
import { createHash } from 'node:crypto'
import { access, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, extname, join, resolve, sep } from 'node:path'

/** Relative directory name holding sidecar binary assets beside `.excalidraw` files. */
export const ASSETS_DIR_NAME = '.excalidraw-assets'
/** Default grace window (10 minutes) before folder-wide GC deletes unreferenced assets. */
export const DEFAULT_GC_GRACE_MS = 10 * 60 * 1000

const SAFE_ASSET_NAME = /^[a-zA-Z0-9._-]+$/
const DATA_URL_RE = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/

/** Compute a stable 20-hex SHA-256 content hash for raw image bytes. */
export function hashImageBytes(buffer) {
  return createHash('sha256').update(buffer).digest('hex').slice(0, 20)
}

/** Canonical content-addressed fileId for raw image bytes. */
export function contentFileId(buffer) {
  return `sha256_${hashImageBytes(buffer)}`
}

/** Map an image MIME type to a canonical file extension without a leading dot. */
export function mimeToExt(mimeType) {
  const lower = String(mimeType ?? '').toLowerCase().split(';')[0].trim()
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'jpg'
  if (lower === 'image/webp') return 'webp'
  if (lower === 'image/gif') return 'gif'
  if (lower === 'image/svg+xml') return 'svg'
  if (lower === 'image/avif') return 'avif'
  return 'png'
}

/** Map a file extension to an image MIME type. */
export function extToMime(filePath) {
  const ext = extname(String(filePath ?? '')).toLowerCase().replace(/^\./, '')
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'webp') return 'image/webp'
  if (ext === 'gif') return 'image/gif'
  if (ext === 'svg') return 'image/svg+xml'
  if (ext === 'avif') return 'image/avif'
  return 'image/png'
}

/** Parse a `data:<mime>;base64,...` string into `{ mimeType, buffer }`, or `null` if invalid. */
export function parseDataUrl(dataURL) {
  if (typeof dataURL !== 'string') return null
  const match = DATA_URL_RE.exec(dataURL)
  if (!match) return null
  const mimeType = match[1].trim().toLowerCase()
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64')
  return { mimeType, buffer }
}

/** Encode raw bytes + MIME type into a `data:` URL. */
export function toDataUrl(buffer, mimeType = 'image/png') {
  return `data:${mimeType};base64,${Buffer.from(buffer).toString('base64')}`
}

/**
 * Validate and extract the safe asset filename from a relative `assetPath` or `ref`.
 * Accepts either `<filename>` or `.excalidraw-assets/<filename>`.
 * @returns safe filename or `null`.
 */
export function extractAssetFilename(ref) {
  if (typeof ref !== 'string') return null
  const normalized = ref.replace(/\\/g, '/').trim()
  let candidate = normalized
  if (candidate.startsWith(`${ASSETS_DIR_NAME}/`)) {
    candidate = candidate.slice(ASSETS_DIR_NAME.length + 1)
  }
  if (!candidate || candidate.includes('/') || candidate.startsWith('.') || !SAFE_ASSET_NAME.test(candidate)) {
    return null
  }
  return candidate
}

/** Resolve an asset filename safely inside `<canvasDir>/.excalidraw-assets/`. */
export function resolveAssetFilePath(canvasDir, ref) {
  const filename = extractAssetFilename(ref)
  if (!filename) return null
  const assetsDir = resolve(canvasDir, ASSETS_DIR_NAME)
  const full = resolve(assetsDir, filename)
  if (!full.startsWith(assetsDir + sep)) return null
  return { assetsDir, filename, fullPath: full, assetPath: `${ASSETS_DIR_NAME}/${filename}` }
}

async function fileExists(filePath) {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

/**
 * Atomically write a content-addressed binary file into `<canvasDir>/.excalidraw-assets/`.
 * Skips writing if an identical content-addressed file already exists on disk.
 *
 * @param canvasDir - directory containing the `.excalidraw` canvas files.
 * @param buffer - raw binary image bytes.
 * @param mimeType - image MIME type.
 * @param opts - `{ hashOverride?, suffix? }`.
 */
export async function writeSidecarAsset(canvasDir, buffer, mimeType, opts = {}) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  const hash = opts.hashOverride ?? hashImageBytes(buf)
  const ext = mimeToExt(mimeType)
  const suffix = typeof opts.suffix === 'string' && opts.suffix !== '' ? `.${opts.suffix}` : ''
  const filename = `${hash}${suffix}.${ext}`
  const resolved = resolveAssetFilePath(canvasDir, filename)
  if (!resolved) throw new Error(`invalid sidecar asset name: ${filename}`)

  if (!(await fileExists(resolved.fullPath))) {
    await mkdir(resolved.assetsDir, { recursive: true })
    const tmp = `${resolved.fullPath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`
    await writeFile(tmp, buf)
    try {
      await rename(tmp, resolved.fullPath)
    } catch (error) {
      // Another writer may have created the exact same content-addressed file concurrently.
      await unlink(tmp).catch(() => {})
      if (!(await fileExists(resolved.fullPath))) throw error
    }
  }

  return {
    hash,
    fileId: `sha256_${hash}`,
    filename: resolved.filename,
    assetPath: resolved.assetPath,
    fullPath: resolved.fullPath,
    mimeType: mimeType || extToMime(filename),
    byteLength: buf.length,
  }
}

/** Read a sidecar binary file from `<canvasDir>/.excalidraw-assets/`. */
export async function readSidecarAsset(canvasDir, ref) {
  const resolved = resolveAssetFilePath(canvasDir, ref)
  if (!resolved) return null
  try {
    const buffer = await readFile(resolved.fullPath)
    return {
      buffer,
      filename: resolved.filename,
      assetPath: resolved.assetPath,
      mimeType: extToMime(resolved.filename),
      byteLength: buffer.length,
    }
  } catch {
    return null
  }
}

/**
 * Remove unreferenced entries from `scene.files` (and optionally strip stale
 * `isDeleted: true` elements).
 *
 * When `includeDeletedElements` is `true` (live autosave), any `fileId` still
 * referenced by a soft-deleted element in Excalidraw's Undo stack is preserved.
 * When `false` (explicit optimize / fresh cleanup), `isDeleted: true` elements
 * and their unreferenced `files` entries are reclaimed.
 */
export function pruneOrphanFiles(scene, options = {}) {
  const includeDeleted = options.includeDeletedElements !== false
  const rawElements = Array.isArray(scene?.elements) ? scene.elements : []
  const elements = includeDeleted
    ? rawElements
    : rawElements.filter(el => el && el.isDeleted !== true)

  const referenced = new Set()
  for (const el of elements) {
    if (!el) continue
    if (!includeDeleted && el.isDeleted === true) continue
    if (el.type === 'image' && typeof el.fileId === 'string' && el.fileId !== '') {
      referenced.add(el.fileId)
    }
  }

  const rawFiles = scene?.files && typeof scene.files === 'object' ? scene.files : {}
  const keptFiles = {}
  let removedCount = 0
  let reclaimedBytes = 0
  for (const [id, entry] of Object.entries(rawFiles)) {
    if (referenced.has(id)) {
      keptFiles[id] = entry
    } else {
      removedCount += 1
      if (typeof entry?.byteLength === 'number') reclaimedBytes += entry.byteLength
      else if (typeof entry?.dataURL === 'string') reclaimedBytes += entry.dataURL.length
    }
  }

  return {
    scene: {
      ...scene,
      elements,
      files: keptFiles,
    },
    removedCount,
    reclaimedBytes,
  }
}

/**
 * Deduplicate `scene.files` by content hash (repointing duplicate `image`
 * elements to the canonical `fileId`). Operates on both inline `dataURL` and
 * sidecar `assetPath` entries.
 */
export function deduplicateSceneFiles(scene) {
  const rawFiles = scene?.files && typeof scene.files === 'object' ? scene.files : {}
  const elements = Array.isArray(scene?.elements) ? scene.elements : []
  const keyToCanonicalId = new Map()
  const remap = new Map()
  const nextFiles = {}
  let deduplicatedCount = 0

  for (const [id, entry] of Object.entries(rawFiles)) {
    if (!entry || typeof entry !== 'object') continue
    let dedupKey = null
    if (typeof entry.originalAssetPath === 'string' && entry.originalAssetPath !== '') {
      dedupKey = `orig:${entry.originalAssetPath}`
    } else if (typeof entry.assetPath === 'string' && entry.assetPath !== '') {
      dedupKey = `asset:${entry.assetPath}`
    } else if (typeof entry.dataURL === 'string' && entry.dataURL !== '') {
      const parsed = parseDataUrl(entry.dataURL)
      if (parsed) dedupKey = `sha256:${hashImageBytes(parsed.buffer)}`
    }

    if (dedupKey !== null && keyToCanonicalId.has(dedupKey)) {
      remap.set(id, keyToCanonicalId.get(dedupKey))
      deduplicatedCount += 1
      continue
    }
    if (dedupKey !== null) keyToCanonicalId.set(dedupKey, id)
    nextFiles[id] = entry
  }

  if (remap.size === 0) {
    return { scene, deduplicatedCount: 0 }
  }

  const nextElements = elements.map(el => {
    if (el && el.type === 'image' && typeof el.fileId === 'string' && remap.has(el.fileId)) {
      return { ...el, fileId: remap.get(el.fileId) }
    }
    return el
  })

  return {
    scene: {
      ...scene,
      elements: nextElements,
      files: nextFiles,
    },
    deduplicatedCount,
  }
}

/**
 * Persist inline `dataURL` files to `<canvasDir>/.excalidraw-assets/` and strip
 * `dataURL` from the JSON object written to disk.
 *
 * Non-destructive compression hook:
 * When `options.compressDisplay` (`async (buffer, mimeType) => { buffer, mimeType, suffix } | null`)
 * is provided and returns a smaller derivative, BOTH files are saved in
 * `.excalidraw-assets/`:
 * - `originalAssetPath`: untouched lossless original (always preserved!)
 * - `assetPath`: lightweight display derivative (e.g. `.disp_q90.webp`)
 */
export async function dehydrateSceneFiles(scene, canvasDir, options = {}) {
  const rawFiles = scene?.files && typeof scene.files === 'object' ? scene.files : {}
  const compressDisplay = typeof options.compressDisplay === 'function' ? options.compressDisplay : null
  const restoreLossless = options.restoreLossless === true
  const nextFiles = {}
  let dehydratedCount = 0

  for (const [id, entry] of Object.entries(rawFiles)) {
    if (!entry || typeof entry !== 'object') continue

    // Already sidecar-backed with no new inline dataURL.
    if (typeof entry.dataURL !== 'string' || entry.dataURL === '') {
      if (typeof entry.assetPath === 'string' && entry.assetPath !== '') {
        let nextEntry = { ...entry }
        // Switching back to lossless: point directly back to the untouched original!
        if (restoreLossless && typeof entry.originalAssetPath === 'string' && entry.originalAssetPath !== '') {
          const orig = await readSidecarAsset(canvasDir, entry.originalAssetPath)
          if (orig) {
            nextEntry = {
              id: entry.id ?? id,
              mimeType: orig.mimeType,
              created: entry.created ?? Date.now(),
              assetPath: orig.assetPath,
              originalAssetPath: orig.assetPath,
              byteLength: orig.byteLength,
            }
          }
        } else if (compressDisplay) {
          // Non-destructive display compression on an existing sidecar asset:
          // always derive from the untouched original so repeated runs never re-compress lossily.
          const sourceRef = entry.originalAssetPath || entry.assetPath
          const orig = await readSidecarAsset(canvasDir, sourceRef)
          if (orig) {
            const origHash = hashImageBytes(orig.buffer)
            const derived = await compressDisplay(orig.buffer, orig.mimeType).catch(() => null)
            if (derived && derived.buffer && derived.buffer.length < orig.buffer.length) {
              const writtenDisp = await writeSidecarAsset(canvasDir, derived.buffer, derived.mimeType, {
                hashOverride: origHash,
                suffix: derived.suffix || 'disp',
              })
              nextEntry = {
                id: entry.id ?? id,
                mimeType: writtenDisp.mimeType,
                created: entry.created ?? Date.now(),
                assetPath: writtenDisp.assetPath,
                originalAssetPath: orig.assetPath,
                byteLength: writtenDisp.byteLength,
              }
            }
          }
        }
        nextFiles[id] = nextEntry
      }
      continue
    }

    const parsed = parseDataUrl(entry.dataURL)
    if (!parsed) {
      nextFiles[id] = entry
      continue
    }

    // 1. Always persist the untouched original first.
    const writtenOrig = await writeSidecarAsset(canvasDir, parsed.buffer, entry.mimeType || parsed.mimeType)
    let displayAsset = writtenOrig

    // 2. Optionally write a derived display asset without touching the original.
    // Supports either a client-supplied WebP derivative (`entry.displayDataURL`) or a Host compressor.
    const clientDerived = typeof entry.displayDataURL === 'string' && entry.displayDataURL !== ''
      ? parseDataUrl(entry.displayDataURL)
      : null
    if (clientDerived && clientDerived.buffer.length < parsed.buffer.length) {
      displayAsset = await writeSidecarAsset(canvasDir, clientDerived.buffer, entry.displayMimeType || clientDerived.mimeType, {
        hashOverride: writtenOrig.hash,
        suffix: entry.displaySuffix || 'disp',
      })
    } else if (compressDisplay) {
      const derived = await compressDisplay(parsed.buffer, writtenOrig.mimeType).catch(() => null)
      if (derived && derived.buffer && derived.buffer.length < parsed.buffer.length) {
        displayAsset = await writeSidecarAsset(canvasDir, derived.buffer, derived.mimeType, {
          hashOverride: writtenOrig.hash,
          suffix: derived.suffix || 'disp',
        })
      }
    }

    nextFiles[id] = {
      id: entry.id ?? id,
      mimeType: displayAsset.mimeType,
      created: entry.created ?? Date.now(),
      assetPath: displayAsset.assetPath,
      originalAssetPath: writtenOrig.assetPath,
      byteLength: displayAsset.byteLength,
    }
    dehydratedCount += 1
  }

  return {
    scene: {
      ...scene,
      files: nextFiles,
    },
    dehydratedCount,
  }
}

/**
 * Hydrate sidecar file entries either to inline `dataURL`s (for portable export,
 * headless Chrome, AI reference reading, or `inline` mode) or to lightweight
 * `assetUrl` descriptors (for fast `GET /api/scene` loads).
 *
 * @param scene - Excalidraw scene object.
 * @param canvasDir - directory holding `.excalidraw-assets/`.
 * @param options - `{ mode: 'inline' | 'urls', assetUrlBuilder?, preferOriginal?, keepAssetMeta? }`.
 */
export async function hydrateSceneFiles(scene, canvasDir, options = {}) {
  const mode = options.mode ?? 'inline'
  const preferOriginal = options.preferOriginal === true
  const keepAssetMeta = options.keepAssetMeta === true
  const assetUrlBuilder = typeof options.assetUrlBuilder === 'function' ? options.assetUrlBuilder : null
  const rawFiles = scene?.files && typeof scene.files === 'object' ? scene.files : {}
  const nextFiles = {}

  for (const [id, entry] of Object.entries(rawFiles)) {
    if (!entry || typeof entry !== 'object') continue
    const refPath = preferOriginal
      ? (entry.originalAssetPath || entry.assetPath)
      : (entry.assetPath || entry.originalAssetPath)

    if (mode === 'urls') {
      if (typeof refPath === 'string' && refPath !== '') {
        const filename = extractAssetFilename(refPath)
        const next = {
          id: entry.id ?? id,
          mimeType: entry.mimeType || extToMime(refPath),
          created: entry.created ?? Date.now(),
          assetPath: entry.assetPath ?? refPath,
          ...(entry.originalAssetPath ? { originalAssetPath: entry.originalAssetPath } : {}),
          ...(typeof entry.byteLength === 'number' ? { byteLength: entry.byteLength } : {}),
          ...(filename && assetUrlBuilder ? { assetUrl: assetUrlBuilder(filename) } : {}),
        }
        nextFiles[id] = next
      } else {
        nextFiles[id] = entry
      }
      continue
    }

    // mode === 'inline'
    if (typeof refPath === 'string' && refPath !== '' && (preferOriginal || typeof entry.dataURL !== 'string' || entry.dataURL === '')) {
      const loaded = await readSidecarAsset(canvasDir, refPath)
      if (loaded) {
        const mimeType = preferOriginal ? loaded.mimeType : (entry.mimeType || loaded.mimeType)
        const hydrated = {
          id: entry.id ?? id,
          mimeType,
          dataURL: toDataUrl(loaded.buffer, mimeType),
          created: entry.created ?? Date.now(),
        }
        if (keepAssetMeta) {
          hydrated.assetPath = entry.assetPath ?? loaded.assetPath
          if (entry.originalAssetPath) hydrated.originalAssetPath = entry.originalAssetPath
          hydrated.byteLength = loaded.byteLength
        }
        nextFiles[id] = hydrated
        continue
      }
    }

    nextFiles[id] = entry
  }

  return {
    ...scene,
    files: nextFiles,
  }
}

/** Collect every sidecar asset filename referenced by a scene (display, original, and raw Layered SVG source). */
export function referencedAssetFilenames(scene) {
  const names = new Set()
  const files = scene?.files && typeof scene.files === 'object' ? scene.files : {}
  for (const entry of Object.values(files)) {
    if (!entry || typeof entry !== 'object') continue
    const a = extractAssetFilename(entry.assetPath)
    if (a) names.add(a)
    const o = extractAssetFilename(entry.originalAssetPath)
    if (o) names.add(o)
  }
  const elements = Array.isArray(scene?.elements) ? scene.elements : []
  for (const el of elements) {
    if (!el || el.isDeleted === true) continue
    const svgRef = extractAssetFilename(el.customData?.dshSvgSource?.assetPath ?? el.customData?.dshSvgSource?.filename)
    if (svgRef) names.add(svgRef)
  }
  return names
}

/**
 * Folder-wide mark-and-sweep GC for `<canvasDir>/.excalidraw-assets/`.
 *
 * Scans every canvas in `canvasPaths` via `readSceneFn(filePath)` so assets
 * shared across canvases or preserved as `originalAssetPath` are never deleted.
 * Unreferenced assets younger than `graceMs` are spared unless `force: true`.
 */
export async function gcSidecarAssets(canvasDir, canvasPaths, readSceneFn, options = {}) {
  const force = options.force === true
  const graceMs = force ? 0 : (options.graceMs ?? DEFAULT_GC_GRACE_MS)
  const now = options.now ?? Date.now()

  const referenced = new Set()
  let scannedCanvases = 0
  for (const filePath of canvasPaths) {
    try {
      const scene = await readSceneFn(filePath)
      if (!scene) continue
      scannedCanvases += 1
      for (const name of referencedAssetFilenames(scene)) referenced.add(name)
    } catch {
      // If any canvas cannot be read, abort deletion conservatively so we never delete live assets.
      return {
        aborted: true,
        reason: `could not inspect ${basename(filePath)}`,
        scannedCanvases,
        totalAssets: 0,
        keptAssets: 0,
        removedAssets: 0,
        freedBytes: 0,
      }
    }
  }

  const assetsDir = resolve(canvasDir, ASSETS_DIR_NAME)
  let entries = []
  try {
    entries = await readdir(assetsDir)
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { aborted: false, scannedCanvases, totalAssets: 0, keptAssets: 0, removedAssets: 0, freedBytes: 0 }
    }
    throw error
  }

  let totalAssets = 0
  let keptAssets = 0
  let removedAssets = 0
  let freedBytes = 0
  for (const name of entries) {
    if (!extractAssetFilename(name) || name.endsWith('.tmp')) continue
    const full = join(assetsDir, name)
    let info
    try {
      info = await stat(full)
    } catch {
      continue
    }
    if (!info.isFile()) continue
    totalAssets += 1
    if (referenced.has(name) || (graceMs > 0 && now - info.mtimeMs < graceMs)) {
      keptAssets += 1
      continue
    }
    try {
      await unlink(full)
      removedAssets += 1
      freedBytes += info.size
    } catch {
      keptAssets += 1
    }
  }

  return {
    aborted: false,
    scannedCanvases,
    totalAssets,
    keptAssets,
    removedAssets,
    freedBytes,
  }
}

/**
 * Collect workspace canvas storage metrics (document bytes, sidecar assets,
 * inline embedded files, and reclaimable orphan assets).
 */
export async function collectStorageStats(canvasDir, canvasPaths, readSceneFn) {
  let totalDocumentBytes = 0
  let inlineFileCount = 0
  let sidecarRefCount = 0
  const referenced = new Set()

  for (const filePath of canvasPaths) {
    try {
      const info = await stat(filePath)
      totalDocumentBytes += info.size
      const scene = await readSceneFn(filePath)
      const files = scene?.files && typeof scene.files === 'object' ? scene.files : {}
      for (const entry of Object.values(files)) {
        if (!entry || typeof entry !== 'object') continue
        if (typeof entry.assetPath === 'string' && entry.assetPath !== '') sidecarRefCount += 1
        else if (typeof entry.dataURL === 'string' && entry.dataURL !== '') inlineFileCount += 1
      }
      for (const name of referencedAssetFilenames(scene)) referenced.add(name)
    } catch {
      // Ignore unreadable individual files in summary stats.
    }
  }

  const assetsDir = resolve(canvasDir, ASSETS_DIR_NAME)
  let sidecarAssetCount = 0
  let sidecarBytes = 0
  let orphanAssetCount = 0
  let orphanBytes = 0
  try {
    const entries = await readdir(assetsDir)
    for (const name of entries) {
      if (!extractAssetFilename(name) || name.endsWith('.tmp')) continue
      try {
        const info = await stat(join(assetsDir, name))
        if (!info.isFile()) continue
        sidecarAssetCount += 1
        sidecarBytes += info.size
        if (!referenced.has(name)) {
          orphanAssetCount += 1
          orphanBytes += info.size
        }
      } catch {
        // Ignore racing deletions.
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }

  return {
    canvasCount: canvasPaths.length,
    totalDocumentBytes,
    sidecarAssetCount,
    sidecarBytes,
    sidecarRefCount,
    inlineFileCount,
    orphanAssetCount,
    orphanBytes,
  }
}
