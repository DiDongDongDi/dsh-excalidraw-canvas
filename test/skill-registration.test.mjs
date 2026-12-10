import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'
import { PANEL_CSS } from '../src/client/styles.js'

function createMockCtx(skills) {
  const routes = []
  const tools = []
  return {
    routes,
    tools,
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    tools: {
      register(tool) {
        tools.push(tool)
        return () => {}
      },
    },
    effect(fn) {
      return typeof fn === 'function' ? fn() : () => {}
    },
    inject(deps, cb) {
      if (deps.includes('skills') && skills) {
        cb({
          skills,
          get: (key) => (key === 'skills' ? skills : undefined),
          effect(fn) {
            return typeof fn === 'function' ? fn() : () => {}
          },
        })
      }
    },
  }
}

test('registers excalidraw-design skill via DSH registerProvider with user & model invocation', async () => {
  let provider = null
  const skills = {
    registerProvider(factory) {
      provider = factory({ signal: new AbortController().signal, invalidate() {} })
      return () => { provider = null }
    },
  }
  apply(createMockCtx(skills), {
    directory: 'excalidraw',
    openOnDraw: true,
    applyTimeoutMs: 1000,
    exportTimeoutMs: 1000,
    imageProvider: '',
    imageBaseUrl: '',
    imageModel: '',
    imageApiKey: '',
    imageConcurrency: 3,
  })

  assert.ok(provider, 'skills.registerProvider must be invoked')
  assert.equal(provider.name, 'dsh-excalidraw-canvas')

  const candidates = await provider.list({})
  assert.equal(candidates.length, 1)
  const [skill] = candidates
  assert.equal(skill.name, 'excalidraw-design')
  assert.equal(skill.source, 'bundled')
  assert.equal(skill.provider, 'dsh-excalidraw-canvas')
  assert.deepEqual(skill.invocation, { modelInvocable: true, userInvocable: true })

  const loaded = await provider.get(skill, {})
  assert.equal(loaded.name, 'excalidraw-design')
  assert.ok(!loaded.content.startsWith('---'), 'frontmatter should be stripped from skill body')
  assert.match(loaded.content, /excalidraw_generate_image/)
  assert.match(loaded.content, /excalidraw_draw/)
})

test('falls back to skills.register when registerProvider is absent', () => {
  let registered = null
  const skills = {
    register(def) {
      registered = def
      return () => {}
    },
  }
  apply(createMockCtx(skills), {
    directory: 'excalidraw',
    openOnDraw: true,
    applyTimeoutMs: 1000,
    exportTimeoutMs: 1000,
    imageProvider: '',
    imageBaseUrl: '',
    imageModel: '',
    imageApiKey: '',
    imageConcurrency: 3,
  })

  assert.ok(registered)
  assert.equal(registered.name, 'excalidraw-design')
  assert.deepEqual(registered.invocation, { modelInvocable: true, userInvocable: true })
  assert.match(registered.content, /excalidraw_generate_image/)
})

test('primary button uses theme-aware foreground token for dark mode legibility', () => {
  const match = /\.dxc-button\.dxc-primary\s*\{([^}]*)\}/.exec(PANEL_CSS)
  assert.ok(match, 'expected .dxc-button.dxc-primary rule in STYLES')
  assert.doesNotMatch(match[1], /color:\s*#fff/i, 'must not hardcode white text on primary buttons')
  assert.match(match[1], /--dsw-alias-label-primary-foreground/, 'must use DSH primary foreground token')
})
