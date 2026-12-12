import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import {
  BLANK_SVG,
  EXCALIDRAW_MIME,
  blankPng,
  decodeDocumentFile,
  documentFormatOf,
  embedPngScene,
  embedSvgScene,
  encodeDocumentFile,
  isCanvasFile,
  isPng,
  readPngChunks,
  readPngScene,
  readSvgLook,
  readSvgScene,
  stripCanvasExt,
} from '../src/host/excalidraw-image.js'

const sampleScene = {
  type: 'excalidraw',
  version: 2,
  source: 'dsh-excalidraw-canvas',
  elements: [
    { id: 'n1', type: 'rectangle', x: 10, y: 20, width: 160, height: 60, isDeleted: false },
    { id: 't1', type: 'text', containerId: 'n1', text: '中文手绘节点 🚀', originalText: '中文手绘节点 🚀', isDeleted: false },
  ],
  appState: { viewBackgroundColor: '#ffffff', gridSize: null },
  files: {},
}

test('format detection and extension stripping handle all three canvas formats', () => {
  assert.equal(documentFormatOf('docs/arch.excalidraw'), 'excalidraw')
  assert.equal(documentFormatOf('docs/arch.excalidraw.png'), 'excalidraw.png')
  assert.equal(documentFormatOf('docs/arch.EXCALIDRAW.SVG'), 'excalidraw.svg')
  assert.equal(documentFormatOf('docs/photo.png'), null)
  assert.equal(documentFormatOf('docs/icon.svg'), null)
  assert.equal(isCanvasFile('a.excalidraw.png'), true)
  assert.equal(isCanvasFile('a.png'), false)
  assert.equal(stripCanvasExt('arch.excalidraw.png'), 'arch')
  assert.equal(stripCanvasExt('arch.excalidraw.svg'), 'arch')
  assert.equal(stripCanvasExt('arch.excalidraw'), 'arch')
})

test('PNG embed/read round-trip preserves UTF-8 CJK scene and puts tEXt right after IHDR', () => {
  const base = blankPng()
  assert.equal(isPng(base), true)
  const embedded = embedPngScene(base, JSON.stringify(sampleScene))
  assert.equal(isPng(embedded), true)

  const chunks = readPngChunks(embedded)
  assert.equal(chunks[0].name, 'IHDR')
  assert.equal(chunks[1].name, 'tEXt')
  assert.equal(chunks[chunks.length - 1].name, 'IEND')

  const extracted = JSON.parse(readPngScene(embedded))
  assert.deepEqual(extracted, sampleScene)

  // Re-embedding replaces the previous tEXt chunk instead of duplicating it.
  const updated = { ...sampleScene, elements: [sampleScene.elements[0]] }
  const reembedded = embedPngScene(embedded, JSON.stringify(updated))
  const textChunks = readPngChunks(reembedded).filter(c => c.name === 'tEXt')
  assert.equal(textChunks.length, 1)
  assert.deepEqual(JSON.parse(readPngScene(reembedded)), updated)

  // Plain PNG without embedded scene throws a clear hint.
  assert.throws(() => readPngScene(base), /no embedded Excalidraw scene/)
})

test('SVG embed/read round-trip handles normal, self-closing, empty metadata, and look detection', () => {
  const json = JSON.stringify(sampleScene)

  // Normal SVG
  const embedded = embedSvgScene(BLANK_SVG, json)
  assert.ok(embedded.includes(EXCALIDRAW_MIME))
  assert.deepEqual(JSON.parse(readSvgScene(embedded)), sampleScene)

  // Self-closing <svg ... />
  const selfClosing = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 100 50" />'
  const embeddedSelf = embedSvgScene(selfClosing, json)
  assert.deepEqual(JSON.parse(readSvgScene(embeddedSelf)), sampleScene)

  // Replacing existing metadata payload
  const replaced = embedSvgScene(embedded, JSON.stringify({ ...sampleScene, elements: [] }))
  assert.deepEqual(JSON.parse(readSvgScene(replaced)).elements, [])

  // Empty <metadata/>
  const withEmptyMeta = '<svg xmlns="http://www.w3.org/2000/svg"><metadata/></svg>'
  assert.deepEqual(JSON.parse(readSvgScene(embedSvgScene(withEmptyMeta, json))), sampleScene)

  // Look inspection (scale 2x, background rect, dark filter)
  const styledSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 200 100" filter="invert(93%)"><defs></defs><rect x="0" y="0" width="200" height="100" fill="#ffffff"/></svg>'
  assert.deepEqual(readSvgLook(styledSvg), { scale: 2, background: true, dark: true })

  // Plain SVG without embedded scene throws a clear hint.
  assert.throws(() => readSvgScene(BLANK_SVG), /no embedded Excalidraw scene/)
})

test('decodeDocumentFile auto-converts renamed files and handles empty files', () => {
  const jsonBuf = Buffer.from(JSON.stringify(sampleScene), 'utf8')
  const svgBuf = encodeDocumentFile('a.excalidraw.svg', sampleScene, BLANK_SVG)
  const pngBuf = encodeDocumentFile('a.excalidraw.png', sampleScene, blankPng())

  // Empty files decode to an empty v2 scene.
  assert.equal(decodeDocumentFile('empty.excalidraw.png', Buffer.alloc(0)).scene.elements.length, 0)
  assert.equal(decodeDocumentFile('empty.excalidraw.svg', Buffer.alloc(0)).scene.elements.length, 0)

  // Renamed .excalidraw -> .excalidraw.png and .excalidraw.svg
  const renamedPng = decodeDocumentFile('renamed.excalidraw.png', jsonBuf)
  assert.equal(renamedPng.converted, true)
  assert.deepEqual(renamedPng.scene, sampleScene)

  const renamedSvg = decodeDocumentFile('renamed.excalidraw.svg', jsonBuf)
  assert.equal(renamedSvg.converted, true)
  assert.deepEqual(renamedSvg.scene, sampleScene)

  // Renamed .excalidraw.svg -> .excalidraw.png and .excalidraw.png -> .excalidraw
  const svgToPng = decodeDocumentFile('moved.excalidraw.png', svgBuf)
  assert.equal(svgToPng.converted, true)
  assert.deepEqual(svgToPng.scene, sampleScene)

  const pngToJson = decodeDocumentFile('moved.excalidraw', pngBuf)
  assert.equal(pngToJson.converted, true)
  assert.deepEqual(pngToJson.scene, sampleScene)
})

