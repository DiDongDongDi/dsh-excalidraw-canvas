/**
 * Read and write Excalidraw scenes embedded inside `.excalidraw.png` and
 * `.excalidraw.svg` files, using Excalidraw's own native payload format so
 * files stay 100% interoperable with excalidraw.com, Obsidian, VS Code, and
 * Orca's Excalidraw plugin.
 *
 * Pure Node.js with zero external dependencies (uses `node:zlib`).
 *
 * @module dsh-excalidraw-canvas/host/excalidraw-image
 */
import { deflateSync, inflateSync } from 'node:zlib'

/** Excalidraw's official MIME keyword for embedded scenes in PNG tEXt and SVG metadata. */
export const EXCALIDRAW_MIME = 'application/vnd.excalidraw+json'

const NO_SCENE_HINT = 'has no embedded Excalidraw scene (export it with "Embed scene" enabled)'
const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const JSON_LEADING = /^\s*\{/

/** Minimal valid 1x1 SVG placeholder used until a real bitmap/SVG render exists. */
export const BLANK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1" viewBox="0 0 1 1"></svg>'

/**
 * Detect the canvas document format from a file path or filename.
 * @param filePath - filename or path.
 * @returns `'excalidraw.png'`, `'excalidraw.svg'`, `'excalidraw'`, or `null`.
 */
export function documentFormatOf(filePath) {
  const lower = String(filePath ?? '').toLowerCase()
  if (lower.endsWith('.excalidraw.png')) return 'excalidraw.png'
  if (lower.endsWith('.excalidraw.svg')) return 'excalidraw.svg'
  if (lower.endsWith('.excalidraw')) return 'excalidraw'
  return null
}

/** Whether a filename or path is a supported editable Excalidraw document. */
export function isCanvasFile(filePath) {
  return documentFormatOf(filePath) !== null
}

/** Strip `.excalidraw.png`, `.excalidraw.svg`, or `.excalidraw` from a filename. */
export function stripCanvasExt(filename) {
  return String(filename ?? '').replace(/\.excalidraw(?:\.(?:png|svg))?$/i, '')
}

function toByteString(bytes) {
  let text = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return text
}

function fromByteString(text) {
  const bytes = new Uint8Array(text.length)
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 0xff
  }
  return bytes
}

/** Encode a scene JSON string into Excalidraw's compressed byte-string payload. */
function encodePayload(sceneJson) {
  const compressed = deflateSync(Buffer.from(sceneJson, 'utf8'))
  return {
    version: '1',
    encoding: 'bstring',
    compressed: true,
    encoded: toByteString(compressed),
  }
}

/** Decode an Excalidraw embedded payload (v1/v2 compressed/raw, or legacy plain scene JSON). */
function decodePayload(payloadJson) {
  let data
  try {
    data = JSON.parse(payloadJson)
  } catch {
    throw new Error('its embedded Excalidraw scene is damaged')
  }
  if (data === null || typeof data !== 'object') {
    throw new Error('its embedded Excalidraw scene is damaged')
  }
  if (!('encoded' in data)) {
    if (data.type === 'excalidraw') return payloadJson
    throw new Error('its embedded Excalidraw scene is damaged')
  }
  if (data.encoding !== 'bstring' || typeof data.encoded !== 'string') {
    throw new Error(`its embedded Excalidraw scene has an unknown encoding (${String(data.encoding)})`)
  }
  try {
    const raw = fromByteString(data.encoded)
    return data.compressed
      ? inflateSync(raw).toString('utf8')
      : Buffer.from(raw).toString('utf8')
  } catch {
    throw new Error('its embedded Excalidraw scene is damaged')
  }
}

// ---------------------------------------------------------------------------
// SVG embedded scene
// ---------------------------------------------------------------------------

const SVG_PAYLOAD_TYPE = `<!-- payload-type:${EXCALIDRAW_MIME} -->`
const SVG_PAYLOAD_RE = /<!-- payload-start -->\s*(.+?)\s*<!-- payload-end -->/
const SVG_PAYLOAD_SPAN_RE = /<!-- payload-type:application\/vnd\.excalidraw\+json -->[^]*?<!-- payload-end -->/
const SVG_ROOT_RE = /<svg\b[^>]*?(\/?)>/
const SVG_EMPTY_METADATA_RE = /<metadata\s*(?:\/>|>\s*<\/metadata>)/

