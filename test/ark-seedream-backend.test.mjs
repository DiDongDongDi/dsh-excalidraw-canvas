import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'

async function bootPlugin({ workspace, config = {} }) {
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
  await apply(ctx, {
    directory: 'excalidraw',
    openOnDraw: false,
    applyTimeoutMs: 4000,
    exportTimeoutMs: 10000,
    ...config,
  })
  return { tools, routes }
}

async function callRoute(routes, path, { method = 'GET', body } = {}) {
  const route = routes.get(path)
  assert.ok(route, `route ${path} must be registered`)
  let status = 0
  let raw = ''
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8')
  await route.handler(
    {
      method,
      url: path,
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

test('native ark protocol sends JSON /images/generations for text & single/multi-reference edits, maps 2K ratios, toggles watermark, downloads URLs, and handles probes', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-ark-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-ark-'))
  const pngBytes = blankPng()
  const pngB64 = pngBytes.toString('base64')
  const captured = []
  let modelsStatus = 404
  let forceRateLimit = false
  let respondWithUrl = false

  const arkStub = createServer((req, res) => {
    if (req.url === '/api/v3/models') {
      res.writeHead(modelsStatus, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ status: modelsStatus }))
      return
    }
    if (req.url === '/cdn/generated.png') {
      res.writeHead(200, { 'content-type': 'image/png' })
      res.end(pngBytes)
      return
    }
    let bodyText = ''
    req.on('data', chunk => { bodyText += chunk })
    req.on('end', () => {
      const parsed = bodyText ? JSON.parse(bodyText) : {}
      captured.push({ method: req.method, url: req.url, auth: req.headers.authorization, contentType: req.headers['content-type'], body: parsed })
      if (forceRateLimit) {
        res.writeHead(429, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'rate limited' } }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      if (respondWithUrl) {
        const port = arkStub.address().port
        res.end(JSON.stringify({ data: [{ url: `http://127.0.0.1:${port}/cdn/generated.png` }] }))
      } else {
        res.end(JSON.stringify({ data: [{ b64_json: pngB64 }] }))
      }
    })
  })
  await new Promise(resolve => arkStub.listen(0, '127.0.0.1', resolve))
  const port = arkStub.address().port

  try {
    await withEnv({
      DSH_HOME: dshHome,
      EXCALIDRAW_IMAGE_PROVIDER: undefined,
      EXCALIDRAW_IMAGE_API_KEY: undefined,
      GEMINI_API_KEY: undefined,
      OPENAI_API_KEY: undefined,
    }, async () => {
      const { routes, tools } = await bootPlugin({ workspace })
      const genTool = tools.get('excalidraw_generate_image')

      // Save an Ark profile with default watermark: false and bind as generate role.
      const saved = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: {
          profileName: 'seedream',
          provider: 'ark',
          baseUrl: `http://127.0.0.1:${port}/api/v3`,
          model: 'doubao-seedream-4-5-251128',
          apiKey: 'ark-secret-key',
          roles: { generate: 'seedream' },
        },
      })
      assert.equal(saved.status, 200)
      const seedreamEntry = saved.body.profiles.find(p => p.name === 'seedream')
      assert.equal(seedreamEntry.provider, 'ark')
      assert.equal(seedreamEntry.watermark, false)

      // 1. Ark connection probe: 404 on /models -> ok: true (reachable note), 401 -> ok: false, 200 -> ok: true.
      modelsStatus = 404
      const probe404 = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config/test', {
        method: 'POST',
        body: { profile: 'seedream' },
      })
      assert.equal(probe404.body.ok, true)
      assert.match(probe404.body.message, /404|models|reachable/i)

      modelsStatus = 401
      const probe401 = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config/test', {
        method: 'POST',
        body: { profile: 'seedream' },
      })
      assert.equal(probe401.body.ok, false)

      modelsStatus = 200
      const probe200 = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config/test', {
        method: 'POST',
        body: { profile: 'seedream' },
      })
      assert.equal(probe200.body.ok, true)

      // 2. Text-to-image with 16:9 ratio -> JSON /images/generations with 2560x1440, watermark: false, sequential disabled.
      captured.length = 0
      const t2i = await genTool.execute({
        name: 'ark-board',
        prompt: 'editorial coffee poster, warm golden sunlight',
        aspectRatio: '16:9',
      }, {})
      assert.equal(t2i.applied, true)
      assert.equal(captured.length, 1)
      assert.equal(captured[0].url, '/api/v3/images/generations')
      assert.equal(captured[0].auth, 'Bearer ark-secret-key')
      assert.match(captured[0].contentType, /application\/json/)
      assert.equal(captured[0].body.model, 'doubao-seedream-4-5-251128')
      assert.equal(captured[0].body.size, '2560x1440')
      assert.equal(captured[0].body.watermark, false)
      assert.equal(captured[0].body.sequential_image_generation, 'disabled')
      assert.equal(captured[0].body.response_format, 'b64_json')
      assert.equal(captured[0].body.image, undefined)

      // 3. Single & multi-reference image-to-image -> still JSON /images/generations with `image` data-URI(s) + URL download.
      await writeFile(join(workspace, 'ref1.png'), pngBytes)
      await writeFile(join(workspace, 'ref2.png'), pngBytes)
      captured.length = 0
      respondWithUrl = true
      const singleRef = await genTool.execute({
        name: 'ark-board',
        prompt: 'restyle into cinematic watercolor',
        reference: 'ref1.png',
        aspectRatio: '4:5',
      }, {})
      assert.equal(singleRef.applied, true)
      assert.equal(captured[0].url, '/api/v3/images/generations')
      assert.equal(captured[0].body.size, '1856x2304')
      assert.equal(typeof captured[0].body.image, 'string')
      assert.ok(captured[0].body.image.startsWith('data:image/png;base64,'))

      captured.length = 0
      respondWithUrl = false
      const multiRef = await genTool.execute({
        name: 'ark-board',
        prompt: 'blend both subjects',
        reference: [{ path: 'ref1.png' }, { path: 'ref2.png' }],
      }, {})
      assert.equal(multiRef.applied, true)
      assert.equal(captured[0].body.size, '2K')
      assert.ok(Array.isArray(captured[0].body.image))
      assert.equal(captured[0].body.image.length, 2)

      // 4. Explicit ark + transparent: true -> executes with soft warning note in summary.
      captured.length = 0
      const softAlpha = await genTool.execute({
        name: 'ark-board',
        prompt: 'floating coffee bean',
        transparent: true,
        profile: 'seedream',
      }, {})
      assert.equal(softAlpha.applied, true)
      assert.match(softAlpha.summary, /alpha|transparent|Seedream/i)

      // 5. Updating watermark: true sends watermark: true on next call.
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: { profileName: 'seedream', watermark: true },
      })
      captured.length = 0
      await genTool.execute({ name: 'ark-board', prompt: 'with watermark' }, {})
      assert.equal(captured[0].body.watermark, true)

      // 6. HTTP 429 fail-fast halts batch cleanly.
      forceRateLimit = true
      const limited = await genTool.execute({
        name: 'ark-board',
        items: [{ prompt: 'shot 1' }, { prompt: 'shot 2' }],
        concurrency: 1,
      }, {})
      assert.equal(limited.applied, false)
      assert.equal(limited.failed.length, 2)
      assert.equal(limited.failed[0].status, 429)
    })
  } finally {
    arkStub.close()
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})
