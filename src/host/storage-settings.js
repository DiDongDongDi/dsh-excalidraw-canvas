/**
 * Persistent storage & asset optimization settings for `dsh-excalidraw-canvas`.
 *
 * Stored at `$DSH_HOME/excalidraw-canvas/storage-settings.json` (mode `0600`)
 * so user preferences persist across restarts and workspaces.
 *
 * Defaults:
 * - `storageMode: "sidecar"` — binary image assets live in `<canvasDir>/.excalidraw-assets/`
 *   so `.excalidraw` JSON files stay tiny and fast to save.
 * - `imageCompression: "lossless"` — no re-encoding by default; enabling `"webp"`
 *   generates a derived display WebP while keeping the untouched original in
 *   `.excalidraw-assets/` (`originalAssetPath`).
 *
 * @module dsh-excalidraw-canvas/host/storage-settings
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const STORAGE_MODES = ['sidecar', 'inline']
export const IMAGE_COMPRESSIONS = ['lossless', 'webp']
export const MAX_IMAGE_DIMENSIONS = [0, 2048, 1600]
export const POSTER_FONT_SOURCES = ['cdn', 'local', 'custom']

export const DEFAULT_STORAGE_SETTINGS = Object.freeze({
  version: 1,
  storageMode: 'sidecar',
  imageCompression: 'lossless',
  webpQuality: 0.9,
  maxImageDimension: 0,
  posterFontSource: 'cdn',
  posterFontCssUrl: '',
})

/** Resolve `$DSH_HOME/excalidraw-canvas/storage-settings.json`. */
export function storageSettingsPath(env = process.env) {
  const home = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(home, 'excalidraw-canvas', 'storage-settings.json')
}

function sanitizeHttpUrl(raw) {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (trimmed === '') return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString()
  } catch {
    // Reject malformed URLs.
  }
  return ''
}

/** Normalize raw persisted or incoming storage settings. */
export function normalizeStorageSettings(raw = {}, base = DEFAULT_STORAGE_SETTINGS) {
  const merged = { ...DEFAULT_STORAGE_SETTINGS, ...(base && typeof base === 'object' ? base : {}) }
  if (raw && typeof raw === 'object') {
    if (STORAGE_MODES.includes(raw.storageMode)) merged.storageMode = raw.storageMode
    if (IMAGE_COMPRESSIONS.includes(raw.imageCompression)) merged.imageCompression = raw.imageCompression
    if (raw.webpQuality !== undefined) {
      const q = Number(raw.webpQuality)
      if (Number.isFinite(q)) merged.webpQuality = Math.round(Math.min(0.98, Math.max(0.5, q)) * 100) / 100
    }
    if (raw.maxImageDimension !== undefined) {
      const d = Math.round(Number(raw.maxImageDimension))
      if (Number.isFinite(d) && d >= 0) {
        merged.maxImageDimension = d === 0 ? 0 : Math.min(8192, Math.max(256, d))
      }
    }
    if (POSTER_FONT_SOURCES.includes(raw.posterFontSource)) merged.posterFontSource = raw.posterFontSource
    if (raw.posterFontCssUrl !== undefined) merged.posterFontCssUrl = sanitizeHttpUrl(raw.posterFontCssUrl)
  }
  return {
    version: 1,
    storageMode: merged.storageMode,
    imageCompression: merged.imageCompression,
    webpQuality: merged.webpQuality,
    maxImageDimension: merged.maxImageDimension,
    posterFontSource: merged.posterFontSource,
    posterFontCssUrl: merged.posterFontCssUrl,
  }
}

/** Read persisted storage settings, falling back cleanly to defaults when absent. */
export async function readStorageSettings(env = process.env) {
  const filePath = storageSettingsPath(env)
  try {
    const text = await readFile(filePath, 'utf8')
    const parsed = JSON.parse(text)
    return normalizeStorageSettings(parsed)
  } catch {
    return { ...DEFAULT_STORAGE_SETTINGS }
  }
}

/** Merge a partial patch and persist storage settings atomically. */
export async function saveStorageSettings(patch = {}, env = process.env) {
  const current = await readStorageSettings(env)
  const next = normalizeStorageSettings(patch, current)
  const filePath = storageSettingsPath(env)
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 })
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(tmp, filePath)
  return next
}
