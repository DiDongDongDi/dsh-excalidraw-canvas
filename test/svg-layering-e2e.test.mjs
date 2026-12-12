import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { callRoute } from './http-plugin.mjs'
import { blankPng } from '../src/host/excalidraw-image.js'
import { gcSidecarAssets, readSidecarAsset } from '../src/host/asset-store.js'
import { DECOMPOSE_MODEL, generateLayeredSvg } from '../src/host/image-generator.js'

const SAMPLE_PNG = blankPng()
const SAMPLE_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000">
  <defs>
    <linearGradient id="heroBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ff4d4f"/>
      <stop offset="100%" stop-color="#cf1322"/>
    </linearGradient>
  </defs>
  <image id="photo-plate" x="0" y="0" width="800" height="1000" href="data:image/png;base64,${SAMPLE_PNG.toString('base64')}" />
  <rect id="banner-pill" x="80" y="100" width="640" height="160" rx="24" fill="url(#heroBg)" />
  <text id="main-title" x="400" y="190" text-anchor="middle" font-family="PingFang SC, sans-serif" font-weight="bold" font-size="56" fill="#ffffff">双十二超级大促</text>
  <text id="sub-copy" x="400" y="920" text-anchor="middle" font-family="Noto Serif SC, serif" font-size="24" fill="#fff1f0">限时直降 · 满 300 减 50</text>
</svg>`

async function startStub(handler) {
  const requests = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const raw = Buffer.concat(chunks).toString('utf8')
    let body = null
    try { body = JSON.parse(raw) } catch { /* ignore */ }
    const entry = { method: req.method, url: req.url, headers: req.headers, body }
    requests.push(entry)
    await handler(entry, res)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    baseUrl: `http://127.0.0.1:${port}/v1beta`,
    requests,
    close: () => new Promise(resolve => server.close(resolve)),
  }
}

async function bootHarness(workspace) {
  const tools = new Map()
  const routes = new Map()
  await apply({
    get: name => (name === 'workingDirectory' ? { defaultDirectory: workspace, get: () => workspace } : undefined),
    effect: fn => fn?.(),
    inject(keys, mount) { if (keys.includes('webServer')) mount(this) },
    tools: { register: tool => { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    webServer: { register: route => { routes.set(route.path, route.handler); return () => {} } },
  }, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 4000, exportTimeoutMs: 10000 })
  return { tools, routes }
}

async function postRoute(routes, path, body) {
  const result = await callRoute(routes, 'POST', path, body)
  return { status: result.status, body: result.json }
}

test('excalidraw_generate_image mode="svg_layering" builds editable hybrid Layer Frame, preserves raw .svg from GC, and honors includePreview', async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), 'dxc-svg-ws-'))
  const dshHome = await mkdtemp(join(tmpdir(), 'dxc-svg-home-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome
  t.after(async () => {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    await rm(workspace, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
  })

  const stub = await startStub((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      candidates: [{
        content: {
          parts: [
            { inlineData: { mimeType: 'image/svg+xml', data: Buffer.from(SAMPLE_SVG, 'utf8').toString('base64') } },
            { inlineData: { mimeType: 'image/png', data: SAMPLE_PNG.toString('base64') } },
          ],
        },
      }],
    }))
  })
  t.after(() => stub.close())

  const { tools, routes } = await bootHarness(workspace)
  await postRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
    provider: 'gemini',
    baseUrl: stub.baseUrl,
    model: DECOMPOSE_MODEL,
    apiKey: 'svg-key',
  })

  const gen = tools.get('excalidraw_generate_image')
  const res = await gen.execute({
    name: 'promo-poster',
    mode: 'svg_layering',
    prompt: '双十二促销海报',
    aspectRatio: '4:5',
  }, {})

  assert.equal(res.applied, true, res.summary)
  assert.equal(res.canvasPath, 'excalidraw/promo-poster.excalidraw')
  assert.equal(await readFile(join(workspace, res.placed[0].path), 'utf8'), SAMPLE_SVG)
  assert.ok(gen.output.render({}, res)[0].text.includes(res.placed[0].path))
  assert.equal(stub.requests.length, 1)
  assert.equal(stub.requests[0].body.generationConfig.imageConfig.task, 'SVG_LAYERING')
  assert.equal(stub.requests[0].body.generationConfig.imageConfig.aspectRatio, '4:5')

  const canvasDir = join(workspace, 'excalidraw')
  const docPath = join(canvasDir, 'promo-poster.excalidraw')
  const doc = JSON.parse(await readFile(docPath, 'utf8'))

  const frameIdx = doc.elements.findIndex(el => el.type === 'frame' && !el.isDeleted)
  assert.ok(frameIdx > 0, 'frame must follow its children in canonical [...children, frame] order')
  const frame = doc.elements[frameIdx]
  const children = doc.elements.filter(el => el.frameId === frame.id && !el.isDeleted)
  // 4 children: raster plate + vector slice + main-title text + sub-copy text (NO preview PNG by default)
  assert.equal(children.length, 4)
  assert.equal(doc.elements.filter(el => !el.isDeleted).length, 5)

  const textEls = children.filter(el => el.type === 'text')
  assert.equal(textEls.length, 2)
  assert.equal(textEls[0].customData.dshSvgText.field, 'main-title')
  assert.equal(textEls[0].text, '双十二超级大促')
  assert.equal(textEls[0].fontFamily, 7)
  assert.equal(textEls[1].text, '限时直降 · 满 300 减 50')
  assert.equal(textEls[1].fontFamily, 9)

  // Raw .svg is persisted in sidecar assets and linked via frame.customData.dshSvgSource.
  const svgRef = frame.customData?.dshSvgSource?.assetPath
  assert.ok(svgRef && svgRef.endsWith('.svg'), `expected .svg sidecar ref, got ${svgRef}`)
  const storedRaw = await readSidecarAsset(canvasDir, svgRef)
  assert.ok(storedRaw && storedRaw.buffer.toString('utf8').includes('双十二超级大促'))

  const library = '/plugins/dsh-excalidraw-canvas/api/library'
  const { items } = (await callRoute(routes, 'GET', library)).json
  assert.equal(items.length, 1)
  assert.equal(items[0].layers, 4)
  const saved = (await callRoute(routes, 'GET', library + '?id=' + items[0].id)).json
  assert.equal(saved.svg, 'data:image/svg+xml;base64,' + Buffer.from(SAMPLE_SVG).toString('base64'))
  assert.equal(saved.elements.filter(el => el.type === 'text').length, 2)

  // Force GC must keep the raw .svg while the Layer Frame is live on the Canvas.
  const gc = await gcSidecarAssets(canvasDir, [docPath], async p => JSON.parse(await readFile(p, 'utf8')), { force: true })
  assert.equal(gc.removedAssets, 0)
  const stillThere = await readSidecarAsset(canvasDir, svgRef)
  assert.ok(stillThere, 'raw .svg must survive force GC while referenced by Layer Frame')

  // Second call with includePreview: true places the flattened PNG preview beside the Frame.
  const resWithPreview = await postRoute(routes, '/plugins/dsh-excalidraw-canvas/api/generate', {
    name: 'promo-with-preview',
    mode: 'svg_layering',
    prompt: '双十二预览版',
    includePreview: true,
  })
  assert.equal(resWithPreview.status, 200)
  assert.equal(resWithPreview.body.applied, true)
  const previewDoc = JSON.parse(await readFile(join(canvasDir, 'promo-with-preview.excalidraw'), 'utf8'))
  const previewFrame = previewDoc.elements.find(el => el.type === 'frame')
  const previewImg = previewDoc.elements.find(el => el.type === 'image' && !el.frameId)
  assert.ok(previewImg, 'flattened preview PNG must be placed beside the Layer Frame when includePreview=true')
  assert.ok(previewImg.x > previewFrame.x + previewFrame.width)
})

