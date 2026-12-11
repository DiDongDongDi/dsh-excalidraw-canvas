/**
 * Pluggable Image Backend runner for `dsh-excalidraw-canvas`.
 *
 * Pure Node.js with zero external dependencies (uses global `fetch` and
 * `FormData`). Supports Google Gemini (Nano Banana native RGBA image editing),
 * OpenAI-compatible HTTP endpoints (including `dsh-phalanx` image gateways),
 * and extensible backend dispatch.
 *
 * @module dsh-excalidraw-canvas/host/image-generator
 */
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clampConcurrency, normalizeOpenAiBaseUrl } from './image-settings.js'

const DEFAULT_TIMEOUT_MS = 90_000
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024

/** Map an aspect ratio string to a standard OpenAI pixel dimension when explicit size is omitted. */
function openAiSizeForRatio(aspectRatio) {
  switch (String(aspectRatio ?? '').trim()) {
    case '1:1': return '1024x1024'
    case '16:9':
    case '3:2':
    case '4:3': return '1536x1024'
    case '9:16':
    case '2:3':
    case '3:4': return '1024x1536'
    default: return undefined
  }
}

/** Detect supported raster image MIME type from leading magic bytes, or undefined. */
function sniffRasterMime(bytes) {
  if (!bytes || bytes.length < 4) return undefined
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 6 && bytes.subarray(0, 3).toString('latin1') === 'GIF') return 'image/gif'
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return undefined
}

function isRateLimitStatus(status) {
  return status === 429 || status === 503
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function generateWithGemini({ backend, item, references, timeoutMs }) {
  const base = backend.baseUrl.replace(/\/+$/, '')
  const url = `${base}/models/${encodeURIComponent(backend.model)}:generateContent`
  const parts = []
  for (const ref of references) {
    parts.push({
      inlineData: {
        mimeType: ref.mimeType || 'image/png',
        data: Buffer.from(ref.bytes).toString('base64'),
      },
    })
  }
  const promptText = item.transparent === true && !/transparent|alpha/i.test(item.prompt)
    ? `${item.prompt}\nOutput a PNG with a 100% true transparent alpha background (no solid color fill, no checkerboard pattern).`
    : item.prompt
  parts.push({ text: promptText })

  const generationConfig = {
    responseModalities: ['IMAGE'],
    ...(item.aspectRatio ? { imageConfig: { aspectRatio: item.aspectRatio } } : {}),
  }

  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': backend.apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig,
    }),
  }, timeoutMs)

  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    return {
      ok: false,
      status: res.status,
      rateLimited: isRateLimitStatus(res.status),
      error: `Gemini HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
    }
  }

  const payload = await res.json()
  const candidateParts = payload?.candidates?.[0]?.content?.parts ?? []
  for (const part of candidateParts) {
    const inline = part?.inlineData ?? part?.inline_data
    if (inline && typeof inline.data === 'string' && inline.data !== '') {
      const bytes = Buffer.from(inline.data, 'base64')
      return {
        ok: true,
        bytes,
        mimeType: inline.mimeType ?? inline.mime_type ?? sniffRasterMime(bytes) ?? 'image/png',
        provider: 'gemini',
        model: backend.model,
      }
    }
  }
  return { ok: false, status: 200, rateLimited: false, error: 'Gemini response contained no image part' }
}

async function generateWithOpenAi({ backend, item, references, timeoutMs }) {
  const base = normalizeOpenAiBaseUrl(backend.baseUrl)
  const size = item.size ?? openAiSizeForRatio(item.aspectRatio)
  let res

  if (references.length === 0) {
    const body = {
      model: backend.model,
      prompt: item.prompt,
      ...(item.transparent === true ? { background: 'transparent' } : {}),
      ...(size ? { size } : {}),
      ...(item.quality ? { quality: item.quality } : {}),
    }
    res = await fetchWithTimeout(`${base}/images/generations`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${backend.apiKey}`,
      },
      body: JSON.stringify(body),
    }, timeoutMs)
  } else {
    const form = new FormData()
    form.append('model', backend.model)
    form.append('prompt', item.prompt)
    if (item.transparent === true) form.append('background', 'transparent')
    if (size) form.append('size', size)
    if (item.quality) form.append('quality', item.quality)
    for (let index = 0; index < references.length; index += 1) {
      const ref = references[index]
      const mime = ref.mimeType || 'image/png'
      const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png'
      const field = references.length === 1 ? 'image' : 'image[]'
      form.append(field, new Blob([ref.bytes], { type: mime }), `reference-${index}.${ext}`)
    }
    res = await fetchWithTimeout(`${base}/images/edits`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${backend.apiKey}`,
      },
      body: form,
    }, timeoutMs)
  }

  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    return {
      ok: false,
      status: res.status,
      rateLimited: isRateLimitStatus(res.status),
      error: `OpenAI-compatible HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
    }
  }

  const payload = await res.json()
  const entry = payload?.data?.[0]
  if (entry && typeof entry.b64_json === 'string' && entry.b64_json !== '') {
    const bytes = Buffer.from(entry.b64_json, 'base64')
    return { ok: true, bytes, mimeType: sniffRasterMime(bytes) ?? 'image/png', provider: 'openai', model: backend.model }
  }
  if (entry && typeof entry.url === 'string' && entry.url !== '') {
    const dl = await fetchWithTimeout(entry.url, { method: 'GET' }, timeoutMs)
    if (!dl.ok) {
      return { ok: false, status: dl.status, rateLimited: isRateLimitStatus(dl.status), error: `Failed to download generated image URL (HTTP ${dl.status})` }
    }
    const arrayBuf = await dl.arrayBuffer()
    if (arrayBuf.byteLength > MAX_DOWNLOAD_BYTES) {
      return { ok: false, status: 413, rateLimited: false, error: 'Downloaded image exceeds 20 MB limit' }
    }
    const bytes = Buffer.from(arrayBuf)
    return { ok: true, bytes, mimeType: sniffRasterMime(bytes) ?? 'image/png', provider: 'openai', model: backend.model }
  }
  return { ok: false, status: 200, rateLimited: false, error: 'OpenAI-compatible response contained neither b64_json nor url' }
}

