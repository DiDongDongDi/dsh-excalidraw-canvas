import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isOpenRequestForSession,
  isTransientSurfaceError,
  readMountedSession,
  readSessionsById,
  selectOpenRequestsForMounted,
} from '../src/client/open-session.js'

test('opens only when the request session matches the mounted session', () => {
  const requests = [
    { id: 'r1', name: 'arch', session: 'sess-a', address: 'dsh-resource://file/session/sess-a/excalidraw/arch.excalidraw' },
    { id: 'r2', name: 'flow', session: 'sess-b', address: 'dsh-resource://file/session/sess-b/excalidraw/flow.excalidraw' },
  ]
  const handled = new Set()

  // Viewing session B must not open session A's request and must only match session B's.
  const inB = selectOpenRequestsForMounted(requests, handled, { supported: true, sessionId: 'sess-b' })
  assert.deepEqual(inB.matched.map(r => r.id), ['r2'])
  assert.equal(inB.latest?.id, 'r2')

  // After acknowledging r2, switching to session A opens r1.
  handled.add('r2')
  const inA = selectOpenRequestsForMounted(requests, handled, { supported: true, sessionId: 'sess-a' })
  assert.deepEqual(inA.matched.map(r => r.id), ['r1'])
  assert.equal(inA.latest?.id, 'r1')
})

test('does not open background session request while viewing another session or global panel', () => {
  const requests = [
    { id: 'r1', name: 'arch', session: 'sess-a', address: 'dsh-resource://file/session/sess-a/excalidraw/arch.excalidraw' },
  ]
  const handled = new Set()

  const inOther = selectOpenRequestsForMounted(requests, handled, { supported: true, sessionId: 'sess-other' })
  assert.deepEqual(inOther.matched, [])
  assert.equal(inOther.latest, null)

  const inGlobal = selectOpenRequestsForMounted(requests, handled, { supported: true, sessionId: undefined })
  assert.deepEqual(inGlobal.matched, [])
  assert.equal(inGlobal.latest, null)
})

test('matches subagent requests to their ancestor parent session', () => {
  const sessionsById = {
    'sess-root': { origin: 'user' },
    'sess-sub-1': { origin: 'subagent', parentId: 'sess-root' },
    'sess-sub-2': { origin: 'subagent', parentId: 'sess-sub-1' },
    'sess-other': { origin: 'user' },
    'sess-cycle-a': { origin: 'subagent', parentId: 'sess-cycle-b' },
    'sess-cycle-b': { origin: 'subagent', parentId: 'sess-cycle-a' },
  }

  assert.equal(isOpenRequestForSession('sess-sub-1', 'sess-root', sessionsById), true)
  assert.equal(isOpenRequestForSession('sess-sub-2', 'sess-root', sessionsById), true)
  assert.equal(isOpenRequestForSession('sess-sub-1', 'sess-sub-1', sessionsById), true)
  assert.equal(isOpenRequestForSession('sess-sub-1', 'sess-other', sessionsById), false)
  assert.equal(isOpenRequestForSession('sess-cycle-a', 'sess-root', sessionsById), false)
})

test('falls back cleanly when host does not expose sidebarRight.mounted', () => {
  const mounted = readMountedSession({ openResource() {} })
  assert.deepEqual(mounted, { supported: false, sessionId: undefined })

  const requests = [{ id: 'r1', name: 'arch', session: 'sess-a' }]
  const selected = selectOpenRequestsForMounted(requests, new Set(), mounted)
  assert.equal(selected.latest?.id, 'r1')
  assert.deepEqual(selected.matched.map(r => r.id), ['r1'])
})

test('readMountedSession and readSessionsById safely handle missing or throwing services', () => {
  assert.deepEqual(
    readMountedSession({ mounted: { getSnapshot: () => 'sess-1' } }),
    { supported: true, sessionId: 'sess-1' },
  )
  assert.deepEqual(
    readMountedSession({ mounted: { getSnapshot: () => undefined } }),
    { supported: true, sessionId: undefined },
  )
  assert.deepEqual(
    readMountedSession({ mounted: { getSnapshot: () => { throw new Error('boom') } } }),
    { supported: true, sessionId: undefined },
  )

  const byId = { s1: { origin: 'user' } }
  assert.equal(readSessionsById({ get: () => ({ list: { getSnapshot: () => ({ byId }) } }) }), byId)
  assert.equal(readSessionsById({ get: () => { throw new Error('no service') } }), undefined)
})

test('identifies transient unmounted surface errors for retry', () => {
  assert.equal(isTransientSurfaceError(new Error('sidebarRight: no session surface is mounted')), true)
  assert.equal(isTransientSurfaceError(new Error('session surface not mounted yet')), true)
  assert.equal(isTransientSurfaceError(new Error('sidebarRight: no registered tab type claims address')), false)
})
