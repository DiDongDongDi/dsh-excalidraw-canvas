import assert from 'node:assert/strict'
import test from 'node:test'
import {
  aspectRatioValue,
  computePlaceholderRect,
  mergeHostAndLocalJobs,
  projectJobToViewport,
} from '../src/client/generation-jobs.js'

test('aspectRatioValue parses ratio strings and falls back cleanly', () => {
  assert.ok(Math.abs(aspectRatioValue('16:9') - 16 / 9) < 1e-6)
  assert.ok(Math.abs(aspectRatioValue('4:5') - 0.8) < 1e-6)
  assert.equal(aspectRatioValue('', { width: 600, height: 300 }), 2)
  assert.equal(aspectRatioValue('bad', null), 1)
})

test('computePlaceholderRect aligns beside, replace, below, and staggers concurrent placeholders without overlap', () => {
  const baseImg = { id: 'img-1', type: 'image', x: 100, y: 80, width: 320, height: 400 }

  // 1. Replace sits directly over the target element
  const replaceRect = computePlaceholderRect({
    elements: [baseImg],
    targetIds: ['img-1'],
    anchor: 'replace',
  })
  assert.deepEqual(replaceRect, { x: 100, y: 80, width: 320, height: 400 })

  // 2. Beside sits to the right of target with standard gap (44)
  const beside1 = computePlaceholderRect({
    elements: [baseImg],
    targetIds: ['img-1'],
    anchor: 'beside',
  })
  assert.deepEqual(beside1, { x: 464, y: 80, width: 320, height: 400 })

  // 3. A second concurrent beside request on the same image staggers further right
  const beside2 = computePlaceholderRect({
    elements: [baseImg],
    targetIds: ['img-1'],
    anchor: 'beside',
    existingJobs: [{ id: 'j1', anchor: 'beside', status: 'running', rect: beside1 }],
  })
  assert.equal(beside2.x, beside1.x + beside1.width + 44)
  assert.equal(beside2.y, 80)

  // 4. Empty canvas without viewport falls back to (0, 0) using requested aspect ratio
  const fresh = computePlaceholderRect({
    elements: [],
    anchor: 'below',
    aspectRatio: '16:9',
    mode: 'single',
  })
  assert.equal(fresh.x, 0)
  assert.equal(fresh.y, 0)
  assert.equal(fresh.height, 420)
  assert.equal(Math.round(fresh.width), Math.round(420 * (16 / 9)))

  // 5. Empty canvas WITH browser viewport centers the placeholder below the top toolbar
  const centered = computePlaceholderRect({
    elements: [],
    anchor: 'below',
    aspectRatio: '1:1',
    mode: 'single',
    viewport: { width: 1200, height: 800, scrollX: 0, scrollY: 0, zoom: { value: 1 } },
  })
  assert.equal(centered.width, 420)
  assert.equal(centered.height, 420)
  assert.equal(centered.x, 390)
  assert.equal(centered.y, 218)
})

test('projectJobToViewport tracks live dragged replace target and switches to compact mode when zoomed out', () => {
  const movedTarget = { id: 'img-1', type: 'image', x: 250, y: 180, width: 300, height: 200 }
  const job = {
    id: 'job-1',
    anchor: 'replace',
    targetIds: ['img-1'],
    rect: { x: 100, y: 80, width: 300, height: 200 },
  }

  // Normal zoom: tracks movedTarget's live coordinates (250, 180)
  const normal = projectJobToViewport(job, [movedTarget], {
    width: 1200,
    height: 800,
    scrollX: 10,
    scrollY: 20,
    zoom: { value: 1 },
  })
  assert.equal(normal.visible, true)
  assert.equal(normal.compact, false)
  assert.equal(normal.left, 260)
  assert.equal(normal.top, 200)
  assert.equal(normal.width, 300)
  assert.equal(normal.height, 200)

  // Zoomed way out (0.25x -> 75x50px): compact mode hides verbose labels
  const tiny = projectJobToViewport(job, [movedTarget], {
    width: 1200,
    height: 800,
    scrollX: 0,
    scrollY: 0,
    zoom: { value: 0.25 },
  })
  assert.equal(tiny.visible, true)
  assert.equal(tiny.compact, true)

  // If original image was deleted mid-flight, gracefully falls back to job.rect
  const fallback = projectJobToViewport(job, [], {
    width: 1200,
    height: 800,
    scrollX: 0,
    scrollY: 0,
    zoom: { value: 1 },
  })
  assert.equal(fallback.left, 100)
  assert.equal(fallback.top, 80)
})

test('short landscape placeholders keep the whole spinner visible when zoomed out', () => {
  const job = {
    status: 'running', profile: 'default', prompt: 'A long prompt '.repeat(12),
    rect: { x: 0, y: 0, width: 400, height: 225 },
  }
  const view = { width: 1200, height: 800, zoom: { value: 0.5 } }
  assert.equal(projectJobToViewport(job, [], view).compact, true)
  assert.equal(projectJobToViewport(job, [], { ...view, zoom: { value: 1 } }).compact, false)
})