/**
 * Extract the embedded scene JSON string from an Excalidraw SVG.
 * @param svg - SVG markup.
 * @returns the raw scene JSON string.
 */
export function readSvgScene(svg) {
  if (typeof svg !== 'string' || !SVG_ROOT_RE.test(svg)) {
    throw new Error('the file is not an SVG image')
  }
  if (!svg.includes(SVG_PAYLOAD_TYPE)) {
    throw new Error(`the SVG ${NO_SCENE_HINT}`)
  }
  const encoded = SVG_PAYLOAD_RE.exec(svg)?.[1]
  if (encoded === undefined) {
    throw new Error('its embedded Excalidraw scene is damaged')
  }
  let decoded
  try {
    decoded = Buffer.from(encoded, 'base64').toString('latin1')
  } catch {
    throw new Error('its embedded Excalidraw scene is damaged')
  }
  const version = /<!-- payload-version:(\d+) -->/.exec(svg)?.[1] ?? '1'
  return decodePayload(version === '1' ? Buffer.from(fromByteString(decoded)).toString('utf8') : decoded)
}

/**
 * Embed `sceneJson` into SVG markup in Excalidraw's native `<metadata>` format,
 * replacing any previously embedded scene payload.
 * @param svg - SVG markup.
 * @param sceneJson - serialized scene JSON string.
 * @returns updated SVG markup.
 */
export function embedSvgScene(svg, sceneJson) {
  const payload = `${SVG_PAYLOAD_TYPE}<!-- payload-version:2 --><!-- payload-start -->`
    + `${Buffer.from(JSON.stringify(encodePayload(sceneJson)), 'latin1').toString('base64')}<!-- payload-end -->`

  if (SVG_PAYLOAD_SPAN_RE.test(svg)) {
    return svg.replace(SVG_PAYLOAD_SPAN_RE, () => payload)
  }
  if (SVG_EMPTY_METADATA_RE.test(svg)) {
    return svg.replace(SVG_EMPTY_METADATA_RE, () => `<metadata>${payload}</metadata>`)
  }
  if (!SVG_ROOT_RE.test(svg)) {
    throw new Error('the file is not an SVG image')
  }
  return svg.replace(SVG_ROOT_RE, (root, selfClosing) => (
    selfClosing
      ? `${root.slice(0, -2).trimEnd()}><metadata>${payload}</metadata></svg>`
      : `${root}<metadata>${payload}</metadata>`
  ))
}

/**
 * Inspect how an Excalidraw SVG was exported: its scale, background, and dark filter.
 * @param svg - SVG markup.
 * @returns `{ scale, background, dark }`.
 */
export function readSvgLook(svg) {
  const root = SVG_ROOT_RE.exec(svg)?.[0] ?? ''
  const attr = name => new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(root)?.[1]
  const width = Number(attr('width'))
  const viewBoxWidth = Number(attr('viewBox')?.trim().split(/[\s,]+/)[2])
  const scale = width > 0 && viewBoxWidth > 0 ? Math.round((width / viewBoxWidth) * 100) / 100 : 1
  return {
    scale,
    background: /<\/defs>\s*<rect\s+x="0"\s+y="0"/.test(svg),
    dark: /^\s*invert\(/.test(attr('filter') ?? ''),
  }
}

// ---------------------------------------------------------------------------
// PNG embedded scene (tEXt chunk + IEEE CRC32)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

/** Whether `bytes` begins with the 8-byte PNG file signature. */
export function isPng(bytes) {
  if (!bytes || bytes.length < PNG_SIGNATURE.length) return false
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false
  }
  return true
}

