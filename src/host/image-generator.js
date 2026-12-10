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
