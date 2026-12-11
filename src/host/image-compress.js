/**
 * Optional zero-native-dependency Host image compressor for derived display
 * assets. Uses local `cwebp` when present on PATH and falls back cleanly to
 * lossless original bytes when absent. Never mutates original image files.
 *
 * @module dsh-excalidraw-canvas/host/image-compress
 */
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { mimeToExt } from './asset-store.js'

const execFileAsync = promisify(execFile)
let cwebpChecked = false
let cwebpAvailable = false

/** Probe once whether `cwebp` is available on PATH. */
export async function hasCwebp() {
  if (cwebpChecked) return cwebpAvailable
  cwebpChecked = true
  try {
    await execFileAsync('cwebp', ['-version'], { timeout: 3000 })
    cwebpAvailable = true
  } catch {
    cwebpAvailable = false
  }
  return cwebpAvailable
}

/** Read PNG or JPEG pixel dimensions cheaply from header bytes (for proportional resize). */
function readDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null
  // PNG: signature + IHDR width/height at bytes 16..23
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
  }
  // JPEG: scan SOF0/SOF2 markers
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) break
      const marker = buffer[offset + 1]
      const len = buffer.readUInt16BE(offset + 2)
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)) {
        return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) }
      }
      if (len < 2) break
      offset += 2 + len
    }
  }
  return null
}

/**
 * Create a non-destructive display compressor matching `storageSettings`.
 * Returns `null` when `imageCompression !== 'webp'` (lossless default).
 */
export function createHostDisplayCompressor(storageSettings) {
  if (!storageSettings || storageSettings.imageCompression !== 'webp') return null
  const q = Math.round(Math.min(98, Math.max(50, Number(storageSettings.webpQuality ?? 0.9) * 100)))
  const maxDim = Math.round(Number(storageSettings.maxImageDimension ?? 0))
  const suffix = maxDim > 0 ? `disp_q${q}_d${maxDim}` : `disp_q${q}`

  return async (buffer, mimeType) => {
    const lower = String(mimeType ?? '').toLowerCase()
    if (lower === 'image/svg+xml' || lower === 'image/gif') return null
    if (lower === 'image/webp' && maxDim <= 0) return null
    if (!(await hasCwebp())) return null

    const dir = await mkdtemp(join(tmpdir(), 'dsh-exc-webp-'))
    const inPath = join(dir, `in.${mimeToExt(lower)}`)
    const outPath = join(dir, 'out.webp')
    try {
      await writeFile(inPath, buffer)
      const args = ['-q', String(q), '-quiet']
      if (maxDim > 0) {
        const dims = readDimensions(buffer)
        if (dims && (dims.width > maxDim || dims.height > maxDim)) {
          if (dims.width >= dims.height) args.push('-resize', String(maxDim), '0')
          else args.push('-resize', '0', String(maxDim))
        }
      }
      args.push(inPath, '-o', outPath)
      await execFileAsync('cwebp', args, { timeout: 15000 })
      const webp = await readFile(outPath)
      if (webp.length === 0 || webp.length >= buffer.length) return null
      return { buffer: webp, mimeType: 'image/webp', suffix }
    } catch {
      return null
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  }
}
