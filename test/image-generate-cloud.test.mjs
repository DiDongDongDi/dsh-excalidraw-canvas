import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'

async function bootPlugin(workspace) {
  const tools = new Map()
  const routes = new Map()
  const ctx = {
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: workspace, get: () => workspace }
      return undefined
    },
    effect(fn) { return fn?.() },
    inject(keys, mount) { if (keys.includes('webServer')) mount(this) },
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => {}
      },
    },
  }
  await apply(ctx, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 4000, exportTimeoutMs: 10000 })
  return { tools, routes }
}

async function callRoute(routes, path, { method = 'GET', query = '', body } = {}) {
  const route = routes.get(path)
  assert.ok(route, `route ${path} must exist`)
  let status = 0
  let raw = ''
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8')
  await route.handler(
    {
      method,
      url: query ? `${path}?${query}` : path,
      async *[Symbol.asyncIterator]() {
        if (payload !== null) yield payload
      },
    },
    {
      writeHead(code) { status = code },
      end(buf) { raw = buf ? Buffer.from(buf).toString('utf8') : '' },
    },
  )
  return { status, body: raw ? JSON.parse(raw) : {} }
}

async function withEnv(overrides, fn) {
  const prev = {}
  for (const key of Object.keys(overrides)) prev[key] = process.env[key]
  try {
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    return await fn()
  } finally {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

test('excalidraw_generate_image works end-to-end with Gemini Nano Banana (text + reference edit) and records Image Provenance', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-gem-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-gem-'))
  const requests = []
  const samplePngB64 = blankPng().toString('base64')

  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    requests.push({ url: req.url, key: req.headers['x-goog-api-key'], body })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            inlineData: { mimeType: 'image/png', data: samplePngB64 },
          }],
        },
      }],
    }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  try {
    await withEnv({ DSH_HOME: dshHome }, async () => {
      await mkdir(join(dshHome, 'excalidraw-canvas'), { recursive: true })
      await writeFile(join(dshHome, 'excalidraw-canvas', 'image-settings.json'), JSON.stringify({
        provider: 'gemini',
        baseUrl: `http://127.0.0.1:${port}/v1beta`,
        model: 'gemini-nano-banana-3',
        apiKey: 'gem-key-123',
      }))

      const { tools } = await bootPlugin(workspace)
      const gen = tools.get('excalidraw_generate_image')
      assert.ok(gen, 'excalidraw_generate_image must be registered')

      // 1. Text-to-image on a brand-new Canvas.
      const res1 = await gen.execute({
        name: 'hero-art',
        prompt: 'isometric cat astronaut',
        aspectRatio: '16:9',
        imageSize: '2K',
        transparent: true,
      }, {})
      assert.equal(res1.applied, true, res1.summary)
      assert.equal(requests.length, 1)
      assert.equal(requests[0].url, '/v1beta/models/gemini-nano-banana-3:generateContent')
      assert.equal(requests[0].key, 'gem-key-123')
      assert.deepEqual(requests[0].body.generationConfig?.responseModalities, ['IMAGE'])
      assert.equal(requests[0].body.generationConfig?.imageConfig?.aspectRatio, '16:9')
      assert.equal(requests[0].body.generationConfig.imageConfig.imageSize, '2K')

      const doc1 = JSON.parse(await readFile(join(workspace, 'excalidraw', 'hero-art.excalidraw'), 'utf8'))
      const img1 = doc1.elements.find(e => e.type === 'image' && !e.isDeleted)
      assert.ok(img1)
      assert.equal(img1.customData?.dshImage?.backend, 'gemini')
      assert.equal(img1.customData?.dshImage?.model, 'gemini-nano-banana-3')
      assert.equal(img1.customData?.dshImage?.prompt, 'isometric cat astronaut')

      // 2. Reference-based edit referencing the existing Canvas image elementId!
      const res2 = await gen.execute({
        name: 'hero-art',
        prompt: 'give the cat sunglasses',
        reference: { elementId: img1.id },
        anchor: 'beside',
        targetId: img1.id,
      }, {})
      assert.equal(res2.applied, true, res2.summary)
      assert.equal(requests.length, 2)
      const editParts = requests[1].body.contents?.[0]?.parts ?? []
      assert.ok(editParts.some(p => p.inlineData?.data === samplePngB64), 'Gemini edit must send reference inlineData')
    })
  } finally {
    server.close()
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})

