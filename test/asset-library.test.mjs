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

test('expired session cannot delete from the default workspace', async t => {
  const { call } = await setup(t)
  const { id } = (await call('library', { action: 'upload', dataURL })).json
  const res = await call('library?session=expired', { action: 'remove', id })
  assert.equal(res.status, 409)
  assert.equal((await call('library')).json.items.length, 1)
})

test('unrelated frames may share an id without sharing a composition or a guessed prompt', async t => {
  const { call } = await setup(t)
  for (const name of ['one', 'two']) {
    const scene = canvas({ layerId: 'L1', prompt: 'a plate' })
    scene.elements[0].frameId = 'frame'
    scene.elements.push(
      { id: 'caption', frameId: 'frame', type: 'text', text: name, customData: { dshImage: { layerId: 'L2', prompt: 'caption' } } },
      { id: 'frame', type: 'frame', name },
    )
    await call('save', { name, scene })
  }
  const { items } = (await call('library')).json
  assert.equal(items.length, 2)
  assert.ok(items.every(item => !item.prompt))
})

test('a missing original is retried even when a display copy was available', async t => {
  const { call, root } = await setup(t)
  const original = Buffer.concat([blankPng(), Buffer.alloc(64)])
  const scene = canvas(undefined, toDataUrl(original))
  scene.files.img.displayDataURL = dataURL
  scene.files.img.displayMimeType = 'image/png'
  await call('save', { name: 'example', scene })
  const saved = (await call('scene?name=example')).json.scene.files.img
  const file = join(root, 'excalidraw', saved.originalAssetPath)
  await unlink(file)
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = join(root, 'fresh')
  try {
    const [copy] = (await call('library?scan=1')).json.items
    assert.equal(copy.degraded, true)
    await writeFile(file, original)
    const { items } = (await call('library?scan=1')).json
    assert.equal(items.length, 1)
    assert.deepEqual((await call('library?id=' + items[0].id)).raw, original)
  } finally {
    process.env.DSH_HOME = oldHome
  }
})

test('a manually saved SVG frame keeps the original after its source disappears', async t => {
  const { call, root } = await setup(t)
  const scene = canvas()
  await call('save', { name: 'source', scene })
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Title</text></svg>'
  const path = join(root, 'excalidraw', '.excalidraw-assets', 'poster.svg')
  await writeFile(path, svg)
  scene.elements.push({ id: 'frame', type: 'frame', customData: { dshSvgSource: { assetPath: 'poster.svg' } } })
  const { id } = (await call('library', { action: 'selection', scene, target: { name: 'source' } })).json
  await unlink(path)
  const saved = (await call('library?id=' + id)).json
  assert.equal(saved.elements[1].customData.dshSvgSource.dataURL, toDataUrl(Buffer.from(svg), 'image/svg+xml'))
})

test('canvas diagrams update in place while saved selections, favorites and removals stay independent', async t => {
  const { call, connect } = await setup(t)
  const { buildDiagram } = await import('../lib/host-diagram.js')
  const elements = buildDiagram({
    nodes: [{ id:'a', label:'Cart' }, { id:'b', label:'Invoice' }],
    edges: [{ from:'a', to:'b', label:'Pay' }],
  }, 'light')
  const scene = canvas()
  scene.elements.push(...elements)
  const save = () => call('save', { name:'checkout', scene })
  assert.equal((await save()).status, 200)
  const list = async () => (await connect()('library?scan=1')).json.items
  const items = await list()
  assert.equal(items.length, 2)
  const asset = items.find(i => i.diagram)
  assert.equal(asset.name, 'checkout')
  assert.match(asset.labels, /Invoice/)
  const file = 'library?id=' + asset.id
  const diagram = (await call(file)).json
  assert.equal(diagram.elements.length, elements.length)
  assert.deepEqual(diagram.files, {})
  const arrow = diagram.elements.find(el => el.type === 'arrow')
  assert.equal(arrow.startBinding.elementId, 'a')
  assert.equal(arrow.endBinding.elementId, 'b')
  const saved = (await call('library', { action:'selection', name:'Before', target:{ name:'checkout' }, scene:diagram })).json
  assert.equal(saved.kind, 'manual')
  assert.equal(saved.diagram, true)
  await call('library', { action:'update', id:asset.id, name:'Order', favorite:true })
  const label = elements.find(e => e.containerId === 'b')
  label.text = label.originalText = 'Receipt'
  await save()
  const updated = await list()
  assert.equal(updated.length, 3)
  const next = updated.find(i => i.id === asset.id)
  assert.equal(next.favorite, true)
  assert.equal(next.name, 'Order')
  assert.notEqual(next.revision, asset.revision)
  assert.match(next.labels, /Receipt/)
  assert.match(updated.find(i => i.id === saved.id).labels, /Invoice/)
  const copy = (await call(file)).json
  for (const el of copy.elements) el.customData = { libraryId: asset.id }
  await call('save', { name:'elsewhere', scene:copy })
  assert.equal((await list()).length, 3)
  await call('library', { action:'remove', id:asset.id })
  await save()
  assert.ok(!(await list()).some(i => i.id === asset.id))
  assert.equal((await call('scene?name=checkout')).json.scene.elements.length, scene.elements.length)
})

test('historical diagram canvases are indexed without collecting photo captions or sketches', async t => {
  const { call, root } = await setup(t)
  const { buildDiagram } = await import('../lib/host-diagram.js')
  const { diagramTemplates } = await import('../src/host/diagram-templates.js')
  const templates = diagramTemplates()
  const expected = new Map()
  const scene = canvas()
  scene.elements.push({id:'caption',type:'text',text:'photo'}, {id:'stroke',type:'freedraw'})
  await call('save', { name:'photo', scene })
  for (const [index, item] of templates.entries()) {
    const elements = buildDiagram(item.diagramSpec, 'light')
    expected.set('diagram-' + index, elements.map(el => el.id))
    await writeFile(join(root, 'excalidraw', 'diagram-' + index + '.excalidraw'),
      JSON.stringify({type:'excalidraw',version:2,files:{},elements}))
  }
  const { items, warnings } = (await call('library?scan=1')).json
  assert.deepEqual(warnings, [])
  assert.equal(items.filter(item => item.diagram).length, templates.length)
  for (const item of items.filter(item => item.diagram)) {
    const { elements } = (await call('library?id=' + item.id)).json
    assert.deepEqual(elements.map(el => el.id), expected.get(item.name))
  }
  assert.equal(items.filter(item => !item.diagram).length, 1)
})

test('grouped funnel tiers are auto-collected on save, grouped open lines are not', async t => {
  const { call } = await setup(t)
  const { buildDiagram } = await import('../lib/host-diagram.js')
  const { diagramTemplates } = await import('../src/host/diagram-templates.js')
  const spec = diagramTemplates().find(item => item.diagramSpec.layout === 'funnel').diagramSpec
  const elements = buildDiagram(spec, 'light')
  for (const el of elements) el.groupIds = el.groupIds.map(id => id.replace('tier:', 'copy-'))
  const scene = { type:'excalidraw', version:2, files:{}, elements }
  await call('save', { name:'conversion', scene })
  for (const el of elements) if (el.type === 'line') el.points = el.points.slice(0, 2)
  await call('save', { name:'lines', scene })
  const { items } = (await call('library')).json
  assert.deepEqual(items.map(item => item.name), ['conversion'])
  assert.match(items[0].labels, /激活率/)
})
