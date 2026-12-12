import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'

async function bootPlugin({ workspace, config = {} }) {
  const tools = new Map()
  const routes = new Map()
  const ctx = {
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: workspace, get: () => workspace }
      return undefined
    },
    effect(fn) { return fn?.() },
    inject(keys, mount) { if (keys.includes('webServer')) mount(this) },
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => {}
      },
    },
  }
  await apply(ctx, {
    directory: 'excalidraw',
    openOnDraw: false,
    applyTimeoutMs: 4000,
    exportTimeoutMs: 10000,
    ...config,
  })
  return { tools, routes }
}

async function callRoute(routes, path, { method = 'GET', body } = {}) {
  const route = routes.get(path)
  assert.ok(route, `route ${path} must be registered`)
  let status = 0
  let raw = ''
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8')
  await route.handler(
    {
      method,
      url: path,
      async *[Symbol.asyncIterator]() {
        if (payload !== null) yield payload
      },
    },
    {
      writeHead(code) { status = code },
      end(buf) { raw = buf ? Buffer.from(buf).toString('utf8') : '' },
    },
  )
  return { status, body: raw ? JSON.parse(raw) : {} }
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

test('roles persist alongside dsh-phalanx top-level default, expose resolvedRoles without secrets, and clean up on delete', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-roles-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-roles-'))
  try {
    await withEnv({
      DSH_HOME: dshHome,
      EXCALIDRAW_IMAGE_PROVIDER: undefined,
      EXCALIDRAW_IMAGE_BASE_URL: undefined,
      EXCALIDRAW_IMAGE_MODEL: undefined,
      EXCALIDRAW_IMAGE_API_KEY: undefined,
      GEMINI_API_KEY: undefined,
      OPENAI_API_KEY: undefined,
    }, async () => {
      const { routes } = await bootPlugin({ workspace })
      const settingsPath = join(dshHome, 'excalidraw-canvas', 'image-settings.json')

      // Simulate dsh-phalanx flat top-level injection.
      await mkdir(join(dshHome, 'excalidraw-canvas'), { recursive: true })
      await writeFile(settingsPath, JSON.stringify({
        provider: 'openai',
        baseUrl: 'https://phalanx.local/v1',
        model: 'gpt-image-1',
        apiKey: 'phalanx-top-secret',
      }), { mode: 0o600 })

      // Add a Gemini profile for layering and bind both roles.
      const added = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: {
          profileName: 'banana3',
          provider: 'gemini',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
          model: 'gemini-3.1-flash-image-preview',
          apiKey: 'gemini-secret-key',
          roles: { generate: 'default', layering: 'banana3' },
        },
      })
      assert.equal(added.status, 200)
      assert.equal(added.body.roles.generate, 'default')
      assert.equal(added.body.roles.layering, 'banana3')
      assert.equal(added.body.resolvedRoles.generate.profile, 'default')
      assert.equal(added.body.resolvedRoles.generate.provider, 'openai')
      assert.equal(added.body.resolvedRoles.layering.profile, 'banana3')
      assert.equal(added.body.resolvedRoles.layering.provider, 'gemini')
      assert.equal(added.body.defaultBackend.provider, 'openai')
      assert.equal(added.body.defaultBackend.hasApiKey, true)
      assert.equal(JSON.stringify(added.body).includes('phalanx-top-secret'), false)
      assert.equal(JSON.stringify(added.body).includes('gemini-secret-key'), false)

      // Top-level phalanx fields remain intact on disk.
      const disk = JSON.parse(await readFile(settingsPath, 'utf8'))
      assert.equal(disk.apiKey, 'phalanx-top-secret')
      assert.equal(disk.model, 'gpt-image-1')
      assert.deepEqual(disk.roles, { generate: 'default', layering: 'banana3' })

      // Probing an unsaved new profile with blank apiKey must NOT leak or inherit the active saved key.
      const newBlankProbe = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config/test', {
        method: 'POST',
        body: { isNew: true, provider: 'ark', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seedream-4-5-251128' },
      })
      assert.equal(newBlankProbe.body.ok, false)
      assert.match(newBlankProbe.body.message, /apiKey/i)

      // Deleting a role-bound profile clears its role binding cleanly.
      const deleted = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: { deleteProfile: 'banana3' },
      })
      assert.equal(deleted.status, 200)
      assert.equal(deleted.body.roles.layering, null)
      assert.equal(deleted.body.resolvedRoles.layering.profile, 'default')
    })
  } finally {
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})

