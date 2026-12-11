/**
 * Pure state & formatting helpers for the selected Image Inspector embedded
 * inside Excalidraw's left properties panel.
 *
 * @module dsh-excalidraw-canvas/client/image-inspector
 */

/**
 * Inspect the current Excalidraw selection and return structured image metadata
 * only when **exactly one** live `image` element is selected.
 *
 * @param elements - live scene elements.
 * @param appState - Excalidraw appState (for `selectedElementIds`).
 * @param files - Excalidraw `api.getFiles()` map.
 * @param fileMeta - Host-provided `{ [fileId]: { storage, diskPath, assetPath, mimeType, width, height, byteLength } }` map.
 * @param documentFile - absolute path of the current `.excalidraw` document on disk.
 * @param decodedSizes - optional browser-decoded fallback `{ [fileId]: { width, height } }`.
 * @returns image info descriptor or `null`.
 */
export function resolveSelectedImageInfo(
  elements,
  appState,
  files = {},
  fileMeta = {},
  documentFile = null,
  decodedSizes = {},
) {
  const selectedMap = appState?.selectedElementIds
  if (!selectedMap || typeof selectedMap !== 'object') return null

  const selectedIds = Object.keys(selectedMap).filter(id => selectedMap[id] === true)
  if (selectedIds.length !== 1) return null

  const targetId = selectedIds[0]
  const el = Array.isArray(elements)
    ? elements.find(item => item && item.isDeleted !== true && item.id === targetId)
    : null
  if (!el || el.type !== 'image') return null

  const fileId = typeof el.fileId === 'string' && el.fileId !== '' ? el.fileId : null
  const meta = fileId && fileMeta && typeof fileMeta === 'object' ? fileMeta[fileId] ?? null : null
  const fileObj = fileId && files && typeof files === 'object' ? files[fileId] ?? null : null
  const decoded = fileId && decodedSizes && typeof decodedSizes === 'object' ? decodedSizes[fileId] ?? null : null

  const sourceWidth = Number.isFinite(meta?.width) && meta.width > 0
    ? Math.round(meta.width)
    : (Number.isFinite(decoded?.width) && decoded.width > 0 ? Math.round(decoded.width) : null)
  const sourceHeight = Number.isFinite(meta?.height) && meta.height > 0
    ? Math.round(meta.height)
    : (Number.isFinite(decoded?.height) && decoded.height > 0 ? Math.round(decoded.height) : null)

  const storage = meta?.storage
    ?? (typeof fileObj?.originalAssetPath === 'string' || typeof fileObj?.assetPath === 'string' ? 'sidecar' : 'inline')
  const diskPath = typeof meta?.diskPath === 'string' && meta.diskPath !== ''
    ? meta.diskPath
    : (typeof documentFile === 'string' && documentFile !== '' ? documentFile : null)

  return {
    elementId: el.id,
    fileId,
    canvasWidth: Math.max(0, Math.round(Number(el.width ?? 0))),
    canvasHeight: Math.max(0, Math.round(Number(el.height ?? 0))),
    sourceWidth,
    sourceHeight,
    byteLength: typeof meta?.byteLength === 'number' && meta.byteLength >= 0 ? meta.byteLength : null,
    mimeType: meta?.mimeType || fileObj?.mimeType || null,
    storage,
    diskPath,
    displayPath: formatInspectorPath(diskPath, documentFile),
    assetPath: meta?.assetPath || fileObj?.originalAssetPath || fileObj?.assetPath || null,
  }
}

/** Format a byte length cleanly (`480 B`, `124.5 KB`, `2.34 MB`). */
export function formatInspectorBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/** Short uppercase file format tag from MIME type (`PNG`, `JPG`, `WEBP`, `SVG`). */
export function formatMimeTag(mimeType) {
  const raw = String(mimeType ?? '').toLowerCase()
  if (raw.includes('png')) return 'PNG'
  if (raw.includes('jpeg') || raw.includes('jpg')) return 'JPG'
  if (raw.includes('webp')) return 'WEBP'
  if (raw.includes('svg')) return 'SVG'
  if (raw.includes('gif')) return 'GIF'
  return ''
}

/**
 * Shorten a disk path for the inspector card.
 *
 * The card is ~150 px wide, so an absolute path wraps over three lines and pushes
 * the filename out of sight. Show the part that identifies the file instead:
 * a document-relative path when it is short enough (`.excalidraw-assets/abc.jpg`),
 * otherwise just the file name, middle-elided only when the name itself is long.
 * The full path stays available through `info.diskPath` (hover title + copy button).
 *
 * @param diskPath - absolute path reported by the Host.
 * @param documentFile - absolute path of the Canvas document, used as the base.
 * @param maxLength - longest display string before it is shortened.
 * @returns the display string ('' when there is no path).
 */
export function formatInspectorPath(diskPath, documentFile = null, maxLength = 30) {
  const full = typeof diskPath === 'string' ? diskPath : ''
  if (full === '') return ''
  const basename = full.slice(full.lastIndexOf('/') + 1)
  const base = typeof documentFile === 'string' && documentFile !== ''
    ? documentFile.slice(0, documentFile.lastIndexOf('/') + 1)
    : ''
  const relative = base !== '' && full.startsWith(base) && full.length > base.length
    ? full.slice(base.length)
    : full
  const shown = relative.length <= maxLength ? relative : basename
  if (shown.length <= maxLength) return shown
  const head = Math.ceil((maxLength - 1) / 2)
  const tail = Math.floor((maxLength - 1) / 2)
  return `${shown.slice(0, head)}…${shown.slice(-tail)}`
}
