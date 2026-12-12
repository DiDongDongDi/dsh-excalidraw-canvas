import assert from 'node:assert/strict'
import test from 'node:test'
import { blankPng } from '../src/host/excalidraw-image.js'
import { generateOneImage } from '../src/host/image-generator.js'
import { DEFAULT_MODELS, DEFAULT_BASE_URLS } from '../src/host/image-settings.js'

const backend = {
  provider: 'openai', baseUrl: DEFAULT_BASE_URLS.openai, model: DEFAULT_MODELS.openai, apiKey: 'offline-test',
}
const png = Buffer.from(blankPng())

// Capture the actual serialized request, including the multipart boundary and repeated keys.
function mockImages(t) {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(new Request(url, options))
    return Response.json({ data: [{ b64_json: png.toString('base64') }] })
  })
  return requests
}

test('OpenAI Images generation requests a transparent PNG and decodes b64_json', async t => {
  const requests = mockImages(t)
  const item = { prompt: '玻璃风铃', aspectRatio: '3:4', quality: 'medium', transparent: true }
  const result = await generateOneImage({ backend, item })
  assert.equal(result.ok, true, result.error)
  assert.equal(result.mimeType, 'image/png')
  assert.deepEqual(result.bytes, png)
  assert.equal(requests.length, 1)
  const [req] = requests
  assert.equal(req.method, 'POST')
  assert.equal(req.url, 'https://api.openai.com/v1/images/generations')
  assert.equal(req.headers.get('authorization'), 'Bearer offline-test')
  assert.equal(req.headers.get('content-type'), 'application/json')
  assert.deepEqual(await req.json(), {
    model: 'gpt-image-2.6-flare', prompt: item.prompt, quality: 'medium', size: '1008x1344', background: 'transparent',
  })
})

test('GPT Image 2 preserves canvas ratios, explicit sizes win and legacy gateways keep standard sizes', async t => {
  const requests = mockImages(t)
  for (const [model, aspectRatio, expected, size] of [
    ['gpt-image-2', '16:9', '1536x864'],
    ['gpt-image-2-2026-04-21', '9:16', '864x1536'],
    ['gpt-image-2.5-flare', '4:3', '1344x1008'],
    ['gpt-image-2.6-sunburst', '4:5', '1024x1280'],
    ['gpt-image-2.6-flare', '5:4', '1280x1024'],
    ['gpt-image-2.6-flare', '16:9', '2560x1440', '2560x1440'],
    ['gpt-image-2.6-flare', '1:1', '1024x1024'],
    ['gpt-image-1.5', '16:9', '1536x1024'],
    ['custom', '3:4', '1024x1536'],
  ]) {
    const item = { prompt: 'banner', aspectRatio, size }
    const result = await generateOneImage({ backend: { ...backend, model }, item })
    assert.equal(result.ok, true, result.error)
    assert.deepEqual(await requests.shift().json(), { model, prompt: item.prompt, size: expected })
  }
})

test('OpenAI image edits send one file or an ordered array of files as multipart', async t => {
  const requests = mockImages(t)
  const refs = [{ mimeType: 'image/png', bytes: png }, { mimeType: 'image/jpeg', bytes: Buffer.from([255, 216, 255, 217]) }]
  for (const count of [1, 2]) {
    const item = { prompt: '改价', aspectRatio: '4:5', quality: 'medium', transparent: true }
    const references = refs.slice(0, count)
    const result = await generateOneImage({ backend, item, references })
    assert.equal(result.ok, true, result.error)
    assert.deepEqual(result.bytes, png)
    const req = requests.shift()
    assert.equal(req.url, 'https://api.openai.com/v1/images/edits')
    assert.equal(req.method, 'POST')
    assert.equal(req.headers.get('authorization'), 'Bearer offline-test')
    assert.match(req.headers.get('content-type'), /^multipart\/form-data; boundary=/)
    const form = await req.formData()
    const key = count === 1 ? 'image' : 'image[]'
    const files = form.getAll(key)
    form.delete(key)
    assert.deepEqual(Object.fromEntries(form), {
      model: backend.model, prompt: item.prompt, size: '1024x1280', quality: 'medium', background: 'transparent',
    })
    assert.equal(files.length, count)
    for (const [index, file] of files.entries()) {
      assert.equal(file.type, references[index].mimeType)
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), references[index].bytes)
    }
  }
})
