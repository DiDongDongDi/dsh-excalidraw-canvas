import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  ASSETS_DIR_NAME,
  deduplicateSceneFiles,
  dehydrateSceneFiles,
  extractAssetFilename,
  gcSidecarAssets,
  hydrateSceneFiles,
  pruneOrphanFiles,
  readSidecarAsset,
  toDataUrl,
  writeSidecarAsset,
} from '../src/host/asset-store.js'
import { DEFAULT_STORAGE_SETTINGS, readStorageSettings, saveStorageSettings } from '../src/host/storage-settings.js'
import { fitDimensions } from '../src/client/image-compress.js'
import { blankPng } from '../src/host/excalidraw-image.js'

test('storage settings default to sidecar + lossless and persist under $DSH_HOME', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-storage-cfg-'))
  try {
    const initial = await readStorageSettings({ DSH_HOME: home })
    assert.deepEqual(initial, DEFAULT_STORAGE_SETTINGS)
    assert.equal(initial.storageMode, 'sidecar')
    assert.equal(initial.imageCompression, 'lossless')

    const updated = await saveStorageSettings({ imageCompression: 'webp', maxImageDimension: 2048, webpQuality: 0.85 }, { DSH_HOME: home })
    assert.equal(updated.storageMode, 'sidecar')
    assert.equal(updated.imageCompression, 'webp')
    assert.equal(updated.maxImageDimension, 2048)
    assert.equal(updated.webpQuality, 0.85)

    const reloaded = await readStorageSettings({ DSH_HOME: home })
    assert.deepEqual(reloaded, updated)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('sidecar asset store deduplicates identical bytes and rejects path traversal', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-assets-dedup-'))
  try {
    const imgA = Buffer.concat([blankPng(), Buffer.from('A')])
    const w1 = await writeSidecarAsset(dir, imgA, 'image/png')
    const w2 = await writeSidecarAsset(dir, imgA, 'image/png')
    assert.equal(w1.assetPath, w2.assetPath)

    const diskEntries = await readdir(join(dir, ASSETS_DIR_NAME))
    assert.equal(diskEntries.length, 1)

    // Strict filename validation blocks path traversal and hidden files.
    assert.equal(extractAssetFilename('../secret.png'), null)
    assert.equal(extractAssetFilename('.hidden.png'), null)
    assert.equal(extractAssetFilename('sub/dir.png'), null)
    assert.equal(await readSidecarAsset(dir, '../secret.png'), null)

    const readBack = await readSidecarAsset(dir, w1.assetPath)
    assert.ok(readBack)
    assert.deepEqual(readBack.buffer, imgA)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('non-destructive display compression preserves untouched original in .excalidraw-assets/', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-assets-nondestructive-'))
  try {
    const originalBytes = Buffer.concat([blankPng(), Buffer.alloc(1024, 0x41)])
    const fakeWebpBytes = Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 small')
    const scene = {
      type: 'excalidraw',
      version: 2,
      elements: [{ id: 'el-1', type: 'image', fileId: 'f1', isDeleted: false }],
      files: {
        f1: {
          id: 'f1',
          mimeType: 'image/png',
          dataURL: toDataUrl(originalBytes, 'image/png'),
          created: 1000,
        },
      },
    }

    const dehydrated = await dehydrateSceneFiles(scene, dir, {
      compressDisplay: async () => ({ buffer: fakeWebpBytes, mimeType: 'image/webp', suffix: 'disp_q90' }),
    })
    const entry = dehydrated.scene.files.f1
    assert.equal(entry.dataURL, undefined)
    assert.equal(entry.mimeType, 'image/webp')
    assert.match(entry.assetPath, /\.disp_q90\.webp$/)
    assert.match(entry.originalAssetPath, /\.png$/)
    assert.notEqual(entry.assetPath, entry.originalAssetPath)

    // Untouched original exists byte-for-byte on disk.
    const origOnDisk = await readSidecarAsset(dir, entry.originalAssetPath)
    assert.ok(origOnDisk)
    assert.deepEqual(origOnDisk.buffer, originalBytes)

    // Hydrating with preferOriginal returns the exact untouched original!
    const hydratedOrig = await hydrateSceneFiles(dehydrated.scene, dir, { mode: 'inline', preferOriginal: true })
    assert.equal(hydratedOrig.files.f1.mimeType, 'image/png')
    assert.equal(hydratedOrig.files.f1.dataURL, toDataUrl(originalBytes, 'image/png'))

    // Switching back to lossless points assetPath straight back to originalAssetPath.
    const restored = await dehydrateSceneFiles(dehydrated.scene, dir, { restoreLossless: true })
    assert.equal(restored.scene.files.f1.assetPath, entry.originalAssetPath)
    assert.equal(restored.scene.files.f1.mimeType, 'image/png')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('orphan GC protects live Undo stack while explicit cleanup reclaims stale deleted images and deduplicates inline files', () => {
  const bytes = Buffer.concat([blankPng(), Buffer.from('same-content')])
  const dataURL = toDataUrl(bytes, 'image/png')
  const scene = {
    type: 'excalidraw',
    version: 2,
    elements: [
      { id: 'live-1', type: 'image', fileId: 'f-live', isDeleted: false },
      { id: 'live-2', type: 'image', fileId: 'f-dup', isDeleted: false },
      { id: 'undo-1', type: 'image', fileId: 'f-undo', isDeleted: true },
    ],
    files: {
      'f-live': { id: 'f-live', mimeType: 'image/png', dataURL },
      'f-dup': { id: 'f-dup', mimeType: 'image/png', dataURL },
      'f-undo': { id: 'f-undo', mimeType: 'image/png', dataURL: toDataUrl(Buffer.from('undo-bytes'), 'image/png') },
      'f-orphan': { id: 'f-orphan', mimeType: 'image/png', dataURL: toDataUrl(Buffer.from('orphan-bytes'), 'image/png') },
    },
  }

  // Live save preserves soft-deleted undo file while immediately dropping true orphan.
  const livePruned = pruneOrphanFiles(scene, { includeDeletedElements: true })
  assert.equal(livePruned.removedCount, 1)
  assert.ok(livePruned.scene.files['f-undo'])
  assert.equal(livePruned.scene.files['f-orphan'], undefined)

  // Explicit cleanup drops stale deleted elements and their files.
  const deepPruned = pruneOrphanFiles(scene, { includeDeletedElements: false })
  assert.equal(deepPruned.removedCount, 2)
  assert.equal(deepPruned.scene.files['f-undo'], undefined)
  assert.equal(deepPruned.scene.elements.length, 2)

  // Deduplication collapses identical inline blobs and repoints elements.
  const deduped = deduplicateSceneFiles(deepPruned.scene)
  assert.equal(deduped.deduplicatedCount, 1)
  assert.equal(Object.keys(deduped.scene.files).length, 1)
  assert.equal(deduped.scene.elements[0].fileId, deduped.scene.elements[1].fileId)
})

test('folder-wide GC protects cross-canvas and originalAssetPath references and respects grace window', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-assets-gc-'))
  try {
    const a = await writeSidecarAsset(dir, Buffer.from('asset-a'), 'image/png')
    const orig = await writeSidecarAsset(dir, Buffer.from('asset-orig'), 'image/png')
    const disp = await writeSidecarAsset(dir, Buffer.from('asset-disp'), 'image/webp', { hashOverride: orig.hash, suffix: 'disp' })
    const stale = await writeSidecarAsset(dir, Buffer.from('asset-stale'), 'image/png')

    const c1 = join(dir, 'one.excalidraw')
    const c2 = join(dir, 'two.excalidraw')
    await writeFile(c1, JSON.stringify({ files: { f1: { assetPath: a.assetPath } } }))
    await writeFile(c2, JSON.stringify({ files: { f2: { assetPath: disp.assetPath, originalAssetPath: orig.assetPath } } }))
    const readScene = async p => JSON.parse(await readFile(p, 'utf8'))

    // Within 10-minute grace window: nothing deleted yet.
    const safeRun = await gcSidecarAssets(dir, [c1, c2], readScene, { force: false })
    assert.equal(safeRun.aborted, false)
    assert.equal(safeRun.removedAssets, 0)

    // Forced GC deletes ONLY `stale`, keeping `a`, `disp`, and `orig`.
    const forced = await gcSidecarAssets(dir, [c1, c2], readScene, { force: true })
    assert.equal(forced.aborted, false)
    assert.equal(forced.removedAssets, 1)
    assert.equal(forced.keptAssets, 3)
    assert.ok(await readSidecarAsset(dir, a.assetPath))
    assert.ok(await readSidecarAsset(dir, orig.assetPath))
    assert.ok(await readSidecarAsset(dir, disp.assetPath))
    assert.equal(await readSidecarAsset(dir, stale.assetPath), null)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('fitDimensions clamps only images exceeding maxDimension while preserving aspect ratio', () => {
  assert.deepEqual(fitDimensions(1200, 800, 0), { width: 1200, height: 800, resized: false })
  assert.deepEqual(fitDimensions(1200, 800, 2048), { width: 1200, height: 800, resized: false })
  assert.deepEqual(fitDimensions(4000, 2000, 2048), { width: 2048, height: 1024, resized: true })
  assert.deepEqual(fitDimensions(1500, 3000, 1600), { width: 800, height: 1600, resized: true })
})
