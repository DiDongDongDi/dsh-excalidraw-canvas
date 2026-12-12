import assert from 'node:assert/strict'
import test from 'node:test'
import { generateOneImage } from '../src/host/image-generator.js'
import { generationJob, newDraft } from '../src/client/generation-draft.js'
import { gifBox } from '../src/client/gif-playback.js'
import { gifInfo } from '../src/host/gif-info.js'
import { gifReferenceRatio, gifSize, supportsGif } from '../src/shared/gif.js'
import { ratios } from '../src/client/gallery-models.js'

const backend = { provider:'openai', model:'gpt-image-2.6-flare', baseUrl:'https://mock.invalid/v1', apiKey:'fake' }
const sample = 'R0lGODlhAQABAIAAAAAAAP///yH5BAAAAAAALAAAAAABAAEAAAIBRAA7'
const response = () => Response.json({ data:[{ b64_json:sample }] })

test('GIF draft keeps references and timing across retries, then returns to ordinary stills', () => {
  const selector = { effectiveProvider:backend.provider, effectiveModel:backend.model, isPinned:true }
  const draft = { ...newDraft(), prompt:'wave', mode:'gif', ratio:'16:9', profile:'motion', frameCount:8,
    frameDurationMs:160, refs:[{ elementId:'source' }], size:'4K' }
  const job = generationJob(draft, selector, { name:'sample' })
  assert.equal(job.mode,'gif')
  assert.equal(job.anchor,'beside')
  assert.deepEqual(job.payload.reference,[{ elementId:'source' }])
  assert.equal(job.payload.profile,'motion')
  assert.equal(job.payload.transparent,false)
  assert.equal(job.payload.outputFormat,'gif')
  assert.equal(job.payload.frameCount,8)
  assert.equal(job.payload.frameDurationMs,160)
  assert.equal(job.payload.imageSize,undefined)
  const still = generationJob({ ...job.editPreset, mode:'single' },selector,{ name:'sample' })
  assert.equal(still.payload.outputFormat,undefined)
  assert.equal(still.payload.frameDurationMs,undefined)
  assert.equal(still.payload.frameCount,undefined)
})

test('GIF generation sends JSON and editing sends multipart with the same frame controls', async t => {
  const send = t.mock.method(globalThis, 'fetch', async () => response())
  const item = { outputFormat:'gif', prompt:'wave' }
  const made = await generateOneImage({ backend, item })
  assert.equal(made.mimeType,'image/gif')
  assert.deepEqual(made.bytes,Buffer.from(sample,'base64'))
  const [url,init] = send.mock.calls[0].arguments
  assert.equal(url,backend.baseUrl+'/images/generations')
  assert.deepEqual(JSON.parse(init.body),{ model:backend.model,prompt:'wave',size:'512x512',
    output_format:'gif',frame_count:9,frame_duration_ms:200 })
  const edited = await generateOneImage({ backend, item:{ ...item, aspectRatio:'16:9', frameCount:8, frameDurationMs:160 },
    references:[{ mimeType:'image/png', bytes:Buffer.from('still') }] })
  assert.equal(edited.ok,true)
  const [path,{ body }] = send.mock.calls[1].arguments
  assert.equal(path,backend.baseUrl+'/images/edits')
  assert.equal(body.get('output_format'),'gif')
  assert.equal(body.get('frame_count'),'8')
  assert.equal(body.get('frame_duration_ms'),'160')
  assert.equal(body.get('size'),'768x432')
  assert.equal(body.get('image').type,'image/png')
  assert.equal(body.has('background'),false)
})

