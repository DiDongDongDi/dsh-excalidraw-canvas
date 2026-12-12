import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'
import { saveImageConfig } from '../src/host/image-settings.js'

async function loadSkills(workspace) {
  let provider
  const tools = new Map()
  await apply({
    get(key) { if (key === 'workingDirectory') return { defaultDirectory: workspace } },
    effect(fn) { return fn() },
    inject(keys, mount) {
      if (keys.includes('skills')) mount({ skills: { registerProvider(factory) { provider = factory() } } })
    },
    tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
  }, { directory: 'excalidraw', openOnDraw: false })
  const skills = new Map()
  for (const entry of await provider.list()) skills.set(entry.name, await provider.get(entry))
  return { design: skills.get('excalidraw-design'), diagrams: skills.get('excalidraw-diagrams'), tools }
}

async function loadGuide(skill, path) {
  const raw = await readFile(skill.path, 'utf8')
  const [, header, body] = raw.split(/^---\r?$/m)
  for (const key of ['name', 'description', 'whenToUse']) {
    assert.ok(skill[key])
    assert.ok(header.split(/\r?\n/).includes(key + ': ' + skill[key]))
  }
  assert.equal(skill.content, body.trim())
  assert.ok(skill.content.includes('](' + path + ')'))
  return readFile(join(skill.resourceBase.path, path), 'utf8')
}

test('each catalog entry resolves its own guide and the skills cover the registered tools', async () => {
  const { design, diagrams, tools } = await loadSkills()
  const layers = await loadGuide(design, 'references/layers.md')
  const guide = await loadGuide(diagrams, 'references/diagrams.md')
  for (const name of tools.keys()) {
    assert.ok(design.content.includes(name) || diagrams.content.includes(name), name)
  }
  for (const mode of tools.get('excalidraw_generate_image').parameters.properties.mode.enum) {
    assert.ok(design.content.includes('`' + mode + '`'), mode)
  }
  for (const layout of tools.get('excalidraw_draw').parameters.properties.layout.enum) {
    assert.ok(guide.includes(layout), layout)
  }
  // Preserve the observed geometry and payload failures in the detailed guide.
  assert.match(layers, /1\.45x|1\.45×/)
  assert.match(layers, /rotated/)
  assert.match(layers, /36 MB/)
  assert.match(layers, /exportDir/)
  const samples = [...layers.matchAll(/```jsonc\n([\s\S]+?)\n +```/g)].map(m => JSON.parse(m[1]))
  const [cutouts, poster] = samples
  assert.ok(layers.indexOf('Plate first') >= 0 && layers.indexOf('Plate first') < layers.indexOf('"mode": "segment"'))
  assert.equal(cutouts.mode, 'segment')
  assert.ok(cutouts.items.length > 1 && cutouts.items.every(item => item.description))
  assert.equal(poster.layout, 'layered_frame')
  assert.ok(poster.texts.every(text => poster.images[0].z < text.z && text.z < poster.images[1].z))
})

test('run the skill examples against tool-only DSH with named Banana and GIF profiles', async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-design-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = join(workspace, 'home')
  t.after(async () => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(workspace, { recursive: true, force: true })
  })
  const { design: skill, tools } = await loadSkills(workspace)
  const read = tools.get('excalidraw_read')
  const generate = tools.get('excalidraw_generate_image')
  const [night, loop] = [...skill.content.matchAll(/```json\n([\s\S]+?)\n```/g)].map(m => JSON.parse(m[1]))
  await saveImageConfig({ provider: 'gemini', profileName: 'studio', model: 'gemini-nano-banana-3',
    baseUrl: 'https://studio.invalid/v1beta', apiKey: 'private-studio', activate: true })
  await saveImageConfig({ provider: 'openai', profileName: 'motion', model: 'gpt-image-2.6-flare',
    baseUrl: 'https://motion.invalid/v1', apiKey: 'private-motion' })
  const listed = await read.execute({}, {})
  assert.doesNotMatch(JSON.stringify(listed), /private-studio|private-motion|studio\.invalid|motion\.invalid/)
  const profiles = new Map(listed.imageProfiles.map(p => [p.name, p]))
  assert.equal(profiles.get(night.profile).gifModel, false)
  assert.equal(profiles.get(loop.profile).gifModel, true)
  assert.match(read.output.render({}, listed)[0].text, /motion.*GIF/)

  const png = Buffer.from(blankPng())
  const data = png.toString('base64')
  await mkdir(join(workspace, 'photos'))
  await writeFile(join(workspace, 'photos/lighthouse.png'), png)
  await mkdir(join(workspace, 'excalidraw'), { recursive: true })
  await writeFile(join(workspace, 'excalidraw/ocean.excalidraw'), JSON.stringify({
    type: 'excalidraw', version: 2, appState: {},
    elements: [{ id: 'sub-7', type: 'image', fileId: 'src', x: 0, y: 0, width: 100, height: 100 }],
    files: { src: { id: 'src', mimeType: 'image/png', dataURL: 'data:image/png;base64,' + data } },
  }))
  const requests = []
  const gif = 'R0lGODlhAQABAIAAAAAAAP///yH5BAAAAAAALAAAAAABAAEAAAIBRAA7'
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(new Request(url, options))
    if (requests.length === 1) return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data } }] } }] })
    return Response.json({ data: [{ b64_json: gif }] })
  })
  const still = await generate.execute(night, {})
  assert.ok(still.applied, still.summary)
  assert.equal(requests[0].url, 'https://studio.invalid/v1beta/models/gemini-nano-banana-3:generateContent')
  const parts = (await requests[0].json()).contents[0].parts
  assert.equal(parts.find(part => part.inlineData).inlineData.data, data)
  for (const overrides of [{ reference: 'selection' }, { profile: 'studio' }, { profile: 'missing' }]) {
    const result = await generate.execute({ ...loop, ...overrides }, {})
    assert.equal(result.applied, false)
    assert.equal(requests.length, 1)
  }
  const animation = await generate.execute(loop, {})
  assert.ok(animation.applied, animation.summary)
  assert.equal(requests.length, 2)
  assert.equal(requests[1].url, 'https://motion.invalid/v1/images/edits')
  const form = await requests[1].formData()
  assert.equal(form.get('output_format'), 'gif')
  assert.deepEqual(Buffer.from(await form.get('image').arrayBuffer()), png)
  assert.deepEqual(await readFile(join(workspace, animation.placed[0].path)), Buffer.from(gif, 'base64'))
})

test('the diagram example creates editable shapes without a panel or an image model', async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-diagrams-'))
  t.after(() => rm(workspace, { recursive: true, force: true }))
  const { diagrams, tools } = await loadSkills(workspace)
  const example = JSON.parse(diagrams.content.match(/```json\n([\s\S]+?)\n```/)[1])
  const drawn = await tools.get('excalidraw_draw').execute(example, {})
  assert.ok(drawn.applied, drawn.summary)
  const scene = JSON.parse(await readFile(join(workspace, 'excalidraw', example.name + '.excalidraw'), 'utf8'))
  const labels = scene.elements.filter(e => e.type === 'text').map(e => e.text)
  assert.deepEqual(labels.sort(), example.nodes.map(n => n.label).sort())
  assert.ok(scene.elements.some(e => e.type === 'arrow' && e.startBinding && e.endBinding))
})
