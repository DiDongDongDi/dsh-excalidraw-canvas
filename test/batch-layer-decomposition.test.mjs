import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'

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

test('batch layer decomposition enforces concurrency cap <= 3, builds Original + Layer Frames + Composite, and writes layers/ + prompts.json', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-batch-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-batch-'))
  const samplePngB64 = blankPng().toString('base64')

  let inFlight = 0
  let peakInFlight = 0
  let totalCalls = 0
  const server = createServer(async (req, res) => {
    inFlight += 1
    peakInFlight = Math.max(peakInFlight, inFlight)
    totalCalls += 1
    for await (const _chunk of req) { /* drain */ }
    await new Promise(resolve => setTimeout(resolve, 45))
    inFlight -= 1
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: samplePngB64 } }] } }],
    }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  try {
    await withEnv({ DSH_HOME: dshHome }, async () => {
      await mkdir(join(dshHome, 'excalidraw-canvas'), { recursive: true })
      await writeFile(join(dshHome, 'excalidraw-canvas', 'image-settings.json'), JSON.stringify({
        provider: 'gemini',
        baseUrl: `http://127.0.0.1:${port}/v1beta`,
        model: 'gemini-2.5-flash-image',
        apiKey: 'batch-key',
      }))

      const refFile = join(workspace, 'source.png')
      await writeFile(refFile, blankPng())

      const tools = await bootPlugin(workspace)
      const gen = tools.get('excalidraw_generate_image')
      const res = await gen.execute({
        name: 'parallax-scene',
        reference: { path: refFile },
        placement: 'frames',
        includeOriginal: true,
        includeComposite: true,
        exportDir: '25d-tasks/demo',
        items: [
          { layerId: 'L1', label: 'L1 · Sky', role: 'background', z: 5, prompt: 'opaque sky plate', transparent: false },
          { layerId: 'L2', label: 'L2 · Hills', role: 'midground', z: 4, prompt: 'hills rgba', transparent: true },
          { layerId: 'L3', label: 'L3 · Trees', role: 'midground', z: 3, prompt: 'trees rgba', transparent: true },
          { layerId: 'L4', label: 'L4 · Hero', role: 'subject', z: 2, prompt: 'hero rgba', transparent: true },
          { layerId: 'L5', label: 'L5 · Petals', role: 'foreground', z: 1, prompt: 'petals rgba', transparent: true },
        ],
      }, {})

      assert.equal(res.applied, true, res.summary)
      assert.equal(totalCalls, 5)
      assert.ok(peakInFlight >= 2 && peakInFlight <= 3, `expected peak concurrency in [2, 3], got ${peakInFlight}`)
      assert.equal(res.placed.length, 5)
      assert.equal(res.failed.length, 0)

      // Canvas has Original + L1..L5 + Composite = 7 Layer Frames, and only 6 unique files (Original + L1..L5).
      const doc = JSON.parse(await readFile(join(workspace, 'excalidraw', 'parallax-scene.excalidraw'), 'utf8'))
      const live = doc.elements.filter(e => !e.isDeleted)
      const frames = live.filter(e => e.type === 'frame')
      assert.equal(frames.length, 7)
      assert.equal(frames[0].name, 'Original')
      assert.equal(frames[6].name, 'Composite')
      assert.equal(Object.keys(doc.files).length, 6)

      // Composite frame stacks L1..L5 (excluding Original).
      const compositeImages = live.filter(e => e.type === 'image' && e.frameId === frames[6].id)
      assert.equal(compositeImages.length, 5)

      // Exported banana3-25d-parallax compatible artifacts exist on disk.
      for (const id of ['L1', 'L2', 'L3', 'L4', 'L5']) {
        const info = await stat(join(workspace, '25d-tasks', 'demo', 'layers', `${id}.png`))
        assert.ok(info.size > 20)
      }
      const promptsJson = JSON.parse(await readFile(join(workspace, '25d-tasks', 'demo', 'prompts.json'), 'utf8'))
      assert.equal(promptsJson.layers.length, 5)
      assert.equal(promptsJson.layers[0].id, 'L1')
      assert.equal(promptsJson.layers[4].z, 1)
    })
  } finally {
    server.close()
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})

test('HTTP 429 triggers immediate fail-fast halting remaining chunks while keeping completed layers on Canvas', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-429-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-429-'))
  const samplePngB64 = blankPng().toString('base64')

  const seenPrompts = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const prompt = body.contents?.[0]?.parts?.find(p => typeof p.text === 'string')?.text ?? ''
    seenPrompts.push(prompt)
    if (prompt.includes('FAIL_429')) {
      res.writeHead(429, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'RESOURCE_EXHAUSTED' } }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: samplePngB64 } }] } }],
    }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  try {
    await withEnv({ DSH_HOME: dshHome }, async () => {
      await mkdir(join(dshHome, 'excalidraw-canvas'), { recursive: true })
      await writeFile(join(dshHome, 'excalidraw-canvas', 'image-settings.json'), JSON.stringify({
        provider: 'gemini',
        baseUrl: `http://127.0.0.1:${port}/v1beta`,
        model: 'gemini-2.5-flash-image',
        apiKey: 'rl-key',
      }))

      const tools = await bootPlugin(workspace)
      const gen = tools.get('excalidraw_generate_image')
      const res = await gen.execute({
        name: 'partial-layers',
        placement: 'frames',
        exportDir: '25d-tasks/partial',
        items: [
          { layerId: 'L1', prompt: 'layer 1 ok' },
          { layerId: 'L2', prompt: 'layer 2 FAIL_429' },
          { layerId: 'L3', prompt: 'layer 3 ok' },
          { layerId: 'L4', prompt: 'layer 4 must not run' },
          { layerId: 'L5', prompt: 'layer 5 must not run' },
        ],
      }, {})

      // Batch 2 (L4, L5) must NEVER have been dispatched!
      assert.equal(seenPrompts.length, 3, `expected fail-fast after batch 1, saw ${seenPrompts.length} calls`)
      assert.equal(seenPrompts.some(p => p.includes('layer 4')), false)
      assert.equal(seenPrompts.some(p => p.includes('layer 5')), false)

      // L1 and L3 succeeded and landed on the Canvas and in exportDir/layers/.
      assert.equal(res.applied, true)
      assert.equal(res.placed.length, 2)
      assert.deepEqual(res.placed.map(p => p.layerId), ['L1', 'L3'])
      assert.equal(res.failed.length, 3) // L2 failed (429), L4 & L5 skipped due to rate limit
      assert.equal(res.failed[0].layerId, 'L2')
      assert.equal(res.failed[0].status, 429)
      assert.match(res.failed[1].error, /rate limit|skipped/i)
      assert.match(res.failed[2].error, /rate limit|skipped/i)

      // Verify L1 and L3 persisted on disk.
      const doc = JSON.parse(await readFile(join(workspace, 'excalidraw', 'partial-layers.excalidraw'), 'utf8'))
      const liveImages = doc.elements.filter(e => e.type === 'image' && !e.isDeleted)
      assert.ok(liveImages.length >= 2)
      await stat(join(workspace, '25d-tasks', 'partial', 'layers', 'L1.png'))
      await stat(join(workspace, '25d-tasks', 'partial', 'layers', 'L3.png'))
    })
  } finally {
    server.close()
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})
