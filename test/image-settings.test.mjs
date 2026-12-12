import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'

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

test('settings store persists mode 0600 under $DSH_HOME, redacts keys, and preserves platform-rotated tokens on partial save', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-settings-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-settings-'))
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

      // Initially unconfigured.
      const initial = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config')
      assert.equal(initial.status, 200)
      assert.equal(initial.body.configured, false)
      assert.equal(initial.body.hasApiKey, false)

      // Simulate dsh-phalanx json-settings writing flat top-level fields.
      await mkdir(join(dshHome, 'excalidraw-canvas'), { recursive: true })
      await writeFile(settingsPath, JSON.stringify({
        provider: 'openai',
        baseUrl: 'https://phalanx.local/plugins/dsh-excalidraw-canvas/image',
        model: 'gpt-image-1',
        apiKey: 'phalanx-token-v1-secret',
      }), { mode: 0o600 })

      const loaded = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config')
      assert.equal(loaded.status, 200)
      assert.equal(loaded.body.configured, true)
      assert.equal(loaded.body.active.provider, 'openai')
      assert.equal(loaded.body.active.baseUrl, 'https://phalanx.local/plugins/dsh-excalidraw-canvas/image')
      assert.equal(loaded.body.active.model, 'gpt-image-1')
      assert.equal(loaded.body.hasApiKey, true)
      assert.ok(loaded.body.apiKeyPreview && !JSON.stringify(loaded.body).includes('phalanx-token-v1-secret'))

      // Platform rotates token on disk without restarting plugin -> live read sees new token.
      await writeFile(settingsPath, JSON.stringify({
        provider: 'openai',
        baseUrl: 'https://phalanx.local/plugins/dsh-excalidraw-canvas/image',
        model: 'gpt-image-1',
        apiKey: 'phalanx-token-v2-rotated',
      }), { mode: 0o600 })

      // User edits only model in UI (leaving apiKey omitted / empty) -> must NOT clobber rotated token!
      const saved = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: { model: 'gpt-image-1.5', apiKey: '' },
      })
      assert.equal(saved.status, 200)
      assert.equal(saved.body.active.model, 'gpt-image-1.5')
      assert.equal(saved.body.hasApiKey, true)

      const onDisk = JSON.parse(await readFile(settingsPath, 'utf8'))
      assert.equal(onDisk.apiKey, 'phalanx-token-v2-rotated')
      assert.equal(onDisk.model, 'gpt-image-1.5')

      // Check file mode 0600 on POSIX.
      if (process.platform !== 'win32') {
        const info = await stat(settingsPath)
        assert.equal(info.mode & 0o777, 0o600)
      }

      // Adding & activating a named profile preserves top-level platform-managed fields.
      const addedProfile = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: {
          profileName: 'nano-banana',
          provider: 'gemini',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
          model: 'gemini-2.5-flash-image',
          apiKey: 'gemini-user-key-9999',
          activate: true,
        },
      })
      assert.equal(addedProfile.status, 200)
      assert.equal(addedProfile.body.activeProfile, 'nano-banana')
      assert.equal(addedProfile.body.active.provider, 'gemini')
      assert.ok(addedProfile.body.profiles.some(p => p.name === 'nano-banana'))
      assert.equal(JSON.stringify(addedProfile.body).includes('gemini-user-key-9999'), false)

      const afterProfile = JSON.parse(await readFile(settingsPath, 'utf8'))
      assert.equal(afterProfile.apiKey, 'phalanx-token-v2-rotated')
      assert.equal(afterProfile.profiles['nano-banana'].apiKey, 'gemini-user-key-9999')
    })
  } finally {
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})

