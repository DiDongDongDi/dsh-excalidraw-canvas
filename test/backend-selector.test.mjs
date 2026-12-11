import assert from 'node:assert/strict'
import test from 'node:test'
import { computeBackendSelectorState } from '../src/client/backend-selector.js'

const TWO_ROLE_CONFIG = {
  configured: true,
  defaultBackend: {
    name: 'default',
    provider: 'openai',
    model: 'gpt-image-1',
    configured: true,
  },
  roles: { generate: 'seedream', layering: 'banana3' },
  resolvedRoles: {
    generate: { profile: 'seedream', provider: 'ark', model: 'doubao-seedream-4-5-251128', configured: true, fallbackUsed: false },
    layering: { profile: 'banana3', provider: 'gemini', model: 'gemini-3.1-flash-image-preview', configured: true, fallbackUsed: false },
  },
  profiles: [
    { name: 'seedream', provider: 'ark', model: 'doubao-seedream-4-5-251128', configured: true },
    { name: 'banana3', provider: 'gemini', model: 'gemini-3.1-flash-image-preview', configured: true },
  ],
}

test('computeBackendSelectorState auto-routes by UI mode and transparent toggle while honoring explicit manual override', () => {
  // 1. Single mode without transparent -> auto routes to generate role (seedream / ark)
  const singleAuto = computeBackendSelectorState({
    config: TWO_ROLE_CONFIG,
    mode: 'single',
    transparent: false,
    selectedProfile: '',
    defaultLabel: 'Default',
  })
  assert.equal(singleAuto.inferredRole, 'generate')
  assert.equal(singleAuto.effectiveProfile, 'seedream')
  assert.equal(singleAuto.effectiveProvider, 'ark')
  assert.equal(singleAuto.autoLabel, 'seedream')
  assert.equal(singleAuto.warnArkTransparent, false)
  assert.deepEqual(singleAuto.options.map(o => o.value), ['', 'default', 'seedream', 'banana3'])

  // 2. Single mode WITH transparent -> auto switches to layering role (banana3 / gemini)
  const singleAlphaAuto = computeBackendSelectorState({
    config: TWO_ROLE_CONFIG,
    mode: 'single',
    transparent: true,
    selectedProfile: '',
    defaultLabel: 'Default',
  })
  assert.equal(singleAlphaAuto.inferredRole, 'layering')
  assert.equal(singleAlphaAuto.effectiveProfile, 'banana3')
  assert.equal(singleAlphaAuto.effectiveProvider, 'gemini')
  assert.equal(singleAlphaAuto.warnArkTransparent, false)

  // 3. Explicit manual override to ark + transparent -> surfaces soft Ark transparent warning
  const singleAlphaArk = computeBackendSelectorState({
    config: TWO_ROLE_CONFIG,
    mode: 'single',
    transparent: true,
    selectedProfile: 'seedream',
    defaultLabel: 'Default',
  })
  assert.equal(singleAlphaArk.effectiveProfile, 'seedream')
  assert.equal(singleAlphaArk.effectiveProvider, 'ark')
  assert.equal(singleAlphaArk.warnArkTransparent, true)

  // 4. SVG mode and inpaint mode auto-route to layering; normal redraw auto-routes to generate
  const svgAuto = computeBackendSelectorState({ config: TWO_ROLE_CONFIG, mode: 'svg', selectedProfile: '', defaultLabel: 'Default' })
  assert.equal(svgAuto.effectiveProfile, 'banana3')
  const inpaintAuto = computeBackendSelectorState({ config: TWO_ROLE_CONFIG, mode: 'inpaint', selectedProfile: '', defaultLabel: 'Default' })
  assert.equal(inpaintAuto.effectiveProfile, 'banana3')
  const redrawAuto = computeBackendSelectorState({ config: TWO_ROLE_CONFIG, mode: 'redraw', selectedProfile: '', defaultLabel: 'Default' })
  assert.equal(redrawAuto.effectiveProfile, 'seedream')

  // 5. Explicit manual override to default resolves defaultLabel cleanly
  const defaultExplicit = computeBackendSelectorState({
    config: TWO_ROLE_CONFIG,
    mode: 'redraw',
    selectedProfile: 'default',
    defaultLabel: 'Default',
  })
  assert.equal(defaultExplicit.effectiveProfile, 'default')
  assert.equal(defaultExplicit.effectiveLabel, 'Default')
  assert.equal(defaultExplicit.effectiveProvider, 'openai')
})

test('computeBackendSelectorState degrades gracefully when only top-level default is configured', () => {
  const singleConfig = {
    configured: true,
    defaultBackend: { name: 'default', provider: 'gemini', model: 'gemini-3.1-flash-image-preview', configured: true },
    roles: { generate: null, layering: null },
    resolvedRoles: {
      generate: { profile: 'default', provider: 'gemini', model: 'gemini-3.1-flash-image-preview', configured: true },
      layering: { profile: 'default', provider: 'gemini', model: 'gemini-3.1-flash-image-preview', configured: true },
    },
    profiles: [],
  }
  const state = computeBackendSelectorState({
    config: singleConfig,
    mode: 'single',
    selectedProfile: '',
    defaultLabel: '默认配置',
  })
  assert.equal(state.effectiveProfile, 'default')
  assert.equal(state.autoLabel, '默认配置')
  assert.deepEqual(state.options.map(o => o.value), ['', 'default'])
})

test('computeBackendSelectorState distinguishes transparent role from Gemini-only layering role when layering is OpenAI', () => {
  const mixedConfig = {
    configured: true,
    defaultBackend: { name: 'default', provider: 'openai', model: 'gpt-image-1', configured: true },
    roles: { generate: 'default', layering: 'default' },
    resolvedRoles: {
      generate: { profile: 'default', provider: 'openai', model: 'gpt-image-1', configured: true },
      transparent: { profile: 'default', provider: 'openai', model: 'gpt-image-1', configured: true },
      layering: { profile: 'banana3', provider: 'gemini', model: 'gemini-3.1-flash-image-preview', configured: true, fallbackUsed: true },
    },
    profiles: [
      { name: 'banana3', provider: 'gemini', model: 'gemini-3.1-flash-image-preview', configured: true },
    ],
  }
  const alphaSingle = computeBackendSelectorState({
    config: mixedConfig,
    mode: 'single',
    transparent: true,
    selectedProfile: '',
    defaultLabel: 'Default',
  })
  assert.equal(alphaSingle.effectiveProfile, 'default')
  assert.equal(alphaSingle.effectiveProvider, 'openai')

  const svgMode = computeBackendSelectorState({
    config: mixedConfig,
    mode: 'svg',
    selectedProfile: '',
    defaultLabel: 'Default',
  })
  assert.equal(svgMode.effectiveProfile, 'banana3')
  assert.equal(svgMode.effectiveProvider, 'gemini')
})
