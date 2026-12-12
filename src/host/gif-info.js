/**
 * Read animation metadata without decoding pixels. Skip each compressed
 * sub-block by length, since marker bytes also occur inside LZW data.
 * Omit the report if the returned GIF is truncated or unrecognized.
 */
export function gifInfo(bytes) {
  if (bytes.length < 13 || !/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) return
  const table = flags => flags & 128 ? 3 * (2 << (flags & 7)) : 0
  let offset = 13 + table(bytes[10])
  let frames = 0
  let durationMs = 0
  let delay = 0
  let loops
  while (offset < bytes.length) {
    const block = bytes[offset++]
    if (block === 0x3b) return frames ? { frames, durationMs, loops } : undefined
    if (block === 0x2c) {
      // Image descriptor, optional local color table, LZW minimum code size.
      offset += 10 + table(bytes[offset + 8])
      frames++
      durationMs += delay
      delay = 0
    } else if (block === 0x21) {
      const label = bytes[offset++]
      if (label === 0xf9 && bytes[offset] === 4 && offset + 5 < bytes.length) {
        delay = bytes.readUInt16LE(offset + 2) * 10
      }
      if (label === 0xff && bytes[offset] === 11 && offset + 16 < bytes.length &&
          ['NETSCAPE2.0', 'ANIMEXTS1.0'].includes(bytes.toString('ascii', offset + 1, offset + 12)) &&
          bytes[offset + 12] === 3 && bytes[offset + 13] === 1) {
        loops = bytes.readUInt16LE(offset + 14)
      }
    } else return
    while (offset < bytes.length) {
      const size = bytes[offset++]
      if (!size) break
      offset += size
    }
  }
}
