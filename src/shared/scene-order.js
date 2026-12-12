const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

// Fractional indexing uses the leading letter to encode the integer length.
// Four base-62 digits require "d". With "a", a trailing zero is an invalid fraction.
export function indexKey(n) {
  let out = ''
  for (let i = 0; i < 4; i++) {
    out = BASE62[n % 62] + out
    n = Math.floor(n / 62)
  }
  return 'd' + out
}

// Older host-created scenes can contain a0000. Appending an independently
// materialized image batch can also repeat indices. Array order is paint order.
export function repairSceneOrder(elements) {
  let previous
  for (const el of elements) {
    const key = el?.index
    if (!key) continue
    if (/^a[0-9A-Za-z]{3}0$/.test(key) || (previous && key <= previous)) {
      return elements.map((entry, i) => entry && { ...entry, index: indexKey(i) })
    }
    previous = key
  }
  return elements
}