async function generateWithCommand({ backend, item, references, timeoutMs }) {
  const executable = backend.command?.executable
  const args = Array.isArray(backend.command?.args) ? backend.command.args : []
  if (!executable) {
    return { ok: false, status: 400, rateLimited: false, error: 'Command backend has no executable configured' }
  }

  const workDir = await mkdtemp(join(tmpdir(), 'dsh-excalidraw-cmd-'))
  try {
    const referencePaths = []
    for (let index = 0; index < references.length; index += 1) {
      const ref = references[index]
      const ext = ref.mimeType === 'image/jpeg' ? 'jpg' : ref.mimeType === 'image/webp' ? 'webp' : 'png'
      const refFile = join(workDir, `reference-${index}.${ext}`)
      await writeFile(refFile, ref.bytes)
      referencePaths.push(refFile)
    }

    const stdinPayload = JSON.stringify({
      prompt: item.prompt,
      aspectRatio: item.aspectRatio ?? null,
      transparent: item.transparent === true,
      size: item.size ?? null,
      quality: item.quality ?? null,
      referencePaths,
      outputDir: workDir,
    })

    const { code, stdout, stderr, timedOut } = await new Promise((resolveRun, rejectRun) => {
      const child = spawn(executable, args, {
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      const outChunks = []
      const errChunks = []
      let settled = false
      let hitTimeout = false

      const timer = setTimeout(() => {
        hitTimeout = true
        try { child.kill('SIGKILL') } catch { /* already dead */ }
      }, timeoutMs)
      timer.unref?.()

      child.stdout.on('data', chunk => outChunks.push(chunk))
      child.stderr.on('data', chunk => errChunks.push(chunk))
      child.once('error', err => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        rejectRun(err)
      })
      child.once('close', exitCode => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolveRun({
          code: exitCode ?? 1,
          stdout: Buffer.concat(outChunks).toString('utf8'),
          stderr: Buffer.concat(errChunks).toString('utf8'),
          timedOut: hitTimeout,
        })
      })
      child.stdin.on('error', () => { /* ignore EPIPE if child exits early */ })
      child.stdin.end(stdinPayload)
    })

    if (timedOut) {
      return { ok: false, status: 504, rateLimited: false, error: `Command backend timed out after ${timeoutMs}ms` }
    }
    if (code !== 0) {
      const detail = stderr.trim().slice(0, 400) || `exit code ${code}`
      return { ok: false, status: 500, rateLimited: false, error: `Command backend failed (${detail})` }
    }

    const trimmed = stdout.trim()
    let files = []
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed?.files)) files = parsed.files.filter(f => typeof f === 'string' && f.trim() !== '')
      } catch {
        // Fall through to newline parsing.
      }
    }
    if (files.length === 0) {
      files = trimmed.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    }
    if (files.length === 0) {
      return { ok: false, status: 500, rateLimited: false, error: 'Command backend returned no output image paths on stdout' }
    }

    const bytes = await readFile(files[0])
    const mimeType = sniffRasterMime(bytes)
    if (!mimeType) {
      return { ok: false, status: 500, rateLimited: false, error: `Command backend output "${files[0]}" is not a supported raster image` }
    }
    return { ok: true, bytes, mimeType, provider: 'command', model: backend.model || executable }
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