test('mergeHostAndLocalJobs isolates by canvasKey and deduplicates panel jobs echoed by Host', () => {
  const local = [
    { id: 'local-1', canvasKey: 'name:poster', source: 'panel', status: 'running' },
    { id: 'local-2', canvasKey: 'name:other', source: 'panel', status: 'running' },
  ]
  const host = [
    { id: 'host-echo', clientJobId: 'local-1', canvasKey: 'name:poster', source: 'panel', status: 'running' },
    { id: 'host-agent', clientJobId: null, canvasKey: 'name:poster', source: 'agent', status: 'running' },
  ]
  const visible = mergeHostAndLocalJobs(local, host, 'name:poster')
  assert.deepEqual(visible.map(j => j.id), ['local-1', 'host-agent'])
})

import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'
import { DECOMPOSE_MODEL } from '../src/host/image-generator.js'

test('Host /api/ops reports in-flight Agent pendingJobs with planned rect and clears them on completion', async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), 'dxc-pending-ws-'))
  const dshHome = await mkdtemp(join(tmpdir(), 'dxc-pending-home-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome
  t.after(async () => {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    await rm(workspace, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
  })

  let releaseUpstream = null
  const upstreamStarted = new Promise((resolveStart) => {
    const server = createServer((_req, res) => {
      resolveStart()
      releaseUpstream = () => {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          candidates: [{
            content: {
              parts: [{ inlineData: { mimeType: 'image/png', data: blankPng().toString('base64') } }],
            },
          }],
        }))
      }
    })
    server.listen(0, '127.0.0.1', () => {
      serverUrl = `http://127.0.0.1:${server.address().port}/v1beta`
      resolveListen()
    })
    t.after(() => new Promise(resolve => server.close(resolve)))
  })
  let serverUrl = ''
  let resolveListen
  const listened = new Promise(resolve => { resolveListen = resolve })
  await listened

  const tools = new Map()
  const routes = new Map()
  await apply({
    get: name => (name === 'workingDirectory' ? { defaultDirectory: workspace, get: () => workspace } : undefined),
    effect: fn => fn?.(),
    inject(keys, mount) { if (keys.includes('webServer')) mount(this) },
    tools: { register: tool => { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    webServer: { register: route => { routes.set(route.path, route); return () => {} } },
  }, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 4000, exportTimeoutMs: 10000 })

  const call = async (path, method, body, query = '') => {
    let status = 0
    let raw = ''
    await routes.get(path).handler(
      {
        method,
        url: query ? `${path}?${query}` : path,
        async *[Symbol.asyncIterator]() {
          if (body !== undefined) yield Buffer.from(JSON.stringify(body), 'utf8')
        },
      },
      { writeHead(c) { status = c }, end(b) { raw = b ? Buffer.from(b).toString('utf8') : '' } },
    )
    return { status, body: raw ? JSON.parse(raw) : {} }
  }

  await call('/plugins/dsh-excalidraw-canvas/api/image-config', 'POST', {
    provider: 'gemini',
    baseUrl: serverUrl,
    model: DECOMPOSE_MODEL,
    apiKey: 'pending-key',
  })

  // Launch Agent tool without awaiting yet so we can inspect GET /api/ops mid-flight.
  const genPromise = tools.get('excalidraw_generate_image').execute({
    name: 'live-canvas',
    prompt: 'warm vintage cafe poster',
    aspectRatio: '3:4',
  }, {})

  await upstreamStarted
  const mid = await call('/plugins/dsh-excalidraw-canvas/api/ops', 'GET', undefined, 'name=live-canvas')
  assert.equal(mid.status, 200)
  assert.equal(mid.body.pendingJobs.length, 1)
  assert.equal(mid.body.pendingJobs[0].source, 'agent')
  assert.equal(mid.body.pendingJobs[0].prompt, 'warm vintage cafe poster')
  assert.ok(mid.body.pendingJobs[0].rect.width > 0 && mid.body.pendingJobs[0].rect.height > 0)

  // Now let upstream respond; pendingJobs must clear cleanly.
  releaseUpstream()
  const finished = await genPromise
  assert.equal(finished.applied, true, finished.summary)

  const after = await call('/plugins/dsh-excalidraw-canvas/api/ops', 'GET', undefined, 'name=live-canvas')
  assert.equal(after.body.pendingJobs.length, 0)
  const doc = JSON.parse(await readFile(join(workspace, 'excalidraw', 'live-canvas.excalidraw'), 'utf8'))
  assert.equal(doc.elements.filter(el => el.type === 'image' && !el.isDeleted).length, 1)
})
