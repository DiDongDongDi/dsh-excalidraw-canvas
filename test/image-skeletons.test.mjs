import assert from 'node:assert/strict'
import test from 'node:test'
import { imageSkeletonPlan } from '../src/client/image-skeletons.js'

const placements = [
  { id: 'image-1', fileId: 'f1', x: 0, y: 0, width: 200, height: 200, frameId: 'frame-a' },
  { id: 'image-2', fileId: 'f2', x: 220, y: 0, width: 200, height: 200, frameId: 'frame-b' },
  { id: 'image-3', fileId: 'f3', x: 440, y: 0, width: 200, height: 200, frameId: 'frame-composite' },
  { id: 'image-4', fileId: 'f4', x: 660, y: 0, width: 200, height: 200, frameId: 'frame-composite' },
]
const frames = [
  { id: 'frame-a', name: 'L1', x: 0, y: 0, width: 200, height: 200 },
  { id: 'frame-b', name: 'L2', x: 220, y: 0, width: 200, height: 200 },
  { id: 'frame-composite', name: 'Composite', x: 440, y: 0, width: 200, height: 200 },
]

test('every frame skeleton carries a children array, even when empty', () => {
  const { frameSkeletons } = imageSkeletonPlan(placements, [...frames, { id: 'frame-empty', name: 'Empty', x: 0, y: 400, width: 10, height: 10 }])
  for (const frame of frameSkeletons) {
    // Excalidraw's converter reads frame.children; a frame without it throws and
    // the whole placement is lost.
    assert.ok(Array.isArray(frame.children), `frame ${frame.id} has no children array`)
  }
  const empty = frameSkeletons.find(frame => frame.id === 'frame-empty')
  assert.deepEqual(empty.children, [])
})

test('a frame lists exactly the placements assigned to it', () => {
  const { frameSkeletons } = imageSkeletonPlan(placements, frames)
  const byId = new Map(frameSkeletons.map(frame => [frame.id, frame]))
  assert.deepEqual(byId.get('frame-a').children, ['image-1'])
  assert.deepEqual(byId.get('frame-b').children, ['image-2'])
  // The composite frame stacks the same fileIds again under its own entries.
  assert.deepEqual(byId.get('frame-composite').children, ['image-3', 'image-4'])
})

test('children of a frame in this batch do not set frameId themselves', () => {
  const { imageSkeletons } = imageSkeletonPlan(placements, frames)
  for (const image of imageSkeletons) {
    assert.equal(image.frameId, undefined, `${image.id} should let the frame link it`)
  }
})

test('a placement pointing at a frame outside the batch keeps its frameId', () => {
  const { imageSkeletons } = imageSkeletonPlan(
    [{ id: 'image-9', fileId: 'f9', x: 0, y: 0, width: 10, height: 10, frameId: 'frame-existing' }],
    [],
  )
  assert.equal(imageSkeletons[0].frameId, 'frame-existing')
})

test('frames and images keep the caller-supplied ids and provenance', () => {
  const { imageSkeletons } = imageSkeletonPlan(
    [{ id: 'image-7', fileId: 'f7', x: 1, y: 2, width: 3, height: 4, customData: { provenance: { provider: 'gemini' } } }],
    [],
  )
  assert.equal(imageSkeletons[0].id, 'image-7')
  assert.equal(imageSkeletons[0].status, 'saved')
  assert.deepEqual(imageSkeletons[0].customData, { provenance: { provider: 'gemini' } })
})