test('Host end-to-end: draw, read, edit, list, and export .excalidraw.png / .excalidraw.svg', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-excalidraw-img-'))
  try {
    const tools = new Map()
    const routes = new Map()
    const ctx = {
      get(name) {
        if (name === 'workingDirectory') return { defaultDirectory: workspace, get: () => workspace }
        return undefined
      },
      effect(fn) { return fn?.() },
      inject(keys, mount) { if (keys.includes('webServer')) mount(this) },
      tools: {
        register(tool) {
          tools.set(tool.name, tool)
          return () => tools.delete(tool.name)
        },
      },
      webServer: {
        register(route) {
          routes.set(route.path, route)
          return () => {}
        },
      },
    }

    await apply(ctx, {
      directory: 'excalidraw',
      openOnDraw: false,
      applyTimeoutMs: 4000,
      exportTimeoutMs: 20000,
    })

    const draw = tools.get('excalidraw_draw')
    const read = tools.get('excalidraw_read')
    const edit = tools.get('excalidraw_edit')
    const exp = tools.get('excalidraw_export')

    // 1. Draw directly into an editable .excalidraw.svg document.
    const drawnSvg = await draw.execute({
      name: 'editable-flow.excalidraw.svg',
      title: '可编辑 SVG 测试',
      nodes: [
        { id: 'a', label: '开始' },
        { id: 'b', label: '结束', color: 'green' },
      ],
      edges: [{ from: 'a', to: 'b', label: '完成' }],
    }, {})
    assert.equal(drawnSvg.applied, true)

    const svgPath = join(workspace, 'excalidraw', 'editable-flow.excalidraw.svg')
    const svgDisk = await readFile(svgPath, 'utf8')
    assert.ok(svgDisk.includes('<svg'))
    assert.ok(svgDisk.includes(EXCALIDRAW_MIME))

    // 2. Read and edit the .excalidraw.svg document directly via tools.
    const readBack = await read.execute({ name: 'editable-flow.excalidraw.svg' }, {})
    assert.equal(readBack.nodes.length, 2)
    const edited = await edit.execute({
      name: 'editable-flow.excalidraw.svg',
      edits: [{ id: 'a', label: '起点已更新' }],
    }, {})
    assert.equal(edited.applied, true)
    const readAfterEdit = await read.execute({ name: 'editable-flow.excalidraw.svg' }, {})
    assert.equal(readAfterEdit.nodes.find(n => n.id === 'a')?.label, '起点已更新')

    // 3. Draw a standard .excalidraw canvas and export it as embedded .excalidraw.png (if Chrome exists).
    const drawnJson = await draw.execute({
      name: 'base-doc',
      nodes: [{ id: 'x', label: '源文档节点' }],
    }, {})
    assert.equal(drawnJson.applied, true)

    const exported = await exp.execute({ name: 'base-doc', format: 'png', embedScene: true, scale: 2 }, {})
    if (exported.exported) {
      const pngPath = join(workspace, 'excalidraw', 'base-doc.excalidraw.png')
      const pngBytes = await readFile(pngPath)
      assert.equal(isPng(pngBytes), true)
      const embeddedScene = JSON.parse(readPngScene(pngBytes))
      assert.ok(embeddedScene.elements.some(e => e.id === 'x'))
    }

    // 4. Listing canvases discovers .excalidraw, .excalidraw.svg, and .excalidraw.png together
    //    and ignores corrupt non-embedded .excalidraw.png files without crashing.
    await writeFile(join(workspace, 'excalidraw', 'plain-no-scene.excalidraw.png'), blankPng())
    const inventory = await read.execute({}, {})
    const names = inventory.canvases.map(c => c.name)
    assert.ok(names.includes('base-doc'))
    assert.ok(names.includes('editable-flow.excalidraw.svg'))
    assert.equal(names.includes('plain-no-scene.excalidraw.png'), false)

    // 5. HTTP /api/save accepts rendered `image` bytes when saving an `.excalidraw.png` document.
    const saveRoute = routes.get('/plugins/dsh-excalidraw-canvas/api/save')
    const saveBody = JSON.stringify({
      name: 'via-api.excalidraw.png',
      baseRev: '0:0',
      scene: sampleScene,
      image: blankPng().toString('base64'),
    })
    let statusCode = 0
    let responseText = ''
    await saveRoute.handler(
      {
        method: 'POST',
        url: '/plugins/dsh-excalidraw-canvas/api/save',
        async *[Symbol.asyncIterator]() { yield Buffer.from(saveBody, 'utf8') },
      },
      {
        writeHead(code) { statusCode = code },
        end(buf) { responseText = Buffer.from(buf).toString('utf8') },
      },
    )
    assert.equal(statusCode, 200, responseText)
    const apiPng = await readFile(join(workspace, 'excalidraw', 'via-api.excalidraw.png'))
    assert.equal(isPng(apiPng), true)
    assert.deepEqual(JSON.parse(readPngScene(apiPng)), sampleScene)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})
