/**
 * Scene-coordinate-bound loading & retry placeholder overlay for non-blocking
 * Canvas image generation (both panel-initiated and Agent-initiated).
 *
 * Pure visual overlay: never mutates Excalidraw scene elements, autosave files,
 * or the Undo stack. Tracks pan/zoom/target drags on scene changes with zero
 * re-renders while idle, and keeps the Canvas fully interactive (`pointer-events: none`
 * everywhere except the card's Cancel / Retry / Close buttons).
 *
 * @module dsh-excalidraw-canvas/client/generation-overlay
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import { projectJobToViewport } from './generation-jobs.js'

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
  else if (job.mode === 'gif') base = t('ai.modeGif')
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

// Move the card during Excalidraw's own update, before the browser paints.
// React owns the content. A pan only changes the composited translation.
function trackCard(card, job) {
  let previous
  return (elements, appState) => {
    const box = projectJobToViewport(job, elements, appState)
    if (previous?.visible !== box.visible) card.hidden = !box.visible
    if (!box.visible) {
      previous = box
      return
    }
    if (!previous?.visible || previous.left !== box.left || previous.top !== box.top) {
      card.style.transform = `translate3d(${box.left}px, ${box.top}px, 0)`
    }
    if (!previous?.visible || previous.width !== box.width || previous.height !== box.height) {
      card.style.width = `${box.width}px`
      card.style.height = `${box.height}px`
      // Move the close button outside when its corner would overlap the ring.
      card.toggleAttribute('data-tiny', box.width < 76 && box.height < 76)
    }
    if (!previous?.visible || previous.compact !== box.compact) card.toggleAttribute('data-compact', box.compact)
    previous = box
  }
}

/**
 * Overlay rendering all active & errored generation placeholder cards for the
 * currently displayed Canvas.
 */
export function GenerationOverlay(props) {
  const { apiRef, syncRef, jobs, t, dark = false, onCancel, onRetry, onDismiss } = props
  const overlayRef = useRef(null)
  const [now, setNow] = useState(() => Date.now())
  const seenFocusRef = useRef(new Set())

  const hasRunning = jobs.some(job => job.status === 'running')

  // onChange also covers initial scenes that finish loading after this overlay mounts.
  useLayoutEffect(() => {
    if (!jobs.length) return
    const cards = jobs.map((job, index) => trackCard(overlayRef.current.children[index], job))
    syncRef.current = (elements, appState) => {
      for (const sync of cards) sync(elements, appState)
    }
    const api = apiRef.current
    if (api) syncRef.current(api.getSceneElements(), api.getAppState())
    return () => { syncRef.current = null }
  }, [apiRef, syncRef, jobs])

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

  if (jobs.length === 0) return null

  return (
    <div ref={overlayRef} className={`dxc-gen-overlay ${dark ? 'dxc-gen-overlay--dark' : 'dxc-gen-overlay--light'}`} aria-live="polite">
      {jobs.map((job) => {
        const isError = job.status === 'error'
        const canControl = job.source !== 'agent'
        const badge = modeBadgeText(job, t)
        return (
          <div key={job.id} hidden className={[
            'dxc-gen-card',
            job.anchor === 'replace' ? 'dxc-gen-card--replace' : '',
            isError ? 'dxc-gen-card--error' : '',
          ].filter(Boolean).join(' ')}>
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
                {job.error && (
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
                <svg className="dxc-gen-spinner" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <circle cx="12" cy="12" r="10" opacity="0.22" />
                  <circle cx="12" cy="12" r="10" strokeDasharray="17 46" strokeLinecap="round" />
                </svg>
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
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
