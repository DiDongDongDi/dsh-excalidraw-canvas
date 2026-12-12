import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blankPng } from '../src/host/excalidraw-image.js'
import { toDataUrl } from '../src/host/asset-store.js'
import { bootHttpPlugin, callRoute } from './http-plugin.mjs'

const prefix = '/plugins/dsh-excalidraw-canvas/api/'
const dataURL = toDataUrl(blankPng())
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'asset-library-'))
  const old = process.env.DSH_HOME
  process.env.DSH_HOME = join(root, 'home')
  t.after(async () => {
    if (old === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = old
    await rm(root, { recursive: true, force: true })
  })
  const connect = (workspace = root) => {
    const routes = bootHttpPlugin(workspace)
    return (path, body) => callRoute(routes, body ? 'POST' : 'GET', prefix + path, body)
  }
  return { root, connect, call: connect() }
}

test('a direct upload is unique, survives restart and is private to the workspace', async t => {
  const { call, connect, root } = await setup(t)
  for (const name of ['moon.png', 'copy.png']) {
    const res = await call('library', { action: 'upload', dataURL, name })
    assert.equal(res.status, 200, res.raw.toString())
  }
  const { items } = (await connect()('library')).json
  assert.equal(items.length, 1)
  assert.equal(items[0].name, 'moon.png')
  assert.equal(items[0].kind, 'import')
  const file = 'library?id=' + items[0].id
  assert.deepEqual((await call(file)).raw, blankPng())
  const other = connect(join(root, 'other'))
  assert.deepEqual((await other('library')).json.items, [])
  assert.equal((await other(file)).status, 404)
  assert.equal((await call('library', { action: 'upload', dataURL: 'data:image/png;base64,eA==' })).status, 400)
})

function canvas(provenance, data = dataURL) {
  return {
    type: 'excalidraw', version: 2,
    elements: [{ id: 'e', type: 'image', fileId: 'img', x: 0, y: 0, width: 100, height: 100,
      customData: { dshImage: provenance } }],
    files: { img: { id: 'img', mimeType: 'image/png', dataURL: data, created: 123456 } },
  }
}

test('saved results and historical inline images survive replacements, duplicates and broken neighbours', async t => {
  const { root, call } = await setup(t)
  const provenance = { prompt: 'waves', model: 'test', createdAt: '2026-01-01T00:00:00Z' }
  const save = (name, scene) => call('save', { name, scene })
  const first = await save('art', canvas(provenance))
  assert.equal(first.status, 200, first.raw.toString())
  const [generated] = (await call('library')).json.items
  assert.equal(generated.kind, 'ai')
  assert.equal(generated.prompt, 'waves')
  const edited = toDataUrl(Buffer.concat([blankPng(), Buffer.from('edited')]))
  await save('art', canvas(provenance, edited))
  await save('copy', canvas(undefined, edited))
  const dir = join(root, 'excalidraw')
  await writeFile(join(dir, 'broken.excalidraw'), 'bad data')
  await writeFile(join(dir, 'old.excalidraw'), JSON.stringify(canvas(undefined, toDataUrl(Buffer.concat([blankPng(), Buffer.from('old')])))))
  for (let i = 0; i < 2; i++) {
    const { items, warnings } = (await call('library?scan=1')).json
    assert.equal(items.length, 3)
    assert.equal(items.filter(x => x.kind === 'ai').length, 2)
    assert.deepEqual(items.find(x => x.canvases.length === 2).canvases.sort(), ['excalidraw/art.excalidraw', 'excalidraw/copy.excalidraw'])
    assert.ok(warnings.includes('broken.excalidraw'))
    assert.deepEqual((await call('library?id=' + generated.id)).raw, blankPng())
  }
})

test('editing and deleting an asset never damages a canvas or revives the entry on save', async t => {
  const { call, connect, root } = await setup(t)
  const scene = canvas()
  await call('save', { name: 'first', scene })
  const [{ id }] = (await call('library')).json.items
  const update = { action: 'update', id, favorite: true, name: 'Moon' }
  assert.equal((await connect(join(root, 'other'))('library', update)).status, 404)
  await call('library', update)
  await call('save', { name: 'first', scene: { ...scene, elements: [] } })
  await call('storage/gc', { force: true })
  const [saved] = (await connect()('library')).json.items
  assert.equal(saved.name, 'Moon')
  assert.ok(saved.favorite)
  assert.deepEqual((await call('library?id=' + id)).raw, blankPng())
  await call('save', { name: 'second', scene })
  assert.equal((await call('library', { action: 'remove', id })).status, 200)
  await call('save', { name: 'second', scene })
  assert.deepEqual((await connect()('library?scan=1')).json.items, [])
  assert.equal((await call('scene?name=second&hydrate=1')).json.scene.files.img.dataURL, dataURL)
})

test('a Saved Selection carries editable elements and only their images across canvases', async t => {
  const { call, connect } = await setup(t)
  const scene = canvas()
  scene.elements.push({ id: 't', type: 'text', text: 'Hello' })
  const res = await call('library', { action: 'selection', name: 'Poster', target: { name: 'art' }, scene })
  assert.equal(res.status, 200, res.raw.toString())
  const { id } = res.json
  const copy = (await connect()('library?id=' + id)).json
  assert.equal(copy.elements[1].text, 'Hello')
  assert.equal(copy.files.img.dataURL, dataURL)
  for (const el of copy.elements) el.customData = { libraryId: id }
  await call('save', { name: 'copy', scene: copy })
  const { items } = (await call('library')).json
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'manual')
  assert.equal(items[0].canvases.length, 2)
})

test('historical Layer Frames group composite copies without hiding unrelated images', async t => {
  const { call, root } = await setup(t)
  const scene = canvas({ layerId: 'L1', role: 'background', model: 'model' })
  scene.files.top = { ...scene.files.img, id: 'top', dataURL: toDataUrl(Buffer.concat([blankPng(), Buffer.from('top')])) }
  scene.elements[0].frameId = 'frame'
  scene.elements.push(
    { ...scene.elements[0], id: 'b', fileId: 'top', customData: { dshImage: { layerId: 'L2' } } },
    { id: 'frame', type: 'frame', name: 'Composite', width: 100, height: 100, x: 0, y: 0 },
    { ...scene.elements[0], id: 'copy', frameId: 'preview' },
  )
  await call('save', { name: 'poster', scene })
  const { items } = (await call('library?scan=1')).json
  assert.equal(items.length, 1)
  assert.equal(items[0].layers, 2)
  await unlink(join(root, 'excalidraw', 'poster.excalidraw'))
  await call('storage/gc', { force: true })
  const asset = (await call('library?id=' + items[0].id)).json
  assert.deepEqual(asset.elements.map(e => e.id), ['e','b'])
  assert.equal(asset.files.top.dataURL, scene.files.top.dataURL)
})
