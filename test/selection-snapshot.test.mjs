import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'

async function bootPlugin(workspace, { withAttachments = true } = {}) {
  const tools = new Map()
  const routes = new Map()
  const savedAttachments = []
  const attachments = {
    async saveImage({ data, mediaType, name }) {
      const ref = {
        attachmentId: `sha256:${String(savedAttachments.length).padStart(64, 'a')}`,
        mediaType,
        bytes: data.length,
        width: 1,
        height: 1,
        name,
      }
      savedAttachments.push({ ref, data })
      return ref
    },
  }
  const ctx = {
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: workspace, get: () => workspace }
      if (name === 'attachments' && withAttachments) return attachments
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
  await apply(ctx, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 3000, exportTimeoutMs: 15000 })
  return { tools, routes, savedAttachments }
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

test('excalidraw_view_selection fetches Selection Snapshot on demand from an active panel and renders an image block', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-snap-live-'))
  try {
    const { tools, routes, savedAttachments } = await bootPlugin(workspace, { withAttachments: true })
    const draw = tools.get('excalidraw_draw')
    const viewSelection = tools.get('excalidraw_view_selection')
    assert.ok(viewSelection, 'excalidraw_view_selection tool must be registered')

    await draw.execute({ name: 'sketch', nodes: [{ id: 'hero', label: 'Stick figure' }] }, {})

    const list = () => tools.get('excalidraw_read').execute({}, {})
    assert.equal((await list()).canvases[0].panelActive, false)
    // Mark panel active by polling /api/ops once.
    await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=sketch' })

    const seen = await list()
    assert.equal(seen.canvases[0].panelActive, true)
    assert.match(seen.summary, /sketch.*panel/i)
    // Trigger view_selection while a simulated panel polls and acknowledges with PNG + metadata.
    const pending = viewSelection.execute({ name: 'sketch', scale: 2 }, {})
    await new Promise(resolve => setTimeout(resolve, 40))

    const polled = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=sketch' })
    assert.equal(polled.body.ops.length, 1)
    assert.equal(polled.body.ops[0].op.kind, 'snapshot')

    await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', {
      method: 'POST',
      body: {
        name: 'sketch',
        ack: true,
        ids: [polled.body.ops[0].id],
        applied: true,
        detail: {
          pngBase64: blankPng().toString('base64'),
          width: 1,
          height: 1,
          bounds: { minX: 10, minY: 20, maxX: 170, maxY: 80 },
          elements: [
            { id: 'hero', type: 'rectangle', label: 'Stick figure', provenance: { prompt: 'rough sketch', backend: 'gemini' } },
          ],
        },
      },
    })

    const result = await pending
    assert.equal(result.hasSnapshot, true)
    assert.equal(result.selectedCount, 1)
    assert.ok(result.attachment?.attachmentId)
    assert.equal(savedAttachments.length, 1)
    assert.match(result.digest, /hero/)
    assert.match(result.digest, /rough sketch/)

    // Tool render produces both text digest and real image block.
    const blocks = viewSelection.output.render({}, result)
    assert.ok(blocks.some(b => b.type === 'text'))
    assert.ok(blocks.some(b => b.type === 'image' && b.attachment?.attachmentId === result.attachment.attachmentId))
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('excalidraw_view_selection reports clear guidance on empty selection', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-snap-empty-'))
  try {
    const { tools, routes } = await bootPlugin(workspace)
    const draw = tools.get('excalidraw_draw')
    const viewSelection = tools.get('excalidraw_view_selection')
    await draw.execute({ name: 'empty-sel', nodes: [{ id: 'a', label: 'A' }] }, {})

    await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=empty-sel' })
    const pending = viewSelection.execute({ name: 'empty-sel' }, {})
    await new Promise(resolve => setTimeout(resolve, 40))

    const polled = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=empty-sel' })
    await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', {
      method: 'POST',
      body: {
        name: 'empty-sel',
        ack: true,
        ids: [polled.body.ops[0].id],
        applied: true,
        detail: { empty: true, elements: [] },
      },
    })

    const result = await pending
    assert.equal(result.hasSnapshot, false)
    assert.equal(result.selectedCount, 0)
    assert.match(result.digest, /select/i)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('excalidraw_view_selection falls back to headless render when panel is closed and elementIds are specified', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-snap-headless-'))
  try {
    const { tools } = await bootPlugin(workspace, { withAttachments: false })
    const draw = tools.get('excalidraw_draw')
    const viewSelection = tools.get('excalidraw_view_selection')
    await draw.execute({
      name: 'bg-snap',
      nodes: [
        { id: 'one', label: 'First Node' },
        { id: 'two', label: 'Second Node' },
      ],
      edges: [{ from: 'one', to: 'two', label: 'next' }],
    }, {})

    // No panel is connected; explicit elementIds triggers headless scoped snapshot.
    const result = await viewSelection.execute({ name: 'bg-snap', elementIds: ['one'] }, {})
    assert.equal(result.selectedCount, 1)
    assert.match(result.digest, /one/)
    if (result.hasSnapshot) {
      assert.ok(result.snapshotPath, 'without ctx.attachments, snapshot writes a fallback workspace file')
      const info = await stat(result.snapshotPath)
      assert.ok(info.size > 100)
    }
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('a scoped snapshot still renders when an open panel reports an empty selection', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-snap-scoped-'))
  try {
    const { tools, routes } = await bootPlugin(workspace, { withAttachments: false })
    const draw = tools.get('excalidraw_draw')
    const viewSelection = tools.get('excalidraw_view_selection')
    await draw.execute({
      name: 'scoped-sketch',
      nodes: [{ id: 'moon', label: 'Moon' }, { id: 'wave', label: 'Wave' }],
    }, {})

    // Activate the panel, then have it answer "nothing selected" for a scoped request.
    await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=scoped-sketch' })
    const pending = viewSelection.execute({ name: 'scoped-sketch', elementIds: ['moon', 'wave'] }, {})
    await new Promise(resolve => setTimeout(resolve, 40))
    const polled = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', { query: 'name=scoped-sketch' })
    assert.equal(polled.body.ops.length, 1)
    await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/ops', {
      method: 'POST',
      body: {
        name: 'scoped-sketch',
        ack: true,
        ids: [polled.body.ops[0].id],
        applied: true,
        detail: { empty: true, elements: [] },
      },
    })

    const result = await pending
    // The empty panel answer must not dead-end: the scoped elements still resolve.
    assert.equal(result.selectedCount, 2, 'both scoped elements must be reported')
    assert.match(result.digest, /moon/)
    assert.match(result.digest, /wave/)
    assert.doesNotMatch(result.digest, /nothing is selected/i)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})
