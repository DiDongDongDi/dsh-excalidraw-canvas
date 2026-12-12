import assert from 'node:assert/strict'
import { access, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { blankPng } from '../src/host/excalidraw-image.js'

async function bootPlugin(workspace) {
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
  await apply(ctx, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 4000, exportTimeoutMs: 10000 })
  return { tools, routes }
}

async function callRoute(routes, path, { method = 'POST', body } = {}) {
  const route = routes.get(path)
  let status = 0
  let raw = ''
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8')
  await route.handler(
    {
      method,
      url: path,
      async *[Symbol.asyncIterator]() { if (payload !== null) yield payload },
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

test('command Image Backend passes JSON over stdin without shell injection, lands output on Canvas, and cleans up temp dir', async () => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-home-cmd-'))
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-ws-cmd-'))
  const probeLog = join(workspace, 'received.json')
  const pngHex = blankPng().toString('hex')

  // Real Node helper script simulating a local CLI image generator.
  const scriptPath = join(workspace, 'fake-gen.mjs')
  await writeFile(scriptPath, `
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const raw = readFileSync(0, 'utf8')
const input = JSON.parse(raw)
if (input.prompt.includes('FAIL_NOW')) {
  process.stderr.write('simulated CLI failure: bad prompt')
  process.exit(2)
}
const refSizes = (input.referencePaths || []).map(p => statSync(p).size)
writeFileSync(${JSON.stringify(probeLog)}, JSON.stringify({ ...input, refSizes }))
const outFile = join(input.outputDir, 'generated.png')
writeFileSync(outFile, Buffer.from(${JSON.stringify(pngHex)}, 'hex'))
if (input.prompt.includes('LINE_MODE')) {
  process.stdout.write(outFile + '\\n')
} else {
  process.stdout.write(JSON.stringify({ files: [outFile] }))
}
`, 'utf8')
  await chmod(scriptPath, 0o755)

  const refPath = join(workspace, 'sketch-ref.png')
  await writeFile(refPath, blankPng())

  try {
    await withEnv({ DSH_HOME: dshHome }, async () => {
      await mkdir(join(dshHome, 'excalidraw-canvas'), { recursive: true })
      await writeFile(join(dshHome, 'excalidraw-canvas', 'image-settings.json'), JSON.stringify({
        provider: 'command',
        model: 'local-script',
        command: { executable: process.execPath, args: [scriptPath] },
      }))

      const { tools, routes } = await bootPlugin(workspace)

      // 1. Connectivity probe verifies executable.
      const probe = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/image-config/test', { body: {} })
      assert.equal(probe.status, 200)
      assert.equal(probe.body.ok, true)

      // 2. JSON stdout mode with CJK, quotes, shell metacharacters, newlines & reference image.
      const gen = tools.get('excalidraw_generate_image')
      const trickyPrompt = '中文 "双引号" \'单引号\' $(echo INJECTED)\n第二行'
      const res = await gen.execute({
        name: 'cli-canvas',
        prompt: trickyPrompt,
        aspectRatio: '16:9',
        transparent: true,
        reference: { path: refPath },
      }, {})
      assert.equal(res.applied, true, res.summary)

      const library = await callRoute(routes, '/plugins/dsh-excalidraw-canvas/api/library', { method: 'GET' })
      assert.equal(library.body.items.length, 1)
      assert.equal(library.body.items[0].prompt, trickyPrompt)

      const received = JSON.parse(await readFile(probeLog, 'utf8'))
      assert.equal(received.prompt, trickyPrompt)
      assert.equal(received.aspectRatio, '16:9')
      assert.equal(received.transparent, true)
      assert.equal(received.refSizes.length, 1)
      assert.ok(received.refSizes[0] > 20)

      // Temp directory was cleaned up after child exit!
      await assert.rejects(() => access(received.outputDir))

      // 3. Newline-delimited stdout path mode works too.
      const resLine = await gen.execute({ name: 'cli-canvas', prompt: 'LINE_MODE test' }, {})
      assert.equal(resLine.applied, true, resLine.summary)

      // 4. Non-zero exit surfaces stderr cleanly.
      const resFail = await gen.execute({ name: 'cli-canvas', prompt: 'FAIL_NOW please' }, {})
      assert.equal(resFail.applied, false)
      assert.match(resFail.summary, /simulated CLI failure/)
    })
  } finally {
    await rm(dshHome, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})
