import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'
import {
  DECOMPOSE_MODEL,
  INTERACTIONS_REVISION,
  inpaintWithMask,
} from '../src/host/image-generator.js'
import {
  detectMaskSelection,
  isClosedFreehandLoop,
  scenePointToImagePixel,
} from '../src/client/mask-rasterizer.js'
import { computeSelectionToolbarState } from '../src/client/selection-toolbar.js'

test('detectMaskSelection recognizes 1 base image + overlapping brush/shape annotations from multi-select or single Frame', () => {
  const base = { id: 'img-1', type: 'image', frameId: 'fr-1', x: 100, y: 100, width: 400, height: 300 }
  const stroke = { id: 'draw-1', type: 'freedraw', frameId: 'fr-1', x: 180, y: 150, width: 90, height: 80, points: [[0, 0], [90, 80]] }
  const farStroke = { id: 'draw-far', type: 'freedraw', x: 900, y: 900, width: 40, height: 40, points: [[0, 0], [40, 40]] }
  const frame = { id: 'fr-1', type: 'frame', x: 100, y: 100, width: 400, height: 300 }
  const elements = [base, stroke, farStroke, frame]

  // Multi-select base + overlapping stroke
  const multi = detectMaskSelection(elements, ['img-1', 'draw-1'])
  assert.ok(multi)
  assert.equal(multi.baseImage.id, 'img-1')
  assert.deepEqual(multi.maskElements.map(e => e.id), ['draw-1'])

  // Selecting only the Frame holding the image + stroke also detects mask mode!
  const byFrame = detectMaskSelection(elements, ['fr-1'])
  assert.ok(byFrame)
  assert.equal(byFrame.baseImage.id, 'img-1')
  assert.deepEqual(byFrame.maskElements.map(e => e.id), ['draw-1'])

  // Non-overlapping stroke does NOT trigger mask mode
  assert.equal(detectMaskSelection(elements, ['img-1', 'draw-far']), null)
  // Single image alone does NOT trigger mask mode
  assert.equal(detectMaskSelection(elements, ['img-1']), null)
})

test('isClosedFreehandLoop distinguishes closed/near-closed circles from open strokes', () => {
  // 12-point circle with tiny gap (~8px on 100px circle -> ratio 0.08 <= 0.35)
  const circle = []
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 1.9
    circle.push([50 + Math.cos(a) * 50, 50 + Math.sin(a) * 50])
  }
  assert.equal(isClosedFreehandLoop(circle), true)

  // Open straight brush swipe across an object (ratio = 1.0 > 0.35)
  const swipe = Array.from({ length: 12 }, (_, i) => [i * 15, i * 2])
  assert.equal(isClosedFreehandLoop(swipe), false)

  // Tiny dot (< 8 points) is not treated as a closed loop
  assert.equal(isClosedFreehandLoop([[0, 0], [2, 2], [0, 1]]), false)
})

test('scenePointToImagePixel maps scene coordinates into natural image pixels including rotation', () => {
  const unrotated = { x: 100, y: 200, width: 400, height: 200, angle: 0 }
  const center = scenePointToImagePixel(300, 300, unrotated, 1600, 800)
  assert.equal(Math.round(center.x), 800)
  assert.equal(Math.round(center.y), 400)

  // 90-degree clockwise rotated square: top-center in scene maps to left-center in unrotated local image
  const rotated = { x: 0, y: 0, width: 200, height: 200, angle: Math.PI / 2 }
  const pt = scenePointToImagePixel(200, 100, rotated, 1000, 1000)
  assert.ok(Math.abs(pt.x - 500) < 2)
  assert.ok(Math.abs(pt.y - 0) < 2)
})

test('computeSelectionToolbarState attaches maskContext when 1 image + brush annotation are selected', () => {
  const elements = [
    { id: 'img-1', type: 'image', x: 50, y: 80, width: 300, height: 240 },
    { id: 'pen-1', type: 'freedraw', x: 120, y: 130, width: 80, height: 70, points: [[0, 0], [80, 70]] },
  ]
  const state = computeSelectionToolbarState(elements, {
    width: 1200,
    height: 800,
    scrollX: 0,
    scrollY: 0,
    zoom: { value: 1 },
    selectedElementIds: { 'img-1': true, 'pen-1': true },
  })
  assert.equal(state.visible, true)
  assert.deepEqual(state.maskContext, { baseImageId: 'img-1', maskElementIds: ['pen-1'] })
})

