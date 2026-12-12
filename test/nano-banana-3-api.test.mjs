import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'
import {
  DECOMPOSE_MODEL,
  INTERACTIONS_REVISION,
  generateOneImage,
  upscaleImage,
} from '../src/host/image-generator.js'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
)

async function startStubServer(handler) {
  const requests = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const text = Buffer.concat(chunks).toString('utf8')
    let json = null
    try { json = JSON.parse(text) } catch { /* non-json */ }
    const entry = { method: req.method, url: req.url, headers: req.headers, body: json }
    requests.push(entry)
    await handler(entry, res)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    baseUrl: `http://127.0.0.1:${port}/v1beta`,
    requests,
    close: () => new Promise(resolve => server.close(resolve)),
  }
}

test('single-image Gemini generation with transparent=true passes native imageConfig.background="transparent"', async (t) => {
  const stub = await startStubServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      candidates: [{
        content: {
          parts: [{ inlineData: { mimeType: 'image/png', data: TINY_PNG.toString('base64') } }],
        },
      }],
    }))
  })
  t.after(() => stub.close())

  const res = await generateOneImage({
    backend: { provider: 'gemini', baseUrl: stub.baseUrl, model: 'gemini-nano-banana-3', apiKey: 'test-key' },
    item: { prompt: 'a minimalist coffee cup icon', transparent: true, aspectRatio: '1:1' },
  })

  assert.equal(res.ok, true)
  assert.equal(stub.requests.length, 1)
  assert.equal(stub.requests[0].url, '/v1beta/models/gemini-nano-banana-3:generateContent')
  assert.deepEqual(stub.requests[0].body.generationConfig.imageConfig, {
    aspectRatio: '1:1',
    background: 'transparent',
  })
})

test('upscaleImage calls :generateContent with task=UPSCALE and imageSize=4K', async (t) => {
  const stub = await startStubServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      candidates: [{
        content: {
          parts: [{ inlineData: { mimeType: 'image/png', data: TINY_PNG.toString('base64') } }],
        },
      }],
    }))
  })
  t.after(() => stub.close())

  const res = await upscaleImage({
    backend: { provider: 'gemini', baseUrl: stub.baseUrl, model: 'gemini-2.5-flash-image', apiKey: 'k' },
    reference: { bytes: TINY_PNG, mimeType: 'image/png' },
    imageSize: '4K',
  })

  assert.equal(res.ok, true)
  assert.equal(res.mimeType, 'image/png')
  assert.equal(res.model, DECOMPOSE_MODEL)
  assert.equal(stub.requests.length, 1)
  assert.equal(stub.requests[0].url, `/v1beta/models/${DECOMPOSE_MODEL}:generateContent`)
  assert.equal(stub.requests[0].body.generationConfig.imageConfig.task, 'UPSCALE')
  assert.equal(stub.requests[0].body.generationConfig.imageConfig.imageSize, '4K')
  // The UpsamplING task rejects text: "Upsampling doesn't accept text in the request; send only images."
  const parts = stub.requests[0].body.contents?.[0]?.parts ?? []
  assert.equal(parts.filter(part => 'text' in part).length, 0, 'upscale must send images only')
  assert.equal(parts.filter(part => part.inlineData).length, 1, 'upscale must send the reference image')

  // A prompt passed for call-site compatibility must not leak into the request either.
  const withPrompt = await upscaleImage({
    backend: { provider: 'gemini', baseUrl: stub.baseUrl, model: 'gemini-2.5-flash-image', apiKey: 'k' },
    reference: { bytes: TINY_PNG, mimeType: 'image/png' },
    imageSize: '2K',
    prompt: 'make it sharper',
  })
  assert.equal(withPrompt.ok, true)
  const promptParts = stub.requests[1].body.contents?.[0]?.parts ?? []
  assert.equal(promptParts.filter(part => 'text' in part).length, 0, 'a prompt must not be sent on upscale')
})

test('upscaleImage falls back once to v1beta/interactions when :generateContent rejects task with 400', async (t) => {
  const stub = await startStubServer((req, res) => {
    if (req.url.includes(':generateContent')) {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'Unknown name "task" in imageConfig' } }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      steps: [{
        type: 'model_output',
        content: [{ type: 'image', mime_type: 'image/png', data: TINY_PNG.toString('base64') }],
      }],
    }))
  })
  t.after(() => stub.close())

  const res = await upscaleImage({
    backend: { provider: 'gemini', baseUrl: stub.baseUrl, model: 'gemini-nano-banana-3', apiKey: 'k' },
    reference: { bytes: TINY_PNG, mimeType: 'image/png' },
    imageSize: '2K',
  })

  assert.equal(res.ok, true)
  assert.equal(stub.requests.length, 2)
  assert.equal(stub.requests[1].url, '/v1beta/interactions')
  assert.equal(stub.requests[1].headers['api-revision'], INTERACTIONS_REVISION)
  assert.equal(stub.requests[1].body.generation_config.image_config.task, 'upscale')
  assert.equal(stub.requests[1].body.response_format.image_size, '2K')
  const inputTypes = (stub.requests[1].body.input ?? []).map(entry => entry.type)
  assert.deepEqual(inputTypes, ['image'], 'the interactions transport must send the image alone')
})

