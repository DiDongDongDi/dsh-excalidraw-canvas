import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'
import { toDataUrl } from '../src/host/asset-store.js'

function bootHttpPlugin(workspace) {
  const routes = new Map()
  const ctx = {
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: workspace, get: () => workspace }
      return undefined
    },
    effect(fn) { return fn?.() },
    inject() {},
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
  return { status, headers, raw, json: isJson && raw.length > 0 ? JSON.parse(raw.toString('utf8')) : null }
}

async function withEnv(overrides, fn) {
  const prev = {}
  for (const key of Object.keys(overrides)) prev[key] = process.env[key]
  try {
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    return await fn()
  } finally {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

test('sidecar default, immutable /api/asset-file, delta save, missing_files recovery, non-destructive WebP, and inline migration', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-sidecar-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-sidecar-'))
  try {
    await withEnv({ DSH_HOME: dshHome }, async () => {
      const routes = bootHttpPlugin(workspace)
      const originalBytes = Buffer.concat([blankPng(), Buffer.alloc(2048, 0x55)])
      const webpBytes = Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 tiny-display')

      // 1. Save a scene containing an image + client WebP display derivative (default storageMode = sidecar).
      const save1 = await callRoute(routes, 'POST', '/plugins/dsh-excalidraw-canvas/api/save', {
        name: 'board',
        baseRev: '0:0',
        scene: {
          type: 'excalidraw',
          version: 2,
          elements: [{ id: 'img-1', type: 'image', fileId: 'f1', x: 0, y: 0, width: 100, height: 100, isDeleted: false }],
          files: {
            f1: {
              id: 'f1',
              mimeType: 'image/png',
              dataURL: toDataUrl(originalBytes, 'image/png'),
              displayDataURL: toDataUrl(webpBytes, 'image/webp'),
              displayMimeType: 'image/webp',
              displaySuffix: 'disp_q90',
              created: 1234,
            },
          },
        },
      })
      assert.equal(save1.status, 200)
      assert.deepEqual(save1.json.syncedFileIds, ['f1'])

      // Disk `.excalidraw` has NO inline dataURL — only lightweight sidecar paths!
      const diskDoc = JSON.parse(await readFile(join(workspace, 'excalidraw', 'board.excalidraw'), 'utf8'))
      assert.equal(diskDoc.files.f1.dataURL, undefined)
      assert.match(diskDoc.files.f1.assetPath, /^\.excalidraw-assets\/.+\.disp_q90\.webp$/)
      assert.match(diskDoc.files.f1.originalAssetPath, /^\.excalidraw-assets\/.+\.png$/)

      // 2. GET /api/scene returns assetUrl without inline base64; /api/asset-file serves immutable binary.
      const sceneRes = await callRoute(routes, 'GET', '/plugins/dsh-excalidraw-canvas/api/scene?name=board')
      assert.equal(sceneRes.status, 200)
      assert.equal(sceneRes.json.scene.files.f1.dataURL, undefined)
      assert.match(sceneRes.json.scene.files.f1.assetUrl, /api\/asset-file\?ref=/)

      const assetQuery = sceneRes.json.scene.files.f1.assetUrl.split('?')[1]
      const assetRes = await callRoute(routes, 'GET', `/plugins/dsh-excalidraw-canvas/api/asset-file?${assetQuery}`)
      assert.equal(assetRes.status, 200)
      assert.equal(assetRes.headers['content-type'], 'image/webp')
      assert.match(assetRes.headers['cache-control'], /immutable/)
      assert.deepEqual(assetRes.raw, webpBytes)

      // 3. GET /api/scene?hydrate=1&preferOriginal=1 returns the exact untouched lossless original!
      const hydratedOrig = await callRoute(routes, 'GET', '/plugins/dsh-excalidraw-canvas/api/scene?name=board&hydrate=1&preferOriginal=1')
      assert.equal(hydratedOrig.status, 200)
      assert.equal(hydratedOrig.json.scene.files.f1.dataURL, toDataUrl(originalBytes, 'image/png'))

      // 4. Incremental Delta Save: omit `files` completely, pass `knownFileIds: ['f1']`, move element.
      const deltaSave = await callRoute(routes, 'POST', '/plugins/dsh-excalidraw-canvas/api/save', {
        name: 'board',
        baseRev: save1.json.rev,
        knownFileIds: ['f1'],
        scene: {
          type: 'excalidraw',
          version: 2,
          elements: [{ id: 'img-1', type: 'image', fileId: 'f1', x: 50, y: 60, width: 100, height: 100, isDeleted: false }],
          files: {},
        },
      })
      assert.equal(deltaSave.status, 200)
      const afterDelta = JSON.parse(await readFile(join(workspace, 'excalidraw', 'board.excalidraw'), 'utf8'))
      assert.equal(afterDelta.elements[0].x, 50)
      assert.equal(afterDelta.files.f1.originalAssetPath, diskDoc.files.f1.originalAssetPath)

      // 5. Delta save asking for an unknown fileId returns 409 missing_files so client can re-upload.
      const missingRes = await callRoute(routes, 'POST', '/plugins/dsh-excalidraw-canvas/api/save', {
        name: 'board',
        baseRev: deltaSave.json.rev,
        knownFileIds: ['f1', 'f-missing'],
        scene: { type: 'excalidraw', version: 2, elements: [], files: {} },
      })
      assert.equal(missingRes.status, 409)
      assert.equal(missingRes.json.code, 'missing_files')
      assert.deepEqual(missingRes.json.missingFileIds, ['f-missing'])

      // 6. Storage stats & migration to `inline` (restores original inline bytes) and GC sweeps now-unused sidecar files.
      const stats1 = await callRoute(routes, 'GET', '/plugins/dsh-excalidraw-canvas/api/storage/stats')
      assert.equal(stats1.status, 200)
      assert.equal(stats1.json.canvasCount, 1)
      assert.equal(stats1.json.sidecarAssetCount, 2)
      assert.equal(stats1.json.orphanAssetCount, 0)

      const migratedInline = await callRoute(routes, 'POST', '/plugins/dsh-excalidraw-canvas/api/storage/migrate', {
        storageMode: 'inline',
        imageCompression: 'lossless',
      })
      assert.equal(migratedInline.status, 200)
      assert.equal(migratedInline.json.migrated, 1)
      const inlineDisk = JSON.parse(await readFile(join(workspace, 'excalidraw', 'board.excalidraw'), 'utf8'))
      assert.equal(inlineDisk.files.f1.dataURL, toDataUrl(originalBytes, 'image/png'))

      const gcRes = await callRoute(routes, 'POST', '/plugins/dsh-excalidraw-canvas/api/storage/gc', { force: true })
      assert.equal(gcRes.status, 200)
      assert.equal(gcRes.json.removedAssets, 2)
    })
  } finally {
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})