/** Interactions API revision that carries native layer decomposition. */
export const INTERACTIONS_REVISION = '2026-05-20'

/** Model that supports 3-to-6-layer decomposition in one request. */
export const DECOMPOSE_MODEL = 'gemini-nano-banana-3'

/** Minimum and maximum layers one decomposition request may ask for. */
export const DECOMPOSE_MIN_LAYERS = 3
export const DECOMPOSE_MAX_LAYERS = 6

/**
 * Build the official layer-decomposition instruction.
 *
 * The wording follows the model's own reference prompt: it names the exact
 * failure the per-layer path produced — layers re-centred and enlarged — and
 * pins every element to "EXACT original pixel coordinates and scale". Layer 0
 * is always the inpainted opaque plate, so the remaining descriptions start at
 * (2).
 * @param options - `{ layers }`, one `{ label?, description?, prompt? }` per layer.
 * @returns the instruction text.
 */
export function buildDecomposePrompt({ layers, intro = '' } = {}) {
  const list = Array.isArray(layers) ? layers : []
  const entries = list.map((layer, index) => {
    const detail = String(layer?.description ?? layer?.prompt ?? layer?.label ?? '').trim()
    const fallback = index === 0 ? 'the clean, fully inpainted background with every foreground subject removed' : `foreground element ${index}`
    return `(${index + 1}) ${detail || fallback}`
  })
  const subject = entries.length === 1
    ? entries[0]
    : `${entries.slice(0, -1).join(', ')} and ${entries[entries.length - 1]}`
  const head = intro.trim() !== ''
    ? intro.trim()
    : `Decompose this image into ${list.length} separate full-canvas registered layers`
  return `${head}, keeping every element at its EXACT original pixel coordinates and scale `
    + '(do not re-center, enlarge, or crop any layer), each layer registered to the same full canvas: '
    + `${subject}. `
    + 'Layer 1 is the opaque inpainted background; every other layer is isolated on a transparent RGBA canvas '
    + 'and contains only its own pixels, with partial alpha preserved for glass, foliage and soft contact shadows.'
}

/**
 * Collect every image part of an Interactions response, in z order.
 * @param payload - the parsed Interactions response.
 * @returns `{ bytes, mimeType }[]`, layer 0 first.
 */
export function imagesFromInteraction(payload) {
  const images = []
  for (const step of payload?.steps ?? []) {
    if (step?.type !== 'model_output') continue
    for (const part of step?.content ?? []) {
      if (part?.type !== 'image') continue
      if (typeof part?.data !== 'string' || part.data === '') continue
      const bytes = Buffer.from(part.data, 'base64')
      const mimeType = part.mime_type ?? part.mimeType ?? sniffRasterMime(bytes) ?? 'image/png'
      images.push({ bytes, mimeType })
    }
  }
  return images
}

/**
 * Build the Interactions API request body for one decomposition call.
 * @param options - `{ aspectRatio?, imageSize?, thinkingLevel? }`.
 * @returns the request body.
 */
export function buildDecomposeRequest({ aspectRatio, imageSize, thinkingLevel } = {}) {
  return {
    generation_config: { thinking_level: thinkingLevel ?? 'high' },
    response_format: {
      type: 'image',
      mime_type: 'image/png',
      ...(typeof aspectRatio === 'string' && aspectRatio !== '' ? { aspect_ratio: aspectRatio } : {}),
      ...(typeof imageSize === 'string' && imageSize !== '' ? { image_size: imageSize } : {}),
    },
  }
}

