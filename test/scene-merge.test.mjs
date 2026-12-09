import assert from 'node:assert/strict'
import test from 'node:test'
import { SAVED_APP_STATE, mergeScenes, pickSavedAppState, sameElement } from '../src/shared/scene-merge.js'

const box = (id, x, version = 1, nonce = 100, extra = {}) => ({
  id,
  type: 'rectangle',
  x,
  y: 0,
  width: 120,
  height: 60,
  version,
  versionNonce: nonce,
  isDeleted: false,
  ...extra,
})

const label = (id, containerId, text, version = 1, nonce = 200) => ({
  id,
  type: 'text',
  containerId,
  text,
  originalText: text,
  version,
  versionNonce: nonce,
  isDeleted: false,
})

const scene = (elements, appState = { viewBackgroundColor: '#ffffff' }, files = {}) => ({
  type: 'excalidraw',
  version: 2,
  source: 'dsh-excalidraw-canvas',
  elements,
  appState,
  files,
})

test('pickSavedAppState keeps only persisted keys and drops volatile UI state', () => {
  const picked = pickSavedAppState({
    viewBackgroundColor: '#fafafa',
    gridModeEnabled: true,
    gridSize: 20,
    gridStep: 5,
    scrollX: 420,
    scrollY: -88,
    zoom: { value: 1.5 },
    selectedElementIds: { a: true },
  })
  assert.deepEqual(Object.keys(picked).sort(), [...SAVED_APP_STATE].sort())
  assert.equal(picked.viewBackgroundColor, '#fafafa')
  assert.equal(picked.gridModeEnabled, true)
  assert.equal(picked.gridSize, 20)
  assert.equal(picked.gridStep, 5)
  assert.equal('scrollX' in picked, false)
  assert.equal('zoom' in picked, false)
})

test('sameElement distinguishes identical version numbers via versionNonce', () => {
  assert.equal(sameElement(box('a', 0, 2, 111), box('a', 0, 2, 111)), true)
  assert.equal(sameElement(box('a', 0, 2, 111), box('a', 50, 2, 222)), false)
  assert.equal(sameElement(undefined, undefined), true)
  assert.equal(sameElement(box('a', 0), undefined), false)
})

test('merges non-overlapping user edits and agent additions cleanly', () => {
  const base = scene([box('a', 0, 1, 10), box('b', 200, 1, 20)])
  // Agent added node c and updated b on disk.
  const outside = scene([box('a', 0, 1, 10), box('b', 240, 2, 21), box('c', 400, 1, 30)])
  // User moved node a and added node d locally.
  const mine = scene([box('a', 80, 2, 11), box('b', 200, 1, 20), box('d', 600, 1, 40)])

  const result = mergeScenes(base, outside, mine)
  assert.equal(result.ok, true)
  assert.deepEqual(result.stats.conflicts, [])
  assert.equal(result.stats.keptMine, 2) // a moved + d added
  assert.equal(result.stats.tookOutside, 2) // b updated + c added

  const byId = new Map(result.scene.elements.map(e => [e.id, e]))
  assert.equal(byId.get('a').x, 80)
  assert.equal(byId.get('b').x, 240)
  assert.equal(byId.get('c').x, 400)
  assert.equal(byId.get('d').x, 600)
})

test('respects deletions from either side and cleans up orphaned bound text', () => {
  const base = scene([
    box('a', 0, 1, 10),
    label('a-text', 'a', 'A', 1, 11),
    box('b', 200, 1, 20),
    box('c', 400, 1, 30),
  ])
  // Agent deleted c on disk.
  const outside = scene([
    box('a', 0, 1, 10),
    label('a-text', 'a', 'A', 1, 11),
    box('b', 200, 1, 20),
  ])
  // User soft-deleted a locally (even if a-text wasn't explicitly touched).
  const mine = scene([
    box('a', 0, 2, 12, { isDeleted: true }),
    label('a-text', 'a', 'A', 1, 11),
    box('b', 250, 2, 22),
    box('c', 400, 1, 30),
  ])

  const result = mergeScenes(base, outside, mine)
  assert.equal(result.ok, true)
  const ids = result.scene.elements.map(e => e.id)
  assert.deepEqual(ids, ['b'])
  assert.equal(result.scene.elements[0].x, 250)
})

test('keeps local edit on same-element conflict while still merging non-conflicting elements', () => {
  const base = scene([box('shared', 0, 1, 10), box('other', 200, 1, 20)])
  const outside = scene([box('shared', 100, 2, 111), box('other', 200, 1, 20), box('agent-new', 400, 1, 30)])
  const mine = scene([box('shared', 999, 2, 222), box('other', 200, 1, 20)])

  const result = mergeScenes(base, outside, mine)
  assert.equal(result.ok, true)
  assert.deepEqual(result.stats.conflicts, ['shared'])
  const byId = new Map(result.scene.elements.map(e => [e.id, e]))
  assert.equal(byId.get('shared').x, 999)
  assert.equal(byId.get('agent-new').x, 400)
})

test('merges appState field-by-field and unions embedded files', () => {
  const base = scene(
    [],
    { viewBackgroundColor: '#ffffff', gridModeEnabled: false, gridSize: 20 },
    { f1: { id: 'f1', dataURL: 'data:image/png;base64,AAA' } },
  )
  const outside = scene(
    [],
    { viewBackgroundColor: '#f8fafc', gridModeEnabled: false, gridSize: 20, scrollX: 100 },
    { f1: { id: 'f1', dataURL: 'data:image/png;base64,AAA' }, f2: { id: 'f2', dataURL: 'data:image/png;base64,BBB' } },
  )
  const mine = scene(
    [],
    { viewBackgroundColor: '#ffffff', gridModeEnabled: true, gridSize: 20, zoom: { value: 2 } },
    { f1: { id: 'f1', dataURL: 'data:image/png;base64,AAA' }, f3: { id: 'f3', dataURL: 'data:image/png;base64,CCC' } },
  )

  const result = mergeScenes(base, outside, mine)
  assert.equal(result.ok, true)
  assert.deepEqual(result.scene.appState, {
    viewBackgroundColor: '#f8fafc',
    gridModeEnabled: true,
    gridSize: 20,
  })
  assert.deepEqual(Object.keys(result.scene.files).sort(), ['f1', 'f2', 'f3'])
})

test('returns ok: false for malformed inputs so caller can fall back to conflict banner', () => {
  assert.equal(mergeScenes(null, scene([]), scene([])).ok, false)
  assert.equal(mergeScenes(scene([]), {}, scene([])).ok, false)
  assert.equal(mergeScenes(scene([]), scene([]), null).ok, false)
})