test('3-tier fallback precedence: $DSH_HOME JSON > plugin config > environment variables', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-prec-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-prec-'))
  try {
    // Tier 3: env vars only.
    await withEnv({
      DSH_HOME: dshHome,
      EXCALIDRAW_IMAGE_PROVIDER: undefined,
      EXCALIDRAW_IMAGE_BASE_URL: undefined,
      EXCALIDRAW_IMAGE_MODEL: undefined,
      EXCALIDRAW_IMAGE_API_KEY: undefined,
      GEMINI_API_KEY: 'env-gemini-secret-1234',
      OPENAI_API_KEY: undefined,
    }, async () => {
      const { routes } = await bootPlugin({ workspace })
      const envRes = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config')
      assert.equal(envRes.status, 200)
      assert.equal(envRes.body.configured, true)
      assert.equal(envRes.body.source, 'env')
      assert.equal(envRes.body.active.provider, 'gemini')
      assert.equal(envRes.body.hasApiKey, true)
    })

    // Tier 2: plugin config beats env vars.
    await withEnv({
      DSH_HOME: dshHome,
      GEMINI_API_KEY: 'env-gemini-secret-1234',
    }, async () => {
      const { routes } = await bootPlugin({
        workspace,
        config: {
          imageProvider: 'openai',
          imageBaseUrl: 'https://cfg.example/v1',
          imageModel: 'cfg-model',
          imageApiKey: 'cfg-secret-5678',
        },
      })
      const cfgRes = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config')
      assert.equal(cfgRes.status, 200)
      assert.equal(cfgRes.body.source, 'config')
      assert.equal(cfgRes.body.active.provider, 'openai')
      assert.equal(cfgRes.body.active.model, 'cfg-model')

      // Tier 1: $DSH_HOME JSON beats plugin config.
      await mkdir(join(dshHome, 'excalidraw-canvas'), { recursive: true })
      await writeFile(join(dshHome, 'excalidraw-canvas', 'image-settings.json'), JSON.stringify({
        provider: 'gemini',
        baseUrl: 'https://file.example/v1beta',
        model: 'file-model',
        apiKey: 'file-secret-9999',
      }))
      const fileRes = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config')
      assert.equal(fileRes.status, 200)
      assert.equal(fileRes.body.source, 'file')
      assert.equal(fileRes.body.active.provider, 'gemini')
      assert.equal(fileRes.body.active.model, 'file-model')

      // When JSON only holds inactive named profiles (no top-level fields), fallback to plugin config still works!
      await writeFile(join(dshHome, 'excalidraw-canvas', 'image-settings.json'), JSON.stringify({
        activeProfile: null,
        profiles: {
          spare: { provider: 'gemini', baseUrl: 'https://spare.example/v1beta', model: 'spare-m', apiKey: 'spare-key' },
        },
      }))
      const fallbackRes = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config')
      assert.equal(fallbackRes.status, 200)
      assert.equal(fallbackRes.body.source, 'config')
      assert.equal(fallbackRes.body.active.model, 'cfg-model')
      assert.ok(fallbackRes.body.profiles.some(p => p.name === 'spare'))
    })
  } finally {
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})

test('POST /api/image-config/test verifies connectivity against loopback HTTP upstream', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-probe-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-probe-'))
  const seen = []
  const server = createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, goog: req.headers['x-goog-api-key'] })
    if (req.headers.authorization === 'Bearer good-token' || req.headers['x-goog-api-key'] === 'good-goog-key') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [] }))
      return
    }
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'invalid api key' } }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  try {
    await withEnv({ DSH_HOME: dshHome }, async () => {
      const { routes } = await bootPlugin({ workspace })

      // Good OpenAI backend passes.
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: { provider: 'openai', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'gpt-image-1', apiKey: 'good-token' },
      })
      const okOpenai = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config/test', { method: 'POST', body: {} })
      assert.equal(okOpenai.status, 200)
      assert.equal(okOpenai.body.ok, true)

      // Bad key returns structured failure diagnostic.
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: { apiKey: 'bad-token' },
      })
      const badOpenai = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config/test', { method: 'POST', body: {} })
      assert.equal(badOpenai.status, 200)
      assert.equal(badOpenai.body.ok, false)
      assert.match(badOpenai.body.message, /401|invalid/i)

      // Good Gemini backend passes via x-goog-api-key.
      await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config', {
        method: 'POST',
        body: { provider: 'gemini', baseUrl: `http://127.0.0.1:${port}/v1beta`, model: 'gemini-2.5-flash-image', apiKey: 'good-goog-key' },
      })
      const okGemini = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config/test', { method: 'POST', body: {} })
      assert.equal(okGemini.status, 200)
      assert.equal(okGemini.body.ok, true)
      assert.ok(seen.some(r => r.goog === 'good-goog-key'))
    })
  } finally {
    server.close()
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})
