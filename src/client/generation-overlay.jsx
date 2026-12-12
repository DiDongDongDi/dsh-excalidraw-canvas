/**
 * Scene-coordinate-bound loading & retry placeholder overlay for non-blocking
 * Canvas image generation (both panel-initiated and Agent-initiated).
 *
 * Pure visual overlay: never mutates Excalidraw scene elements, autosave files,
 * or the Undo stack. Tracks pan/zoom/target drags at 60ms cadence with zero
 * re-renders while idle, and keeps the Canvas fully interactive (`pointer-events: none`
 * everywhere except the card's Cancel / Retry / Close buttons).
 *
 * @module dsh-excalidraw-canvas/client/generation-overlay
 */
import { useEffect, useRef, useState } from 'react'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import { projectJobToViewport } from './generation-jobs.js'

const POLL_MS = 60

function formatElapsed(startedAt, now) {
  const sec = Math.max(0, Math.floor((now - (startedAt || now)) / 1000))
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}m ${s < 10 ? `0${s}` : s}s`
}

function modeBadgeText(job, t) {
  const prefix = job.source === 'agent' ? 'Agent · ' : ''
  let base
  if (job.mode === 'svg_layering') base = t('job.modeSvg')
  else if (job.mode === 'inpaint') base = t('job.modeInpaint')
  else if (job.mode === 'upscale') base = `${t('job.modeUpscale')}${job.imageSize ? ` ${job.imageSize}` : ''}`
  else if (job.mode === 'decompose') base = t('job.modeDecompose')
  else if (job.mode === 'segment') base = t('job.modeSegment')
  else if (job.mode === 'layers') base = t('job.modeLayers')
  else if (job.anchor === 'replace' || job.anchor === 'beside') base = t('job.modeRedraw')
  else base = t('job.modeSingle')
  const layersSuffix = (job.layerCount ?? 1) > 1 ? ` · ${job.layerCount}${t('job.layerUnit')}` : ''
  return `${prefix}${base}${layersSuffix}`
}

/**
 * Overlay rendering all active & errored generation placeholder cards for the
 * currently displayed Canvas.
 * @param props - `{ apiRef, jobs, t, onCancel, onRetry, onDismiss }`.
 */
export function GenerationOverlay(props) {
  const { apiRef, jobs, t, dark = false, onCancel, onRetry, onDismiss } = props
  const [rects, setRects] = useState({})
  const [now, setNow] = useState(() => Date.now())
  const sigRef = useRef('')
  const seenFocusRef = useRef(new Set())
  const jobsRef = useRef(jobs)
  jobsRef.current = jobs

  const hasRunning = jobs.some(job => job.status === 'running')

  // 1-second elapsed timer only while at least one job is running.
  useEffect(() => {
    if (!hasRunning) return undefined
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [hasRunning])

  // Gentle one-time pan-into-view when a brand-new job spawns completely off-screen.
  useEffect(() => {
    const api = apiRef.current
    if (!api || jobs.length === 0) return
    const appState = api.getAppState?.()
    if (!appState) return
    const elements = api.getSceneElements?.() ?? []
    for (const job of jobs) {
      if (job.status !== 'running' || seenFocusRef.current.has(job.id)) continue
      seenFocusRef.current.add(job.id)
      const proj = projectJobToViewport(job, elements, appState)
      const vw = Number(appState.width ?? 0)
      const vh = Number(appState.height ?? 0)
      const clippedOrHidden = !proj.visible
        || (vw > 0 && vh > 0 && (proj.top < 64 || proj.left < 12 || proj.top + proj.height > vh - 12 || proj.left + proj.width > vw - 12))
      if (clippedOrHidden && job.rect) {
        const zoom = Number(appState.zoom?.value ?? 1)
        if (zoom > 0 && vw > 0 && vh > 0) {
          const topInset = Math.min(56, vh * 0.12)
          const nextScrollX = vw / (2 * zoom) - (job.rect.x + job.rect.width / 2)
          const nextScrollY = (vh + topInset) / (2 * zoom) - (job.rect.y + job.rect.height / 2)
          api.updateScene?.({
            appState: { scrollX: nextScrollX, scrollY: nextScrollY },
            captureUpdate: CaptureUpdateAction.NEVER,
          })
          break
        }
      }
    }
  }, [apiRef, jobs])

  // Track Excalidraw viewport pan/zoom & live target drags for active placeholders.
  useEffect(() => {
    if (jobs.length === 0) {
      if (sigRef.current !== '') {
        sigRef.current = ''
        setRects({})
      }
      return undefined
    }
    let frame = 0
    let disposed = false
    let last = 0
    const sync = (ts) => {
      if (disposed) return
      if (ts - last >= POLL_MS) {
        last = ts
        const api = apiRef.current
        if (api) {
          const elements = api.getSceneElements?.() ?? []
          const appState = api.getAppState?.()
          const nextMap = {}
          const sigParts = []
          for (const job of jobsRef.current) {
            const p = projectJobToViewport(job, elements, appState)
            nextMap[job.id] = p
            sigParts.push(`${job.id}:${p.visible ? 1 : 0}:${p.compact ? 1 : 0}:${p.left}:${p.top}:${p.width}:${p.height}`)
          }
          const sig = sigParts.join('|')
          if (sig !== sigRef.current) {
            sigRef.current = sig
            setRects(nextMap)
          }
        }
      }
      frame = window.requestAnimationFrame(sync)
    }
    frame = window.requestAnimationFrame(sync)
    return () => {
      disposed = true
      window.cancelAnimationFrame(frame)
    }
  }, [apiRef, jobs.length])

  if (jobs.length === 0) return null

  return (
    <div className={`dxc-gen-overlay ${dark ? 'dxc-gen-overlay--dark' : 'dxc-gen-overlay--light'}`} aria-live="polite">
      {jobs.map((job) => {
        const box = rects[job.id]
        if (!box || !box.visible) return null
        const isReplace = job.anchor === 'replace'
        const isError = job.status === 'error'
        const canControl = job.source !== 'agent'
        const badge = modeBadgeText(job, t)
        return (
          <div
            key={job.id}
            className={[
              'dxc-gen-card',
              isReplace ? 'dxc-gen-card--replace' : '',
              isError ? 'dxc-gen-card--error' : '',
              box.compact ? 'dxc-gen-card--compact' : '',
            ].filter(Boolean).join(' ')}
            style={{
              left: `${box.left}px`,
              top: `${box.top}px`,
              width: `${box.width}px`,
              height: `${box.height}px`,
            }}
          >
            {canControl && !isError && (
              <button
                type="button"
                className="dxc-gen-close"
                title={t('job.cancel')}
                aria-label={t('job.cancel')}
                onPointerDown={e => e.stopPropagation()}
                onClick={e => { e.stopPropagation(); onCancel?.(job.id) }}
              >
                ×
              </button>
            )}
            {isError ? (
              <div className="dxc-gen-body">
                <span className="dxc-gen-badge dxc-gen-badge--error">{t('job.failed')}</span>
                {!box.compact && job.error && (
                  <p className="dxc-gen-error-text" title={job.error}>{job.error}</p>
                )}
                {canControl && (
                  <div className="dxc-gen-actions" onPointerDown={e => e.stopPropagation()}>
                    <button
                      type="button"
                      className="dxc-button dxc-primary"
                      onClick={e => { e.stopPropagation(); onRetry?.(job) }}
                    >
                      {t('job.retry')}
                    </button>
                    {job.retryDescriptor?.editPreset && (
                      <button type="button" className="dxc-button" disabled={!props.onEdit}
                        onClick={e => { e.stopPropagation(); props.onEdit?.(job) }}>
                        {t('job.edit')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="dxc-button dxc-quiet"
                      onClick={e => { e.stopPropagation(); onDismiss?.(job.id) }}
                    >
                      {t('job.dismiss')}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="dxc-gen-body">
                <span className="dxc-gen-spinner" aria-hidden="true" />
                {!box.compact && (
                  <>
                    <span className="dxc-gen-badge">{badge}</span>
                    {(job.profileLabel || job.profile) && (
                      <span
                        className="dxc-job-profile"
                        title={job.profileLabel || (job.profile === 'default' ? t('ai.profileDefaultShort') : job.profile)}
                      >
                        {job.profileLabel || (job.profile === 'default' ? t('ai.profileDefaultShort') : job.profile)}
                      </span>
                    )}
                    {job.prompt && (
                      <p className="dxc-gen-prompt" title={job.prompt}>{job.prompt}</p>
                    )}
                    <span className="dxc-gen-timer">{formatElapsed(job.startedAt, now)}</span>
                  </>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