test('two-role routing dispatches single to generate, transparent/svg to layering, falls back to Gemini when unpinned, and refuses explicit incompatible overrides', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-route-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-route-'))
  const pngB64 = blankPng().toString('base64')
  const svgXml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><image href="data:image/png;base64,${pngB64}" x="0" y="0" width="800" height="600"/><text x="400" y="120" text-anchor="middle" font-size="64" fill="#ffffff">HELLO</text></svg>`
  const hits = []

  const openaiStub = createServer((req, res) => {
    hits.push({ server: 'openai', url: req.url })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ b64_json: pngB64 }] }))
  })
  const geminiStub = createServer((req, res) => {
    hits.push({ server: 'gemini', url: req.url })
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      const wantsSvg = body.includes('SVG') || body.includes('svg')
      const parts = wantsSvg
        ? [{ inlineData: { mimeType: 'image/svg+xml', data: Buffer.from(svgXml, 'utf8').toString('base64') } }]
        : [{ inlineData: { mimeType: 'image/png', data: pngB64 } }]
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ candidates: [{ content: { parts } }] }))
    })
  })
  await new Promise(resolve => openaiStub.listen(0, '127.0.0.1', resolve))
  await new Promise(resolve => geminiStub.listen(0, '127.0.0.1', resolve))
  const openaiPort = openaiStub.address().port
  const geminiPort = geminiStub.address().port

  try {
    await withEnv({
      DSH_HOME: dshHome,
      EXCALIDRAW_IMAGE_PROVIDER: undefined,
      EXCALIDRAW_IMAGE_API_KEY: undefined,
      GEMINI_API_KEY: undefined,
      OPENAI_API_KEY: undefined,
    }, async () => {
      const { routes, tools } = await bootPlugin({ workspace, config: { applyTimeoutMs: 600 } })
      const genTool = tools.get('excalidraw_generate_image')

      // Configure default = OpenAI aesthetic model, banana3 = Gemini layering model.
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: {
          profileName: 'default',
          provider: 'openai',
          baseUrl: `http://127.0.0.1:${openaiPort}/v1`,
          model: 'gpt-image-1',
          apiKey: 'sk-openai-test',
        },
      })
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: {
          profileName: 'banana3',
          provider: 'gemini',
          baseUrl: `http://127.0.0.1:${geminiPort}/v1beta`,
          model: 'gemini-3.1-flash-image-preview',
          apiKey: 'gm-banana-test',
          roles: { generate: 'default', layering: 'banana3' },
        },
      })

      // 1. Unpinned single image -> routes to roles.generate (default / openai).
      hits.length = 0
      const singleRes = await genTool.execute({ name: 'poster', prompt: 'aesthetic coffee shop' }, {})
      assert.equal(singleRes.applied, true)
      assert.equal(hits.length, 1)
      assert.equal(hits[0].server, 'openai')

      // 2. Unpinned transparent image -> routes to roles.layering (banana3 / gemini).
      hits.length = 0
      const alphaRes = await genTool.execute({ name: 'poster', prompt: 'isolated coffee cup', transparent: true }, {})
      assert.equal(alphaRes.applied, true)
      assert.equal(hits.length, 1)
      assert.equal(hits[0].server, 'gemini')

      // 3. Explicit incompatible profile for svg_layering -> fails fast without hitting upstream.
      hits.length = 0
      const badExplicit = await genTool.execute({ name: 'poster', prompt: 'promo poster', mode: 'svg_layering', profile: 'default' }, {})
      assert.equal(badExplicit.applied, false)
      assert.equal(hits.length, 0)
      assert.match(badExplicit.summary, /gemini/i)

      // 4. Unpinned svg_layering when roles.layering is unset -> auto-falls back to configured Gemini profile.
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: { roles: { generate: 'default', layering: null } },
      })
      hits.length = 0
      const fallbackSvg = await genTool.execute({ name: 'poster', prompt: 'coffee promo poster', mode: 'svg_layering' }, {})
      assert.equal(fallbackSvg.applied, true)
      assert.equal(hits.length, 1)
      assert.equal(hits[0].server, 'gemini')
      assert.match(fallbackSvg.summary, /banana3/)
    })
  } finally {
    openaiStub.close()
    geminiStub.close()
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})

