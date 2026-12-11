import assert from 'node:assert/strict'
import test from 'node:test'
import {
  THEME_CHANGE_EVENT,
  THEME_PREFERENCES,
  THEME_STORAGE_KEY,
  nextThemePreference,
  onThemePreferenceStored,
  readThemePreference,
  resolveCanvasDark,
  storeThemePreference,
  toggleLightDark,
} from '../src/client/theme-preference.js'

function memoryStorage() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: key => { map.delete(key) },
    clear: () => { map.clear() },
    get size() { return map.size },
  }
}

test('reads, stores, and clears theme preference safely', () => {
  const storage = memoryStorage()
  assert.equal(readThemePreference(storage), 'system')

  storeThemePreference('dark', storage)
  assert.equal(storage.getItem(THEME_STORAGE_KEY), 'dark')
  assert.equal(readThemePreference(storage), 'dark')

  storeThemePreference('light', storage)
  assert.equal(readThemePreference(storage), 'light')

  // Returning to 'system' removes the override key cleanly.
  storeThemePreference('system', storage)
  assert.equal(storage.getItem(THEME_STORAGE_KEY), null)
  assert.equal(readThemePreference(storage), 'system')

  // Invalid values are ignored.
  storeThemePreference('sepia', storage)
  assert.equal(readThemePreference(storage), 'system')
  storage.setItem(THEME_STORAGE_KEY, 'corrupt')
  assert.equal(readThemePreference(storage), 'system')
})

test('survives throwing storage implementations without crashing', () => {
  const broken = {
    getItem() { throw new Error('SecurityError') },
    setItem() { throw new Error('QuotaExceededError') },
    removeItem() { throw new Error('SecurityError') },
  }
  assert.equal(readThemePreference(broken), 'system')
  assert.doesNotThrow(() => storeThemePreference('dark', broken))
  assert.doesNotThrow(() => storeThemePreference('system', broken))
})

test('cycles preferences and resolves effective dark mode across all combinations', () => {
  assert.deepEqual(THEME_PREFERENCES, ['system', 'light', 'dark'])
  assert.equal(nextThemePreference('system'), 'light')
  assert.equal(nextThemePreference('light'), 'dark')
  assert.equal(nextThemePreference('dark'), 'system')
  assert.equal(nextThemePreference('unknown'), 'system')

  assert.equal(resolveCanvasDark('system', false), false)
  assert.equal(resolveCanvasDark('system', true), true)
  assert.equal(resolveCanvasDark('light', true), false)
  assert.equal(resolveCanvasDark('light', false), false)
  assert.equal(resolveCanvasDark('dark', false), true)
  assert.equal(resolveCanvasDark('dark', true), true)

  // Shift+Alt+D flips opposite of the currently displayed theme.
  assert.equal(toggleLightDark('system', true), 'light')
  assert.equal(toggleLightDark('system', false), 'dark')
  assert.equal(toggleLightDark('light', true), 'dark')
  assert.equal(toggleLightDark('dark', false), 'light')
})

test('synchronizes theme preference across tabs via storage events', () => {
  const storage = memoryStorage()
  const listeners = new Set()
  const target = {
    addEventListener(type, fn) { if (type === 'storage') listeners.add(fn) },
    removeEventListener(type, fn) { if (type === 'storage') listeners.delete(fn) },
    emit(event) { for (const fn of listeners) fn(event) },
  }

  const seen = []
  const dispose = onThemePreferenceStored(pref => seen.push(pref), target, storage)

  // Unrelated key is ignored.
  target.emit({ key: 'some-other-key' })
  assert.deepEqual(seen, [])

  // Matching key updates subscriber.
  storage.setItem(THEME_STORAGE_KEY, 'dark')
  target.emit({ key: THEME_STORAGE_KEY })
  assert.deepEqual(seen, ['dark'])

  // Same-window storeThemePreference broadcasts live updates via EventTarget.
  const localTarget = new EventTarget()
  const localSeen = []
  const disposeLocal = onThemePreferenceStored(pref => localSeen.push(pref), localTarget, storage)
  storeThemePreference('light', storage, localTarget)
  storeThemePreference('system', storage, localTarget)
  assert.deepEqual(localSeen, ['light', 'system'])
  disposeLocal()
  storeThemePreference('dark', storage, localTarget)
  assert.deepEqual(localSeen, ['light', 'system'])

  // Clean up storage listener test below.
  assert.equal(typeof THEME_CHANGE_EVENT, 'string')

  // Storage clear (key === null) falls back to system.
  storage.clear()
  target.emit({ key: null })
  assert.deepEqual(seen, ['dark', 'system'])

  // Unsubscribe stops further notifications.
  dispose()
  storage.setItem(THEME_STORAGE_KEY, 'light')
  target.emit({ key: THEME_STORAGE_KEY })
  assert.deepEqual(seen, ['dark', 'system'])
})
