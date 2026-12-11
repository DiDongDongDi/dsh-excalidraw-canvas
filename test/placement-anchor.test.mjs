import assert from 'node:assert/strict'
import test from 'node:test'
import { referenceTargetIds, resolvePlacementAnchor } from '../index.js'

test('an edit anchors beside the image it was derived from', () => {
  const plan = resolvePlacementAnchor({ reference: { elementId: 'image-abe2669c' } })
  // Without this the result fell through to "below everything" — on canvas-3 that
  // meant y 3836 instead of sitting next to the photo at y -243.
  assert.equal(plan.anchor, 'beside')
  assert.deepEqual(plan.targetIds, ['image-abe2669c'])
})

test('an explicit anchor still wins over the reference', () => {
  for (const anchor of ['below', 'right', 'origin']) {
    const plan = resolvePlacementAnchor({ anchor, reference: { elementId: 'src' } })
    assert.equal(plan.anchor, anchor)
    assert.deepEqual(plan.targetIds, [])
  }
})

test('replace keeps its explicit intent so the source can be swapped in place', () => {
  const plan = resolvePlacementAnchor({ anchor: 'replace', reference: { elementId: 'src' } })
  assert.equal(plan.anchor, 'replace')
  assert.deepEqual(plan.targetIds, ['src'])
})

test('every reference element is collected, deduplicated', () => {
  assert.deepEqual(referenceTargetIds([{ elementId: 'a' }, { elementId: 'a' }, { elementId: 'b' }]), ['a', 'b'])
  assert.deepEqual(referenceTargetIds({ elementId: 'solo' }), ['solo'])
  assert.deepEqual(referenceTargetIds([{ path: 'shot.png' }, { attachmentId: 'sha256:0' }]), [])
  assert.deepEqual(referenceTargetIds({ elementIds: ['moon', 'wave'] }), ['moon', 'wave'])
  assert.deepEqual(referenceTargetIds([{ elementId: 'a' }, { elementIds: ['a', 'b'] }]), ['a', 'b'])
})

test('a "selection" reference cannot anchor, so it stays below', () => {
  assert.deepEqual(referenceTargetIds('selection'), [])
  assert.equal(resolvePlacementAnchor({ reference: 'selection' }).anchor, 'below')
  assert.equal(resolvePlacementAnchor({}).anchor, 'below')
})

test('an explicit targetId overrides the reference and defaults to beside it', () => {
  const plan = resolvePlacementAnchor({ reference: { elementId: 'src' }, targetId: 'frame-1' })
  assert.equal(plan.anchor, 'beside')
  assert.deepEqual(plan.targetIds, ['frame-1'])
})
