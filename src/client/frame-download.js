import { Zip, ZipPassThrough } from 'fflate'
import { frameMemberUnits } from './frame-layers.js'

function filename(text) {
  const safe = text.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+|[. ]+$/g, '').trim()
  return Array.from(safe).slice(0, 54).join('') || 'Frame'
}

// Export hidden artwork with its pre-hide opacity, without changing the live scene.
function detached(element) {
  const opacity = element.customData?.dshLayerHidden?.opacity ?? (element.opacity === 0 ? 100 : element.opacity)
  return { ...element, frameId: null, opacity }
}

export async function frameDownloadFile(active, elements, render) {
  const units = frameMemberUnits(elements, active.frame.id).reverse()
  if (!units.length) return null
  const name = filename(active.frame.name)
  if (units.length === 1) return render(name, units[0].items.map(detached))
  return zipFiles(name, units, async (unit, i, prefix) => {
    const label = filename(active.layers[i].label)
    try {
      return await render(prefix + ' - ' + label, unit.items.map(detached))
    } catch (error) {
      throw new Error(`${label} · ${error.message}`, { cause: error })
    }
  })
}

export async function zipFiles(name, units, render) {
  // The images are already compressed. Append one at a time and only offer a
  // download after every entry and the central directory have been written.
  const chunks = []
  const archive = new Zip((error, data) => {
    if (error) throw error
    chunks.push(data)
  })
  const digits = Math.max(2, String(units.length).length)
  for (const [i, unit] of units.entries()) {
    const prefix = String(i + 1).padStart(digits, '0')
    const file = await render(unit, i, prefix)
    const entry = new ZipPassThrough(file.name)
    archive.add(entry)
    entry.push(new Uint8Array(await file.arrayBuffer()), true)
  }
  archive.end()
  return new File(chunks, filename(name) + '.zip', { type: 'application/zip' })
}
