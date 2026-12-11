import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DECOMPOSE_MAX_LAYERS,
  buildDecomposePrompt,
  buildDecomposeRequest,
  buildSegmentPrompt,
  buildSegmentRequest,
  decomposeImage,
  imagesFromInteraction,
  segmentImage,
} from '../src/host/image-generator.js'

const layers = [
  { label: 'L1 背景板', description: 'the clean, fully inpainted café facade and street with every person, chair and prop removed' },
  { label: 'L2 树木与街景', description: 'the large tree, the parked bicycles and the potted plants on a transparent background' },
  { label: 'L3 人物主体', description: 'the seated woman holding an iced coffee on a transparent background' },
  { label: 'L4 前景木桌', description: 'the wooden table with the open book, water glass and saucer on a transparent background' },
]

test('the instruction names the exact failure per-layer generation produced', () => {
  const prompt = buildDecomposePrompt({ layers })
  // The model's reference prompt pins coordinates and forbids re-composition;
  // without these two clauses every layer came back enlarged and re-centred.
  assert.match(prompt, /EXACT original pixel coordinates and scale/)
  assert.match(prompt, /do not re-center, enlarge, or crop/)
  assert.match(prompt, /full-canvas/)
})

test('the instruction lists every described layer in order, starting at (1)', () => {
  const prompt = buildDecomposePrompt({ layers })
  for (const [index, layer] of layers.entries()) {
    const marker = `(${index + 1}) ${layer.description}`
    assert.ok(prompt.includes(marker), `missing ${marker}`)
  }
  assert.ok(prompt.indexOf('(1)') < prompt.indexOf('(2)'))
})

test('it states layer 1 is the opaque plate and the rest are transparent', () => {
  const prompt = buildDecomposePrompt({ layers })
  assert.match(prompt, /Layer 1 is the opaque inpainted background/)
  assert.match(prompt, /transparent RGBA canvas/)
  // Partial alpha matters for glass and foliage; the docs call this out.
  assert.match(prompt, /partial alpha/)
})

test('a custom intro replaces the default lead-in', () => {
  const prompt = buildDecomposePrompt({ layers, intro: 'Split this studio photo into 4 registered layers' })
  assert.ok(prompt.startsWith('Split this studio photo into 4 registered layers,'))
  assert.match(prompt, /do not re-center, enlarge, or crop/)
})

test('the request body matches the Interactions API contract', () => {
  const body = buildDecomposeRequest({ aspectRatio: '1:1', imageSize: '2K' })
  assert.deepEqual(body.generation_config, { thinking_level: 'high' })
  assert.equal(body.response_format.type, 'image')
  // Transparency is per layer here, so the request must NOT force a transparent
  // background: that would blank the opaque layer 0.
  assert.equal(body.response_format.background, undefined)
  assert.equal(body.response_format.mime_type, 'image/png')
  assert.equal(body.response_format.aspect_ratio, '1:1')
  assert.equal(body.response_format.image_size, '2K')
})

test('the layer ceiling matches what the model supports', () => {
  assert.equal(DECOMPOSE_MAX_LAYERS, 6)
})

test('images are collected in z order and text parts are ignored', () => {
  const one = Buffer.from('layer-one').toString('base64')
  const two = Buffer.from('layer-two').toString('base64')
  const payload = {
    steps: [
      { type: 'thinking', content: [{ type: 'text', text: 'planning the layers' }] },
      {
        type: 'model_output',
        content: [
          { type: 'text', text: 'here are your layers' },
          { type: 'image', mime_type: 'image/png', data: one },
          { type: 'image', mime_type: 'image/png', data: two },
        ],
      },
    ],
  }
  const images = imagesFromInteraction(payload)
  assert.equal(images.length, 2)
  assert.equal(images[0].bytes.toString(), 'layer-one')
  assert.equal(images[0].mimeType, 'image/png')
  assert.equal(images[1].bytes.toString(), 'layer-two')
})

