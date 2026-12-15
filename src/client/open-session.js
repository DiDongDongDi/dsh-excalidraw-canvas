/**
 * Session-scoped filtering for agent-initiated canvas open requests.
 *
 * `sidebarRight.openResource` and `sidebarRight.openTab` always act on the
 * currently mounted session. When a background session draws a diagram while
 * the user is viewing another session, its open request must wait until that
 * owning session (or the parent session of a subagent) is on screen instead of
 * popping open in the active session.
 *
 * @module dsh-excalidraw-canvas/client/open-session
 */

/**
 * Read the currently mounted session from `sidebarRight.mounted`.
 * @param sidebar - the `sidebarRight` service, if available.
 * @returns whether the host exposes `mounted`, and the active session id.
 */
export function readMountedSession(sidebar) {
  const mounted = sidebar?.mounted
  if (typeof mounted?.getSnapshot !== 'function') {
    return { supported: false, sessionId: undefined }
  }
  try {
    const current = mounted.getSnapshot()
    return {
      supported: true,
      sessionId: typeof current === 'string' && current !== '' ? current : undefined,
    }
  } catch {
    return { supported: true, sessionId: undefined }
  }
}

/**
 * Read the session summary map used for subagent-to-parent lineage resolution.
 * @param ctx - Client plugin context.
 * @returns map of session id to summary record, when available.
 */
export function readSessionsById(ctx) {
  try {
    const byId = ctx?.get?.('sessions')?.list?.getSnapshot?.()?.byId
    return byId !== null && typeof byId === 'object' ? byId : undefined
  } catch {
    return undefined
  }
}

/**
 * Decide whether an open request belongs to the currently mounted session
 * (including diagrams produced by a subagent of that session).
 * @param requestSession - session id recorded on the open request.
 * @param mountedSession - session id currently mounted on screen.
 * @param sessionsById - optional session lookup map for subagent lineage.
 * @returns true when the request should open in `mountedSession`.
 */
export function isOpenRequestForSession(requestSession, mountedSession, sessionsById) {
  if (typeof mountedSession !== 'string' || mountedSession === '') return false
  if (typeof requestSession !== 'string' || requestSession === '') return true
  if (requestSession === mountedSession) return true
  if (sessionsById === undefined || sessionsById === null) return false

  const seen = new Set([requestSession])
  let cursor = requestSession
  while (cursor !== undefined) {
    const entry = sessionsById[cursor]
    if (entry === undefined || entry === null || entry.origin !== 'subagent') return false
    const parentId = entry.parentId
    if (typeof parentId !== 'string' || parentId === '' || seen.has(parentId)) return false
    if (parentId === mountedSession) return true
    seen.add(parentId)
    cursor = parentId
  }
  return false
}

/**
 * Select unhandled open requests that should open on the currently mounted
 * session, leaving requests for other sessions untouched.
 * @param requests - open requests returned by the host.
 * @param handled - set of request ids already opened or settled.
 * @param mounted - result of {@link readMountedSession}.
 * @param sessionsById - optional session lookup map for subagent lineage.
 * @returns matched requests to acknowledge and the latest one to open.
 */
export function selectOpenRequestsForMounted(requests, handled, mounted, sessionsById) {
  const list = Array.isArray(requests) ? requests : []
  const fresh = list.filter(request => request !== null && request !== undefined && !handled.has(request.id))
  if (fresh.length === 0) return { matched: [], latest: null }
  if (!mounted?.supported) {
    return { matched: fresh, latest: fresh[fresh.length - 1] }
  }
  const matched = fresh.filter(request => isOpenRequestForSession(request.session, mounted.sessionId, sessionsById))
  return {
    matched,
    latest: matched.length > 0 ? matched[matched.length - 1] : null,
  }
}

/**
 * Whether an error from `sidebarRight.openResource`/`openTab` indicates the
 * target session's rightbar surface is not mounted yet and should be retried.
 * @param error - thrown error value.
 * @returns true when the failure is transient and should not be acknowledged.
 */
export function isTransientSurfaceError(error) {
  const message = String(error?.message ?? error ?? '')
  return /no session surface|not mounted/i.test(message)
}