/** Parse a PNG byte buffer into `{ name, data }[]` chunks. */
export function readPngChunks(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (!isPng(bytes)) throw new Error('the file is not a PNG image')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const chunks = []
  let offset = PNG_SIGNATURE.length
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset)
    const name = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    )
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > bytes.length) throw new Error('the PNG image is truncated')
    chunks.push({ name, data: bytes.subarray(dataStart, dataEnd) })
    offset = dataEnd + 4
    if (name === 'IEND') break
  }
  if (chunks.length === 0 || chunks[0].name !== 'IHDR') {
    throw new Error('the PNG image is missing an IHDR header')
  }
  return chunks
}

/** Serialize PNG chunks back into a valid PNG `Buffer` with recomputed CRC32 values. */
export function writePngChunks(chunks) {
  let total = PNG_SIGNATURE.length
  for (const chunk of chunks) total += 12 + chunk.data.length
  const out = Buffer.allocUnsafe(total)
  out.set(PNG_SIGNATURE, 0)
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  let offset = PNG_SIGNATURE.length
  for (const chunk of chunks) {
    const data = chunk.data
    view.setUint32(offset, data.length)
    out[offset + 4] = chunk.name.charCodeAt(0)
    out[offset + 5] = chunk.name.charCodeAt(1)
    out[offset + 6] = chunk.name.charCodeAt(2)
    out[offset + 7] = chunk.name.charCodeAt(3)
    out.set(data, offset + 8)
    const crc = crc32(out.subarray(offset + 4, offset + 8 + data.length))
    view.setUint32(offset + 8 + data.length, crc)
    offset += 12 + data.length
  }
  return out
}

function readTextChunk(chunk, keyword) {
  if (chunk.name !== 'tEXt') return undefined
  const nul = chunk.data.indexOf(0)
  if (nul === -1) return undefined
  const key = Buffer.from(chunk.data.subarray(0, nul)).toString('latin1')
  if (key !== keyword) return undefined
  return Buffer.from(chunk.data.subarray(nul + 1)).toString('latin1')
}

/**
 * Extract the embedded scene JSON string from an Excalidraw PNG.
 * @param bytes - PNG bytes.
 * @returns the raw scene JSON string.
 */
export function readPngScene(bytes) {
  const chunks = readPngChunks(bytes)
  for (const chunk of chunks) {
    const text = readTextChunk(chunk, EXCALIDRAW_MIME)
    if (text !== undefined) return decodePayload(text)
  }
  throw new Error(`the PNG ${NO_SCENE_HINT}`)
}

/**
 * Embed `sceneJson` into a PNG byte buffer in Excalidraw's native `tEXt` chunk
 * right after `IHDR`, replacing any previously embedded scene chunk.
 * @param bytes - source PNG bytes.
 * @param sceneJson - serialized scene JSON string.
 * @returns new PNG `Buffer` carrying the embedded scene.
 */
export function embedPngScene(bytes, sceneJson) {
  const chunks = readPngChunks(bytes).filter(chunk => readTextChunk(chunk, EXCALIDRAW_MIME) === undefined)
  const text = fromByteString(`${EXCALIDRAW_MIME}\0${JSON.stringify(encodePayload(sceneJson))}`)
  // Insert right after IHDR: Excalidraw inspects the first tEXt chunk of a PNG.
  chunks.splice(1, 0, { name: 'tEXt', data: text })
  return writePngChunks(chunks)
}

/** Create a valid 1x1 transparent PNG placeholder until a rendered image replaces it. */
export function blankPng() {
  const header = new Uint8Array(13)
  new DataView(header.buffer).setUint32(0, 1)
  new DataView(header.buffer).setUint32(4, 1)
  header.set([8, 6, 0, 0, 0], 8) // 8-bit RGBA
  return writePngChunks([
    { name: 'IHDR', data: header },
    { name: 'IDAT', data: deflateSync(new Uint8Array(5)) },
    { name: 'IEND', data: new Uint8Array(0) },
  ])
}

// ---------------------------------------------------------------------------
// Document-level decode / encode helpers (including rename auto-conversion)
// ---------------------------------------------------------------------------

