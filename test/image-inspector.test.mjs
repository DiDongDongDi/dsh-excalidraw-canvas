import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'
import { toDataUrl } from '../src/host/asset-store.js'
import {
  formatInspectorBytes,
  formatInspectorPath,
  formatMimeTag,
  resolveSelectedImageInfo,
} from '../src/client/image-inspector.js'

test('resolveSelectedImageInfo returns canvas size, source size, and disk path only for a single selected image', () => {
  const elements = [
    { id: 'img-1', type: 'image', fileId: 'f1', x: 10, y: 20, width: 420.4, height: 560.6, isDeleted: false },
    { id: 'rect-1', type: 'rectangle', x: 0, y: 0, width: 100, height: 100, isDeleted: false },
  ]
  const fileMeta = {
    f1: {
      storage: 'sidecar',
      diskPath: '/workspace/excalidraw/.excalidraw-assets/abc123.png',
      assetPath: '.excalidraw-assets/abc123.png',
      mimeType: 'image/png',
      width: 1728,
      height: 2304,
      byteLength: 1_572_864,
    },
  }

  // Single image selected -> full structured info
  const info = resolveSelectedImageInfo(
    elements,
    { selectedElementIds: { 'img-1': true } },
    {},
    fileMeta,
    '/workspace/excalidraw/board.excalidraw',
  )
  assert.deepEqual(info, {
    elementId: 'img-1',
    fileId: 'f1',
    canvasWidth: 420,
    canvasHeight: 561,
    sourceWidth: 1728,
    sourceHeight: 2304,
    byteLength: 1_572_864,
    mimeType: 'image/png',
    storage: 'sidecar',
    diskPath: '/workspace/excalidraw/.excalidraw-assets/abc123.png',
    displayPath: '.excalidraw-assets/abc123.png',
    assetPath: '.excalidraw-assets/abc123.png',
  })

  // Fallback to browser-decoded dimensions & documentFile before Host fileMeta arrives
  const fallback = resolveSelectedImageInfo(
    elements,
    { selectedElementIds: { 'img-1': true } },
    { f1: { id: 'f1', mimeType: 'image/jpeg', dataURL: 'data:image/jpeg;base64,AA==' } },
    {},
    '/workspace/excalidraw/board.excalidraw',
    { f1: { width: 1024, height: 768 } },
  )
  assert.equal(fallback.sourceWidth, 1024)
  assert.equal(fallback.sourceHeight, 768)
  assert.equal(fallback.storage, 'inline')
  assert.equal(fallback.diskPath, '/workspace/excalidraw/board.excalidraw')

  // Non-image or multi-selection -> null
  assert.equal(resolveSelectedImageInfo(elements, { selectedElementIds: { 'rect-1': true } }, {}, fileMeta), null)
  assert.equal(resolveSelectedImageInfo(elements, { selectedElementIds: { 'img-1': true, 'rect-1': true } }, {}, fileMeta), null)
  assert.equal(resolveSelectedImageInfo(elements, { selectedElementIds: {} }, {}, fileMeta), null)

  // Formatting helpers
  assert.equal(formatInspectorBytes(512), '512 B')
  assert.equal(formatInspectorBytes(1536), '1.5 KB')
  assert.equal(formatInspectorBytes(1_572_864), '1.50 MB')
  assert.equal(formatMimeTag('image/png'), 'PNG')
  assert.equal(formatMimeTag('image/jpeg'), 'JPG')
  assert.equal(formatMimeTag('image/svg+xml'), 'SVG')
})

function bootHttpPlugin(workspace) {
  const routes = new Map()
  const ctx = {
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: workspace, get: () => workspace }
      return undefined
    },
    effect(fn) { return fn?.() },
    inject(keys, mount) { if (keys.includes('webServer')) mount(this) },
    tools: { register() { return () => {} } },
    webServer: {
      register(entry) {
        routes.set(entry.path, entry.handler)
        return () => routes.delete(entry.path)
      },
    },
  }
  apply(ctx, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 4000, exportTimeoutMs: 10000 })
  return routes
}