test('OpenAI-compatible backend supports Phalanx gateway paths, multipart edits, selection reference, and /api/generate', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-oai-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-oai-'))
  const requests = []
  const samplePngB64 = blankPng().toString('base64')

  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const raw = Buffer.concat(chunks)
    requests.push({
      url: req.url,
      auth: req.headers.authorization,
      contentType: req.headers['content-type'] ?? '',
      bodyText: raw.toString('utf8'),
    })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ b64_json: samplePngB64 }] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  try {
    await withEnv({
      DSH_HOME: dshHome,
      EXCALIDRAW_IMAGE_PROVIDER: undefined,
      EXCALIDRAW_IMAGE_API_KEY: undefined,
      GEMINI_API_KEY: undefined,
      OPENAI_API_KEY: undefined,
    }, async () => {
      const { tools, routes } = await bootPlugin(workspace)
      const gen = tools.get('excalidraw_generate_image')

      // Unconfigured fails fast with clear guidance.
      const unconf = await gen.execute({ name: 'nope', prompt: 'hello' }, {})
      assert.equal(unconf.applied, false)
      assert.match(unconf.summary, /Image Backend|excalidraw_add_images/i)

      // Configure Phalanx-style gateway URL (no /v1 suffix).
      await mkdir(join(dshHome, 'excalidraw-canvas'), { recursive: true })
      await writeFile(join(dshHome, 'excalidraw-canvas', 'image-settings.json'), JSON.stringify({
        provider: 'openai',
        baseUrl: `http://127.0.0.1:${port}/plugins/dsh-excalidraw-canvas/image`,
        model: 'gpt-image-1',
        apiKey: 'phalanx-member-token',
      }))

      // 1. Text-to-image via /api/generate hits .../image/images/generations with transparent background.
      const apiRes = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/generate', {
        method: 'POST',
        body: { name: 'phalanx-canvas', prompt: 'watercolor mountain', transparent: true },
      })
      assert.equal(apiRes.status, 200, JSON.stringify(apiRes.body))
      assert.equal(apiRes.body.applied, true)
      assert.equal(requests[0].url, '/plugins/dsh-excalidraw-canvas/image/images/generations')
      assert.equal(requests[0].auth, 'Bearer phalanx-member-token')
      assert.equal(JSON.parse(requests[0].bodyText).background, 'transparent')

      // 2. Selection reference edit via live panel /api/ops snapshot -> hits .../image/images/edits as multipart!
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=phalanx-canvas' })
      const pending = gen.execute({
        name: 'phalanx-canvas',
        prompt: 'turn sketch into oil painting',
        reference: 'selection',
      }, {})
      await new Promise(resolve => setTimeout(resolve, 40))

      const polled = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=phalanx-canvas' })
      assert.equal(polled.body.ops[0].op.kind, 'snapshot')
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', {
        method: 'POST',
        body: {
          name: 'phalanx-canvas',
          ack: true,
          ids: [polled.body.ops[0].id],
          applied: true,
          detail: { pngBase64: samplePngB64, elements: [{ id: 's1', type: 'freedraw' }] },
        },
      })

      // Wait for the placement op dispatched to the active panel and ack it.
      await new Promise(resolve => setTimeout(resolve, 60))
      const polled2 = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=phalanx-canvas' })
      if (polled2.body.ops.length > 0) {
        assert.equal(polled2.body.ops[0].op.kind, 'images')
        await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', {
          method: 'POST',
          body: { name: 'phalanx-canvas', ack: true, ids: [polled2.body.ops[0].id], applied: true, detail: { added: 1 } },
        })
      }

      const editRes = await pending
      assert.equal(editRes.applied, true, editRes.summary)
      assert.equal(requests[1].url, '/plugins/dsh-excalidraw-canvas/image/images/edits')
      assert.match(requests[1].contentType, /multipart\/form-data/i)

      // 3. POST /api/generate with explicit workspace `path` outside `excalidraw/` writes to that exact path!
      const pathRes = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/generate', {
        method: 'POST',
        body: { path: 'docs/outside.excalidraw', prompt: 'outside canvas art' },
      })
      assert.equal(pathRes.status, 200, JSON.stringify(pathRes.body))
      assert.equal(pathRes.body.applied, true)
      const outsideDoc = JSON.parse(await readFile(join(workspace, 'docs', 'outside.excalidraw'), 'utf8'))
      assert.ok(outsideDoc.elements.some(e => e.type === 'image' && !e.isDeleted))
    })
  } finally {
    server.close()
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})

test('GIF dock payload survives the host, incremental image placement and original file reload', async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-gif-'))
  t.after(() => rm(workspace, { recursive:true, force:true }))
  const gif = 'R0lGODlhAQABAIAAAAAAAP///yH5BAAAAAAALAAAAAABAAEAAAIBRAA7'
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ data:[{ b64_json:gif }] }))
  await withEnv({
    DSH_HOME:join(workspace, 'home'), EXCALIDRAW_IMAGE_PROVIDER:'openai',
    EXCALIDRAW_IMAGE_BASE_URL:'https://mock.invalid/v1', EXCALIDRAW_IMAGE_MODEL:'gpt-image-2.6-flare',
    EXCALIDRAW_IMAGE_API_KEY:'offline',
  }, async () => {
    const { routes } = await bootPlugin(workspace)
    const api = '/plugins/dsh-excalidraw-canvas/api'
    const body = { name:'motion', outputFormat:'gif', prompt:'wave', frameCount:12, frameDurationMs:120 }
    const send = fields => callRoute(routes, api + '/generate', { method:'POST', body:{ ...body, ...fields } })
    assert.equal((await send({ transparent:true })).status,400)
    assert.equal((await send({ frameCount:18 })).status,400)
    assert.equal(fetch.mock.callCount(),0)
    const first = await send({ exportDir:'proof' })
    assert.equal(first.body.applied,true,first.body.summary)
    const request = JSON.parse(fetch.mock.calls[0].arguments[1].body)
    assert.equal(request.output_format,'gif')
    assert.equal(request.frame_count,12)
    assert.equal(request.frame_duration_ms,120)
    const original = await readFile(join(workspace,'proof','layers','L1.gif'))
    assert.equal(original.toString('base64'),gif)
    const edit = await send({ reference:{ dataBase64:Buffer.from(blankPng()).toString('base64'), mimeType:'image/png' } })
    assert.equal(edit.body.applied,true,edit.body.summary)
    assert.equal(fetch.mock.calls[1].arguments[1].body.get('output_format'),'gif')
    const loaded = await callRoute(routes, api + '/scene',{ query:'name=motion&hydrate=1&preferOriginal=1' })
    const { elements, files } = loaded.body.scene
    assert.equal(elements.length,2)
    assert.ok(elements[0].index < elements[1].index)
    for (const element of elements) assert.equal(files[element.fileId].dataURL,'data:image/gif;base64,' + gif)
  })
})
