import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'
import {
  isSameCanvasTarget,
  parseFileAddress,
  shouldReloadDocument,
} from '../src/client/canvas-target.js'

test('isSameCanvasTarget equates { name } and { path } for the same canvas document', () => {
  const inventory = [
    { name: 'canvas-3', path: 'excalidraw/canvas-3.excalidraw' },
    { name: 'canvas-4', path: 'excalidraw/canvas-4.excalidraw' },
  ]

  assert.equal(
    isSameCanvasTarget({ name: 'canvas-3' }, { path: 'excalidraw/canvas-3.excalidraw' }, inventory),
    true,
  )
  assert.equal(
    isSameCanvasTarget({ path: 'excalidraw/canvas-3.excalidraw' }, { name: 'canvas-3' }, inventory),
    true,
  )
  // Even before inventory loads, loadedPath from /api/scene keeps identity exact.
  assert.equal(
    isSameCanvasTarget({ name: 'canvas-3' }, { path: 'excalidraw/canvas-3.excalidraw' }, [], 'excalidraw/canvas-3.excalidraw'),
    true,
  )
  // Different canvases must never match.
  assert.equal(
    isSameCanvasTarget({ name: 'canvas-3' }, { path: 'excalidraw/canvas-4.excalidraw' }, inventory),
    false,
  )
  // Same basename in a different folder must NOT match.
  assert.equal(
    isSameCanvasTarget({ name: 'canvas-3' }, { path: 'other/canvas-3.excalidraw' }, inventory),
    false,
  )
  assert.equal(
    isSameCanvasTarget({ path: 'a/foo.excalidraw' }, { path: 'b/foo.excalidraw' }, inventory),
    false,
  )
})

test('shouldReloadDocument skips reload for same document and compatible session, reloads on real switch', () => {
  const inventory = [{ name: 'canvas-3', path: 'excalidraw/canvas-3.excalidraw' }]
  const prevLoaded = {
    target: { name: 'canvas-3' },
    path: 'excalidraw/canvas-3.excalidraw',
    session: null,
  }

  // Same doc arriving as `{ path }` and session stabilizing from undefined -> sess-1 must NOT reload.
  assert.equal(
    shouldReloadDocument({
      prevLoaded,
      nextTarget: { path: 'excalidraw/canvas-3.excalidraw' },
      nextSessionId: 'sess-1',
      canvases: inventory,
    }),
    false,
  )

  // Genuine session change (`sess-1` -> `sess-2`) MUST reload.
  assert.equal(
    shouldReloadDocument({
      prevLoaded: { ...prevLoaded, session: 'sess-1' },
      nextTarget: { path: 'excalidraw/canvas-3.excalidraw' },
      nextSessionId: 'sess-2',
      canvases: inventory,
    }),
    true,
  )

  // Switching to a different canvas MUST reload.
  assert.equal(
    shouldReloadDocument({
      prevLoaded,
      nextTarget: { name: 'canvas-4' },
      nextSessionId: 'sess-1',
      canvases: inventory,
    }),
    true,
  )

  // Clearing target MUST reload/reset.
  assert.equal(
    shouldReloadDocument({
      prevLoaded,
      nextTarget: null,
      nextSessionId: undefined,
      canvases: inventory,
    }),
    true,
  )
})

test('parseFileAddress ignores literal "null" or "undefined" session segments', () => {
  assert.deepEqual(
    parseFileAddress('dsh-resource://file/session/null/excalidraw/canvas-3.excalidraw'),
    { sessionId: undefined, path: 'excalidraw/canvas-3.excalidraw' },
  )
  assert.deepEqual(
    parseFileAddress('dsh-resource://file/session/sess-42/excalidraw/canvas-3.excalidraw'),
    { sessionId: 'sess-42', path: 'excalidraw/canvas-3.excalidraw' },
  )
})

async function callRoute(routes, method, url, body) {
  const pathname = url.split('?')[0]
  const handler = routes.get(pathname)
  assert.ok(handler, `missing route handler for ${pathname}`)
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : [])
  req.method = method
  req.url = url
  req.headers = { 'content-type': 'application/json' }
  let status = 200
  let headers = {}
  const chunks = []
  const res = {
    writeHead(code, hdrs = {}) { status = code; headers = hdrs },
    end(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)) },
  }
  await handler(req, res)
  const raw = Buffer.concat(chunks)
  const isJson = String(headers['content-type'] ?? '').includes('application/json')
  return { status, headers, raw, json: isJson && raw.length > 0 ? JSON.parse(raw.toString('utf8')) : null }
}

test('panel-originated /api/generate does not enqueue openRequests and Agent requestOpen never emits session/null', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-reload-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-reload-'))
  const pngB64 = blankPng().toString('base64')
  const upstream = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: pngB64 } }] } }],
    }))
  })
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve))
  const port = upstream.address().port
  const prevHome = process.env.DSH_HOME

  try {
    process.env.DSH_HOME = dshHome
    const routes = new Map()
    const tools = new Map()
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
        register(entry) {
          routes.set(entry.path, entry.handler)
          return () => routes.delete(entry.path)
        },
      },
    }
    apply(ctx, {
      directory: 'excalidraw',
      openOnDraw: true,
      applyTimeoutMs: 4000,
      exportTimeoutMs: 10000,
      imageProvider: 'gemini',
      imageBaseUrl: `http://127.0.0.1:${port}`,
      imageModel: 'gemini-3.1-flash-image-preview',
      imageApiKey: 'test-key',
    })

    // 1. Panel-initiated generation (`clientJobId`) must NOT enqueue an open request
    //    in `/api/state` (neither when active nor when applying on Host).
    const genRes = await callRoute(routes, 'POST', '/plugins/dsh-excalidraw-canvas/api/generate', {
      name: 'canvas-3',
      prompt: 'test poster',
      clientJobId: 'cjob-test-1',
    })
    assert.equal(genRes.status, 200)
    assert.equal(genRes.json.applied, true)

    const stateAfterPanel = await callRoute(routes, 'GET', '/plugins/dsh-excalidraw-canvas/api/state')
    assert.equal(stateAfterPanel.json.open.length, 0)

    // 2. GET /api/scene returns canonical `path` so the client can match `{ name }` vs `{ path }`.
    const sceneRes = await callRoute(routes, 'GET', '/plugins/dsh-excalidraw-canvas/api/scene?name=canvas-3')
    assert.equal(sceneRes.status, 200)
    assert.equal(sceneRes.json.path, 'excalidraw/canvas-3.excalidraw')

    // 3. Agent-initiated tool call without a session enqueues an open request whose
    //    `address` is null (NEVER `dsh-resource://file/session/null/...`).
    const drawTool = tools.get('excalidraw_draw')
    await drawTool.execute({ name: 'canvas-3', nodes: [{ id: 'a', label: 'A' }], edges: [] }, {})
    const stateAfterAgent = await callRoute(routes, 'GET', '/plugins/dsh-excalidraw-canvas/api/state')
    assert.equal(stateAfterAgent.json.open.length, 1)
    assert.equal(stateAfterAgent.json.open[0].address, null)
    assert.equal(stateAfterAgent.json.open[0].session, null)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    upstream.close()
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})
