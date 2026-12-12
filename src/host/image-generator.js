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
import { GIF_DEFAULTS, gifError, gifSize } from '../shared/gif.js'

const DEFAULT_TIMEOUT_MS = 90_000
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024

// GPT Image 2 accepts custom sizes on a 16 px grid. Other compatible
// backends may only accept the three standard sizes.
function openAiSizeForRatio(aspectRatio, model) {
  const ratio = String(aspectRatio ?? '').trim()
  if (/^gpt-image-2(?:[.-]|$)/i.test(model)) {
    switch (ratio) {
      case '16:9': return '1536x864'
      case '9:16': return '864x1536'
      case '4:3': return '1344x1008'
      case '3:4': return '1008x1344'
      case '4:5': return '1024x1280'
      case '5:4': return '1280x1024'
    }
  }
  switch (ratio) {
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

/**
 * Map a Canvas aspect ratio string to 2K-class pixel dimensions for Volcengine
 * Ark / Doubao Seedream 4.0/4.5/5.0 (whose newer models reject < ~3.6M px).
 */
function arkSizeForRatio(aspectRatio) {
  switch (String(aspectRatio ?? '').trim()) {
    case '1:1': return '2048x2048'
    case '16:9': return '2560x1440'
    case '9:16': return '1440x2560'
    case '4:3': return '2304x1728'
    case '3:4': return '1728x2304'
    case '4:5': return '1856x2304'
    case '3:2': return '2496x1664'
    case '2:3': return '1664x2496'
    default: return '2K'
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

async function fetchWithTimeout(url, init, timeoutMs, externalSignal = null) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()
  const onExternalAbort = () => controller.abort(externalSignal.reason)
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer)
      controller.abort(externalSignal.reason)
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort)
  }
}

async function generateWithGemini({ backend, item, references, timeoutMs, signal }) {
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

  const imageConfig = {
    ...(item.aspectRatio ? { aspectRatio: item.aspectRatio } : {}),
    ...(item.transparent === true ? { background: 'transparent' } : {}),
    ...(typeof item.imageSize === 'string' && item.imageSize !== '' ? { imageSize: item.imageSize } : {}),
  }
  const generationConfig = {
    responseModalities: ['IMAGE'],
    ...(Object.keys(imageConfig).length > 0 ? { imageConfig } : {}),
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
  }, timeoutMs, signal)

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

