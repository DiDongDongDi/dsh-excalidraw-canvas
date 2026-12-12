import assert from 'node:assert/strict'
import test from 'node:test'
import { exportPadding, canDownloadOriginal, designSize, nativeScale, exportKind } from '../src/client/image-export.js'

const layer = { type: 'image', frameId: 'frame', fileId: 'img', width: 315, height: 420, scale: [1, 1], opacity: 100 }
const meta = { img: { width:864, height:1152 } }

test('native image size is independent of the editor zoom and the canvas multiplier', () => {
  const native = nativeScale([layer], meta)
  const base = { width:315, height:420, native }
  assert.equal(designSize(base, 'native').width, 864)
  assert.equal(designSize(base, 'native').height, 1152)
  assert.equal(designSize(base, 'canvas').width, 315)
  assert.equal(designSize(base, 'custom', 864).upscale, false)
  assert.equal(designSize(base, 'custom', 1002).height, 1336)
  assert.equal(designSize(base, 'custom', 1002).upscale, true)
  assert.equal(designSize(base, 'custom', 0).valid, false)
  assert.equal(designSize(base, 'custom', 100000).valid, false)
})

test('frame density follows the largest visible plate, respects crops and permits downscaling', () => {
  const crop = { ...layer, width:210, height:210, crop:{width:100,height:100,naturalWidth:300,naturalHeight:400} }
  assert.equal(Math.round(nativeScale([crop], meta) * 210), 288)
  const logo = { ...layer, width:16, height:16 }
  assert.equal(nativeScale([logo, layer, { ...layer, width:5000, opacity:0 }], meta), 864 / 315)
  assert.equal(nativeScale([{ ...layer, width:1728,height:2304 }], meta), 0.5)
  assert.equal(nativeScale([{type:'rectangle'}], meta), null)
  assert.equal(designSize({ width:120,height:80,native:null }, 2, null, 24).width, 336)
})

test('multi-image and multi-frame selections get batch actions, mixed designs stay together', () => {
  const frame = {id:'frame',type:'frame'}
  assert.equal(exportKind([layer, layer]), 'images')
  assert.equal(exportKind([frame, {...frame,id:'b'}]), 'frames')
  assert.equal(exportKind([frame, layer]), 'frame')
  assert.equal(exportKind([layer, {type:'text'}]), 'mixed')
})

test('only image exports drop the diagram margin, including isolated layers and image collages', () => {
  assert.equal(exportPadding([layer]), 0)
  assert.equal(exportPadding([layer, { type: 'image' }]), 0)
  assert.equal(exportPadding([{ type: 'rectangle' }, { type: 'arrow' }]), 24)
  assert.equal(exportPadding([layer, { type: 'text' }]), 24)
  assert.equal(exportPadding([layer, { type: 'line' }], 16), 16)
  assert.equal(exportPadding([layer], 16), 0)
})

test('resizing keeps original bytes available, visual edits must be rendered', () => {
  assert.equal(canDownloadOriginal(layer), true)
  for (const edit of [{ crop: { x: 10 } }, { angle: Math.PI }, { scale: [-1, 1] }, { scale: [1, -1] },
    { opacity: 45 }, { roundness: { type: 3 } }]) {
    assert.equal(canDownloadOriginal({ ...layer, ...edit }), false)
  }
})