test('image-to-SVG auto-infers 4:3 aspectRatio + HIGH thinkingConfig, and excalidraw_add_images layout="layered_frame" sandwiches editable text behind foreground RGBA', async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), 'dxc-3dposter-ws-'))
  const dshHome = await mkdtemp(join(tmpdir(), 'dxc-3dposter-home-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome
  t.after(async () => {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    await rm(workspace, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
  })

  // Create a 400x300 (4:3) PNG buffer for reference aspect-ratio inference.
  const rectPng = Buffer.from(SAMPLE_PNG)
  rectPng.writeUInt32BE(400, 16)
  rectPng.writeUInt32BE(300, 20)

  const stub = await startStub((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      candidates: [{
        content: {
          parts: [
            { inlineData: { mimeType: 'image/svg+xml', data: Buffer.from(SAMPLE_SVG, 'utf8').toString('base64') } },
          ],
        },
      }],
    }))
  })
  t.after(() => stub.close())

  const { tools, routes } = await bootHarness(workspace)
  await postRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
    provider: 'gemini',
    baseUrl: stub.baseUrl,
    model: DECOMPOSE_MODEL,
    apiKey: 'svg-key',
  })

  // Seed two images on the canvas (L1 background plate & L3 foreground bridge cutout).
  await postRoute(routes, '/plugins/dsh-excalidraw-canvas/api/save', {
    name: 'golden-gate',
    baseRev: '0:0',
    scene: {
      type: 'excalidraw',
      version: 2,
      elements: [
        { id: 'img-bg', type: 'image', fileId: 'f-bg', x: 0, y: 0, width: 400, height: 300, isDeleted: false },
        { id: 'img-fg', type: 'image', fileId: 'f-fg', x: 440, y: 0, width: 400, height: 300, isDeleted: false },
      ],
      files: {
        'f-bg': { id: 'f-bg', mimeType: 'image/png', dataURL: `data:image/png;base64,${rectPng.toString('base64')}` },
        'f-fg': { id: 'f-fg', mimeType: 'image/png', dataURL: `data:image/png;base64,${rectPng.toString('base64')}` },
      },
    },
  })

  // 1. Direct image-to-SVG conversion without explicit prompt or aspectRatio:
  // must infer 4:3, pass thinkingLevel HIGH, and use clean frame title.
  const conv = await postRoute(routes, '/plugins/dsh-excalidraw-canvas/api/generate', {
    name: 'golden-gate',
    mode: 'svg_layering',
    reference: { elementId: 'img-bg' },
  })
  assert.equal(conv.status, 200, conv.body.summary)
  assert.equal(conv.body.editableTextCount, 2)
  assert.equal(stub.requests[0].body.generationConfig.imageConfig.aspectRatio, '4:3')
  assert.equal(stub.requests[0].body.generationConfig.thinkingConfig.thinkingLevel, 'HIGH')
  const afterConv = JSON.parse(await readFile(join(workspace, 'excalidraw', 'golden-gate.excalidraw'), 'utf8'))
  const svgFrame = afterConv.elements.find(el => el.type === 'frame' && !el.isDeleted)
  assert.equal(svgFrame.name, 'Editable Layers (SVG)')

  // 2. Hybrid 3D poster composition via excalidraw_add_images(layout="layered_frame"):
  // L1 background (z=10) -> editable text "金门大桥" (z=20) -> L3 foreground bridge (z=30) inside ONE Layer Frame!
  const addImages = tools.get('excalidraw_add_images')
  const composed = await addImages.execute({
    name: 'golden-gate',
    layout: 'layered_frame',
    compositeLabel: '金门大桥 · 3D 可编辑海报',
    anchor: 'right',
    images: [
      { elementId: 'img-bg', z: 10, provenance: { layerId: 'L1', role: 'background', z: 10 } },
      { elementId: 'img-fg', z: 30, provenance: { layerId: 'L3', role: 'foreground', z: 30 } },
    ],
    texts: [
      { layerId: 'L2-Title', text: '金门大桥', z: 20, xRatio: 0.5, yRatio: 0.1, fontSize: 88, fontFamily: 7, textAlign: 'center', color: '#f5e6cc' },
    ],
  }, {})
  assert.equal(composed.applied, true, composed.summary)

  const finalDoc = JSON.parse(await readFile(join(workspace, 'excalidraw', 'golden-gate.excalidraw'), 'utf8'))
  const posterFrame = finalDoc.elements.find(el => el.type === 'frame' && el.name === '金门大桥 · 3D 可编辑海报')
  assert.ok(posterFrame, '3D layered poster frame must exist')
  const posterChildren = finalDoc.elements.filter(el => el.frameId === posterFrame.id && !el.isDeleted)
  assert.equal(posterChildren.length, 3)
  // Exact back-to-front z-order: [L1 background image, L2 editable text, L3 foreground image]
  assert.equal(posterChildren[0].type, 'image')
  assert.equal(posterChildren[0].customData?.dshImage?.layerId, 'L1')
  assert.equal(posterChildren[1].type, 'text')
  assert.equal(posterChildren[1].text, '金门大桥')
  assert.equal(posterChildren[1].fontFamily, 7)
  assert.equal(posterChildren[2].type, 'image')
  assert.equal(posterChildren[2].customData?.dshImage?.layerId, 'L3')
})