/** Decode an OpenAI / Volcengine Ark `{ data: [{ b64_json | url }] }` response. */
async function decodeDataArrayImageResponse({ res, provider, label, model, timeoutMs, signal }) {
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    return {
      ok: false,
      status: res.status,
      rateLimited: isRateLimitStatus(res.status),
      error: `${label} HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
    }
  }
  const payload = await res.json()
  const entry = payload?.data?.[0]
  if (entry && typeof entry.b64_json === 'string' && entry.b64_json !== '') {
    const bytes = Buffer.from(entry.b64_json, 'base64')
    return { ok: true, bytes, mimeType: sniffRasterMime(bytes) ?? 'image/png', provider, model }
  }
  if (entry && typeof entry.url === 'string' && entry.url !== '') {
    const dl = await fetchWithTimeout(entry.url, { method: 'GET' }, timeoutMs, signal)
    if (!dl.ok) {
      return { ok: false, status: dl.status, rateLimited: isRateLimitStatus(dl.status), error: `Failed to download ${label} generated image URL (HTTP ${dl.status})` }
    }
    const arrayBuf = await dl.arrayBuffer()
    if (arrayBuf.byteLength > MAX_DOWNLOAD_BYTES) {
      return { ok: false, status: 413, rateLimited: false, error: 'Downloaded image exceeds 20 MB limit' }
    }
    const bytes = Buffer.from(arrayBuf)
    return { ok: true, bytes, mimeType: sniffRasterMime(bytes) ?? 'image/png', provider, model }
  }
  return { ok: false, status: 200, rateLimited: false, error: `${label} response contained neither b64_json nor url` }
}

function encodeRefDataUri(ref) {
  const mime = String(ref.mimeType || 'image/png').toLowerCase()
  return `data:${mime};base64,${Buffer.from(ref.bytes).toString('base64')}`
}

async function generateWithOpenAi({ backend, item, references, timeoutMs, signal }) {
  const base = normalizeOpenAiBaseUrl(backend.baseUrl)
  const gif = item.outputFormat === 'gif'
  const size = item.size ?? (gif ? gifSize(item.aspectRatio) : openAiSizeForRatio(item.aspectRatio, backend.model))
  const animation = gif ? {
    output_format: 'gif',
    frame_count: item.frameCount ?? GIF_DEFAULTS.frameCount,
    frame_duration_ms: item.frameDurationMs ?? GIF_DEFAULTS.frameDurationMs,
  } : {}
  let res

  if (references.length === 0) {
    const body = {
      model: backend.model,
      prompt: item.prompt,
      ...animation,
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
    }, timeoutMs, signal)
  } else {
    const form = new FormData()
    form.append('model', backend.model)
    form.append('prompt', item.prompt)
    for (const [field, value] of Object.entries(animation)) form.append(field, String(value))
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
    }, timeoutMs, signal)
  }

  const result = await decodeDataArrayImageResponse({
    res,
    provider: 'openai',
    label: 'OpenAI-compatible',
    model: backend.model,
    timeoutMs,
    signal,
  })
  if (gif && result.ok && (result.mimeType !== 'image/gif' || result.bytes.length < 13 ||
    !/^GIF8[79]a$/.test(result.bytes.toString('ascii', 0, 6)))) {
    return { ok: false, status: 502, rateLimited: false, error: 'The backend did not return a GIF. Check GIF access for this model.' }
  }
  return result
}

/**
 * Volcengine Ark / Doubao Seedream adapter:
 * - Both text-to-image and single/multi-reference edits POST JSON to `/images/generations`
 * - Reference images are passed as lowercase `data:<mime>;base64,...` strings in `image`
 * - Aspect ratios map to 2K-class dimensions; `watermark` defaults to `false`;
 *   `sequential_image_generation` is pinned to `"disabled"` for single-image predictability.
 */
async function generateWithArk({ backend, item, references, timeoutMs, signal }) {
  const base = normalizeOpenAiBaseUrl(backend.baseUrl)
  const size = item.size ?? arkSizeForRatio(item.aspectRatio)
  const promptText = item.transparent === true && !/transparent|alpha/i.test(item.prompt)
    ? `${item.prompt}\nRender the subject cleanly isolated on a plain transparent or minimal background.`
    : item.prompt
  const body = {
    model: backend.model,
    prompt: promptText,
    size,
    response_format: 'b64_json',
    watermark: backend.watermark === true,
    sequential_image_generation: 'disabled',
  }
  if (references.length === 1) body.image = encodeRefDataUri(references[0])
  else if (references.length > 1) body.image = references.map(encodeRefDataUri)

  const res = await fetchWithTimeout(`${base}/images/generations`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${backend.apiKey}`,
    },
    body: JSON.stringify(body),
  }, timeoutMs, signal)

  return decodeDataArrayImageResponse({
    res,
    provider: 'ark',
    label: 'Volcengine Ark',
    model: backend.model,
    timeoutMs,
    signal,
  })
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
export async function decomposeImage({ backend, layers, references = [], aspectRatio, imageSize, thinkingLevel, intro, timeoutMs = DEFAULT_TIMEOUT_MS, signal }) {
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
    }, budget, signal)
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
export async function segmentImage({ backend, description, references = [], aspectRatio, imageSize, timeoutMs = DEFAULT_TIMEOUT_MS, signal }) {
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
    }, budget, signal)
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

/** Resolve the Gemini Nano Banana 3 model id from active backend config. */
export function resolveNanoBananaModel(backend) {
  const configured = String(backend?.model ?? '').trim()
  if (/nano-banana-3|gemini-3/i.test(configured)) return configured
  return DECOMPOSE_MODEL
}