test('inpaintWithMask sends base_image + mask image_metadata annotations to v1beta/interactions and /api/generate cleans mask strokes on replace', async (t) => {
  const requests = []
  const samplePng = blankPng()
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    requests.push({ url: req.url, headers: req.headers, body })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      steps: [{
        type: 'model_output',
        content: [{ type: 'image', mime_type: 'image/png', data: samplePng.toString('base64') }],
      }],
    }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}/v1beta`
  t.after(() => new Promise(resolve => server.close(resolve)))

  const direct = await inpaintWithMask({
    backend: { provider: 'gemini', baseUrl, model: DECOMPOSE_MODEL, apiKey: 'mask-key' },
    baseImage: { bytes: samplePng, mimeType: 'image/png' },
    maskImage: { bytes: samplePng, mimeType: 'image/png' },
    prompt: 'replace coffee cup with matcha latte',
  })
  assert.equal(direct.ok, true)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, '/v1beta/interactions')
  assert.equal(requests[0].headers['api-revision'], INTERACTIONS_REVISION)
  assert.deepEqual(requests[0].body.input[0].annotations, [{ type: 'image_metadata', reference_type: 'base_image' }])
  assert.deepEqual(requests[0].body.input[1].annotations, [{ type: 'image_metadata', reference_type: 'mask' }])
  assert.equal(requests[0].body.input[2].text, 'replace coffee cup with matcha latte')

  // E2E through booted plugin: anchor="replace" with removeMaskIds removes both base image and mask strokes.
  const workspace = await mkdtemp(join(tmpdir(), 'dxc-mask-ws-'))
  const dshHome = await mkdtemp(join(tmpdir(), 'dxc-mask-home-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome
  t.after(async () => {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    await rm(workspace, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
  })

  const routes = new Map()
  const tools = new Map()
  await apply({
    get: name => (name === 'workingDirectory' ? { defaultDirectory: workspace, get: () => workspace } : undefined),
    effect: fn => fn?.(),
    inject(keys, mount) { if (keys.includes('webServer')) mount(this) },
    tools: { register: tool => { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    webServer: { register: route => { routes.set(route.path, route); return () => {} } },
  }, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 4000, exportTimeoutMs: 10000 })

  const post = async (path, body) => {
    let status = 0
    let raw = ''
    await routes.get(path).handler(
      { method: 'POST', url: path, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)) } },
      { writeHead(c) { status = c }, end(b) { raw = b ? Buffer.from(b).toString('utf8') : '' } },
    )
    return { status, body: raw ? JSON.parse(raw) : {} }
  }

  await post('/plugins/dsh-excalidraw-canvas/api/image-config', {
    provider: 'gemini',
    baseUrl,
    model: DECOMPOSE_MODEL,
    apiKey: 'mask-key',
  })

  // Seed canvas with a framed & rotated base image + temporary freedraw mask stroke.
  const seeded = await post('/plugins/dsh-excalidraw-canvas/api/save', {
    name: 'mask-canvas',
    baseRev: '0:0',
    scene: {
      type: 'excalidraw',
      version: 2,
      elements: [
        { id: 'img-base', type: 'image', fileId: 'f-base', frameId: 'fr-host', x: 40, y: 60, width: 320, height: 240, angle: 0.25, isDeleted: false },
        { id: 'stroke-tmp', type: 'freedraw', frameId: 'fr-host', x: 100, y: 100, width: 80, height: 60, points: [[0, 0], [80, 60]], isDeleted: false },
        { id: 'fr-host', type: 'frame', name: 'Host Frame', x: 20, y: 40, width: 360, height: 280, isDeleted: false },
      ],
      files: {
        'f-base': { id: 'f-base', mimeType: 'image/png', dataURL: `data:image/png;base64,${samplePng.toString('base64')}` },
      },
    },
  })
  assert.equal(seeded.status, 200)

  const maskFile = join(workspace, 'mask.png')
  await writeFile(maskFile, samplePng)
  const res = await post('/plugins/dsh-excalidraw-canvas/api/generate', {
    name: 'mask-canvas',
    mode: 'inpaint',
    prompt: 'turn into iced matcha',
    reference: { elementId: 'img-base' },
    mask: { path: 'mask.png' },
    anchor: 'replace',
    targetId: 'img-base',
    removeMaskIds: ['stroke-tmp'],
  })
  assert.equal(res.status, 200, res.body.summary)
  assert.equal(res.body.applied, true)

  const afterDoc = JSON.parse(await readFile(join(workspace, 'excalidraw', 'mask-canvas.excalidraw'), 'utf8'))
  const live = afterDoc.elements.filter(el => !el.isDeleted)
  assert.equal(live.length, 2, 'old base image and temporary mask stroke should both be replaced cleanly while keeping the Frame')
  const replacedImg = live.find(el => el.type === 'image')
  const frameIdx = live.findIndex(el => el.id === 'fr-host')
  const imgIdx = live.findIndex(el => el.type === 'image')
  assert.ok(replacedImg)
  assert.ok(imgIdx < frameIdx, 'replaced image inside Layer Frame must precede its Frame in z-order')
  assert.equal(replacedImg.frameId, 'fr-host', 'replaced image must stay inside its Layer Frame')
  assert.equal(replacedImg.angle, 0.25, 'replaced image must preserve its rotation angle')
  assert.equal(replacedImg.x, 40)
  assert.equal(replacedImg.y, 60)
  assert.equal(replacedImg.width, 320)
  assert.equal(replacedImg.height, 240)
})