test('Agent multi-backend pipeline: excalidraw_read discovers profiles/roles without secrets, Ark generates hero poster, Gemini layers it, and provenance records distinct profiles', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-agent-mb-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-agent-mb-'))
  const pngB64 = blankPng().toString('base64')
  const svgXml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><image href="data:image/png;base64,${pngB64}" x="0" y="0" width="800" height="600"/><text x="400" y="140" text-anchor="middle" font-size="72" fill="#ffffff">COFFEE</text></svg>`
  const hits = []
  let releaseSlowArk = null

  const arkStub = createServer((req, res) => {
    hits.push({ server: 'ark', url: req.url })
    const respond = () => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ b64_json: pngB64 }] }))
    }
    if (releaseSlowArk === 'wait') {
      releaseSlowArk = respond
    } else {
      respond()
    }
  })
  const geminiStub = createServer((req, res) => {
    hits.push({ server: 'gemini', url: req.url })
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      const wantsSvg = body.includes('SVG') || body.includes('svg')
      const parts = wantsSvg
        ? [{ inlineData: { mimeType: 'image/svg+xml', data: Buffer.from(svgXml, 'utf8').toString('base64') } }]
        : [{ inlineData: { mimeType: 'image/png', data: pngB64 } }]
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ candidates: [{ content: { parts } }] }))
    })
  })
  await new Promise(resolve => arkStub.listen(0, '127.0.0.1', resolve))
  await new Promise(resolve => geminiStub.listen(0, '127.0.0.1', resolve))
  const arkPort = arkStub.address().port
  const geminiPort = geminiStub.address().port

  try {
    await withEnv({
      DSH_HOME: dshHome,
      EXCALIDRAW_IMAGE_PROVIDER: undefined,
      EXCALIDRAW_IMAGE_API_KEY: undefined,
      GEMINI_API_KEY: undefined,
      OPENAI_API_KEY: undefined,
    }, async () => {
      const { routes, tools } = await bootPlugin({ workspace, config: { applyTimeoutMs: 600 } })
      const readTool = tools.get('excalidraw_read')
      const genTool = tools.get('excalidraw_generate_image')

      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: {
          profileName: 'seedream-pro',
          provider: 'ark',
          baseUrl: `http://127.0.0.1:${arkPort}/api/v3`,
          model: 'doubao-seedream-4-5-251128',
          apiKey: 'ark-super-secret-xyz',
        },
      })
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: {
          profileName: 'banana3',
          provider: 'gemini',
          baseUrl: `http://127.0.0.1:${geminiPort}/v1beta`,
          model: 'gemini-3.1-flash-image-preview',
          apiKey: 'gemini-super-secret-xyz',
          roles: { generate: 'seedream-pro', layering: 'banana3' },
        },
      })

      // 1. excalidraw_read() lists available profiles and role bindings without leaking any secret key.
      const listed = await readTool.execute({}, {})
      assert.match(listed.summary, /seedream-pro/)
      assert.match(listed.summary, /banana3/)
      assert.match(listed.summary, /generate.*seedream-pro/i)
      assert.match(listed.summary, /layering.*banana3/i)
      assert.equal(listed.summary.includes('ark-super-secret-xyz'), false)
      assert.equal(listed.summary.includes('gemini-super-secret-xyz'), false)

      // 2. Unpinned hero poster generation routes to roles.generate (ark / seedream-pro)
      //    and publishes `profile: "seedream-pro"` on Host pendingJobs while in flight.
      hits.length = 0
      releaseSlowArk = 'wait'
      const heroPromise = genTool.execute({ name: 'campaign', prompt: 'luxury espresso poster', aspectRatio: '3:4' }, {})
      await new Promise(resolve => setTimeout(resolve, 40))
      const opsRoute = routes.get('/plugins/dsh-excalidraw-canvas/api/ops')
      let opsStatus = 0
      let opsRaw = ''
      await opsRoute.handler(
        { method: 'GET', url: '/plugins/dsh-excalidraw-canvas/api/ops?name=campaign' },
        { writeHead(code) { opsStatus = code }, end(buf) { opsRaw = buf ? Buffer.from(buf).toString('utf8') : '' } },
      )
      assert.equal(opsStatus, 200)
      const opsBody = JSON.parse(opsRaw)
      assert.equal(opsBody.pendingJobs.length, 1)
      assert.equal(opsBody.pendingJobs[0].profile, 'seedream-pro')
      assert.equal(typeof releaseSlowArk, 'function')
      releaseSlowArk()
      releaseSlowArk = null
      const hero = await heroPromise
      assert.equal(hero.applied, true)
      assert.equal(hits[0].server, 'ark')
      assert.equal(hero.placed[0].profile, 'seedream-pro')
      const heroId = hero.placed[0].elementId
      assert.ok(heroId)

      // 3. Unpinned svg_layering referencing hero routes to roles.layering (gemini / banana3).
      hits.length = 0
      const layered = await genTool.execute({
        name: 'campaign',
        mode: 'svg_layering',
        reference: { elementId: heroId },
        anchor: 'beside',
        targetId: heroId,
      }, {})
      assert.equal(layered.applied, true)
      assert.equal(hits[0].server, 'gemini')
      assert.equal(layered.placed[0].profile, 'banana3')

      // 4. Inspect persisted Canvas document: both elements record their distinct Image Provenance profiles.
      const canvasFile = join(workspace, 'excalidraw', 'campaign.excalidraw')
      const doc = JSON.parse(await readFile(canvasFile, 'utf8'))
      const heroEl = doc.elements.find(el => el.id === heroId)
      assert.equal(heroEl?.customData?.dshImage?.profile, 'seedream-pro')
      assert.equal(heroEl?.customData?.dshImage?.backend, 'ark')
      const layeredImg = doc.elements.find(el => el.type === 'image' && el.id !== heroId && el.customData?.dshImage?.profile === 'banana3')
      assert.ok(layeredImg, 'layered SVG raster slice should carry banana3 profile provenance')

      // 5. Explicit profile override on ordinary single generation honors caller's choice.
      hits.length = 0
      const pinned = await genTool.execute({ name: 'campaign', prompt: 'quick sketch', profile: 'banana3' }, {})
      assert.equal(pinned.applied, true)
      assert.equal(hits[0].server, 'gemini')
      assert.equal(pinned.placed[0].profile, 'banana3')
    })
  } finally {
    arkStub.close()
    geminiStub.close()
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})