/** Collect all inline data parts (and text parts) from a `:generateContent` response. */
function partsFromGenerateContent(payload) {
  const candidateParts = payload?.candidates?.[0]?.content?.parts ?? []
  const media = []
  const texts = []
  for (const part of candidateParts) {
    const inline = part?.inlineData ?? part?.inline_data
    if (inline && typeof inline.data === 'string' && inline.data !== '') {
      const bytes = Buffer.from(inline.data, 'base64')
      const mimeType = inline.mimeType ?? inline.mime_type ?? sniffRasterMime(bytes) ?? 'application/octet-stream'
      media.push({ bytes, mimeType })
    } else if (typeof part?.text === 'string' && part.text.trim() !== '') {
      texts.push(part.text)
    }
  }
  return { media, texts }
}

/** Collect all text parts of an Interactions response. */
function textsFromInteraction(payload) {
  const texts = []
  for (const step of payload?.steps ?? []) {
    if (step?.type !== 'model_output') continue
    for (const part of step?.content ?? []) {
      if (part?.type === 'text' && typeof part?.text === 'string' && part.text.trim() !== '') {
        texts.push(part.text)
      }
    }
  }
  return texts
}

/** Shared `v1beta/interactions` POST helper with `Api-Revision` header & error normalization. */
async function postInteractions({ backend, model, input, generationConfig, responseFormat, responseModalities, timeoutMs, signal }) {
  const base = backend.baseUrl.replace(/\/+$/, '')
  let res
  try {
    res = await fetchWithTimeout(`${base}/interactions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': backend.apiKey,
        'Api-Revision': INTERACTIONS_REVISION,
      },
      body: JSON.stringify({
        model,
        input,
        ...(generationConfig ? { generation_config: generationConfig } : {}),
        ...(responseModalities ? { response_modalities: responseModalities } : {}),
        ...(responseFormat ? { response_format: responseFormat } : {}),
      }),
    }, timeoutMs, signal)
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
  return { ok: true, transport: 'interactions', payload: await res.json() }
}

/** Whether a `:generateContent` 400/404 response indicates an unsupported `task` / endpoint shape. */
function isUnsupportedTaskFallback(status, detail) {
  if (status === 404) return true
  if (status !== 400) return false
  return /\btask\b|imageConfig|image_config|unknown\s+name|unknown\s+field|unsupported|unrecognized/i.test(detail)
}

const GEMINI_ASPECT_RATIOS = [
  { label: '1:1', value: 1 },
  { label: '4:3', value: 4 / 3 },
  { label: '3:4', value: 3 / 4 },
  { label: '3:2', value: 3 / 2 },
  { label: '2:3', value: 2 / 3 },
  { label: '5:4', value: 5 / 4 },
  { label: '4:5', value: 4 / 5 },
  { label: '16:9', value: 16 / 9 },
  { label: '9:16', value: 9 / 16 },
]

/** Map natural pixel dimensions to the nearest official Gemini Nano Banana 3 aspect ratio string. */
export function inferGeminiAspectRatio(width, height) {
  const w = Number(width)
  const h = Number(height)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return undefined
  const target = w / h
  let best = GEMINI_ASPECT_RATIOS[0]
  let bestDist = Infinity
  for (const candidate of GEMINI_ASPECT_RATIOS) {
    const dist = Math.abs(Math.log(target / candidate.value))
    if (dist < bestDist) {
      bestDist = dist
      best = candidate
    }
  }
  return best.label
}

/**
 * Build an explicit Nano Banana 3 `SVG_LAYERING` instruction so text is NEVER
 * baked into raster `<image>` layers and 3D text-behind-subject depth occlusion
 * stays cleanly sandwiched in back-to-front SVG paint order.
 */
export function buildLayeredSvgPrompt({ prompt = '', hasReference = false, aspectRatio = '' } = {}) {
  const userText = String(prompt ?? '').trim()
  const copyRules = 'Use one native <text> per logical field with a unique descriptive id (title, subtitle, price, spec-label-1, spec-value-1, badge, caption). Keep currency, decimal and units together. Never outline text as paths. Use explicit numeric x/y, font-family, font-size, font-weight, fill and text-anchor on each field. Reserve tspan for lines of one paragraph. Place each badge shape behind its own text. '
  if (hasReference) {
    const extra = userText !== '' ? `\nAdditional user direction: ${userText}` : ''
    return 'Decompose this exact reference image into a clean, self-contained Layered SVG (`image/svg+xml`) '
      + 'preserving its EXACT original framing, camera perspective, lighting, colors, and aspect ratio'
      + (aspectRatio ? ` (${aspectRatio})` : '')
      + ' — do NOT crop, re-center, pad, or re-compose the photography.\n'
      + 'Strict layer structure in back-to-front SVG paint order:\n'
      + '1. Use a full-canvas opaque <image id="background-plate"> for the clean inpainted scene. Preserve the product photograph, including its physical packaging print and logos. Remove all overlaid copy from the underlying artwork and foreground, including glyph edges, shadows and outlines. Inpaint the entire area under each field with continuous texture. Hiding all text must reveal a clean background-plate without ghost lettering.\n'
      + '2. Transcribe every overlaid field verbatim, including Chinese characters, punctuation, decimal points, prices and units. Do not translate, paraphrase or invent missing values. STRICTLY NEVER rasterize or bake any text pixels from these fields into any image layer. '
      + copyRules
      + 'Match original size, color, baseline, spacing, alignment and line breaks.\n'
      + '3. Place a transparent RGBA <image id="foreground-subject"> at the original coordinates AFTER the occluded `<text>` only where there is real overlap. Keep foreground copy above the subject. Separate movable subjects from the clean inpainted background. Check the recomposed result against the reference for missing or repeated copy.'
      + extra
  }
  const base = userText !== ''
    ? userText
    : 'Create a polished commercial poster design with clean visual hierarchy and live editable typography.'
  return `${base}\n`
    + 'Structure the Layered SVG cleanly in back-to-front paint order: '
    + '(1) opaque `<image id="background-plate">` background with ZERO baked-in text, '
    + '(2) every headline, subtitle, badge copy, and caption as separate live editable `<text>` elements (never rasterized inside `<image>`), '
    + '(3) if any hero foreground subject overlaps background typography for 3D depth, place that hero subject on a separate transparent RGBA `<image id="foreground-subject">` layer AFTER the occluded `<text>` so the text stays editable behind it, '
    + copyRules
}

/**
 * Shared Gemini Nano Banana 3 task transport: calls `:generateContent` first
 * (for broad compatibility with official endpoints and Gemini relays) and
 * falls back once to `v1beta/interactions` if `:generateContent` rejects the
 * task/imageConfig field with HTTP 400 or 404.
 */
async function postGeminiTaskWithFallback({
  backend,
  model,
  contentsParts,
  imageConfig,
  thinkingLevel,
  responseModalities = ['IMAGE'],
  interactionInput,
  interactionConfig,
  interactionResponseFormat,
  timeoutMs,
  signal,
}) {
  const base = backend.baseUrl.replace(/\/+$/, '')
  const url = `${base}/models/${encodeURIComponent(model)}:generateContent`
  const generationConfig = {
    responseModalities,
    ...(imageConfig && Object.keys(imageConfig).length > 0 ? { imageConfig } : {}),
    ...(typeof thinkingLevel === 'string' && thinkingLevel !== '' ? { thinkingConfig: { thinkingLevel: thinkingLevel.toUpperCase() } } : {}),
  }
  let res
  try {
    res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': backend.apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: contentsParts }],
        generationConfig,
      }),
    }, timeoutMs, signal)
  } catch (error) {
    return { ok: false, status: 0, rateLimited: false, error: String(error?.message ?? error) }
  }

  if (res.ok) {
    const payload = await res.json()
    return { ok: true, transport: 'generateContent', payload }
  }

  const primaryDetail = (await res.text().catch(() => '')).slice(0, 300)
  const shouldFallback = Array.isArray(interactionInput) && isUnsupportedTaskFallback(res.status, primaryDetail)
  if (!shouldFallback) {
    return {
      ok: false,
      status: res.status,
      rateLimited: isRateLimitStatus(res.status),
      error: `Gemini HTTP ${res.status}${primaryDetail ? `: ${primaryDetail}` : ''}`,
    }
  }

  return postInteractions({
    backend,
    model,
    input: interactionInput,
    generationConfig: interactionConfig,
    responseFormat: interactionResponseFormat,
    ...(imageConfig?.task === 'SVG_LAYERING' ? { responseModalities: ['text', 'image'] } : {}),
    timeoutMs,
    signal,
  })
}

/**
 * Generate or convert a poster / graphic design into a structured Layered SVG
 * (`image/svg+xml` with live `<text>` elements + optional flattened preview PNG)
 * via Gemini Nano Banana 3 (`task: "SVG_LAYERING"` with automatic
 * `v1beta/interactions` fallback).
 * @param options - `{ backend, prompt, references?, aspectRatio?, imageSize?, timeoutMs? }`.
 */
export async function generateLayeredSvg({
  backend,
  prompt,
  references = [],
  aspectRatio,
  imageSize = '2K',
  thinkingLevel,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal,
}) {
  if (backend?.provider !== 'gemini') {
    return {
      ok: false,
      status: 400,
      rateLimited: false,
      error: `Layered SVG generation needs a Gemini Nano Banana 3 Image Backend; the active one is "${backend?.provider}".`,
    }
  }
  const hasReference = Array.isArray(references) && references.length > 0
  const textPrompt = buildLayeredSvgPrompt({ prompt, hasReference, aspectRatio })
  const effectiveThinking = typeof thinkingLevel === 'string' && thinkingLevel.trim() !== ''
    ? thinkingLevel.trim()
    : (hasReference ? 'high' : 'medium')

  // Google documents SVG output on the single-turn v1beta Interactions API.
  // Keep the generateContent adapter for relays with their own model aliases.
  const official = /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/*$/i.test(backend.baseUrl)
  const model = official ? DECOMPOSE_MODEL : resolveNanoBananaModel(backend)
  const contentsParts = []
  const interactionInput = []
  for (const ref of references) {
    const mime = ref.mimeType || 'image/png'
    const data = Buffer.from(ref.bytes).toString('base64')
    contentsParts.push({ inlineData: { mimeType: mime, data } })
    interactionInput.push({ type: 'image', mime_type: mime, data })
  }
  contentsParts.push({ text: textPrompt })
  interactionInput.push({ type: 'text', text: textPrompt })

  const imageConfig = {
    task: 'SVG_LAYERING',
    ...(typeof aspectRatio === 'string' && aspectRatio !== '' ? { aspectRatio } : {}),
    ...(typeof imageSize === 'string' && imageSize !== '' ? { imageSize } : {}),
  }
  const budget = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.max(timeoutMs, 300_000) : 300_000
  const generationConfig = {
    thinking_level: effectiveThinking.toLowerCase(),
    image_config: { task: 'svg_layering' },
  }
  const responseFormat = {
    type: 'image',
    ...(imageConfig.aspectRatio ? { aspect_ratio: aspectRatio } : {}),
    ...(imageConfig.imageSize ? { image_size: imageSize } : {}),
  }
  const shared = { backend, model, timeoutMs: budget, signal }
  const outcome = official
    ? await postInteractions({
      ...shared, input: interactionInput, generationConfig, responseFormat, responseModalities: ['text', 'image'],
    })
    : await postGeminiTaskWithFallback({
      ...shared, contentsParts, imageConfig, thinkingLevel: effectiveThinking,
      responseModalities: ['TEXT', 'IMAGE'], interactionInput,
      interactionConfig: generationConfig, interactionResponseFormat: responseFormat,
    })
  if (!outcome.ok) return outcome

  const extracted = outcome.transport === 'interactions'
    ? { media: imagesFromInteraction(outcome.payload), texts: textsFromInteraction(outcome.payload) }
    : partsFromGenerateContent(outcome.payload)
  const { media, texts } = extracted

  let svgBytes = null
  let previewBytes = null
  let previewMimeType = 'image/png'

  for (const part of media) {
    const mime = String(part.mimeType ?? '').toLowerCase()
    const head = part.bytes.subarray(0, 256).toString('utf8').trimStart()
    if (svgBytes === null && (mime.includes('svg') || head.startsWith('<svg') || head.startsWith('<?xml'))) {
      svgBytes = part.bytes
    } else if (previewBytes === null && (mime.startsWith('image/') && !mime.includes('svg'))) {
      previewBytes = part.bytes
      previewMimeType = part.mimeType || sniffRasterMime(part.bytes) || 'image/png'
    }
  }

  // Defensive fallback: some relays return `<svg ...>...</svg>` inside a text part.
  if (svgBytes === null) {
    for (const chunk of texts) {
      const match = /<svg[\s\S]*?<\/svg>/i.exec(chunk)
      if (match) {
        svgBytes = Buffer.from(match[0], 'utf8')
        break
      }
    }
  }

  if (svgBytes === null) {
    return { ok: false, status: 200, rateLimited: false, error: 'The Layered SVG response contained no image/svg+xml output.' }
  }

  return {
    ok: true,
    svgBytes,
    previewBytes,
    previewMimeType,
    provider: 'gemini',
    model,
  }
}

/**
 * Pixel-locked Hard Mask Inpainting via Gemini Nano Banana 3 `v1beta/interactions`.
 *
 * Submits the base image (`reference_type: "base_image"`) together with a
 * pixel-aligned lossless binary mask (`reference_type: "mask"`, white = edit,
 * black = strictly preserve) so pixels outside the mask stay untouched.
 *
 * @param options - `{ backend, baseImage, maskImage, prompt, aspectRatio?, imageSize?, timeoutMs? }`.
 */
export async function inpaintWithMask({
  backend,
  baseImage,
  maskImage,
  prompt,
  aspectRatio,
  imageSize,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal,
}) {
  if (backend?.provider !== 'gemini') {
    return {
      ok: false,
      status: 400,
      rateLimited: false,
      error: `Hard mask inpainting needs a Gemini Nano Banana 3 Image Backend; the active one is "${backend?.provider}".`,
    }
  }
  if (!baseImage?.bytes) {
    return { ok: false, status: 400, rateLimited: false, error: 'Hard mask inpainting needs a base reference image.' }
  }
  if (!maskImage?.bytes) {
    return { ok: false, status: 400, rateLimited: false, error: 'Hard mask inpainting needs a binary mask PNG.' }
  }
  const instruction = String(prompt ?? '').trim()
  if (instruction === '') {
    return { ok: false, status: 400, rateLimited: false, error: 'Hard mask inpainting needs a prompt describing what to edit inside the mask.' }
  }

  const model = resolveNanoBananaModel(backend)
  const budget = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.max(timeoutMs, 120_000) : 120_000

  const outcome = await postInteractions({
    backend,
    model,
    input: [
      {
        type: 'image',
        mime_type: baseImage.mimeType || 'image/png',
        data: Buffer.from(baseImage.bytes).toString('base64'),
        annotations: [{ type: 'image_metadata', reference_type: 'base_image' }],
      },
      {
        type: 'image',
        mime_type: maskImage.mimeType || 'image/png',
        data: Buffer.from(maskImage.bytes).toString('base64'),
        annotations: [{ type: 'image_metadata', reference_type: 'mask' }],
      },
      { type: 'text', text: instruction },
    ],
    responseFormat: {
      type: 'image',
      mime_type: 'image/png',
      ...(typeof aspectRatio === 'string' && aspectRatio !== '' ? { aspect_ratio: aspectRatio } : {}),
      ...(typeof imageSize === 'string' && imageSize !== '' ? { image_size: imageSize } : {}),
    },
    timeoutMs: budget,
    signal,
  })
  if (!outcome.ok) return outcome

  const images = imagesFromInteraction(outcome.payload)
  if (images.length === 0) {
    return { ok: false, status: 200, rateLimited: false, error: 'The inpaint response contained no image.' }
  }
  return {
    ok: true,
    bytes: images[0].bytes,
    mimeType: images[0].mimeType || sniffRasterMime(images[0].bytes) || 'image/png',
    provider: 'gemini',
    model,
  }
}

/**
 * Upsample a Canvas image to 2K or 4K resolution using Gemini Nano Banana 3
 * (`task: "UPSCALE"` with automatic `v1beta/interactions` fallback).
 * @param options - `{ backend, reference, imageSize?, prompt?, timeoutMs? }`.
 */
export async function upscaleImage({ backend, reference, imageSize = '4K', prompt, timeoutMs = DEFAULT_TIMEOUT_MS, signal }) {
  if (backend?.provider !== 'gemini') {
    return {
      ok: false,
      status: 400,
      rateLimited: false,
      error: `Image upscale needs a Gemini Nano Banana 3 Image Backend; the active one is "${backend?.provider}".`,
    }
  }
  if (!reference?.bytes) {
    return { ok: false, status: 400, rateLimited: false, error: 'Image upscale needs a reference image to enlarge.' }
  }
  const tier = String(imageSize ?? '4K').toUpperCase() === '2K' ? '2K' : '4K'
  const model = resolveNanoBananaModel(backend)
  const refMime = reference.mimeType || 'image/png'
  const refBase64 = Buffer.from(reference.bytes).toString('base64')
  // The UpsamplING task rejects any text part:
  //   HTTP 400 "Upsampling doesn't accept text in the request; send only images."
  // so `prompt` is accepted for call-site compatibility and deliberately not sent.
  const budget = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.max(timeoutMs, 120_000) : 120_000
  const outcome = await postGeminiTaskWithFallback({
    backend,
    model,
    contentsParts: [{ inlineData: { mimeType: refMime, data: refBase64 } }],
    imageConfig: { task: 'UPSCALE', imageSize: tier },
    responseModalities: ['IMAGE'],
    interactionInput: [{ type: 'image', mime_type: refMime, data: refBase64 }],
    interactionConfig: { image_config: { task: 'upscale', image_size: tier } },
    interactionResponseFormat: { type: 'image', mime_type: 'image/png', image_size: tier },
    timeoutMs: budget,
    signal,
  })
  if (!outcome.ok) return outcome

  const images = outcome.transport === 'interactions'
    ? imagesFromInteraction(outcome.payload)
    : partsFromGenerateContent(outcome.payload).media
  if (images.length === 0) {
    return { ok: false, status: 200, rateLimited: false, error: 'The upscale response contained no image.' }
  }
  return {
    ok: true,
    bytes: images[0].bytes,
    mimeType: images[0].mimeType || sniffRasterMime(images[0].bytes) || 'image/png',
    provider: 'gemini',
    model,
  }
}

/**
 * Generate or edit one raster image using the resolved Image Backend.
 * @param options - `{ backend, item, references?, timeoutMs? }`.
 */
export async function generateOneImage({ backend, item, references = [], timeoutMs = DEFAULT_TIMEOUT_MS, signal }) {
  try {
    if (item.outputFormat === 'gif') {
      const error = gifError(backend, item)
      if (error) return { ok: false, status: 400, rateLimited: false, error }
    }
    if (backend.provider === 'gemini') {
      return await generateWithGemini({ backend, item, references, timeoutMs, signal })
    }
    if (backend.provider === 'openai') {
      return await generateWithOpenAi({ backend, item, references, timeoutMs, signal })
    }
    if (backend.provider === 'ark') {
      return await generateWithArk({ backend, item, references, timeoutMs, signal })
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
export async function generateImagesBatch({ backend, items, references = [], concurrency, timeoutMs = DEFAULT_TIMEOUT_MS, signal }) {
  const cap = clampConcurrency(concurrency ?? backend?.concurrency)
  const results = []
  let haltedStatus = null

  for (let offset = 0; offset < items.length; offset += cap) {
    if (signal?.aborted) break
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
      chunk.map((item, idx) => generateOneImage({ backend, item, references, timeoutMs, signal })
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
