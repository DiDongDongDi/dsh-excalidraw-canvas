import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isLayerHidden,
  normalizeFrameChildrenOrder,
  reorderFrameLayer,
  resolveActiveFrame,
  toggleLayerLock,
  toggleLayerVisibility,
} from '../src/client/frame-layers.js'
import { imageElements as hostImageElements } from '../lib/host-diagram.js'

function sampleScene() {
  return [
    { id: 'outside', type: 'rectangle', index: 'a0', version: 1, versionNonce: 10, isDeleted: false },
    {
      id: 'layer-bg',
      type: 'image',
      frameId: 'frame-1',
      fileId: 'f-bg',
      opacity: 100,
      locked: false,
      index: 'a1',
      version: 1,
      versionNonce: 12,
      isDeleted: false,
      customData: { dshImage: { layerId: 'L1', role: 'background' } },
    },
    {
      id: 'layer-box',
      type: 'rectangle',
      frameId: 'frame-1',
      opacity: 80,
      locked: false,
      index: 'a2',
      version: 1,
      versionNonce: 13,
      isDeleted: false,
    },
    {
      id: 'layer-box-text',
      type: 'text',
      frameId: 'frame-1',
      containerId: 'layer-box',
      text: '标题卡片',
      originalText: '标题卡片',
      opacity: 80,
      locked: false,
      index: 'a3',
      version: 1,
      versionNonce: 14,
      isDeleted: false,
    },
    {
      id: 'layer-hero',
      type: 'image',
      frameId: 'frame-1',
      fileId: 'f-hero',
      opacity: 100,
      locked: false,
      index: 'a4',
      version: 1,
      versionNonce: 15,
      isDeleted: false,
      customData: { dshImage: { layerId: 'L2', label: 'Hero' } },
    },
    { id: 'frame-1', type: 'frame', name: '合图预览', index: 'a5', version: 1, versionNonce: 11, isDeleted: false },
  ]
}

test('resolveActiveFrame resolves front-to-back layers when Frame or its child is selected, and ignores outside elements', () => {
  const elements = sampleScene()

  // Selecting the Frame itself lists its children front-to-back (excluding bound text).
  const onFrame = resolveActiveFrame(elements, { selectedElementIds: { 'frame-1': true } })
  assert.ok(onFrame)
  assert.equal(onFrame.frame.name, '合图预览')
  assert.equal(onFrame.frameSelected, true)
  assert.deepEqual(onFrame.layers.map(l => l.id), ['layer-hero', 'layer-box', 'layer-bg'])
  assert.deepEqual(onFrame.layers.map(l => l.label), ['L2 · Hero', '标题卡片', 'L1 · background'])

  // Selecting a child inside the Frame keeps the Frame Layers list active with that layer highlighted.
  const onChild = resolveActiveFrame(elements, { selectedElementIds: { 'layer-bg': true } })
  assert.ok(onChild)
  assert.equal(onChild.frameSelected, false)
  assert.equal(onChild.layers.find(l => l.id === 'layer-bg')?.selected, true)
  assert.equal(onChild.layers.find(l => l.id === 'layer-hero')?.selected, false)

  // Selecting an outside element returns null so Excalidraw's native 4 buttons stay intact.
  assert.equal(resolveActiveFrame(elements, { selectedElementIds: { outside: true } }), null)
  assert.equal(resolveActiveFrame(elements, { selectedElementIds: { 'frame-1': true }, viewModeEnabled: true }), null)
})

test('reorderFrameLayer moves layers cleanly in z-order, keeps bound text attached, and preserves monotonic indices', () => {
  const elements = sampleScene()

  // Visual order is [layer-hero (0), layer-box (1), layer-bg (2)].
  // Drag layer-bg (bottom/2) to the very top (0).
  const movedTop = reorderFrameLayer(elements, 'frame-1', 'layer-bg', 0)
  const activeAfter = resolveActiveFrame(movedTop, { selectedElementIds: { 'frame-1': true } })
  assert.deepEqual(activeAfter.layers.map(l => l.id), ['layer-bg', 'layer-hero', 'layer-box'])

  // Outside element stays at slot 0 and Frame stays after all of its children.
  assert.equal(movedTop[0].id, 'outside')
  assert.equal(movedTop[movedTop.length - 1].id, 'frame-1')

  // Bound text stays immediately after its container `layer-box`.
  const boxIdx = movedTop.findIndex(e => e.id === 'layer-box')
  const textIdx = movedTop.findIndex(e => e.id === 'layer-box-text')
  assert.equal(textIdx, boxIdx + 1)

  // Fractional `index` keys remain strictly increasing across the entire scene.
  const indices = movedTop.map(e => e.index)
  assert.deepEqual(indices, ['a0', 'a1', 'a2', 'a3', 'a4', 'a5'])
})

