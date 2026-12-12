import { exportToBlob, getCommonBounds } from '@excalidraw/excalidraw'
import { canvasApi } from './api.js'
import { dataUrl, namedImage } from './asset-transfer.js'
import { frameDownloadFile, zipFiles } from './frame-download.js'
import { resolveActiveFrame } from './frame-layers.js'
import { canDownloadOriginal, designSize, exportKind, exportRoots, nativeScale } from './image-export.js'

async function original(doc, id) {
  const file = doc.files[id]
  const ref = file?.originalAssetPath || doc.meta[id]?.assetPath || file?.assetPath
  const url = ref ? canvasApi.assetFile(ref, doc.target, doc.session) : file?.dataURL
  if (!ref && !url?.startsWith('data:image/')) throw new Error(doc.unavailable)
  const response = await fetch(url)
  if (!response.ok) throw new Error(doc.unavailable)
  const blob = await response.blob()
  if (!blob.type.startsWith('image/')) throw new Error(doc.unavailable)
  return blob
}

// Unsaved imports have no host metadata yet. Measure them without changing the scene.
async function measure(doc, id) {
  if (doc.meta[id]?.width && doc.meta[id]?.height) return doc.meta[id]
  const blob = await original(doc, id)
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return { ...doc.meta[id], width:image.naturalWidth, height:image.naturalHeight, mimeType:blob.type }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function prepareDesign(doc, elements) {
  if (!elements.length) throw new Error(doc.empty)
  const kind = exportKind(elements)
  const roots = exportRoots(elements)
  const frame = kind === 'frame' ? roots[0] : null
  const single = kind === 'image' ? roots[0] : null
  const ids = [...new Set(elements.filter(e => e.type === 'image' && e.opacity !== 0).map(e => e.fileId))]
  const meta = {}
  for (const id of ids) meta[id] = await measure(doc, id)
  const [x, y, right, bottom] = getCommonBounds(roots)
  // Mixed diagrams can contain icon images. Keep their diagram export defaults.
  const native = kind === 'mixed' ? null : nativeScale(elements, meta)
  const base = { width: right - x, height: bottom - y, native }
  const source = single && canDownloadOriginal(single) ? meta[single.fileId] : null
  const layers = frame && resolveActiveFrame(elements, { selectedElementIds:{ [frame.id]:true } })
  return {
    doc, elements, roots, frame, layers, ids, kind, base, source,
    name: frame?.name || doc.name,
    defaults: {
      format: source ? 'original' : 'png',
      mode: native ? 'native' : 2,
      padding: !native && !frame ? 24 : 0,
      transparent: true, customWidth: null,
    },
  }
}

export function outputSize(design, options) {
  if (options.format === 'original') return { ...design.source, valid:true, upscale:false }
  return designSize(design.base, options.mode, options.customWidth, options.padding)
}

// Use the same source in the preview and the final render. The editor may
// display a compressed WebP derivative instead.
async function render(design, options, preview = false) {
  const { doc, elements, frame, ids, base } = design
  if (options.format === 'original') return original(doc, ids[0])
  const files = {}
  for (const id of ids) {
    const file = doc.files[id]
    if (file?.dataURL && !file.originalAssetPath && !doc.meta[id]?.assetPath && !file.assetPath) files[id] = file
    else {
      const blob = await original(doc, id)
      files[id] = { id, mimeType:blob.type, dataURL:await dataUrl(blob), created:file?.created ?? 1 }
    }
  }
  const jpg = options.format === 'jpg'
  const size = preview
    ? designSize(base, 720 / (Math.max(1, base.width, base.height) + options.padding * 2), null, options.padding)
    : outputSize(design, options)
  if (!size.valid) throw new Error(doc.invalid)
  return exportToBlob({
    elements, files, exportingFrame:frame, exportPadding:options.padding,
    mimeType: jpg ? 'image/jpeg' : 'image/png',
    appState: {
      exportBackground: jpg || !options.transparent, viewBackgroundColor:'#ffffff',
      exportWithDarkMode:false, exportScale:size.scale,
      frameRendering:{ enabled:true, name:false, outline:false, clip:true },
    },
    getDimensions: () => ({ width:size.width, height:size.height, scale:size.scale }),
  })
}

export function previewDesign(design, options) {
  return render(design, options, true)
}

export async function designFile(design, options = design.defaults) {
  const blob = await render(design, options)
  return namedImage(design.name, blob)
}

export async function frameFile(doc, active, elements) {
  return frameDownloadFile(active, elements, async (name, items) => {
    const item = await prepareDesign(doc, items)
    return designFile({ ...item, name })
  })
}

export async function batchFile(design) {
  const { doc, layers, elements, roots, name } = design
  if (layers) return frameFile(doc, layers, elements)
  return zipFiles(name, roots, async (el, index, prefix) => {
    const unit = el.type === 'frame' ? elements.filter(e => e.id === el.id || e.frameId === el.id) : [el]
    const item = await prepareDesign(doc, unit)
    const label = el.name || el.customData?.dshImage?.label || name
    return designFile({ ...item, name: prefix + ' - ' + label })
  })
}
