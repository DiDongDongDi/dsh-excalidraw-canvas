import assert from 'node:assert/strict'
import test from 'node:test'
import { minimapLayout, minimapScroll, MINIMAP_WIDTH, MINIMAP_HEIGHT } from '../src/client/minimap.js'

const bounds = [-400, -200, 2800, 1600]
const state = { width: 1200, height: 800, zoom: { value: 2 }, scrollX: -900, scrollY: -500 }
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`)

test('pan and zoom use the same scene projection as the minimap thumbnail', () => {
  const map = minimapLayout(bounds, state)
  near(map.x + map.width / 2, MINIMAP_WIDTH / 2)
  near(map.y + map.height / 2, MINIMAP_HEIGHT / 2)
  const moved = minimapLayout(bounds, { ...state, scrollX: -820, scrollY: -560 })
  assert.equal(moved.scale, map.scale)
  near(moved.x, map.x - 80 * map.scale)
  near(moved.y, map.y + 60 * map.scale)
  const zoomed = minimapLayout(bounds, { ...state, zoom: { value: 0.5 } })
  near(zoomed.width / zoomed.scale, 2400)
  near(zoomed.height / zoomed.scale, 1600)
})

test('panning off the scene keeps the viewport and the scene visible on all sides', () => {
  for (const scrollX of [-10000, 10000]) for (const scrollY of [-6000, 6000]) {
    const map = minimapLayout(bounds, { ...state, scrollX, scrollY })
    assert.ok(map.x >= 0 && map.x + map.width <= MINIMAP_WIDTH)
    assert.ok(map.y >= 0 && map.y + map.height <= MINIMAP_HEIGHT)
    assert.ok(map.scale * 3200 <= MINIMAP_WIDTH && map.scale * 1800 <= MINIMAP_HEIGHT)
  }
})

test('grabbing off center does not jump, dragging follows the pointer and clicking elsewhere centers', () => {
  const map = minimapLayout(bounds, state)
  const grab = { x: map.x + 2, y: map.y + 4 }
  const start = minimapScroll(map, grab, grab)
  near(start.scrollX, state.scrollX)
  near(start.scrollY, state.scrollY)
  const point = { x: grab.x + 13, y: grab.y - 5 }
  const moved = minimapScroll(map, grab, point)
  const result = minimapLayout(bounds, { ...state, ...moved }, map.scale)
  near(result.x, map.x + 13)
  near(result.y, map.y - 5)
  const outside = { x: 28, y: 32 }
  const clicked = minimapScroll(map, outside, outside)
  const target = minimapLayout(bounds, { ...state, ...clicked }, map.scale)
  near(target.x + target.width / 2, outside.x)
  near(target.y + target.height / 2, outside.y)
})

test('a captured drag stays at the edge outside the thumbnail and can move back without drift', () => {
  const map = minimapLayout(bounds, state)
  const start = { x: map.x + 3, y: map.y + 3 }
  const move = (x, y) => minimapScroll(map, start, { x, y })
  assert.deepEqual(move(-60, 170), move(-800, 900))
  const edge = minimapLayout(bounds, { ...state, ...move(-60, 170) }, map.scale)
  near(edge.x, 4)
  near(edge.y + edge.height, MINIMAP_HEIGHT - 4)
  near(move(start.x, start.y).scrollX, state.scrollX)
  near(move(start.x, start.y).scrollY, state.scrollY)
})
