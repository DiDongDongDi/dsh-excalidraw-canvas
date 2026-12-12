/** All minimap coordinates are CSS pixels, independent of canvas backing resolution. */
export const MINIMAP_WIDTH = 132
export const MINIMAP_HEIGHT = 96
const PAD = 4

/** Keep the scene centered and allow a quarter-viewport of travel beyond each edge. */
export function minimapLayout([left, top, right, bottom], app, lockedScale) {
  const zoom = app.zoom?.value ?? 1
  const w = app.width / zoom
  const h = app.height / zoom
  const dx = -app.scrollX + w / 2 - (left + right) / 2
  const dy = -app.scrollY + h / 2 - (top + bottom) / 2
  const scale = lockedScale ?? Math.min(
    (MINIMAP_WIDTH - 2 * PAD) / Math.max(right - left + w * 1.5, 2 * Math.abs(dx) + w),
    (MINIMAP_HEIGHT - 2 * PAD) / Math.max(bottom - top + h * 1.5, 2 * Math.abs(dy) + h),
  )
  const width = Math.max(2, w * scale)
  const height = Math.max(2, h * scale)
  return {
    x: constrain((MINIMAP_WIDTH - width) / 2 + dx * scale, MINIMAP_WIDTH - width),
    y: constrain((MINIMAP_HEIGHT - height) / 2 + dy * scale, MINIMAP_HEIGHT - height),
    width, height, scale, scrollX: app.scrollX, scrollY: app.scrollY,
  }
}

function constrain(value, limit) {
  return Math.max(PAD, Math.min(value, limit - PAD))
}

/** Always measure from pointer-down, even if the editor has not painted the last move yet. */
export function minimapScroll(map, start, point) {
  const inside = start.x >= map.x && start.x <= map.x + map.width
    && start.y >= map.y && start.y <= map.y + map.height
  const x = inside ? start.x - map.x : map.width / 2
  const y = inside ? start.y - map.y : map.height / 2
  const left = constrain(point.x - x, MINIMAP_WIDTH - map.width)
  const top = constrain(point.y - y, MINIMAP_HEIGHT - map.height)
  return {
    scrollX: map.scrollX - (left - map.x) / map.scale,
    scrollY: map.scrollY - (top - map.y) / map.scale,
  }
}
