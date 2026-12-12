/**
 * Build the Excalidraw skeletons for a group of images and their Layer Frames.
 *
 * Kept apart from `diagram.js` so it can be tested in Node without loading
 * Excalidraw: the contract below is the part that broke once already.
 *
 * A frame skeleton carries `children` — the ids of the skeletons it holds — and
 * Excalidraw's `convertToExcalidrawElements` walks that array to assign
 * `frameId` to each one. A frame without it throws inside the converter
 * (`children.forEach` of undefined), and the whole placement is lost.
 *
 * @module dsh-excalidraw-canvas/client/image-skeletons
 */

/**
 * Plan frame and image skeletons for one placement batch.
 * @param placements - `{ id, fileId, x, y, width, height, frameId?, customData? }`.
 * @param frames - `{ id, name, x, y, width, height }`.
 * @returns `{ frameSkeletons, imageSkeletons }`.
 */
export function imageSkeletonPlan(placements, frames = []) {
  const placementList = Array.isArray(placements) ? placements : []
  const frameList = Array.isArray(frames) ? frames : []

  const membersByFrame = new Map()
  for (const placement of placementList) {
    if (typeof placement.frameId !== 'string' || placement.frameId === '') continue
    const members = membersByFrame.get(placement.frameId) ?? []
    members.push(placement.id)
    membersByFrame.set(placement.frameId, members)
  }
  const frameIds = new Set(frameList.map(frame => frame.id))

  const frameSkeletons = frameList.map(frame => ({
    id: frame.id,
    type: 'frame',
    name: frame.name ?? null,
    x: frame.x,
    y: frame.y,
    width: frame.width,
    height: frame.height,
    children: membersByFrame.get(frame.id) ?? [],
    strokeColor: '#bbb',
    backgroundColor: 'transparent',
    roughness: 0,
    roundness: null,
    ...(frame.customData !== undefined ? { customData: frame.customData } : {}),
  }))

  const imageSkeletons = placementList.map(placement => {
    const externalFrame = typeof placement.frameId === 'string' && placement.frameId !== '' && !frameIds.has(placement.frameId)
      ? { frameId: placement.frameId }
      : {}
    if (placement.type === 'text') {
      return {
        id: placement.id,
        type: 'text',
        text: String(placement.text ?? ''),
        x: placement.x,
        y: placement.y,
        ...(Number.isFinite(placement.width) ? { width: placement.width } : {}),
        ...(Number.isFinite(placement.height) ? { height: placement.height } : {}),
        fontSize: Number.isFinite(placement.fontSize) ? placement.fontSize : 20,
        fontFamily: Number.isFinite(placement.fontFamily) ? placement.fontFamily : 6,
        ...(Number.isFinite(placement.lineHeight) ? { lineHeight: placement.lineHeight } : {}),
        textAlign: placement.textAlign ?? 'left',
        verticalAlign: placement.verticalAlign ?? 'top',
        strokeColor: placement.strokeColor ?? '#1e1e1e',
        backgroundColor: 'transparent',
        roughness: Number.isFinite(placement.roughness) ? placement.roughness : 0,
        opacity: Number.isFinite(placement.opacity) ? placement.opacity : 100,
        angle: Number.isFinite(placement.angle) ? placement.angle : 0,
        ...externalFrame,
        ...(placement.customData !== undefined ? { customData: placement.customData } : {}),
      }
    }
    return {
      id: placement.id,
      type: 'image',
      fileId: placement.fileId,
      x: placement.x,
      y: placement.y,
      width: placement.width,
      height: placement.height,
      status: 'saved',
      scale: [1, 1],
      crop: null,
      angle: Number.isFinite(placement.angle) ? placement.angle : 0,
      strokeColor: '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 1,
      strokeStyle: 'solid',
      roughness: 1,
      opacity: Number.isFinite(placement.opacity) ? placement.opacity : 100,
      ...externalFrame,
      ...(placement.customData !== undefined ? { customData: placement.customData } : {}),
    }
  })

  return { frameSkeletons, imageSkeletons }
}
