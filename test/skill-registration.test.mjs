import { basename, join } from 'node:path'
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

function assertSkills(skills, source) {
  assert.deepEqual(skills.map(skill => skill.name).sort(), ['excalidraw-design', 'excalidraw-diagrams'])
  for (const skill of skills) {
    assert.equal(skill.source, source)
    assert.deepEqual(skill.invocation, { modelInvocable: true, userInvocable: true })
    assert.equal(skill.resourceBase.kind, 'directory')
    assert.equal(basename(skill.resourceBase.path), skill.name)
    assert.equal(skill.path, join(skill.resourceBase.path, 'SKILL.md'))
    assert.ok(!skill.content.startsWith('---'))
    const catalog = skill.description + ' ' + skill.whenToUse
    if (skill.name === 'excalidraw-design') {
      assert.match(catalog, /GIF/)
      assert.doesNotMatch(catalog, /架构图|Mermaid/)
      assert.match(skill.content, /excalidraw_generate_image/)
      assert.doesNotMatch(skill.content, /excalidraw_draw/)
    } else {
      assert.match(catalog, /架构图/)
      assert.doesNotMatch(catalog, /GIF|生图/)
      assert.match(skill.content, /excalidraw_draw/)
      assert.match(skill.content, /excalidraw_mermaid/)
      assert.doesNotMatch(skill.content, /excalidraw_generate_image/)
    }
  }
}

test('DSH discovers two independently invocable skills through one provider', async () => {
  const providers = []
  apply(createMockCtx({
    registerProvider(factory) { providers.push(factory()) },
    register() { assert.fail('a provider already handles both skills') },
  }), { directory: 'excalidraw' })

  assert.equal(providers.length, 1)
  const [provider] = providers
  assert.equal(provider.name, 'dsh-excalidraw-canvas')
  const candidates = await provider.list({})
  for (const entry of candidates) {
    assert.equal(entry.provider, provider.name)
    assert.equal(entry.content, undefined)
  }
  const loaded = await Promise.all(candidates.map(entry => provider.get(entry, {})))
  assertSkills(loaded, 'bundled')
  assert.equal(await provider.get({ name: 'unknown' }), undefined)
})

test('skills.register fallback exposes both skill directories', () => {
  const registered = []
  apply(createMockCtx({ register(def) { registered.push(def) } }), { directory: 'excalidraw' })
  assertSkills(registered, 'runtime')
})

test('primary button uses theme-aware foreground token for dark mode legibility', () => {
  const match = /\.dxc-button\.dxc-primary\s*\{([^}]*)\}/.exec(PANEL_CSS)
  assert.ok(match, 'expected .dxc-button.dxc-primary rule in STYLES')
  assert.doesNotMatch(match[1], /color:\s*#fff/i, 'must not hardcode white text on primary buttons')
  assert.match(match[1], /--dsw-alias-label-primary-foreground/, 'must use DSH primary foreground token')
})