async function callRoute(routes, method, url, body) {
  const pathname = url.split('?')[0]
  const handler = routes.get(pathname)
  assert.ok(handler, `missing route handler for ${pathname}`)
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : [])
  req.method = method
  req.url = url
  req.headers = { 'content-type': 'application/json' }
  let status = 200
  let headers = {}
  const chunks = []
  const res = {
    writeHead(code, hdrs = {}) { status = code; headers = hdrs },
    end(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)) },
  }
  await handler(req, res)
  const raw = Buffer.concat(chunks)
  const isJson = String(headers['content-type'] ?? '').includes('application/json')
  return { status, json: isJson && raw.length > 0 ? JSON.parse(raw.toString('utf8')) : null }
}

test('POST /api/save and GET /api/scene return documentFile and sidecar original fileMeta dimensions & diskPath', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-insp-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-insp-'))
  const prevHome = process.env.DSH_HOME
  try {
    process.env.DSH_HOME = dshHome
    const routes = bootHttpPlugin(workspace)
    const pngBytes = Buffer.from(blankPng())
    pngBytes.writeUInt32BE(640, 16)
    pngBytes.writeUInt32BE(480, 20)
    const webpDisplay = Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 tiny-display')

    const saveRes = await callRoute(routes, 'POST', '/plugins/dsh-excalidraw-canvas/api/save', {
      name: 'inspect-board',
      baseRev: '0:0',
      scene: {
        type: 'excalidraw',
        version: 2,
        elements: [{ id: 'img-1', type: 'image', fileId: 'f1', x: 0, y: 0, width: 320, height: 240, isDeleted: false }],
        files: {
          f1: {
            id: 'f1',
            mimeType: 'image/png',
            dataURL: toDataUrl(pngBytes, 'image/png'),
            displayDataURL: toDataUrl(webpDisplay, 'image/webp'),
            displayMimeType: 'image/webp',
            displaySuffix: 'disp_q90',
            created: 1000,
          },
        },
      },
    })
    assert.equal(saveRes.status, 200)
    assert.equal(saveRes.json.documentFile, join(workspace, 'excalidraw', 'inspect-board.excalidraw'))
    assert.equal(saveRes.json.fileMeta.f1.storage, 'sidecar')
    assert.equal(saveRes.json.fileMeta.f1.width, 640)
    assert.equal(saveRes.json.fileMeta.f1.height, 480)
    assert.equal(saveRes.json.fileMeta.f1.mimeType, 'image/png')
    assert.equal(saveRes.json.fileMeta.f1.byteLength, pngBytes.length)
    assert.ok(saveRes.json.fileMeta.f1.diskPath.startsWith(join(workspace, 'excalidraw', '.excalidraw-assets')))
    assert.ok(saveRes.json.fileMeta.f1.diskPath.endsWith('.png'))

    const sceneRes = await callRoute(routes, 'GET', '/plugins/dsh-excalidraw-canvas/api/scene?name=inspect-board')
    assert.equal(sceneRes.status, 200)
    assert.equal(sceneRes.json.documentFile, join(workspace, 'excalidraw', 'inspect-board.excalidraw'))
    assert.deepEqual(sceneRes.json.fileMeta.f1, saveRes.json.fileMeta.f1)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})

test('formatInspectorPath drops the directory prefix the card cannot show', () => {
  const doc = '/Users/wuliqi/workspace/dsh/excalidraw/canvas-6.excalidraw'

  // A long content-hashed sidecar name collapses to just the file name.
  assert.equal(
    formatInspectorPath('/Users/wuliqi/workspace/dsh/excalidraw/.excalidraw-assets/799afa62aac8155612e7.jpg', doc),
    '799afa62aac8155612e7.jpg',
  )
  // A short relative path is kept, because the folder itself is information.
  assert.equal(
    formatInspectorPath('/Users/wuliqi/workspace/dsh/excalidraw/.excalidraw-assets/a1b2.jpg', doc),
    '.excalidraw-assets/a1b2.jpg',
  )
  // An inline canvas document shows its own file name, not the absolute path.
  assert.equal(formatInspectorPath(doc, doc), 'canvas-6.excalidraw')
  // A path outside the canvas folder shows the file name.
  assert.equal(formatInspectorPath('/tmp/some/deeply/nested/folder/chart.png', doc), 'chart.png')
  // An absurd file name is middle-elided rather than pushing the card wide.
  const long = formatInspectorPath('/tmp/0123456789abcdef0123456789abcdef-very-long-name.png', doc, 20)
  assert.equal(long.length, 20)
  assert.ok(long.includes('…'))
  assert.equal(formatInspectorPath(null, doc), '')
  assert.equal(formatInspectorPath(''), '')
})
