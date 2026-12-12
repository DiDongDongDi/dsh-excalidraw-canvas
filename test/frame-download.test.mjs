import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import { resolveActiveFrame } from '../src/client/frame-layers.js'
import { frameDownloadFile } from '../src/client/frame-download.js'

const frame = { type:'frame', id:'frame', name:'海报 / 春天' }
const picture = { type:'image', id:'photo', frameId:'frame', fileId:'f', customData:{ dshImage:{ label:'../花' } } }
const panel = elements => resolveActiveFrame(elements, { selectedElementIds:{ frame:true } })
const render = async (name, items) => new File([items.map(el => el.id).join(',')], name + '.png', { type:'image/png' })

test('empty frames produce no download and one image keeps its original file', async () => {
  assert.equal(await frameDownloadFile(panel([frame]), [frame], render), null)
  const elements = [picture, frame]
  const image = new File(['original'], 'photo.webp', { type:'image/webp' })
  assert.equal(await frameDownloadFile(panel(elements), elements, async () => image), image)
})

test('frame archive preserves visual ordering, duplicate labels, hidden artwork and bound text', async () => {
  const elements = [
    picture,
    { type:'rectangle', id:'box', frameId:'frame' },
    { type:'text', id:'text', containerId:'box', text:'标题' },
    { ...picture, id:'hidden', locked:true, opacity:0, customData:{ ...picture.customData, dshLayerHidden:{opacity:60} } },
    { ...picture, id:'gone', isDeleted:true },
    { ...picture, id:'elsewhere', frameId:'other' },
    frame,
  ]
  const before = structuredClone(elements)
  const archive = await frameDownloadFile(panel(elements), elements, async (name, items) => {
    if (items[0].id === 'hidden') assert.equal(items[0].opacity, 60)
    assert.equal(items[0].frameId, null)
    return render(name, items)
  })
  assert.equal(archive.type, 'application/zip')
  assert.equal(archive.name, '海报 _ 春天.zip')
  const files = unzipSync(new Uint8Array(await archive.arrayBuffer()))
  assert.deepEqual(Object.values(files).map(bytes => new TextDecoder().decode(bytes)), ['hidden','box,text','photo'])
  const names = Object.keys(files)
  assert.ok(names.every((name, i) => name.startsWith('0' + (i + 1)) && !name.includes('/')))
  assert.match(names[1], /标题/)
  assert.deepEqual(elements, before)
})

test('a failed layer rejects the download instead of silently producing a partial archive', async () => {
  const elements = [picture, { ...picture, id:'two' }, frame]
  await assert.rejects(frameDownloadFile(panel(elements), elements, async (name, items) => {
    if (items[0].id === 'photo') throw new Error('Missing file')
    return render(name, items)
  }), /Missing file/)
})
