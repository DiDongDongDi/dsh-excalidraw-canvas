import assert from 'node:assert/strict'
import test from 'node:test'
import { exportPadding, canDownloadOriginal } from '../src/client/image-export.js'

const layer = { type: 'image', frameId: 'frame', fileId: 'img', width: 315, height: 420, scale: [1, 1], opacity: 100 }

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