test('toggleLayerVisibility hides non-destructively (opacity 0 + click-through lock) and restores exact opacity & lock state', () => {
  const elements = sampleScene()

  // Hide layer-box (opacity 80, locked false) -> also hides its bound text!
  const hidden = toggleLayerVisibility(elements, 'layer-box')
  const boxH = hidden.find(e => e.id === 'layer-box')
  const textH = hidden.find(e => e.id === 'layer-box-text')
  assert.equal(isLayerHidden(boxH), true)
  assert.equal(boxH.opacity, 0)
  assert.equal(boxH.locked, true)
  assert.equal(textH.opacity, 0)
  assert.equal(textH.locked, true)

  // Show layer-box again -> restores exact opacity 80 and unlocked state, cleans dshLayerHidden.
  const shown = toggleLayerVisibility(hidden, 'layer-box')
  const boxS = shown.find(e => e.id === 'layer-box')
  const textS = shown.find(e => e.id === 'layer-box-text')
  assert.equal(isLayerHidden(boxS), false)
  assert.equal(boxS.opacity, 80)
  assert.equal(boxS.locked, false)
  assert.equal(boxS.customData?.dshLayerHidden, undefined)
  assert.equal(textS.opacity, 80)
  assert.equal(textS.locked, false)
})

test('toggleLayerLock toggles locked state on element and bound text, and syncs through hidden state', () => {
  const elements = sampleScene()

  const locked = toggleLayerLock(elements, 'layer-box')
  assert.equal(locked.find(e => e.id === 'layer-box').locked, true)
  assert.equal(locked.find(e => e.id === 'layer-box-text').locked, true)

  // Hiding a locked layer, then showing it again, preserves locked: true.
  const hiddenWhileLocked = toggleLayerVisibility(locked, 'layer-box')
  const shownAgain = toggleLayerVisibility(hiddenWhileLocked, 'layer-box')
  assert.equal(shownAgain.find(e => e.id === 'layer-box').locked, true)

  // Explicit unlock while hidden is remembered when unhiding.
  const unlockedWhileHidden = toggleLayerLock(hiddenWhileLocked, 'layer-box')
  const shownUnlocked = toggleLayerVisibility(unlockedWhileHidden, 'layer-box')
  assert.equal(shownUnlocked.find(e => e.id === 'layer-box').locked, false)
})

test('normalizeFrameChildrenOrder moves legacy frame-before-child scenes so new brush strokes land on top of images', () => {
  const legacy = [
    { id: 'frame-1', type: 'frame', name: 'L1', index: 'a0', version: 1, versionNonce: 1, isDeleted: false },
    { id: 'img-bg', type: 'image', frameId: 'frame-1', index: 'a1', version: 1, versionNonce: 2, isDeleted: false },
    { id: 'img-fg', type: 'image', frameId: 'frame-1', index: 'a2', version: 1, versionNonce: 3, isDeleted: false },
  ]
  const healed = normalizeFrameChildrenOrder(legacy)
  assert.deepEqual(healed.map(e => e.id), ['img-bg', 'img-fg', 'frame-1'])
  assert.deepEqual(healed.map(e => e.index), ['a0', 'a1', 'a2'])

  // Simulate Excalidraw's Scene.insertElement(freedraw) inserting right before `frame-1`:
  const frameIdx = healed.findIndex(e => e.id === 'frame-1')
  const withBrush = [...healed]
  withBrush.splice(frameIdx, 0, { id: 'stroke-1', type: 'freedraw', frameId: 'frame-1', isDeleted: false })
  const active = resolveActiveFrame(withBrush, { selectedElementIds: { 'frame-1': true } })
  // Brush stroke must appear at the VERY TOP (frontmost), above both images!
  assert.deepEqual(active.layers.map(l => l.id), ['stroke-1', 'img-fg', 'img-bg'])

  // Healthy scenes return the exact same array reference (zero-allocation no-op).
  assert.equal(normalizeFrameChildrenOrder(healed), healed)
})

test('imageElements places each Layer Frame after its children to satisfy Excalidraw insertElement order', () => {
  const built = hostImageElements(
    [
      { id: 'img-1', fileId: 'f1', x: 10, y: 10, width: 100, height: 100, frameId: 'fr-1' },
      { id: 'img-2', fileId: 'f2', x: 10, y: 10, width: 100, height: 100, frameId: 'fr-1' },
    ],
    [{ id: 'fr-1', name: 'Composite', x: 0, y: 0, width: 120, height: 120 }],
  )
  const img1Idx = built.findIndex(e => e.id === 'img-1')
  const img2Idx = built.findIndex(e => e.id === 'img-2')
  const frameIdx = built.findIndex(e => e.id === 'fr-1')
  assert.ok(img1Idx >= 0 && img2Idx > img1Idx && frameIdx > img2Idx, `expected [img-1, img-2, fr-1], got ${built.map(e => e.id)}`)
})
