import assert from 'node:assert/strict'
import test from 'node:test'
import { computeSelectionToolbarState, selectionPopoverPosition } from '../src/client/selection-toolbar.js'

test('selection popup follows its trigger independently of drawer height', () => {
  const bar = { width: 800, height: 600, left: 200, top: 160, barHeight: 34, triggerCenter: 112, popupWidth: 254 }
  const collapsed = selectionPopoverPosition({ ...bar, popupHeight: 150 })
  const expanded = selectionPopoverPosition({ ...bar, popupHeight: 240 })
  assert.deepEqual(expanded, collapsed)
  assert.equal(expanded.left, -15)
  assert.equal(expanded.above, false)
})

test('selection popup flips near the bottom, clamps horizontally and limits height in a short canvas', () => {
  const bar = { width: 500, height: 320, left: 4, top: 256, barHeight: 34, triggerCenter: 40, popupWidth: 254, popupHeight: 240 }
  assert.deepEqual(selectionPopoverPosition(bar), { left: 0, above: true, maxHeight: 246 })
  const right = selectionPopoverPosition({ ...bar, left: 120, triggerCenter: 350, top: 140 })
  assert.equal(120 + right.left + 254, 496)
  assert.equal(right.maxHeight, 136)
  assert.equal(right.above, false)
})

const baseAppState = (overrides = {}) => ({
  scrollX: 0,
  scrollY: 0,
  zoom: { value: 1 },
  width: 800,
  height: 600,
  selectedElementIds: {},
  viewModeEnabled: false,
  draggingElement: null,
  resizingElement: null,
  selectionElement: null,
  editingElement: null,
  ...overrides,
})

test('positions floating selection toolbar at top-center across scroll and zoom', () => {
  const elements = [
    { id: 'img-1', type: 'image', x: 100, y: 200, width: 200, height: 150, isDeleted: false },
  ]
  const state = computeSelectionToolbarState(
    elements,
    baseAppState({ scrollX: 50, scrollY: -40, zoom: { value: 1.5 }, selectedElementIds: { 'img-1': true } }),
  )
  assert.equal(state.visible, true)
  // Top-center in scene = (200, 200). With scroll (50, -40) and zoom 1.5:
  // x = (200 + 50) * 1.5 = 375; top edge y = (200 - 40) * 1.5 = 240, offset above by bar gap (12) -> 228.
  assert.equal(state.x, 375)
  assert.ok(state.y < 240 && state.y > 180)
  assert.equal(state.placement, 'above')
  assert.equal(state.singleImageId, 'img-1')
  assert.deepEqual(state.selectedIds, ['img-1'])
})

test('clamps horizontally inside viewport and flips below selection when top edge is too close to top', () => {
  const elements = [
    { id: 'box-1', type: 'rectangle', x: 10, y: 10, width: 80, height: 60, isDeleted: false },
  ]
  const state = computeSelectionToolbarState(
    elements,
    baseAppState({ width: 500, height: 400, selectedElementIds: { 'box-1': true } }),
  )
  assert.equal(state.visible, true)
  assert.equal(state.placement, 'below')
  assert.ok(state.x >= 96, `expected clamped x >= 96, got ${state.x}`)
  assert.ok(state.y >= 70, `expected flipped below y >= 70, got ${state.y}`)
  assert.equal(state.singleImageId, null)
})

test('hides toolbar when empty, in viewMode, or during drag/resize/marquee/text-editing gestures', () => {
  const elements = [
    { id: 'a', type: 'image', x: 100, y: 200, width: 100, height: 100, isDeleted: false },
    { id: 'b', type: 'rectangle', x: 250, y: 200, width: 100, height: 100, isDeleted: false },
  ]

  assert.equal(computeSelectionToolbarState(elements, baseAppState()).visible, false)
  assert.equal(computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true }, viewModeEnabled: true })).visible, false)
  assert.equal(computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true }, draggingElement: elements[0] })).visible, false)
  assert.equal(computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true }, selectedElementsAreBeingDragged: true })).visible, false)
  assert.equal(computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true }, resizingElement: elements[0] })).visible, false)
  assert.equal(computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true }, isResizing: true })).visible, false)
  assert.equal(computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true }, isRotating: true })).visible, false)
  assert.equal(computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true }, newElement: elements[1] })).visible, false)
  assert.equal(computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true }, selectionElement: {} })).visible, false)
  assert.equal(computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true }, editingElement: elements[1] })).visible, false)
  assert.equal(computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true }, editingTextElement: elements[1] })).visible, false)

  // Multi-selection disables singleImageId so "Split Layers" only shows for a single image.
  const multi = computeSelectionToolbarState(elements, baseAppState({ selectedElementIds: { a: true, b: true } }))
  assert.equal(multi.visible, true)
  assert.equal(multi.singleImageId, null)
  assert.equal(multi.selectedIds.length, 2)
})
