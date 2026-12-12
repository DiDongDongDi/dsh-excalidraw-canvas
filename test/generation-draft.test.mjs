import assert from 'node:assert/strict'
import test from 'node:test'
import { generationJob, newDraft, resolutionOptions } from '../src/client/generation-draft.js'

const gemini = { effectiveModel:'gemini-nano-banana-3', effectiveProvider:'gemini', effectiveProfile:'default' }
const target = { path:'demo.excalidraw' }
const image = { elementId:'source', url:'data:image/png;base64,IGNhbnZhcw==' }
const file = { url:'data:image/webp;base64,Zm9v', name:'example.webp' }

test('dock keeps references ordered, anchors at canvas images and excludes local preview data', () => {
  const draft = { ...newDraft(), refs:[file, image], prompt:'  make a poster ', size:'2K', ratio:'4:5' }
  const job = generationJob(draft, gemini, target, 'session')
  assert.deepEqual(job.payload, {
    ...target, session:'session', prompt:'make a poster', placement:'row', aspectRatio:'4:5',
    imageSize:'2K', transparent:false, reference:[{ mimeType:'image/webp', dataBase64:'Zm9v' }, { elementId:'source' }],
  })
  assert.deepEqual(job.targetIds, ['source'])
  assert.equal(job.anchor, 'beside')
  assert.deepEqual(job.editPreset, draft)
  assert.equal(newDraft().refs.length, 0)
})

test('resolution is opt-in and an incompatible switch drops the previous tier', () => {
  const draft = { ...newDraft(), prompt:'lake' }
  assert.deepEqual(resolutionOptions(gemini, 'single'), ['1K','2K','4K'])
  assert.ok(!('imageSize' in generationJob(draft,gemini,target).payload))
  assert.deepEqual(resolutionOptions({ ...gemini, effectiveModel:'gemini-2.5-flash-image' },'single'), [])
  const other = { ...gemini, effectiveProvider:'openai', isPinned:true }
  const { payload } = generationJob({ ...draft, profile:'other', size:'4K' },other,target)
  assert.equal(payload.profile, 'other')
  assert.ok(!('imageSize' in payload))
  assert.equal(generationJob({ ...draft, profile:'deleted' },gemini,target).payload.profile, undefined)
})

test('the editable and transparent outputs keep their own settings and gallery provenance', () => {
  const record = { id:'example' }
  const draft = { ...newDraft(), prompt:'card', preset:{ record }, size:'4K', includePreview:true }
  const svg = generationJob({ ...draft, mode:'svg' },gemini,target)
  assert.equal(svg.payload.mode,'svg_layering')
  assert.equal(svg.payload.includePreview,true)
  assert.ok(!('transparent' in svg.payload))
  assert.ok(!('imageSize' in svg.payload))
  const alpha = generationJob({ ...draft, mode:'transparent' },gemini,target)
  assert.equal(alpha.mode,'single')
  assert.equal(alpha.payload.transparent,true)
  assert.deepEqual(alpha.payload.galleryCase,record)
  assert.equal(alpha.payload.imageSize,'4K')
  assert.ok(!('includePreview' in alpha.payload))
})

test('custom layers retain the original and composite frames and per-layer prompts', () => {
  const draft = { ...newDraft(), prompt:'sky: Clouds\n\nTree', mode:'layers', refs:[image] }
  const { payload, layerCount } = generationJob(draft,gemini,target)
  assert.equal(layerCount,2)
  assert.equal(payload.placement,'frames')
  assert.equal(payload.includeOriginal,true)
  assert.equal(payload.includeComposite,true)
  assert.deepEqual(payload.items.map(i => [i.layerId,i.prompt,i.transparent]),[['sky','Clouds',false],['L2','Tree',true]])
})
