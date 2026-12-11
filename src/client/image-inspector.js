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