test('a response without images yields an empty list instead of throwing', () => {
  assert.deepEqual(imagesFromInteraction({ steps: [] }), [])
  assert.deepEqual(imagesFromInteraction({}), [])
  // A part with empty data is not an image.
  assert.deepEqual(imagesFromInteraction({ steps: [{ type: 'model_output', content: [{ type: 'image', data: '' }] }] }), [])
})

// The guards run before any network call, so these stay offline.

test('decomposition refuses a backend that cannot decompose', async () => {
  const result = await decomposeImage({
    backend: { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-image-1', apiKey: 'k' },
    layers: [{ description: 'a' }, { description: 'b' }, { description: 'c' }],
    references: [{ bytes: Buffer.from('x'), mimeType: 'image/png' }],
  })
  assert.equal(result.ok, false)
  assert.equal(result.status, 400)
  assert.match(result.error, /Gemini Nano Banana 3/)
})

test('decomposition refuses fewer than three or more than six layers', async () => {
  const backend = { provider: 'gemini', baseUrl: 'https://example.invalid/v1beta', model: 'gemini-nano-banana-3', apiKey: 'k' }
  const references = [{ bytes: Buffer.from('x'), mimeType: 'image/png' }]

  const tooFew = await decomposeImage({ backend, layers: [{ description: 'a' }, { description: 'b' }], references })
  assert.equal(tooFew.ok, false)
  assert.match(tooFew.error, /3-6 layers/)

  const tooMany = await decomposeImage({
    backend,
    layers: Array.from({ length: 7 }, (_v, index) => ({ description: `layer ${index}` })),
    references,
  })
  assert.equal(tooMany.ok, false)
  assert.match(tooMany.error, /3-6 layers/)
})

test('decomposition refuses to run without a reference image', async () => {
  const backend = { provider: 'gemini', baseUrl: 'https://example.invalid/v1beta', model: 'gemini-nano-banana-3', apiKey: 'k' }
  const result = await decomposeImage({
    backend,
    layers: [{ description: 'a' }, { description: 'b' }, { description: 'c' }],
    references: [],
  })
  assert.equal(result.ok, false)
  assert.match(result.error, /needs a reference image/)
})

// Segmentation keeps the source pixels, so it is the mode that survives stacking.

test('the segmentation instruction pins the object to its original canvas position', () => {
  const prompt = buildSegmentPrompt({ description: 'the wooden table with the open book' })
  assert.ok(prompt.startsWith('Segment and extract only the wooden table with the open book'))
  // These three clauses are what decomposition lacked.
  assert.match(prompt, /original canvas position, scale, lighting, and edge detail/)
  assert.match(prompt, /transparent background/)
  assert.match(prompt, /Remove every other object/)
})

test('a missing description degrades to a generic subject instead of "only"', () => {
  const prompt = buildSegmentPrompt({})
  assert.ok(prompt.startsWith('Segment and extract only the requested subject'))
})

test('the segmentation request forces a transparent PNG background', () => {
  const body = buildSegmentRequest({ aspectRatio: '1:1', imageSize: '2K' })
  assert.equal(body.response_format.background, 'transparent')
  assert.equal(body.response_format.mime_type, 'image/png')
  assert.equal(body.response_format.type, 'image')
  assert.equal(body.generation_config.thinking_level, 'high')
})

test('segmentation refuses a backend that cannot segment', async () => {
  const result = await segmentImage({
    backend: { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-image-1', apiKey: 'k' },
    description: 'a table',
    references: [{ bytes: Buffer.from('x'), mimeType: 'image/png' }],
  })
  assert.equal(result.ok, false)
  assert.equal(result.status, 400)
  assert.match(result.error, /Gemini Nano Banana 3/)
})

test('segmentation refuses to run without a reference image', async () => {
  const backend = { provider: 'gemini', baseUrl: 'https://example.invalid/v1beta', model: 'gemini-nano-banana-3', apiKey: 'k' }
  const result = await segmentImage({ backend, description: 'a table', references: [] })
  assert.equal(result.ok, false)
  assert.match(result.error, /needs a reference image/)
})