test('official SVG request follows the single-turn Interactions contract and separates preview from SVG', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, body:JSON.parse(init.body), headers:init.headers })
    return Response.json({ steps:[{ type:'model_output', content:[
      { type:'image', mime_type:'image/png', data:SAMPLE_PNG.toString('base64') },
      { type:'image', mime_type:'image/svg+xml', data:Buffer.from(SAMPLE_SVG).toString('base64') },
    ] }] })
  })
  const result = await generateLayeredSvg({
    backend:{ provider:'gemini', baseUrl:'https://generativelanguage.googleapis.com/v1beta/', apiKey:'test' },
    references:[{ bytes:SAMPLE_PNG, mimeType:'image/png' }], aspectRatio:'4:5',
  })
  assert.equal(calls.length, 1)
  const { url, body, headers } = calls[0]
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions')
  assert.equal(headers['Api-Revision'], '2026-05-20')
  assert.equal(body.model, 'gemini-nano-banana-3')
  assert.deepEqual(body.response_modalities, ['text','image'])
  assert.deepEqual(body.generation_config.image_config, { task:'svg_layering' })
  assert.deepEqual(body.response_format, { type:'image', aspect_ratio:'4:5', image_size:'2K' })
  assert.equal(body.input[0].type, 'image')
  assert.match(body.input[1].text, /verbatim/)
  assert.match(body.input[1].text, /ghost lettering/)
  assert.equal(result.svgBytes.toString(), SAMPLE_SVG)
  assert.deepEqual(result.previewBytes, SAMPLE_PNG)
})
