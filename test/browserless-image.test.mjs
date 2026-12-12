import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { apply, inject } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'
import { callRoute } from './http-plugin.mjs'

test('tool-only profile generates and edits originals without a panel or renderer', async t => {
  assert.deepEqual(inject, ['tools'])
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-tool-only-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = join(workspace, 'home')
  t.after(async () => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(workspace, { recursive: true, force: true })
  })
  const tools = new Map()
  let enableWeb
  const ctx = {
    get(key) { if (key === 'workingDirectory') return { defaultDirectory: workspace } },
    effect(fn) { return fn() },
    inject(keys, fn) { if (keys.includes('webServer')) enableWeb = fn },
    tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
  }
  await apply(ctx, {
    directory: 'excalidraw', openOnDraw: true, applyTimeoutMs: 3000, imageProvider: 'openai',
    imageBaseUrl: 'https://mock.invalid/v1', imageModel: 'gpt-image-2.6-flare', imageApiKey: 'offline',
  })
  const bytes = Buffer.from(blankPng())
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [{ b64_json: bytes.toString('base64') }] }))
  const generate = tools.get('excalidraw_generate_image')
  const run = args => generate.execute({ prompt: 'test image', ...args }, {})
  const first = await run({})
  assert.equal(first.applied, true, first.summary)
  assert.ok(first.canvasName)
  assert.equal(first.canvasPath, 'excalidraw/' + first.canvasName + '.excalidraw')
  const image = first.placed[0]
  assert.deepEqual(await readFile(join(workspace, image.path)), bytes)
  const rendered = generate.output.render({}, first)[0].text
  assert.ok(rendered.includes(image.path) && rendered.includes(image.elementId))
  assert.equal(calls.mock.calls[0].arguments[0], 'https://mock.invalid/v1/images/generations')

  await writeFile(join(workspace, 'photo.png'), bytes)
  const digest = createHash('sha256').update(bytes).digest('hex')
  const store = join(process.env.DSH_HOME, 'attachments', 'v1', 'objects', digest.slice(0, 2))
  await mkdir(store, { recursive: true })
  await writeFile(join(store, digest), bytes)
  for (const reference of [{ path: 'photo.png' }, { elementId: image.elementId }, { attachmentId: 'sha256:' + digest }]) {
    const edited = await run({ name: first.canvasName, reference })
    assert.equal(edited.applied, true, edited.summary)
    const [url, { body }] = calls.mock.calls.at(-1).arguments
    assert.equal(url, 'https://mock.invalid/v1/images/edits')
    assert.deepEqual(Buffer.from(await body.get('image').arrayBuffer()), bytes)
  }
  const scene = JSON.parse(await readFile(join(workspace, first.canvasPath), 'utf8'))
  assert.equal(scene.elements.length, 4)
  for (const args of [{ name: first.canvasName, reference: 'selection' }, { reference: { elementId: image.elementId } }, { reference: {} }]) {
    const unavailable = await run(args)
    assert.equal(unavailable.applied, false)
    assert.match(unavailable.summary, /attachmentId/)
  }
  assert.equal(calls.mock.callCount(), 4)

  // Web can arrive after tools. It should never inherit headless open requests.
  const routes = new Map()
  enableWeb({
    effect: fn => fn(),
    webServer: { register(entry) {
      routes.set(entry.path, entry.handler)
      return () => routes.delete(entry.path)
    } },
  })
  assert.ok(routes.has('/plugins/dsh-excalidraw-canvas/api/generate'))
  const { json } = await callRoute(routes, 'GET', '/plugins/dsh-excalidraw-canvas/api/state')
  assert.deepEqual(json.open, [])
  assert.equal(json.pending, 0)
  assert.equal(tools.get('excalidraw_generate_image'), generate)

  // With a panel the file is persisted by the client, then acknowledged.
  // An agent should still get the original path without searching the workspace.
  const ops = '/plugins/dsh-excalidraw-canvas/api/ops'
  const poll = async () => (await callRoute(routes, 'GET', ops + '?name=' + first.canvasName)).json.ops
  await poll()
  const pending = run({ name: first.canvasName, reference: { elementId: image.elementId } })
  let request
  for (let i = 0; i < 100 && !request; i++) {
    await new Promise(resolve => setTimeout(resolve, 10))
    request = (await poll()).find(entry => entry.op.kind === 'images')
  }
  assert.ok(request)
  const id = request.op.files[0].id
  scene.files[id] = { ...scene.files[image.fileId], id }
  scene.elements.push({ ...scene.elements[0], id: request.op.placements[0].id, fileId: id })
  await writeFile(join(workspace, first.canvasPath), JSON.stringify(scene))
  await callRoute(routes, 'POST', ops, { name: first.canvasName, ids: [request.id], ack: true, applied: true })
  const active = await pending
  assert.ok(active.applied, active.summary)
  assert.equal(active.placed[0].fileId, id)
  assert.equal(active.placed[0].path, image.path)
})