/**
 * Split one reference image into 3-6 registered layers in a single request.
 *
 * This is the model's own layer-decomposition path (`v1beta/interactions`, one
 * request, N images back). Generating each layer separately instead makes every
 * call re-imagine the composition, which is what produced oversized subjects.
 * @param options - `{ backend, layers, references, aspectRatio?, imageSize?, thinkingLevel?, timeoutMs? }`.
 * @returns either `{ ok: true, images }` or a failure shaped like the batch results.
 */
export async function decomposeImage({ backend, layers, references = [], aspectRatio, imageSize, thinkingLevel, intro, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  if (backend.provider !== 'gemini') {
    return {
      ok: false,
      status: 400,
      rateLimited: false,
      error: `Layer decomposition needs a Gemini Nano Banana 3 Image Backend; the active one is "${backend.provider}".`,
    }
  }
  const list = Array.isArray(layers) ? layers : []
  if (list.length < DECOMPOSE_MIN_LAYERS || list.length > DECOMPOSE_MAX_LAYERS) {
    return {
      ok: false,
      status: 400,
      rateLimited: false,
      error: `Layer decomposition takes ${DECOMPOSE_MIN_LAYERS}-${DECOMPOSE_MAX_LAYERS} layers; ${list.length} were described.`,
    }
  }
  if (references.length === 0) {
    return { ok: false, status: 400, rateLimited: false, error: 'Layer decomposition needs a reference image to decompose.' }
  }

  const base = backend.baseUrl.replace(/\/+$/, '')
  const url = `${base}/interactions`
  const input = []
  for (const reference of references) {
    input.push({ type: 'image', mime_type: reference.mimeType || 'image/png', data: Buffer.from(reference.bytes).toString('base64') })
  }
  input.push({ type: 'text', text: buildDecomposePrompt({ layers: list, intro }) })

  // The documented guidance is a client timeout of 300 s or more: a dense
  // decomposition takes minutes. Callers pass their export timeout, which is
  // usually shorter, so take the larger of the two.
  const budget = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.max(timeoutMs, 300_000) : 300_000
  let res
  try {
    res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': backend.apiKey,
        'Api-Revision': INTERACTIONS_REVISION,
      },
      body: JSON.stringify({
        model: DECOMPOSE_MODEL,
        input,
        ...buildDecomposeRequest({ aspectRatio, imageSize, thinkingLevel }),
      }),
    }, budget)
  } catch (error) {
    return { ok: false, status: 0, rateLimited: false, error: String(error?.message ?? error) }
  }

  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    return {
      ok: false,
      status: res.status,
      rateLimited: isRateLimitStatus(res.status),
      error: `Gemini Interactions HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
    }
  }

  const payload = await res.json()
  const images = imagesFromInteraction(payload)
  if (images.length === 0) {
    return { ok: false, status: 200, rateLimited: false, error: 'The decomposition response contained no image layers.' }
  }
  return { ok: true, images, model: DECOMPOSE_MODEL }
}

/**
 * Build the official object-segmentation instruction.
 *
 * Segmentation keeps the source pixels (and therefore the source position,
 * scale and lighting), which layer decomposition does not: decomposition
 * re-imagines each foreground layer, and on a real photo that re-imagined table
 * came back rotated and enlarged. Use this mode when the cutout must stack back
 * onto the plate exactly.
 * @param options - `{ description }`, what to cut out.
 * @returns the instruction text.
 */
export function buildSegmentPrompt({ description } = {}) {
  const subject = String(description ?? '').trim()
  return `Segment and extract only ${subject === '' ? 'the requested subject' : subject} onto a transparent background. `
    + 'Keep the object at its original canvas position, scale, lighting, and edge detail. '
    + 'Remove every other object, the cast shadows of the removed objects, and the background.'
}

/**
 * Build the Interactions API request body for one segmentation call.
 * @param options - `{ aspectRatio?, imageSize? }`.
 * @returns the request body.
 */
export function buildSegmentRequest({ aspectRatio, imageSize } = {}) {
  return {
    generation_config: { thinking_level: 'high' },
    response_format: {
      type: 'image',
      // A cutout with alpha needs "transparent"; combining it with image/jpeg is a 400.
      background: 'transparent',
      mime_type: 'image/png',
      ...(typeof aspectRatio === 'string' && aspectRatio !== '' ? { aspect_ratio: aspectRatio } : {}),
      ...(typeof imageSize === 'string' && imageSize !== '' ? { image_size: imageSize } : {}),
    },
  }
}

/**
 * Cut one object out of a reference image at its original canvas position.
 * @param options - `{ backend, description, references, aspectRatio?, imageSize?, timeoutMs? }`.
 * @returns either `{ ok: true, bytes, mimeType }` or a failure shaped like the batch results.
 */
export async function segmentImage({ backend, description, references = [], aspectRatio, imageSize, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  if (backend.provider !== 'gemini') {
    return {
      ok: false,
      status: 400,
      rateLimited: false,
      error: `Object segmentation needs a Gemini Nano Banana 3 Image Backend; the active one is "${backend.provider}".`,
    }
  }
  if (references.length === 0) {
    return { ok: false, status: 400, rateLimited: false, error: 'Object segmentation needs a reference image to cut from.' }
  }
  const input = []
  for (const reference of references) {
    input.push({ type: 'image', mime_type: reference.mimeType || 'image/png', data: Buffer.from(reference.bytes).toString('base64') })
  }
  input.push({ type: 'text', text: buildSegmentPrompt({ description }) })

  const base = backend.baseUrl.replace(/\/+$/, '')
  const budget = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.max(timeoutMs, 120_000) : 120_000
  let res
  try {
    res = await fetchWithTimeout(`${base}/interactions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': backend.apiKey,
        'Api-Revision': INTERACTIONS_REVISION,
      },
      body: JSON.stringify({ model: DECOMPOSE_MODEL, input, ...buildSegmentRequest({ aspectRatio, imageSize }) }),
    }, budget)
  } catch (error) {
    return { ok: false, status: 0, rateLimited: false, error: String(error?.message ?? error) }
  }

  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    return {
      ok: false,
      status: res.status,
      rateLimited: isRateLimitStatus(res.status),
      error: `Gemini Interactions HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
    }
  }

  const payload = await res.json()
  const images = imagesFromInteraction(payload)
  if (images.length === 0) {
    return { ok: false, status: 200, rateLimited: false, error: 'The segmentation response contained no image.' }
  }
  return { ok: true, bytes: images[0].bytes, mimeType: images[0].mimeType, provider: backend.provider, model: DECOMPOSE_MODEL }
}

/**
 * Generate or edit one raster image using the resolved Image Backend.
 * @param options - `{ backend, item, references?, timeoutMs? }`.
 */
export async function generateOneImage({ backend, item, references = [], timeoutMs = DEFAULT_TIMEOUT_MS }) {
  try {
    if (backend.provider === 'gemini') {
      return await generateWithGemini({ backend, item, references, timeoutMs })
    }
    if (backend.provider === 'openai') {
      return await generateWithOpenAi({ backend, item, references, timeoutMs })
    }
    if (backend.provider === 'command') {
      return await generateWithCommand({ backend, item, references, timeoutMs })
    }
    return { ok: false, status: 400, rateLimited: false, error: `Unsupported image backend "${String(backend.provider)}"` }
  } catch (error) {
    return { ok: false, status: 0, rateLimited: false, error: String(error?.message ?? error) }
  }
}

/**
 * Execute a batch of image generations/edits in sequential chunks bounded by
 * `concurrency` (default 3). On HTTP 429 or 503 (rate limit / capacity error),
 * immediately stops launching subsequent chunks (fail-fast) and marks all
 * unstarted items as skipped so completed results still land safely.
 */
export async function generateImagesBatch({ backend, items, references = [], concurrency, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const cap = clampConcurrency(concurrency ?? backend?.concurrency)
  const results = []
  let haltedStatus = null

  for (let offset = 0; offset < items.length; offset += cap) {
    const chunk = items.slice(offset, offset + cap)
    if (haltedStatus !== null) {
      for (let i = 0; i < chunk.length; i += 1) {
        results.push({
          index: offset + i,
          item: chunk[i],
          ok: false,
          status: haltedStatus,
          rateLimited: true,
          skipped: true,
          error: `Skipped due to upstream rate limit / capacity error (HTTP ${haltedStatus})`,
        })
      }
      continue
    }

    const chunkOutcomes = await Promise.all(
      chunk.map((item, idx) => generateOneImage({ backend, item, references, timeoutMs })
        .then(outcome => ({ index: offset + idx, item, ...outcome }))),
    )
    for (const entry of chunkOutcomes) {
      results.push(entry)
      if (entry.ok !== true && entry.rateLimited === true && haltedStatus === null) {
        haltedStatus = entry.status || 429
      }
    }
  }

  return results
}
