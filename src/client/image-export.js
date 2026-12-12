/** Keep diagram margins, but never add canvas around photographs or stacked image layers. */
export function exportPadding(elements, diagramPadding = 24) {
  return elements.length && elements.every(element => element.type === 'image') ? 0 : diagramPadding
}

/** Resizing on the canvas should not reduce the resolution of the downloaded original. */
export function canDownloadOriginal(image) {
  return !image.crop && !image.angle && !image.roundness && (image.opacity ?? 100) === 100
    && (!image.scale || image.scale.every(axis => axis === 1))
}
