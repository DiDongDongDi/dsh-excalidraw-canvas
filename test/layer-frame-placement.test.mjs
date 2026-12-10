import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng, isPng, readPngScene } from '../src/host/excalidraw-image.js'

async function bootPlugin(workspace) {
  const tools = new Map()
  const ctx = {
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: workspace, get: () => workspace }
      return undefined
    },
    effect(fn) { return fn?.() },
    inject() {},
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    webServer: { register() { return () => {} } },
  }
  await apply(ctx, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 4000, exportTimeoutMs: 10000 })
  return tools
}

test('excalidraw_add_images creates named Layer Frames plus a zero-duplication stacked composite frame with Image Provenance', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-frames-'))
  try {
    const tools = await bootPlugin(workspace)
    const draw = tools.get('excalidraw_draw')
    const addImages = tools.get('excalidraw_add_images')
    const read = tools.get('excalidraw_read')

    const p1 = join(workspace, 'L1.png')
    const p2 = join(workspace, 'L2.png')
    await writeFile(p1, blankPng())
    await writeFile(p2, blankPng())

    await draw.execute({ name: 'layers-doc', nodes: [{ id: 'title-node', label: 'Scene' }] }, {})
    const res = await addImages.execute({
      name: 'layers-doc',
      layout: 'frames',
      includeComposite: true,
      compositeLabel: 'Composite',
      images: [
        {
          path: p1,
          label: 'L1 · Sky',
          provenance: { prompt: 'sky plate', backend: 'gemini', model: 'gemini-2.5-flash-image', layerId: 'L1', role: 'background', z: 3 },
        },
        {
          path: p2,
          label: 'L2 · Hero',
          provenance: { prompt: 'hero cutout', backend: 'gemini', model: 'gemini-2.5-flash-image', layerId: 'L2', role: 'subject', z: 1 },
        },
      ],
    }, {})
    assert.equal(res.applied, true, res.summary)

    const disk = JSON.parse(await readFile(join(workspace, 'excalidraw', 'layers-doc.excalidraw'), 'utf8'))
    const live = disk.elements.filter(e => !e.isDeleted)
    const frames = live.filter(e => e.type === 'frame')
    assert.equal(frames.length, 3, 'expected L1 frame, L2 frame, and Composite frame')
    assert.deepEqual(frames.map(f => f.name), ['L1 · Sky', 'L2 · Hero', 'Composite'])

    const images = live.filter(e => e.type === 'image')
    assert.equal(images.length, 4, 'expected 2 individual images + 2 stacked composite images')

    // Zero duplicate binary bytes: scene.files still holds only 2 file entries.
    assert.equal(Object.keys(disk.files).length, 2)

    // Composite frame children share identical coordinates & reuse the exact same fileIds.
    const compositeFrame = frames[2]
    const compositeChildren = images.filter(img => img.frameId === compositeFrame.id)
    assert.equal(compositeChildren.length, 2)
    assert.equal(compositeChildren[0].x, compositeChildren[1].x)
    assert.equal(compositeChildren[0].y, compositeChildren[1].y)
    assert.equal(compositeChildren[0].fileId, images[0].fileId)
    assert.equal(compositeChildren[1].fileId, images[1].fileId)

    // Provenance stored cleanly in customData.dshImage.
    assert.equal(images[0].customData?.dshImage?.layerId, 'L1')
    assert.equal(images[0].customData?.dshImage?.prompt, 'sky plate')
    assert.equal(images[1].customData?.dshImage?.backend, 'gemini')

    // excalidraw_read surfaces frames & provenance summaries.
    const summary = await read.execute({ name: 'layers-doc' }, {})
    assert.match(summary.summary, /L1 · Sky/)
    assert.match(summary.summary, /Composite/)
    assert.match(summary.summary, /sky plate|L1/)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('excalidraw_add_images supports stack, beside, replace, explicit x/y, and .excalidraw.png documents', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-place-'))
  try {
    const tools = await bootPlugin(workspace)
    const draw = tools.get('excalidraw_draw')
    const addImages = tools.get('excalidraw_add_images')

    const p1 = join(workspace, 'a.png')
    const p2 = join(workspace, 'b.png')
    await writeFile(p1, blankPng())
    await writeFile(p2, blankPng())

    await draw.execute({
      name: 'modes-doc.excalidraw.png',
      nodes: [
        { id: 'ref-box', label: 'Reference', x: 100, y: 120, width: 200, height: 150 },
        { id: 'placeholder', label: 'Replace Me', x: 500, y: 120, width: 240, height: 180 },
      ],
    }, {})

    // 1. beside targetId
    const besideRes = await addImages.execute({
      name: 'modes-doc.excalidraw.png',
      anchor: 'beside',
      targetId: 'ref-box',
      height: 150,
      images: [{ path: p1 }],
    }, {})
    assert.equal(besideRes.applied, true, besideRes.summary)

    // 2. replace targetId (removes placeholder & bound label, puts image at 500, 120)
    const replaceRes = await addImages.execute({
      name: 'modes-doc.excalidraw.png',
      anchor: 'replace',
      targetId: 'placeholder',
      images: [{ path: p2 }],
    }, {})
    assert.equal(replaceRes.applied, true, replaceRes.summary)

    // 3. stack at explicit x/y
    const stackRes = await addImages.execute({
      name: 'modes-doc.excalidraw.png',
      layout: 'stack',
      x: 50,
      y: 600,
      height: 200,
      images: [{ path: p1 }, { path: p2 }],
    }, {})
    assert.equal(stackRes.applied, true, stackRes.summary)

    const pngBytes = await readFile(join(workspace, 'excalidraw', 'modes-doc.excalidraw.png'))
    assert.equal(isPng(pngBytes), true)
    const scene = JSON.parse(readPngScene(pngBytes))
    const live = scene.elements.filter(e => !e.isDeleted)

    // Placeholder & its bound text are gone.
    assert.equal(live.some(e => e.id === 'placeholder'), false)
    assert.equal(live.some(e => e.containerId === 'placeholder'), false)

    const imgs = live.filter(e => e.type === 'image')
    assert.equal(imgs.length, 4)

    // First image placed right of ref-box (x > 300) and aligned vertically near y=120.
    assert.ok(imgs[0].x >= 320, `expected beside x >= 320, got ${imgs[0].x}`)
    assert.equal(Math.round(imgs[0].y), 120)

    // Second image replaced placeholder at (500, 120).
    assert.equal(Math.round(imgs[1].x), 500)
    assert.equal(Math.round(imgs[1].y), 120)

    // Stacked images at explicit (50, 600).
    assert.equal(Math.round(imgs[2].x), 50)
    assert.equal(Math.round(imgs[2].y), 600)
    assert.equal(Math.round(imgs[3].x), 50)
    assert.equal(Math.round(imgs[3].y), 600)

    // 4. Multi-element targetIds beside + replace using union bounding box.
    await draw.execute({
      name: 'multi-target',
      nodes: [
        { id: 's1', label: 'Part 1', x: 100, y: 100, width: 100, height: 80 },
        { id: 's2', label: 'Part 2', x: 220, y: 140, width: 100, height: 100 },
      ],
    }, {})
    const multiBeside = await addImages.execute({
      name: 'multi-target',
      anchor: 'beside',
      targetIds: ['s1', 's2'],
      images: [{ path: p1 }],
    }, {})
    assert.equal(multiBeside.applied, true)
    const multiReplace = await addImages.execute({
      name: 'multi-target',
      anchor: 'replace',
      targetIds: ['s1', 's2'],
      images: [{ path: p2 }],
    }, {})
    assert.equal(multiReplace.applied, true)

    const multiDoc = JSON.parse(await readFile(join(workspace, 'excalidraw', 'multi-target.excalidraw'), 'utf8'))
    const multiLive = multiDoc.elements.filter(e => !e.isDeleted)
    assert.equal(multiLive.some(e => e.id === 's1' || e.id === 's2'), false)
    const multiImgs = multiLive.filter(e => e.type === 'image')
    assert.equal(multiImgs.length, 2)
    // Union bounds: (100,100) -> (320,240), width 220, height 140.
    assert.ok(multiImgs[0].x >= 360, `expected multi-element beside x >= 360, got ${multiImgs[0].x}`)
    assert.equal(Math.round(multiImgs[1].x), 100)
    assert.equal(Math.round(multiImgs[1].y), 100)
    assert.equal(Math.round(multiImgs[1].width), 220)
    assert.equal(Math.round(multiImgs[1].height), 140)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})
