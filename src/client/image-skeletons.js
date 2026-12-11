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
  }))

  const imageSkeletons = placementList.map(placement => ({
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
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 1,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    // A frame in this batch links its children itself; one outside the batch
    // keeps the id it was given, so an image can still join an existing frame.
    ...(typeof placement.frameId === 'string' && placement.frameId !== '' && !frameIds.has(placement.frameId)
      ? { frameId: placement.frameId }
      : {}),
    ...(placement.customData !== undefined ? { customData: placement.customData } : {}),
  }))

  return { frameSkeletons, imageSkeletons }
}
