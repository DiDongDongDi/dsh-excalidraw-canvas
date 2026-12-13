import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bootHttpPlugin, callRoute } from './http-plugin.mjs'
import { galleryPreset, isVerified, NANO, supportsNano } from '../src/client/gallery-models.js'

const base = '/plugins/dsh-excalidraw-canvas/api/'
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'gallery-'))
  const before = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const settings = join(root, 'excalidraw-canvas')
  await mkdir(settings)
  t.after(async () => {
    if (before === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = before
    await rm(root, { recursive: true, force: true })
  })
  function boot(workspace = root, services) {
    const routes = bootHttpPlugin(workspace, services)
    return (body, route = 'gallery') => callRoute(routes, body ? 'POST' : 'GET', base + route, body)
  }
  return { boot, settings, root, call: boot() }
}

test('the bundled Nano Banana 3 catalog offers three offline examples and all attributed prompts', async t => {
  const { call } = await setup(t)
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Offline') })
  const { items } = (await call()).json
  const examples = items.filter(item => item.id.startsWith('official:nb3-'))
  assert.ok(examples.length >= 15)
  const variations = examples.filter(c => c.tags.includes('创意变体'))
  for (const tag of ['上新构图', '卖点排版', '标题穿插']) {
    assert.ok(variations.some(c => c.tags.includes(tag)), tag)
    assert.ok(examples.some(c => c.tags.includes(tag) && !c.tags.includes('创意变体')), tag)
  }
  const offline = []
  for (const item of examples) {
    assert.ok(supportsNano(item) && isVerified(item, NANO), item.id)
    const preset = galleryPreset(item, item, null, new Map())
    assert.equal(preset.text, item.prompt)
    assert.equal(preset.record.id, item.id)
    assert.ok(preset.record.link && preset.record.author)
    const response = await call(null, 'gallery?image=' + encodeURIComponent(preset.picture))
    if (response.status === 200) {
      assert.match(response.headers['content-type'], /^image\//)
      assert.ok(response.raw.length > 0)
      offline.push(item.id)
    }
  }
  assert.deepEqual(offline.sort(), ['official:nb3-coffee-price', 'official:nb3-mist-depth', 'official:nb3-tea-badge'])
})

test('official updates preserve bookmarks, fetch only on demand and reject stale images', async t => {
  const { call, boot } = await setup(t)
  const root = 'https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/'
  const id = 'official:nb3-coffee-price'
  const first = (await call()).json.items.find(c => c.id === id)
  await call({ action:'bookmark', id, value:true })
  const bytes = blankPng()
  const row = { id:'nb3-coffee-price', title:'Updated coffee', prompt:'New prompt',
    image:'images/nb3-coffee-price.jpg', imageRevision:createHash('sha256').update(bytes).digest('hex').slice(0,16) }
  let requests = 0
  let offline = false
  t.mock.method(globalThis,'fetch', async url => {
    if (offline) throw new Error('Offline')
    if (url === root + 'gallery.json') return Response.json({ totalCases:1, cases:[row] })
    if (url === root + row.image) return new Response(++requests === 1 ? Buffer.from('stale') : bytes)
    throw new Error('Other source')
  })
  const next = (await call({ action:'refresh' })).json.items.find(c => c.id === id)
  assert.equal(next.title, row.title)
  assert.notEqual(next.picture, first.picture)
  assert.equal(requests, 0)
  const picture = 'gallery?image=' + encodeURIComponent(next.picture)
  assert.ok((await call(null, picture)).status >= 400)
  assert.deepEqual((await call(null, picture)).raw, bytes)
  offline = true
  const reopen = boot()
  const saved = (await reopen({ action:'refresh' })).json
  assert.equal(saved.items.find(c => c.id === id).picture, next.picture)
  assert.equal(saved.bookmarks[0].id, id)
  assert.deepEqual((await reopen(null, picture)).raw, bytes)
  assert.equal(requests, 2)
})

test('community cases are searchable offline and bookmarks span workspaces without importing images', async t => {
  const { call, root, boot } = await setup(t)
  const { items } = (await call()).json
  const item = items.find(c => c.id === 'community:550')
  assert.equal(item.title, '动漫动作短片设定分镜板')
  assert.match(item.prompt, /black storyboard background\./)
  assert.ok(items.length >= 546)
  assert.equal(new Set(items.map(c => c.id)).size, items.length)
  assert.equal(item.model, undefined)
  assert.match(item.link, /^https:\/\/x\.com\//)
  assert.ok(items.some(c => c.link?.startsWith('https://github.com/')))
  assert.equal((await call({ action: 'bookmark', id: item.id, value: true })).status, 200)
  const other = boot(join(root, 'other'))
  assert.deepEqual((await other()).json.bookmarks.map(b => b.id), [item.id])
  assert.deepEqual((await call(null, 'library')).json.items, [])
  await other({ action: 'bookmark', id: item.id, value: false })
  assert.deepEqual((await call()).json.bookmarks, [])
})

import { createServer } from 'node:http'
import { once } from 'node:events'
import { blankPng } from '../src/host/excalidraw-image.js'

async function server(t, handler) {
  const http = createServer(handler)
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  t.after(() => http.close())
  return 'http://127.0.0.1:' + http.address().port
}
const example = { id: '550', title: 'Studio', prompt: 'studio portrait', image: 'preview.png', featured: true }
const variant = { id: 'ink', target: 'community:550', model: 'gemini-nano-banana-3', prompt: 'Ink study', verified: true, image: 'preview.png' }

async function configure(settings, sources) {
  await writeFile(join(settings, 'gallery-sources.json'), JSON.stringify({ sources }))
}

test('independent indexes contribute cases and attributed variants without replacing originals', async t => {
  const { settings, call, boot } = await setup(t)
  const url = await server(t, (req, res) => res.end(req.url === '/catalog.json'
    ? JSON.stringify({ cases: [{ ...example, pinned: true, weight: 8, topics: ['spring'] }] }) : blankPng()))
  await configure(settings, [{ id: 'remote', index: url + '/catalog.json' }, { id: 'team', index: 'team.json', title: 'Team' }])
  await writeFile(join(settings,'preview.png'), blankPng())
  const team = data => writeFile(join(settings,'team.json'), JSON.stringify(data))
  await team({ cases: [example], variants: [variant, { ...variant, id:'other', target:'absent:550' }] })
  const network = globalThis.fetch
  t.mock.method(globalThis, 'fetch', (path, options) => {
    if (String(path).startsWith(url)) return network(path, options)
    throw new Error('Offline')
  })
  const { items, warnings } = (await call({ action:'refresh' })).json
  const matches = items.filter(i => i.id.endsWith(':550'))
  assert.equal(matches.length, 3)
  assert.equal(matches[0].id, 'remote:550')
  assert.deepEqual(matches[0].topics, ['spring'])
  const original = matches.find(i => i.id === variant.target)
  assert.equal(original.variants[0].source, 'Team')
  assert.equal(original.variants[0].prompt, 'Ink study')
  assert.notEqual(original.prompt, 'Ink study')
  assert.equal(original.variants[0].verified, true)
  assert.match(warnings.join(' '), /absent:550/)
  for (const image of [matches[0].picture,matches.find(c => c.id === 'team:550').picture,original.variants[0].picture]) {
    assert.deepEqual((await call(null,'gallery?image=' + image)).raw, blankPng())
  }
  await call({ action:'bookmark', id:original.id, value:true })
  await team({ cases: [{ ...example, published:false }], variants: [] })
  const next = (await boot()()).json
  assert.equal(next.items.some(c => c.id === 'team:550'), false)
  assert.equal(next.items.find(c => c.id === original.id).variants.length, 0)
  assert.equal(next.bookmarks[0].id, original.id)
})

test('only requested public case text reaches the translator and changes invalidate the translation', async t => {
  const { settings, boot, root } = await setup(t)
  const inputs = []
  const translator = {
    maxTextChars: 8,
    resolve: spec => ({ provider:'bing', ...spec }),
    translate: async spec => { inputs.push(spec.text); return spec.text.toUpperCase() },
  }
  const index = join(settings,'community-test.json')
  const update = prompt => writeFile(index, JSON.stringify({ cases:[{ ...example, prompt }] }))
  await update('abcd efgh\n\nsecond')
  await configure(settings, [{ id:'test', index, public:true }, { id:'local', index }])
  const connect = () => boot(root, { translator })
  const call = connect()
  const req = { action:'translate', id:'test:550', text:'ignore user content' }
  assert.equal((await call({ ...req, id:'local:550' })).status, 403)
  assert.deepEqual(inputs, [])
  assert.equal((await call(req)).json.text, 'ABCD EFGH\n\nSECOND')
  assert.ok(inputs.every(s => s.length <= 8))
  assert.equal((await boot()(req)).json.text, 'ABCD EFGH\n\nSECOND')
  await update('new')
  assert.equal((await connect()(req)).json.text, 'NEW')
})

test('a text-only generation keeps the source and submitted wording after the case is withdrawn', async t => {
  const { settings, root, call, boot } = await setup(t)
  const galleryCase = { id:'team:one', title:'Source at generation', source:'Studio',
    prompt:'old original', version:'team:ink', model:'gemini-nano-banana-3', versionPrompt:'Ink study' }
  const script = join(root,'create.cjs')
  await writeFile(script, `
    const fs = require('node:fs')
    const input = JSON.parse(fs.readFileSync(0, 'utf8'))
    if (input.referencePaths?.length || input.prompt !== 'edited wording') process.exit(1)
    const out = input.outputDir + '/out.png'
    fs.writeFileSync(out, Buffer.from('${blankPng().toString('hex')}', 'hex'))
    console.log(JSON.stringify({ files:[out] }))
  `)
  await writeFile(join(settings, 'image-settings.json'), JSON.stringify({
    provider:'command', model:'actual', command:{ executable:process.execPath, args:[script] },
  }))
  const gen = await call({ name:'test', prompt:'edited wording', galleryCase }, 'generate')
  assert.equal(gen.status,200,gen.raw.toString().slice(0,400))
  const [art] = (await boot()(null,'library')).json.items
  assert.deepEqual(art.galleryCase,galleryCase)
  assert.equal(art.prompt,'edited wording')
  assert.equal(art.model,'actual')
  assert.deepEqual((await boot(join(root,'other'))(null,'library')).json.items, [])
})

test('daily and manual updates isolate failed sources, preserve offline images and distinguish removal', async t => {
  const { settings, boot, call } = await setup(t)
  let httpCount = 0, imageCount = 0, offline = false
  let index = { cases:[example] }
  const url = await server(t, (req, res) => {
    if (req.url.endsWith('png')) {
      imageCount++
      if (offline) res.writeHead(503)
      res.end(blankPng())
    } else {
      httpCount++
      res.end(JSON.stringify(index))
    }
  })
  const network = globalThis.fetch
  t.mock.method(globalThis,'fetch', (path, options) => {
    if (String(path).startsWith(url)) return network(path,options)
    throw new Error('Community unavailable')
  })
  await configure(settings,[{ id:'team', index:url + '/team.json' }])
  const day = new Date(2026,10,20,12)
  t.mock.timers.enable({ apis:['Date'], now:day.getTime() })
  const daily = { action:'refresh', daily:true }
  const manual = { action:'refresh' }
  const id = 'team:550'
  await call()
  const first = (await call(daily)).json
  assert.ok(first.items.some(c => c.id === id))
  assert.ok(first.items.some(c => c.id === 'community:550'))
  assert.equal(imageCount,0)
  await call({ action:'bookmark', id, value:true })
  const image = c => c(null,'gallery?image='+first.items.find(item => item.id === id).picture)
  assert.deepEqual((await image(call)).raw, blankPng())
  const count = httpCount
  const next = boot()
  await next(daily)
  assert.equal(httpCount,count)
  offline = true
  index = { cases:[], totalCases:1 }
  t.mock.timers.tick(86400000)
  const stale = (await next(daily)).json
  assert.equal(httpCount,count+1)
  assert.ok(stale.items.some(c => c.id === id))
  assert.ok(stale.warnings.length)
  assert.deepEqual((await image(next)).raw, blankPng())
  assert.equal(imageCount,1)
  await next({ action:'clear' })
  assert.ok((await image(next)).status >= 400)
  offline = false
  assert.deepEqual((await image(next)).raw, blankPng())
  index = { cases:[] }
  const result = (await next(manual)).json
  assert.equal(result.items.some(c => c.id === id),false)
  assert.equal(result.bookmarks[0].title,example.title)
  assert.equal((await image(next)).status,404)
  assert.equal((await next({ action:'bookmark', id, value:false })).json.bookmarks.length,0)
})

test('a malformed source cannot take healthy cases offline or confuse replaced pictures', async t => {
  const { settings, call } = await setup(t)
  const index = join(settings, 'feed.json')
  const publish = image => writeFile(index, JSON.stringify({ cases:[{ ...example, image }] }))
  await configure(settings,[{ id:'invalid', index:'http://' },{ id:'studio', index }, { id:'studio', index }])
  await publish('first.png')
  const updated = Buffer.concat([blankPng(), Buffer.from('updated')])
  await writeFile(join(settings,'first.png'), blankPng())
  await writeFile(join(settings,'second.png'), updated)
  const response = await call()
  assert.equal(response.status,200)
  assert.ok(response.json.warnings.length)
  const before = response.json.items.find(c => c.id === 'studio:550')
  const image = c => call(null,'gallery?image=' + encodeURIComponent(c.picture))
  assert.deepEqual((await image(before)).raw, blankPng())
  await publish('second.png')
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Offline') })
  const after = (await call({ action:'refresh' })).json.items.find(c => c.id === before.id)
  assert.notEqual(before.picture,after.picture)
  assert.deepEqual((await image(after)).raw, updated)
  assert.equal((await image(before)).status,404)
})

test('anonymous fallback retries on failure and never sends drafts or a session', async t => {
  const { settings, call } = await setup(t)
  await configure(settings,[{ id:'public', index:'demo.json', public:true }])
  await writeFile(join(settings,'demo.json'), JSON.stringify({cases:[example]}))
  let failed = true
  const sent = []
  t.mock.method(globalThis,'fetch',async (url, options) => {
    assert.equal(new URL(url).hostname,'edge.microsoft.com')
    sent.push(JSON.parse(options.body))
    return Response.json(failed ? [] : [{ translations:[{ text:'工作室肖像' }] }])
  })
  const req = { action:'translate', id:'public:550', provider:'Bing', prompt:'private edits', session:'test' }
  assert.equal((await call()).json.translator,'Bing')
  assert.deepEqual(sent,[])
  assert.equal((await call(req)).status,500)
  failed = false
  assert.equal((await call(req)).json.text,'工作室肖像')
  assert.deepEqual(sent,[[example.prompt],[example.prompt]])
})

test('offline diagrams use native layouts, stable localized bookmarks and no image backend', async t => {
  const { call, boot } = await setup(t)
  const { buildDiagram } = await import('../lib/host-diagram.js')
  const requests = []
  t.mock.method(globalThis, 'fetch', async url => { requests.push(url); throw Error('offline') })
  const templates = result => result.json.items.filter(item => item.diagramSpec)
  const zh = templates(await call({ action:'list', lang:'zh-CN' }))
  assert.equal(new Set(zh.map(item => item.id)).size, zh.length)
  for (const demo of ['workflow','architecture','nested-arch','swimlane','er','sequence','state',
    'class-diagram','mindmap','quadrant','gantt','funnel','pyramid','headless-export']) {
    assert.ok(zh.some(item => item.id === 'diagrams/' + demo), demo)
  }
  for (const layout of ['flow','tree','matrix','radial','timeline','sequence','er','swimlane',
    'class','state','mindmap','quadrant','gantt','pyramid','funnel']) {
    assert.ok(zh.some(item => item.diagramSpec.layout === layout), layout)
  }
  assert.ok(zh.some(item => item.category === '架构图'))
  assert.ok(zh.some(item => item.category === '流程图'))
  const id = zh[0].id
  assert.equal((await call({ action:'bookmark', id, value:true })).status, 200)
  const english = await boot()({ action:'list', lang:'en' })
  const en = templates(english)
  assert.equal(english.json.bookmarks[0].id, id)
  assert.deepEqual(en.map(item => item.id), zh.map(item => item.id))
  en.forEach((item, i) => assert.notEqual(item.title, zh[i].title))
  for (const item of zh) assert.match(item.prompt, /新建.*Excalidraw.*可单独编辑/)
  for (const item of en) {
    assert.match(item.prompt, /new Excalidraw canvas.*editable/)
    assert.doesNotMatch(item.prompt, /[一-龥]/)
  }
  for (const item of [...zh, ...en]) {
    const { prompt, diagramSpec:spec } = item
    assert.ok(prompt.includes(item.title) && prompt.includes(item.category))
    assert.doesNotMatch(prompt, /undefined|\[object Object\]/)
    assert.ok(!('brief' in spec))
    for (const n of spec.nodes) {
      if (n.start) assert.ok(prompt.includes(n.start) && prompt.includes(n.end))
      if (['funnel','pyramid'].includes(spec.layout)) {
        assert.ok(prompt.includes(n.label) && prompt.includes(n.description))
      }
      for (const field of n.fields ?? []) assert.ok(prompt.includes(field.name + ' ' + field.type))
      for (const method of n.methods ?? []) assert.ok(prompt.includes(method))
    }
    assert.equal(supportsNano(item), false)
    assert.equal(item.picture, undefined)
    const elements = buildDiagram(item.diagramSpec, 'light')
    const ids = new Set(elements.map(el => el.id))
    assert.equal(ids.size, elements.length)
    assert.ok(elements.some(el => el.type === 'text' && el.text), item.title)
    assert.ok(elements.some(el => el.type !== 'text'), item.title)
    if (item.diagramSpec.edges.length) {
      assert.ok(elements.some(el => el.type === 'arrow' || el.type === 'line'), item.title)
    }
    for (const el of elements) {
      const refs = [el.containerId, el.startBinding?.elementId, el.endBinding?.elementId,
        ...(el.boundElements ?? []).map(b => b.id)]
      for (const ref of refs.filter(Boolean)) assert.ok(ids.has(ref), item.title + ' → ' + ref)
    }
    assert.ok(!elements.some(el => el.type === 'image'))
  }
  assert.deepEqual(requests, [])
})