test('GIF rejects incompatible requests before sending and rejects a still response', async t => {
  const send = t.mock.method(globalThis,'fetch',async () => Response.json({data:[{b64_json:'iVBORw0KGgo='}]}))
  const item = { outputFormat:'gif', prompt:'wave' }
  for (const changes of [{ transparent:true },{ frameCount:1 },{ frameCount:17 },{ frameCount:2.5 },
    { frameDurationMs:0 },{ frameDurationMs:2001 },{ aspectRatio:'9:1' }]) {
    assert.equal((await generateOneImage({backend,item:{...item,...changes}})).status,400)
  }
  for (const changes of [{ provider:'gemini' },{ model:'gpt-image-2.5-flare' }]) {
    assert.equal((await generateOneImage({backend:{...backend,...changes},item})).status,400)
  }
  assert.ok(supportsGif('openai','gpt-image-2.6-sunburst'))
  assert.equal(send.mock.callCount(),0)
  assert.equal((await generateOneImage({backend,item})).status,502)
})

test('GIF presets match the ratios offered by the dock and align with the 16px grid', () => {
  for (const ratio of ratios) {
    const [w,h] = gifSize(ratio).split('x').map(Number)
    const [x,y] = ratio.split(':').map(Number)
    assert.equal(w*y,h*x)
    assert.equal(w%16+h%16,0)
  }
})

test('GIF hover follows zoom, pan and rotation, respects frame clipping and culls offscreen images', () => {
  const state = { zoom:{ value:2 }, scrollX:-10, scrollY:5, width:640, height:480 }
  const el = { x:60, y:20, width:100, height:50 }
  const box = gifBox(el,state)
  assert.deepEqual([box.x,box.y,box.w,box.h],[100,50,200,100])
  assert.ok(box.contains(110,60))
  assert.ok(!gifBox({ ...el, angle:Math.PI/2 },state).contains(110,60))
  const clipped = gifBox(el,state,{x:100,y:30,width:50,height:40})
  assert.ok(!clipped.contains(110,60))
  assert.ok(clipped.contains(200,80))
  assert.equal(gifBox({...el,x:900},state),null)
})

test('legacy host image keys are repaired without reordering, valid scenes stay untouched', async () => {
  const { repairSceneOrder, indexKey } = await import('../src/shared/scene-order.js')
  const legacy = [{ id:'first', index:'a0000' },{ id:'second', index:'a0001' }]
  const next = repairSceneOrder(legacy)
  assert.deepEqual(next.map(el => el.id), ['first','second'])
  assert.deepEqual(next.map(el => el.index), ['d0000','d0001'])
  assert.equal(legacy[0].index,'a0000')
  assert.equal(repairSceneOrder(next),next)
  assert.ok(indexKey(61) < indexKey(62))
})

test('GIF edits can infer supported ratios from scaled single-image references', () => {
  assert.equal(gifReferenceRatio({ width: 1536, height: 864 }), '16:9')
  assert.equal(gifReferenceRatio({ width: 650, height: 366 }), '16:9')
  assert.equal(gifReferenceRatio({ width: 432, height: 768 }), '9:16')
  assert.equal(gifReferenceRatio({ width: 320, height: 320 }), '1:1')
  assert.equal(gifReferenceRatio({ width: 320, height: 100 }), undefined)
  assert.equal(gifReferenceRatio(), undefined)
})

test('actual GIF timing and loops come from blocks, not request parameters or compressed markers', () => {
  const still = Buffer.from(sample, 'base64')
  assert.deepEqual(gifInfo(still), { frames: 1, durationMs: 0, loops: undefined })
  const frame = Buffer.from(still.subarray(19, -1))
  frame.writeUInt16LE(10, 4) // 100 ms in the graphic control extension
  const animation = Buffer.concat([
    still.subarray(0, 19),
    Buffer.from('21ff0b4e45545343415045322e300301000000', 'hex'),
    Buffer.from([0x21, 0xfe, 3, 0x2c, 0x3b, 0x21, 0]),
    frame, frame, Buffer.from([0x3b]),
  ])
  assert.deepEqual(gifInfo(animation), { frames: 2, durationMs: 200, loops: 0 })
  for (let end = 0; end < animation.length; end++) {
    assert.equal(gifInfo(animation.subarray(0, end)), undefined)
  }
})
