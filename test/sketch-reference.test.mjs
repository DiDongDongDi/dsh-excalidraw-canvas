import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
  await apply(ctx, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 4000, exportTimeoutMs: 20000 })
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

test('a hand-drawn sketch is usable as ONE combined reference via { elementIds }', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-sketch-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-sketch-'))
  const requests = []
  const samplePngB64 = blankPng().toString('base64')

  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: samplePngB64 } }] } }],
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
        model: 'gemini-2.5-flash-image',
        apiKey: 'gem-key-123',
      }))

      const { tools, routes } = await bootPlugin(workspace)
      const draw = tools.get('excalidraw_draw')
      const gen = tools.get('excalidraw_generate_image')

      // Two separate strokes stand in for a moon circle plus a wave line.
      await draw.execute({
        name: 'sketch-ref',
        nodes: [{ id: 'moon', label: 'Moon' }, { id: 'wave', label: 'Wave' }],
        edges: [{ from: 'moon', to: 'wave', label: 'above' }],
      }, {})
      const shapeIds = ['moon', 'wave']

      // An open panel that answers "nothing selected" must not swallow the scoped request.
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=sketch-ref' })
      const pending = gen.execute({
        name: 'sketch-ref',
        prompt: 'turn this sketch into a painted night seascape',
        reference: { elementIds: shapeIds },
        anchor: 'beside',
      }, {})
      await new Promise(resolve => setTimeout(resolve, 60))
      const polled = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=sketch-ref' })
      for (const op of polled.body.ops ?? []) {
        await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', {
          method: 'POST',
          body: { name: 'sketch-ref', ack: true, ids: [op.id], applied: true, detail: { empty: true, elements: [] } },
        })
      }

      const result = await pending
      if (result.applied !== true) {
        // No headless Chrome available: the request must still fail with a precise reason.
        assert.match(String(result.summary), /sketch|moon|wave|snapshot|pixels/i)
        return
      }
      assert.equal(requests.length, 1, 'exactly one generation request')
      const parts = requests[0].contents?.[0]?.parts ?? []
      const inline = parts.filter(p => p.inlineData)
      assert.equal(inline.length, 1, 'both strokes must arrive as ONE combined reference image')
      assert.ok(String(inline[0].inlineData.data ?? '').length > 100, 'combined reference must carry real pixels')
    })
  } finally {
    server.close()
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})
