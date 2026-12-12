import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'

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
  await apply(ctx, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 3000, exportTimeoutMs: 10000 })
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

async function pollOps(routes, name) {
  await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: `name=${name}` })
  return callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: `name=${name}` })
}

async function writeElementDirectly(workspace, name, element) {
  const file = join(workspace, 'excalidraw', `${name}.excalidraw`)
  const doc = JSON.parse(await readFile(file, 'utf8'))
  doc.elements.push({
    id: element.id,
    type: 'rectangle',
    x: 0,
    y: 0,
    width: 120,
    height: 60,
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: { type: 3 },
    seed: 1,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    label: { text: element.label ?? '' },
  })
  await writeFile(file, JSON.stringify(doc))
}

test('a refusal with no message is reported plainly instead of ": null"', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-refusal-plain-'))
  try {
    const { tools, routes } = await bootPlugin(workspace)
    await tools.get('excalidraw_draw').execute({ name: 'refuse-plain', nodes: [{ id: 'a', label: 'A' }] }, {})
    await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=refuse-plain' })

    const pending = tools.get('excalidraw_edit').execute({
      name: 'refuse-plain',
      addNodes: [{ id: 'added-plain', label: 'New node' }],
    }, {})
    await new Promise(resolve => setTimeout(resolve, 40))
    const polled = await pollOps(routes, 'refuse-plain')
    assert.ok(polled.body.ops.length > 0, 'the edit must be queued for the panel')
    await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', {
      method: 'POST',
      body: {
        name: 'refuse-plain',
        ack: true,
        ids: [polled.body.ops[0].id],
        applied: false,
        detail: { error: null },
      },
    })

    const result = await pending
    assert.equal(result.applied, false)
    assert.doesNotMatch(result.summary, /: null/)
    assert.match(result.summary, /gave no reason/i)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('a refusal is overruled when the document shows the change landed', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-refusal-landed-'))
  try {
    const { tools, routes } = await bootPlugin(workspace)
    await tools.get('excalidraw_draw').execute({ name: 'refuse-landed', nodes: [{ id: 'a', label: 'A' }] }, {})
    await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=refuse-landed' })

    const pending = tools.get('excalidraw_edit').execute({
      name: 'refuse-landed',
      addNodes: [{ id: 'added-landed', label: 'Landed node' }],
    }, {})
    await new Promise(resolve => setTimeout(resolve, 40))
    const polled = await pollOps(routes, 'refuse-landed')
    assert.ok(polled.body.ops.length > 0, 'the edit must be queued for the panel')

    // The panel's own save retry wins the conflict *before* it reports the refusal.
    await writeElementDirectly(workspace, 'refuse-landed', { id: 'added-landed', label: 'Landed node' })
    await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', {
      method: 'POST',
      body: {
        name: 'refuse-landed',
        ack: true,
        ids: [polled.body.ops[0].id],
        applied: false,
        detail: { error: 'the document changed on disk' },
      },
    })

    const result = await pending
    assert.equal(result.applied, true, result.summary)
    assert.match(result.summary, /already landed/i)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})