function emptyScene() {
  return {
    type: 'excalidraw',
    version: 2,
    source: 'dsh-excalidraw-canvas',
    elements: [],
    appState: { viewBackgroundColor: '#ffffff', gridSize: null },
    files: {},
  }
}

/**
 * Decode a `.excalidraw`, `.excalidraw.png`, or `.excalidraw.svg` file buffer
 * into an Excalidraw scene object.
 *
 * Gracefully handles empty files and files renamed from another Excalidraw
 * format (for example, renaming `arch.excalidraw` to `arch.excalidraw.png`).
 *
 * @param filePath - path whose extension declares the target format.
 * @param raw - raw file `Buffer`.
 * @returns `{ scene, format, converted }`.
 */
export function decodeDocumentFile(filePath, raw) {
  const format = documentFormatOf(filePath)
  if (format === null) {
    throw new Error(`${filePath} is not an .excalidraw, .excalidraw.png, or .excalidraw.svg document`)
  }
  const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw)
  if (bytes.length === 0) {
    return { scene: emptyScene(), format, converted: false }
  }

  if (format === 'excalidraw') {
    const text = bytes.toString('utf8')
    if (text.trim() === '') return { scene: emptyScene(), format, converted: false }
    if (isPng(bytes)) {
      return { scene: JSON.parse(readPngScene(bytes)), format, converted: true }
    }
    if (/^\s*(?:<\?xml[^>]*>\s*)?<svg\b/.test(text)) {
      return { scene: JSON.parse(readSvgScene(text)), format, converted: true }
    }
    try {
      return { scene: JSON.parse(text), format, converted: false }
    } catch {
      throw new Error(`${filePath} is not valid JSON`)
    }
  }

  if (format === 'excalidraw.svg') {
    const text = bytes.toString('utf8')
    if (text.trim() === '') return { scene: emptyScene(), format, converted: false }
    if (isPng(bytes)) {
      return { scene: JSON.parse(readPngScene(bytes)), format, converted: true }
    }
    if (JSON_LEADING.test(text)) {
      return { scene: JSON.parse(text), format, converted: true }
    }
    return { scene: JSON.parse(readSvgScene(text)), format, converted: false }
  }

  // format === 'excalidraw.png'
  if (isPng(bytes)) {
    return { scene: JSON.parse(readPngScene(bytes)), format, converted: false }
  }
  const text = bytes.toString('utf8')
  if (text.trim() === '') return { scene: emptyScene(), format, converted: false }
  if (JSON_LEADING.test(text)) {
    return { scene: JSON.parse(text), format, converted: true }
  }
  if (/^\s*(?:<\?xml[^>]*>\s*)?<svg\b/.test(text)) {
    return { scene: JSON.parse(readSvgScene(text)), format, converted: true }
  }
  throw new Error(`${filePath} is not a PNG image`)
}

/**
 * Encode an Excalidraw scene for writing to `.excalidraw`, `.excalidraw.png`,
 * or `.excalidraw.svg`.
 *
 * @param filePath - target file path.
 * @param scene - Excalidraw scene envelope.
 * @param renderedBytes - optional rendered PNG `Buffer` or SVG string/`Buffer`.
 * @returns `Buffer` ready to be written to disk.
 */
export function encodeDocumentFile(filePath, scene, renderedBytes = null) {
  const format = documentFormatOf(filePath)
  const json = JSON.stringify(scene)
  if (format === 'excalidraw' || format === null) {
    return Buffer.from(json, 'utf8')
  }
  if (format === 'excalidraw.svg') {
    const svgText = renderedBytes === null || renderedBytes === undefined
      ? BLANK_SVG
      : (typeof renderedBytes === 'string' ? renderedBytes : Buffer.from(renderedBytes).toString('utf8'))
    const baseSvg = SVG_ROOT_RE.test(svgText) ? svgText : BLANK_SVG
    return Buffer.from(embedSvgScene(baseSvg, json), 'utf8')
  }
  // format === 'excalidraw.png'
  const basePng = renderedBytes !== null && renderedBytes !== undefined && isPng(renderedBytes)
    ? renderedBytes
    : blankPng()
  return embedPngScene(basePng, json)
}