test('upscaleImage guards non-Gemini backend and missing reference without network calls', async () => {
  const badProvider = await upscaleImage({
    backend: { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-image-1', apiKey: 'k' },
    reference: { bytes: TINY_PNG, mimeType: 'image/png' },
  })
  assert.equal(badProvider.ok, false)
  assert.equal(badProvider.status, 400)
  assert.match(badProvider.error, /Gemini Nano Banana 3/)

  const noRef = await upscaleImage({
    backend: { provider: 'gemini', baseUrl: 'https://example.invalid/v1beta', model: DECOMPOSE_MODEL, apiKey: 'k' },
    reference: null,
  })
  assert.equal(noRef.ok, false)
  assert.equal(noRef.status, 400)
  assert.match(noRef.error, /reference image/)
})

test('excalidraw_generate_image mode="upscale" places upscaled image beside original and preserves original sidecar asset', async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), 'dxc-nb3-upscale-'))
  const dshHome = await mkdtemp(join(tmpdir(), 'dxc-nb3-home-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome
  t.after(async () => {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    await rm(workspace, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
  })

  const origPng = Buffer.from(blankPng())
  // Produce a second valid PNG with distinct dimensions (8x8 in IHDR) so its hash & dimensions differ.
  const upscaledPng = Buffer.from(blankPng())
  upscaledPng.writeUInt32BE(8, 16)
  upscaledPng.writeUInt32BE(8, 20)
  let callIndex = 0
  const stub = await startStubServer((_req, res) => {
    const payload = callIndex === 0 ? origPng : upscaledPng
    callIndex += 1
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      candidates: [{
        content: {
          parts: [{ inlineData: { mimeType: 'image/png', data: payload.toString('base64') } }],
        },
      }],
    }))
  })
  t.after(() => stub.close())

  const tools = new Map()
  const routes = new Map()
  await apply({
    get: name => (name === 'workingDirectory' ? { defaultDirectory: workspace, get: () => workspace } : undefined),
    effect: fn => fn?.(),
    inject(keys, mount) { if (keys.includes('webServer')) mount(this) },
    tools: { register: tool => { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    webServer: { register: route => { routes.set(route.path, route); return () => {} } },
  }, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 4000, exportTimeoutMs: 10000 })

  // Save Gemini config through the real config route.
  const cfgRoute = routes.get('/plugins/dsh-excalidraw-canvas/api/image-config')
  await cfgRoute.handler(
    {
      method: 'POST',
      url: '/plugins/dsh-excalidraw-canvas/api/image-config',
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(JSON.stringify({
          provider: 'gemini',
          baseUrl: stub.baseUrl,
          model: DECOMPOSE_MODEL,
          apiKey: 'test-key',
        }))
      },
    },
    { writeHead() {}, end() {} },
  )

  const genTool = tools.get('excalidraw_generate_image')
  const seeded = await genTool.execute({ name: 'upscale-canvas', prompt: 'seed sketch' }, {})
  assert.equal(seeded.applied, true, seeded.summary)

  const docPath = join(workspace, 'excalidraw', 'upscale-canvas.excalidraw')
  const beforeDoc = JSON.parse(await readFile(docPath, 'utf8'))
  const origEl = beforeDoc.elements.find(el => el.type === 'image')
  assert.ok(origEl, 'original image element must exist')
  const assetsDir = join(workspace, 'excalidraw', '.excalidraw-assets')
  const assetsBefore = await readdir(assetsDir)
  assert.equal(assetsBefore.length, 1)

  const upscaled = await genTool.execute({
    name: 'upscale-canvas',
    mode: 'upscale',
    imageSize: '4K',
    reference: { elementId: origEl.id },
    anchor: 'beside',
  })
  assert.equal(upscaled.applied, true, upscaled.summary)
  assert.equal(upscaled.placed.length, 1)
  assert.equal(upscaled.placed[0].width, 8)
  assert.equal(upscaled.placed[0].height, 8)

  const afterDoc = JSON.parse(await readFile(docPath, 'utf8'))
  const images = afterDoc.elements.filter(el => el.type === 'image' && !el.isDeleted)
  assert.equal(images.length, 2)
  assert.ok(images[1].x > images[0].x, 'upscaled image placed beside original')
  const assetsAfter = await readdir(assetsDir)
  assert.equal(assetsAfter.length, 2)
  assert.ok(assetsAfter.includes(assetsBefore[0]), 'original sidecar asset preserved untouched')
})
