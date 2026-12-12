/**
 * Browser UI controls for pluggable Image Backends:
 * - Top-toolbar AI Generate popover (single image + custom multi-layer batch)
 * - Image Backend settings modal (provider / baseUrl / model / masked apiKey / command / profiles / probe)
 * - Floating Selection Capsule Toolbar above active Excalidraw selections
 *
 * @module dsh-excalidraw-canvas/client/ai-controls
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { dataUrl } from './asset-transfer.js'
import { modelKey, nearestRatio, ratios as RATIOS } from './gallery-models.js'
import { canvasApi } from './api.js'
import { GearIcon, LayersIcon, SendIcon, SparklesIcon } from './icons.jsx'
import { computeSelectionToolbarState, selectionPopoverPosition } from './selection-toolbar.js'
import { computeBackendSelectorState, PROVIDER_SHORT } from './backend-selector.js'
import { onThemePreferenceStored, readThemePreference, storeThemePreference } from './theme-preference.js'
import { emitPosterFontSettingsChange } from './poster-fonts.js'

const DEFAULT_URLS = {
  openai: 'https://api.openai.com/v1',
  ark: 'https://ark.cn-beijing.volces.com/api/v3',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
}
const DEFAULT_MODELS = {
  openai: 'gpt-image-1',
  ark: 'doubao-seedream-4-5-251128',
  gemini: 'gemini-2.5-flash-image',
}

/** Parse one-per-line custom layer prompts into structured `items`. */
function parseLayerLines(text, aspectRatio) {
  const lines = String(text ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  return lines.map((line, index) => {
    const match = /^([A-Za-z0-9_-]{1,16})\s*[:：]\s*(.+)$/.exec(line)
    const layerId = match ? match[1] : `L${index + 1}`
    const prompt = match ? match[2].trim() : line
    return {
      layerId,
      label: layerId,
      role: index === 0 ? 'background' : 'layer',
      z: lines.length - index,
      transparent: index > 0,
      aspectRatio,
      prompt,
    }
  })
}

/** Top-toolbar AI Generate popover (single image + custom multi-layer mode). */
export function AiGeneratePopover(props) {
  const { t, target, sessionId, initialMode = 'single', libraryReference, referenceElementId = null, onClose, onOpenSettings, onSubmitJob, onGenerated, onError } = props
  const [config, setConfig] = useState(null)
  const [mode, setMode] = useState(initialMode)
  const [prompt, setPrompt] = useState(props.preset?.text ?? '')
  const [ratio, setRatio] = useState(props.preset?.ratio ?? '1:1')
  const [transparent, setTransparent] = useState(props.preset?.transparent ?? false)
  const [includePreview, setIncludePreview] = useState(false)
  const [profile, setProfile] = useState(props.preset?.profile ?? '')
  const [busy, setBusy] = useState(false)
  const { draftRef, preset } = props
  const [attach, setAttach] = useState(false)
  const [imageError, setImageError] = useState(false)
  const ratioEdited = useRef(false)

  useEffect(() => {
    if (!preset) return
    setMode('single')
    setPrompt(preset.text)
    setAttach(preset.attach ?? false)
    setImageError(false)
    ratioEdited.current = false
    if (preset.ratio) {
      setRatio(preset.ratio)
      return
    }
    // An auto-matched variant may not have been visible in the gallery.
    const image = new Image()
    image.fetchPriority = 'high'
    image.onload = () => {
      if (!ratioEdited.current) setRatio(nearestRatio(image.naturalWidth / image.naturalHeight))
    }
    image.src = canvasApi.galleryImage(preset.picture)
    return () => { image.onload = null }
  }, [preset])

  useEffect(() => {
    setMode(initialMode)
  }, [initialMode])

  useEffect(() => {
    let cancelled = false
    void canvasApi.imageConfig().then(data => {
      if (cancelled) return
      setConfig(data)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  const selector = computeBackendSelectorState({
    config,
    mode,
    transparent: mode === 'single' ? transparent : (mode === 'layers'),
    selectedProfile: profile,
    defaultLabel: t('ai.profileDefaultShort'),
    autoFormatter: label => t('ai.profileAuto').replace('{label}', label),
  })

  useEffect(() => {
    if (!draftRef) return
    draftRef.current = { prompt, model:selector.effectiveModel, profile, hasImage:!!(libraryReference || referenceElementId || attach) }
    return () => { draftRef.current = null }
  }, [prompt, selector.effectiveModel, profile, attach, libraryReference, referenceElementId, draftRef])

  const submit = useCallback(async () => {
    if (busy || !target) return
    const trimmed = prompt.trim()
    if (trimmed === '') return
    const payload = {
      ...(target.path ? { path: target.path } : { name: target.name }),
      session: sessionId,
      ...(profile !== '' ? { profile } : {}),
      aspectRatio: ratio,
      ...(libraryReference ? { reference: libraryReference } : {}),
      ...(referenceElementId ? { reference: { elementId: referenceElementId } } : {}),
    }
    let jobMode = 'single'
    let layerCount = 1
    if (mode === 'layers') {
      const parsedItems = parseLayerLines(trimmed, ratio)
      payload.items = parsedItems
      payload.placement = 'frames'
      payload.includeOriginal = Boolean(referenceElementId)
      payload.includeComposite = true
      jobMode = 'layers'
      layerCount = parsedItems.length
    } else if (mode === 'svg') {
      payload.mode = 'svg_layering'
      payload.prompt = trimmed
      payload.includePreview = includePreview
      jobMode = 'svg_layering'
    } else {
      payload.prompt = trimmed
      payload.transparent = transparent
      payload.placement = 'row'
      if (preset) {
        payload.galleryCase = preset.record
        if (attach) {
          setBusy(true)
          try {
            const res = await fetch(canvasApi.galleryImage(preset.picture))
            if (!res.ok) throw new Error()
            const blob = await res.blob()
            payload.reference = { mimeType:blob.type, dataBase64:(await dataUrl(blob)).split(',')[1], sourceRef:preset.picture }
          } catch {
            setImageError(true)
            return
          } finally {
            setBusy(false)
          }
        }
      }
    }

    if (typeof onSubmitJob === 'function') {
      onSubmitJob({
        target,
        editPreset:preset && mode === 'single' ? { ...preset, text:prompt, ratio, profile, transparent, attach } : null,
        mode: jobMode,
        profile: selector.effectiveProfile,
        profileLabel: selector.effectiveLabel,
        prompt: trimmed,
        aspectRatio: ratio,
        layerCount,
        anchor: referenceElementId ? 'beside' : 'below',
        targetIds: referenceElementId ? [referenceElementId] : [],
        payload,
      })
      onClose()
      return
    }

    setBusy(true)
    try {
      const res = await canvasApi.generateImage(payload)
      if (res.applied) {
        onGenerated(res.summary || t('ai.done'))
        onClose()
      } else {
        onError(res.summary || res.error || t('error.ops'))
      }
    } catch (error) {
      onError(error.payload?.summary || error.message)
    } finally {
      setBusy(false)
    }
  }, [busy, includePreview, mode, onClose, onError, onGenerated, onSubmitJob, profile, prompt, ratio, libraryReference, referenceElementId, selector.effectiveLabel, selector.effectiveProfile, sessionId, t, target, transparent, preset, attach])

  return (
    <div className="dxc-ai-popover" role="dialog" aria-label={t('ai.title')}>
      <div className="dxc-ai-header">
        <strong>{t('ai.title')}</strong>
        <button
          type="button"
          className="dxc-icon-button"
          title={t('ai.settings')}
          aria-label={t('ai.settings')}
          onClick={onOpenSettings}
        >
          <GearIcon size={14} />
        </button>
      </div>

      {libraryReference && <small>{libraryReference.name}</small>}
      {preset && mode === 'single' && <>
        <small>{t('gallery.case')} · {preset.record.title}</small>
        <label className="dxc-ai-check">
          <input type="checkbox" checked={attach} onChange={e => setAttach(e.target.checked)}/>
          {t('gallery.attach')}
        </label>
        {!preset.verified.includes(modelKey(selector.effectiveModel)) && <small>{t('gallery.unverified')}</small>}
        {attach && imageError && <div role="alert">{t('gallery.missing')}</div>}
      </>}
      <div className="dxc-ai-tabs">
        <button
          type="button"
          className={`dxc-ai-tab ${mode === 'single' ? 'dxc-ai-tab--active' : ''}`}
          onClick={() => setMode('single')}
        >
          {t('ai.modeSingle')}
        </button>
        <button
          type="button"
          className={`dxc-ai-tab ${mode === 'svg' ? 'dxc-ai-tab--active' : ''}`}
          onClick={() => setMode('svg')}
        >
          {t('ai.modeSvg')}
        </button>
        <button
          type="button"
          className={`dxc-ai-tab ${mode === 'layers' ? 'dxc-ai-tab--active' : ''}`}
          onClick={() => setMode('layers')}
        >
          {t('ai.modeLayers')}
        </button>
      </div>

      {config !== null && config.configured !== true && (
        <div className="dxc-ai-note">{t('ai.unconfigured')}</div>
      )}

      <textarea
        className="dxc-ai-textarea"
        value={prompt}
        onChange={e => setPrompt(e.target.value)}
        placeholder={mode === 'layers' ? t('ai.layersPlaceholder') : (mode === 'svg' ? t('ai.svgPlaceholder') : t('ai.promptPlaceholder'))}
        onKeyDown={e => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            void submit()
          } else if (e.key === 'Escape') {
            onClose()
          }
        }}
      />

      <div className="dxc-ai-row">
        <select className="dxc-select" aria-label={t('ai.ratio')} value={ratio} onChange={e => { ratioEdited.current = true; setRatio(e.target.value) }}>
          {RATIOS.map(r => <option key={r} value={r}>{r}</option>)}
        </select>
        {mode === 'single' && (
          <label className="dxc-ai-check">
            <input type="checkbox" checked={transparent} onChange={e => setTransparent(e.target.checked)} />
            <span>{t('ai.transparent')}</span>
          </label>
        )}
        {mode === 'svg' && (
          <label className="dxc-ai-check">
            <input type="checkbox" checked={includePreview} onChange={e => setIncludePreview(e.target.checked)} />
            <span>{t('ai.includePreview')}</span>
          </label>
        )}
        {config?.configured === true && (
          <select
            className="dxc-select dxc-ai-select-compact"
            aria-label={t('ai.profile')}
            title={selector.effectiveModel ? `${selector.effectiveLabel} · ${selector.effectiveModel}` : selector.effectiveLabel}
            value={profile}
            onChange={e => setProfile(e.target.value)}
          >
            {selector.options.map(opt => (
              <option key={opt.value || '__auto__'} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        )}
      </div>

      {selector.warnArkTransparent && (
        <div className="dxc-ai-warn">{t('ai.arkTransparentHint')}</div>
      )}

      <div className="dxc-ai-row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="dxc-button dxc-quiet" onClick={onClose}>{t('prompt.cancel')}</button>
        <button
          type="button"
          className="dxc-button dxc-primary"
          disabled={busy || prompt.trim() === ''}
          onClick={() => void submit()}
        >
          {busy ? t('ai.generating') : t('ai.generate')}
        </button>
      </div>
    </div>
  )
}

/** Shared Image Backend form (`openai`, `ark`, `gemini`, `command`) used by both DSH Plugin Settings and the fallback modal. */
export function ImageSettingsForm(props) {
  const { t, onSaved, onAfterSave, variant = 'modal' } = props
  const [config, setConfig] = useState(null)
  const [editorTarget, setEditorTarget] = useState(null) // null | { mode: 'new' } | { mode: 'edit', key: string }
  const [newName, setNewName] = useState('')
  const [provider, setProvider] = useState('openai')
  const [baseUrl, setBaseUrl] = useState(DEFAULT_URLS.openai)
  const [model, setModel] = useState(DEFAULT_MODELS.openai)
  const [apiKey, setApiKey] = useState('')
  const [keyPreview, setKeyPreview] = useState('')
  const [executable, setExecutable] = useState('')
  const [argsText, setArgsText] = useState('')
  const [concurrency, setConcurrency] = useState(3)
  const [watermark, setWatermark] = useState(false)
  const [probe, setProbe] = useState(null)
  const [busy, setBusy] = useState(false)
  const baselineRef = useRef(null)

  const openEditorForEntry = useCallback((key, entry) => {
    const nextProvider = entry?.provider || 'openai'
    const nextBaseUrl = entry?.baseUrl || DEFAULT_URLS[nextProvider] || ''
    const nextModel = entry?.model || DEFAULT_MODELS[nextProvider] || ''
    const nextExecutable = entry?.command?.executable || ''
    const nextArgsText = (entry?.command?.args ?? []).join(' ')
    const nextConcurrency = entry?.concurrency ?? 3
    const nextWatermark = entry?.watermark === true
    setEditorTarget({ mode: 'edit', key })
    setNewName('')
    setProvider(nextProvider)
    setBaseUrl(nextBaseUrl)
    setModel(nextModel)
    setApiKey('')
    setKeyPreview(entry?.apiKeyPreview || '')
    setExecutable(nextExecutable)
    setArgsText(nextArgsText)
    setConcurrency(nextConcurrency)
    setWatermark(nextWatermark)
    setProbe(null)
    baselineRef.current = {
      key,
      provider: nextProvider,
      baseUrl: nextBaseUrl,
      model: nextModel,
      executable: nextExecutable,
      argsText: nextArgsText,
      concurrency: nextConcurrency,
      watermark: nextWatermark,
    }
  }, [])

  const openNewEditor = useCallback(() => {
    setEditorTarget({ mode: 'new' })
    setNewName('')
    setProvider('ark')
    setBaseUrl(DEFAULT_URLS.ark)
    setModel(DEFAULT_MODELS.ark)
    setApiKey('')
    setKeyPreview('')
    setExecutable('')
    setArgsText('')
    setConcurrency(3)
    setWatermark(false)
    setProbe(null)
    baselineRef.current = null
  }, [])

  const hydrateFromConfig = useCallback((data, autoOpenIfEmpty = false) => {
    setConfig(data)
    const hasAnyConfigured = data?.configured === true || (data?.profiles ?? []).length > 0
    if (autoOpenIfEmpty && !hasAnyConfigured) {
      openEditorForEntry('default', data?.defaultBackend ?? data?.active ?? null)
    }
  }, [openEditorForEntry])

  useEffect(() => {
    let cancelled = false
    void canvasApi.imageConfig().then(data => {
      if (!cancelled) hydrateFromConfig(data, true)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [hydrateFromConfig])

  const onProviderChange = useCallback((next) => {
    setProvider(next)
    if (DEFAULT_URLS[next]) {
      const knownDefaults = Object.values(DEFAULT_URLS)
      if (baseUrl === '' || knownDefaults.includes(baseUrl)) {
        setBaseUrl(DEFAULT_URLS[next])
      }
    }
    if (DEFAULT_MODELS[next]) {
      const knownModels = Object.values(DEFAULT_MODELS)
      if (model === '' || knownModels.includes(model)) {
        setModel(DEFAULT_MODELS[next])
      }
    }
  }, [baseUrl, model])

  /** Build a minimal partial patch containing ONLY fields modified by the user. */
  const buildPatch = useCallback((full = false) => {
    const base = baselineRef.current
    const creatingNew = editorTarget?.mode === 'new'
    const targetProfile = creatingNew ? newName.trim() : (editorTarget?.key || 'default')
    const sendAll = full || creatingNew || base === null

    const patch = { profileName: targetProfile }
    if (sendAll || provider !== base.provider) patch.provider = provider
    const nextConc = Number(concurrency) || 3
    if (sendAll || nextConc !== base.concurrency) patch.concurrency = nextConc

    if (provider === 'command') {
      if (sendAll || executable.trim() !== base.executable || argsText.trim() !== base.argsText) {
        patch.command = {
          executable: executable.trim(),
          args: argsText.trim() === '' ? [] : argsText.trim().split(/\s+/),
        }
      }
      if (model.trim() !== '' && (sendAll || model.trim() !== base.model)) patch.model = model.trim()
    } else {
      if (sendAll || baseUrl.trim() !== base.baseUrl) patch.baseUrl = baseUrl.trim()
      if (sendAll || model.trim() !== base.model) patch.model = model.trim()
      if (provider === 'ark' && (sendAll || watermark !== base.watermark)) patch.watermark = watermark
      // Only send apiKey if the user typed a new value; blank preserves existing/rotated token on disk.
      if (apiKey.trim() !== '') patch.apiKey = apiKey.trim()
    }
    return patch
  }, [apiKey, argsText, baseUrl, concurrency, editorTarget, executable, model, newName, provider, watermark])

  const handleSave = useCallback(async () => {
    if (editorTarget?.mode === 'new' && newName.trim() === '') {
      setProbe({ ok: false, message: t('ai.cfgProfileNameRequired') })
      return
    }
    setBusy(true)
    setProbe(null)
    try {
      const updated = await canvasApi.saveImageConfig(buildPatch(false))
      hydrateFromConfig(updated, false)
      setEditorTarget(null)
      setNewName('')
      setProbe({ ok: true, message: t('ai.cfgSaved') })
      onSaved?.(t('ai.cfgSaved'))
      if (variant === 'modal') onAfterSave?.()
    } catch (error) {
      setProbe({ ok: false, message: error.message })
    } finally {
      setBusy(false)
    }
  }, [buildPatch, editorTarget, hydrateFromConfig, newName, onAfterSave, onSaved, t, variant])

  const handleTest = useCallback(async (profileKey = null) => {
    setBusy(true)
    setProbe({ ok: null, message: t('ai.cfgTesting') })
    try {
      const body = profileKey !== null
        ? { profile: profileKey }
        : {
          ...buildPatch(true),
          ...(editorTarget?.mode === 'new' ? { isNew: true } : { profile: editorTarget?.key || 'default' }),
        }
      const res = await canvasApi.testImageConfig(body)
      setProbe(res)
    } catch (error) {
      setProbe({ ok: false, message: error.message })
    } finally {
      setBusy(false)
    }
  }, [buildPatch, editorTarget, t])

  const handleRoleChange = useCallback(async (roleKey, targetName) => {
    setBusy(true)
    setProbe(null)
    try {
      const updated = await canvasApi.saveImageConfig({
        roles: { [roleKey]: targetName === '' ? null : targetName },
      })
      hydrateFromConfig(updated, false)
      setProbe({ ok: true, message: t('ai.cfgRoleSaved') })
      onSaved?.(t('ai.cfgRoleSaved'))
    } catch (error) {
      setProbe({ ok: false, message: error.message })
    } finally {
      setBusy(false)
    }
  }, [hydrateFromConfig, onSaved, t])

  const handleDeleteProfile = useCallback(async (profileKey) => {
    if (!profileKey || profileKey === 'default') return
    setBusy(true)
    setProbe(null)
    try {
      const updated = await canvasApi.saveImageConfig({ deleteProfile: profileKey })
      hydrateFromConfig(updated, false)
      if (editorTarget?.mode === 'edit' && editorTarget.key === profileKey) setEditorTarget(null)
      setProbe({ ok: true, message: t('ai.cfgProfileDeleted') })
      onSaved?.(t('ai.cfgProfileDeleted'))
    } catch (error) {
      setProbe({ ok: false, message: error.message })
    } finally {
      setBusy(false)
    }
  }, [editorTarget, hydrateFromConfig, onSaved, t])

  const profiles = config?.profiles ?? []
  const defaultEntry = config?.defaultBackend ?? null
  const roles = config?.roles ?? { generate: null, layering: null }
  const roleChoices = [
    ...(defaultEntry ? [{ key: 'default', label: `${t('ai.profileDefaultShort')}${defaultEntry.model ? ` · ${defaultEntry.model}` : ''}` }] : []),
    ...profiles.map(p => ({ key: p.name, label: `${p.name} (${PROVIDER_SHORT[p.provider] || p.provider}${p.model ? ` · ${p.model}` : ''})` })),
  ]
  const allRows = [
    ...(defaultEntry ? [{ ...defaultEntry, key: 'default', displayName: t('ai.profileDefault'), removable: false }] : []),
    ...profiles.map(p => ({ ...p, key: p.name, displayName: p.name, removable: true })),
  ]

  return (
    <div className={variant === 'page' ? 'dxc-settings-form' : 'dxc-ai-form'}>
      {roleChoices.length > 0 && (
        <div className="dxc-roles-box">
          <div className="dxc-settings-section-head">
            <strong>{t('ai.cfgRolesTitle')}</strong>
            <span>{t('ai.cfgRolesHint')}</span>
          </div>
          <div className="dxc-roles-grid">
            <div className="dxc-ai-field">
              <label>{t('ai.cfgRoleGenerate')}</label>
              <select
                className="dxc-select"
                disabled={busy}
                value={roles.generate ?? ''}
                onChange={e => void handleRoleChange('generate', e.target.value)}
              >
                <option value="">{t('ai.cfgRoleAuto')}</option>
                {roleChoices.map(opt => <option key={opt.key} value={opt.key}>{opt.label}</option>)}
              </select>
            </div>
            <div className="dxc-ai-field">
              <label>{t('ai.cfgRoleLayering')}</label>
              <select
                className="dxc-select"
                disabled={busy}
                value={roles.layering ?? ''}
                onChange={e => void handleRoleChange('layering', e.target.value)}
              >
                <option value="">{t('ai.cfgRoleAuto')}</option>
                {roleChoices.map(opt => <option key={opt.key} value={opt.key}>{opt.label}</option>)}
              </select>
            </div>
          </div>
        </div>
      )}

      <div className="dxc-profile-list-head">
        <strong>{t('ai.cfgProfilesTitle')}</strong>
        <button type="button" className="dxc-button" disabled={busy} onClick={openNewEditor}>
          + {t('ai.cfgAddProfile')}
        </button>
      </div>

      <div className="dxc-profile-list">
        {allRows.map(row => {
          const isEditing = editorTarget?.mode === 'edit' && editorTarget.key === row.key
          const isGenRole = roles.generate === row.key
          const isLayerRole = roles.layering === row.key
          return (
            <div key={row.key} className={`dxc-profile-card ${isEditing ? 'dxc-profile-card--editing' : ''}`}>
              <div className="dxc-profile-meta">
                <div className="dxc-profile-title-row">
                  <span className="dxc-profile-name">{row.displayName}</span>
                  {row.provider && (
                    <span className="dxc-profile-badge">{PROVIDER_SHORT[row.provider] || row.provider}</span>
                  )}
                  {isGenRole && <span className="dxc-profile-badge dxc-profile-badge--role">{t('ai.cfgBadgeGenerate')}</span>}
                  {isLayerRole && <span className="dxc-profile-badge dxc-profile-badge--role">{t('ai.cfgBadgeLayering')}</span>}
                </div>
                <span className="dxc-profile-sub">
                  {row.configured
                    ? `${row.model || row.command?.executable || row.provider}${row.apiKeyPreview ? ` · ${row.apiKeyPreview}` : ''}`
                    : t('ai.cfgNotConfigured')}
                </span>
              </div>
              <div className="dxc-profile-actions">
                <button
                  type="button"
                  className="dxc-button dxc-quiet"
                  disabled={busy}
                  onClick={() => openEditorForEntry(row.key, row)}
                >
                  {t('ai.cfgEdit')}
                </button>
                <button
                  type="button"
                  className="dxc-button dxc-quiet"
                  disabled={busy || !row.configured}
                  onClick={() => void handleTest(row.key)}
                >
                  {t('ai.cfgTest')}
                </button>
                {row.removable && (
                  <button
                    type="button"
                    className="dxc-button dxc-quiet"
                    disabled={busy}
                    onClick={() => void handleDeleteProfile(row.key)}
                  >
                    {t('ai.cfgDeleteProfile')}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {editorTarget !== null && (
        <div className="dxc-profile-editor">
          {editorTarget.mode === 'new' && (
            <div className="dxc-ai-field">
              <label>{t('ai.cfgNewProfileLabel')}</label>
              <input
                className="dxc-input"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder={t('ai.cfgNewProfilePlaceholder')}
              />
            </div>
          )}

          <div className="dxc-ai-field">
            <label>{t('ai.cfgProvider')}</label>
            <select className="dxc-select" value={provider} onChange={e => onProviderChange(e.target.value)}>
              <option value="ark">{t('ai.providerArk')}</option>
              <option value="gemini">{t('ai.providerGemini')}</option>
              <option value="openai">{t('ai.providerOpenAi')}</option>
              <option value="command">{t('ai.providerCommand')}</option>
            </select>
          </div>

          {provider === 'command' ? (
            <>
              <div className="dxc-ai-field">
                <label>{t('ai.cfgExecutable')}</label>
                <input className="dxc-input" value={executable} onChange={e => setExecutable(e.target.value)} placeholder="/usr/bin/python3" />
              </div>
              <div className="dxc-ai-field">
                <label>{t('ai.cfgArgs')}</label>
                <input className="dxc-input" value={argsText} onChange={e => setArgsText(e.target.value)} placeholder="/path/to/generate.py" />
              </div>
            </>
          ) : (
            <>
              <div className="dxc-ai-field">
                <label>{t('ai.cfgBaseUrl')}</label>
                <input className="dxc-input" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} />
              </div>
              <div className="dxc-ai-field">
                <label>{t('ai.cfgModel')}</label>
                <input className="dxc-input" value={model} onChange={e => setModel(e.target.value)} />
              </div>
              <div className="dxc-ai-field">
                <label>
                  {t('ai.cfgApiKey')}
                  {keyPreview ? ` (${t('ai.cfgKeySaved')}: ${keyPreview})` : ''}
                </label>
                <input
                  className="dxc-input"
                  type="password"
                  value={apiKey}
                  onChange={e => setApiKey(e.target.value)}
                  placeholder={keyPreview ? keyPreview : 'sk-... / AIza...'}
                />
              </div>
            </>
          )}

          {provider === 'ark' && (
            <label className="dxc-ai-check">
              <input
                type="checkbox"
                checked={!watermark}
                onChange={e => setWatermark(!e.target.checked)}
              />
              <span>{t('ai.cfgDisableWatermark')}</span>
            </label>
          )}

          <div className="dxc-ai-field" style={{ maxWidth: '160px' }}>
            <label>{t('ai.cfgConcurrency')}</label>
            <input
              className="dxc-input"
              type="number"
              min={1}
              max={6}
              value={concurrency}
              onChange={e => setConcurrency(e.target.value)}
            />
          </div>

          <div className="dxc-ai-row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="dxc-button dxc-quiet" disabled={busy} onClick={() => setEditorTarget(null)}>
              {t('ai.cfgCancelEdit')}
            </button>
            <button type="button" className="dxc-button" disabled={busy} onClick={() => void handleTest(null)}>
              {t('ai.cfgTest')}
            </button>
            <button type="button" className="dxc-button dxc-primary" disabled={busy} onClick={() => void handleSave()}>
              {t('ai.cfgSave')}
            </button>
          </div>
        </div>
      )}

      {probe !== null && (
        <div className={`dxc-settings-probe ${probe.ok === true ? 'dxc-status-saved' : probe.ok === false ? 'dxc-status-error' : ''}`}>
          {probe.message}
        </div>
      )}
    </div>
  )
}

/** Fallback modal for editing Image Backend settings when DSH plugin settings navigation is unavailable. */
export function ImageSettingsModal(props) {
  const { t, onClose, onSaved } = props
  return (
    <div className="dxc-ai-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dxc-ai-modal" role="dialog" aria-label={t('ai.cfgTitle')}>
        <div className="dxc-ai-header">
          <strong>{t('ai.cfgTitle')}</strong>
          <button type="button" className="dxc-button dxc-quiet" onClick={onClose}>{t('ai.cfgClose')}</button>
        </div>
        <ImageSettingsForm t={t} onSaved={onSaved} onAfterSave={onClose} variant="modal" />
      </div>
    </div>
  )
}

/** Format a byte count for human display in Plugin Settings. */
function formatBytes(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

/** Storage mode, non-destructive display compression, and GC maintenance card inside DSH Plugin Settings. */
function StorageSettingsCard(props) {
  const { t } = props
  const [storageMode, setStorageMode] = useState('sidecar')
  const [imageCompression, setImageCompression] = useState('lossless')
  const [maxImageDimension, setMaxImageDimension] = useState(0)
  const [stats, setStats] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)

  const refreshStats = useCallback(async () => {
    try {
      const next = await canvasApi.storageStats()
      setStats(next)
    } catch {
      // Best-effort metrics display.
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void canvasApi.storageConfig().then(cfg => {
      if (cancelled || !cfg) return
      setStorageMode(cfg.storageMode || 'sidecar')
      setImageCompression(cfg.imageCompression || 'lossless')
      setMaxImageDimension(Number(cfg.maxImageDimension ?? 0))
    }).catch(() => {})
    void refreshStats()
    return () => { cancelled = true }
  }, [refreshStats])

  const updateStoragePref = useCallback(async (patch) => {
    setBusy(true)
    setNotice(null)
    try {
      const next = await canvasApi.saveStorageConfig(patch)
      setStorageMode(next.storageMode)
      setImageCompression(next.imageCompression)
      setMaxImageDimension(Number(next.maxImageDimension ?? 0))
      setNotice({ ok: true, text: t('settings.storageSaved') })
    } catch (error) {
      setNotice({ ok: false, text: error.message })
    } finally {
      setBusy(false)
    }
  }, [t])

  const runGc = useCallback(async () => {
    setBusy(true)
    setNotice(null)
    try {
      const res = await canvasApi.storageGc({ force: true })
      await refreshStats()
      if (res.aborted) {
        setNotice({ ok: false, text: res.reason || t('settings.storageGcAborted') })
      } else {
        setNotice({
          ok: true,
          text: t('settings.storageGcDone')
            .replace('{removed}', String((res.removedAssets ?? 0) + (res.prunedInlineFiles ?? 0)))
            .replace('{freed}', formatBytes(res.freedBytes ?? 0)),
        })
      }
    } catch (error) {
      setNotice({ ok: false, text: error.message })
    } finally {
      setBusy(false)
    }
  }, [refreshStats, t])

  const runMigrate = useCallback(async () => {
    setBusy(true)
    setNotice(null)
    try {
      const res = await canvasApi.storageMigrate({ storageMode, imageCompression, maxImageDimension, pruneDeleted: true })
      await refreshStats()
      setNotice({
        ok: true,
        text: t('settings.storageMigrateDone')
          .replace('{count}', String(res.migrated ?? 0))
          .replace('{before}', formatBytes(res.beforeBytes ?? 0))
          .replace('{after}', formatBytes(res.afterBytes ?? 0)),
      })
    } catch (error) {
      setNotice({ ok: false, text: error.message })
    } finally {
      setBusy(false)
    }
  }, [imageCompression, maxImageDimension, refreshStats, storageMode, t])

  return (
    <section className="dxc-settings-card">
      <div className="dxc-settings-section-head">
        <strong>{t('settings.storageTitle')}</strong>
        <span>{t('settings.storageHint')}</span>
      </div>

      <div className="dxc-settings-row">
        <span className="dxc-settings-label">{t('settings.storageMode')}</span>
        <div className="dxc-segmented" role="radiogroup" aria-label={t('settings.storageMode')}>
          <button
            type="button"
            role="radio"
            aria-checked={storageMode === 'sidecar'}
            disabled={busy}
            className={`dxc-segmented-btn ${storageMode === 'sidecar' ? 'dxc-segmented-btn--active' : ''}`}
            onClick={() => void updateStoragePref({ storageMode: 'sidecar' })}
          >
            {t('settings.modeSidecar')}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={storageMode === 'inline'}
            disabled={busy}
            className={`dxc-segmented-btn ${storageMode === 'inline' ? 'dxc-segmented-btn--active' : ''}`}
            onClick={() => void updateStoragePref({ storageMode: 'inline' })}
          >
            {t('settings.modeInline')}
          </button>
        </div>
      </div>

      <div className="dxc-settings-row">
        <span className="dxc-settings-label">{t('settings.compression')}</span>
        <div className="dxc-segmented" role="radiogroup" aria-label={t('settings.compression')}>
          <button
            type="button"
            role="radio"
            aria-checked={imageCompression === 'lossless'}
            disabled={busy}
            className={`dxc-segmented-btn ${imageCompression === 'lossless' ? 'dxc-segmented-btn--active' : ''}`}
            onClick={() => void updateStoragePref({ imageCompression: 'lossless' })}
          >
            {t('settings.compressLossless')}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={imageCompression === 'webp'}
            disabled={busy}
            className={`dxc-segmented-btn ${imageCompression === 'webp' ? 'dxc-segmented-btn--active' : ''}`}
            onClick={() => void updateStoragePref({ imageCompression: 'webp' })}
          >
            {t('settings.compressWebp')}
          </button>
        </div>
      </div>

      {imageCompression === 'webp' && (
        <div className="dxc-settings-row">
          <span className="dxc-settings-label">{t('settings.maxDimension')}</span>
          <div className="dxc-segmented" role="radiogroup" aria-label={t('settings.maxDimension')}>
            {[0, 2048, 1600].map(dim => (
              <button
                key={dim}
                type="button"
                role="radio"
                aria-checked={maxImageDimension === dim}
                disabled={busy}
                className={`dxc-segmented-btn ${maxImageDimension === dim ? 'dxc-segmented-btn--active' : ''}`}
                onClick={() => void updateStoragePref({ maxImageDimension: dim })}
              >
                {dim === 0 ? t('settings.dimOriginal') : `${dim}px`}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="dxc-settings-probe">
        {t('settings.compressionNote')}
      </div>

      {stats !== null && (
        <div className="dxc-settings-stats">
          {t('settings.storageStats')
            .replace('{canvases}', String(stats.canvasCount ?? 0))
            .replace('{docSize}', formatBytes(stats.totalDocumentBytes ?? 0))
            .replace('{assets}', String(stats.sidecarAssetCount ?? 0))
            .replace('{assetSize}', formatBytes(stats.sidecarBytes ?? 0))
            .replace('{orphans}', String(stats.orphanAssetCount ?? 0))}
        </div>
      )}

      {notice !== null && (
        <div className={`dxc-settings-probe ${notice.ok ? 'dxc-status-saved' : 'dxc-status-error'}`}>
          {notice.text}
        </div>
      )}

      <div className="dxc-ai-row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="dxc-button" disabled={busy} onClick={() => void runGc()}>
          {t('settings.storageGc')}
        </button>
        <button type="button" className="dxc-button dxc-primary" disabled={busy} onClick={() => void runMigrate()}>
          {t('settings.storageMigrate')}
        </button>
      </div>
    </section>
  )
}

/** Official DSH Plugin Settings page rendered inside `plugins.bundle.config` (`dsh-excalidraw-canvas`). */
export function PluginSettingsPage(props) {
  const { t, view } = props
  const [themePref, setThemePref] = useState(() => readThemePreference())
  const [fontSource, setFontSource] = useState('cdn')
  const [fontCssUrl, setFontCssUrl] = useState('')
  const [fontNotice, setFontNotice] = useState(null)

  useEffect(() => onThemePreferenceStored(next => setThemePref(next)), [])

  useEffect(() => {
    let cancelled = false
    void canvasApi.storageConfig().then(cfg => {
      if (cancelled || !cfg) return
      setFontSource(cfg.posterFontSource || 'cdn')
      setFontCssUrl(cfg.posterFontCssUrl || '')
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  const selectTheme = useCallback((next) => {
    storeThemePreference(next)
    setThemePref(next)
  }, [])

  const saveFontPref = useCallback(async (patch) => {
    setFontNotice(null)
    try {
      const updated = await canvasApi.saveStorageConfig(patch)
      setFontSource(updated.posterFontSource || 'cdn')
      setFontCssUrl(updated.posterFontCssUrl || '')
      emitPosterFontSettingsChange(updated)
      setFontNotice({ ok: true, text: t('settings.fontSaved') })
    } catch (error) {
      setFontNotice({ ok: false, text: error.message })
    }
  }, [t])

  if (view === 'summary') {
    return <span>{t('settings.summary')}</span>
  }

  const themeOptions = [
    { id: 'system', label: t('settings.themeSystem') },
    { id: 'light', label: t('settings.themeLight') },
    { id: 'dark', label: t('settings.themeDark') },
  ]

  return (
    <div className="dxc-settings-page">
      <section className="dxc-settings-card">
        <div className="dxc-settings-section-head">
          <strong>{t('settings.canvasTitle')}</strong>
          <span>{t('settings.canvasThemeHint')}</span>
        </div>
        <div className="dxc-settings-row">
          <span className="dxc-settings-label">{t('settings.canvasTheme')}</span>
          <div className="dxc-segmented" role="radiogroup" aria-label={t('settings.canvasTheme')}>
            {themeOptions.map(opt => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={themePref === opt.id}
                className={`dxc-segmented-btn ${themePref === opt.id ? 'dxc-segmented-btn--active' : ''}`}
                onClick={() => selectTheme(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="dxc-settings-row">
          <span className="dxc-settings-label">{t('settings.posterFonts')}</span>
          <div className="dxc-segmented" role="radiogroup" aria-label={t('settings.posterFonts')}>
            {[
              { id: 'cdn', label: t('settings.fontCdn') },
              { id: 'local', label: t('settings.fontLocal') },
              { id: 'custom', label: t('settings.fontCustom') },
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={fontSource === opt.id}
                className={`dxc-segmented-btn ${fontSource === opt.id ? 'dxc-segmented-btn--active' : ''}`}
                onClick={() => void saveFontPref({ posterFontSource: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="dxc-settings-probe">{t('settings.posterFontsHint')}</div>
        {fontSource === 'custom' && (
          <div className="dxc-ai-row">
            <input
              className="dxc-input"
              style={{ flex: '1 1 auto' }}
              value={fontCssUrl}
              placeholder={t('settings.fontCustomUrlPlaceholder')}
              onChange={e => setFontCssUrl(e.target.value)}
            />
            <button
              type="button"
              className="dxc-button dxc-primary"
              onClick={() => void saveFontPref({ posterFontSource: 'custom', posterFontCssUrl: fontCssUrl })}
            >
              {t('ai.cfgSave')}
            </button>
          </div>
        )}
        {fontNotice !== null && (
          <div className={`dxc-settings-probe ${fontNotice.ok ? 'dxc-status-saved' : 'dxc-status-error'}`}>
            {fontNotice.text}
          </div>
        )}
      </section>

      <StorageSettingsCard t={t} />

      <section className="dxc-settings-card">
        <div className="dxc-settings-section-head">
          <strong>{t('settings.imageTitle')}</strong>
          <span>{t('settings.imageHint')}</span>
        </div>
        <ImageSettingsForm t={t} variant="page" />
      </section>
    </div>
  )
}

const HIDDEN_BAR = { visible: false, x: 0, y: 0, placement: 'above', selectedIds: [], singleImageId: null, maskContext: null }
const MOTION_SETTLE_MS = 150
const POLL_INTERVAL_MS = 60

/** Floating capsule toolbar rendered above active Excalidraw selections. */
export function SelectionFloatingBar(props) {
  const { apiRef, t, onRedrawSelection, onInpaintMask, onSplitLayers, onSplit3dPoster, onConvertToSvg, onOpenCustomLayers, onUpscaleImage, onSendSelection, onOpenSettings } = props
  const [bar, setBar] = useState(HIDDEN_BAR)
  const [activeDrawer, setActiveDrawer] = useState(null) // null | 'redraw' | 'split' | 'upscale'
  const [redrawPrompt, setRedrawPrompt] = useState('')
  const [anchorMode, setAnchorMode] = useState('beside')
  const [fillClosedLoops, setFillClosedLoops] = useState(true)
  const [redrawProfile, setRedrawProfile] = useState('')
  const [imageConfig, setImageConfig] = useState(null)
  const [busy, setBusy] = useState(false)
  const prevSigRef = useRef('')
  const barRef = useRef(null)

  // Only the capsule determines the toolbar anchor. The popover can resize
  // independently when details expand or a backend selector finishes loading.
  useLayoutEffect(() => {
    const node = barRef.current
    const canvas = node?.parentElement
    if (!canvas) return
    const trigger = node.querySelector('.dxc-capsule-btn[aria-expanded="true"]')
    const popup = node.querySelector('.dxc-ai-inline')
    const fit = () => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      const bounds = node.getBoundingClientRect()
      const left = Math.max(4, Math.min(bar.x - bounds.width / 2, width - bounds.width - 4))
      node.style.left = (left + bounds.width / 2) + 'px'
      if (!popup || !trigger) return
      popup.style.maxWidth = Math.max(0, width - 8) + 'px'
      const button = trigger.getBoundingClientRect()
      const position = selectionPopoverPosition({
        width, height, left, top: bar.placement === 'above' ? bar.y - bounds.height : bar.y,
        barHeight: bounds.height,
        triggerCenter: button.left + button.width / 2 - node.getBoundingClientRect().left,
        popupWidth: popup.offsetWidth, popupHeight: popup.offsetHeight,
      })
      popup.style.left = position.left + 'px'
      popup.style.maxHeight = position.maxHeight + 'px'
      popup.classList.toggle('dxc-ai-inline--above', position.above)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(node)
    observer.observe(canvas)
    if (popup) observer.observe(popup)
    const capsule = node.querySelector('.dxc-selection-capsule')
    capsule.addEventListener('scroll', fit)
    return () => {
      observer.disconnect()
      capsule.removeEventListener('scroll', fit)
    }
  }, [activeDrawer, bar])

  useEffect(() => {
    if (activeDrawer !== 'redraw') return undefined
    let cancelled = false
    void canvasApi.imageConfig().then(data => {
      if (!cancelled) setImageConfig(data)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [activeDrawer])

  useEffect(() => {
    let frame = 0
    let disposed = false
    let last = 0
    let pointerDown = false
    let settleUntil = 0
    let lastIdsKey = ''
    let lastCoordsKey = ''

    const commit = (next) => {
      const maskSig = next.maskContext
        ? `${next.maskContext.baseImageId}:${next.maskContext.maskElementIds.join(',')}`
        : ''
      const sig = next.visible
        ? `1:${next.x}:${next.y}:${next.placement}:${next.singleImageId}:${maskSig}:${next.selectedIds.join(',')}`
        : '0'
      if (sig === prevSigRef.current) return
      prevSigRef.current = sig
      setBar(next)
      if (!next.visible) setActiveDrawer(null)
    }

    const onPointerDown = (event) => {
      const target = event.target
      if (target instanceof Element && target.closest('.dxc-selection-bar') !== null) return
      pointerDown = true
      commit(HIDDEN_BAR)
    }
    const onPointerUp = () => {
      if (!pointerDown) return
      pointerDown = false
      // Allow immediate evaluation on the next animation frame so a plain click
      // shows the bar right away while a drag that just ended also settles fast.
      last = 0
    }

    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointercancel', onPointerUp, true)

    const poll = (now) => {
      if (disposed) return
      if (now - last >= POLL_INTERVAL_MS) {
        last = now
        const api = apiRef.current
        if (api !== null) {
          if (pointerDown) {
            commit(HIDDEN_BAR)
          } else {
            const next = computeSelectionToolbarState(api.getSceneElements(), api.getAppState())
            if (!next.visible) {
              lastIdsKey = ''
              lastCoordsKey = ''
              settleUntil = 0
              commit(HIDDEN_BAR)
            } else {
              const idsKey = next.selectedIds.join(',')
              const coordsKey = `${next.x}:${next.y}:${next.placement}`
              if (idsKey !== lastIdsKey) {
                // Fresh selection after pointer release: show immediately.
                lastIdsKey = idsKey
                lastCoordsKey = coordsKey
                settleUntil = 0
                commit(next)
              } else if (coordsKey !== lastCoordsKey) {
                // Same selection moved (drag / pan / zoom / arrow nudge): hide until motion settles.
                lastCoordsKey = coordsKey
                settleUntil = now + MOTION_SETTLE_MS
                commit(HIDDEN_BAR)
              } else if (now >= settleUntil) {
                commit(next)
              }
            }
          }
        }
      }
      frame = window.requestAnimationFrame(poll)
    }
    frame = window.requestAnimationFrame(poll)
    return () => {
      disposed = true
      window.cancelAnimationFrame(frame)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointerup', onPointerUp, true)
      window.removeEventListener('pointercancel', onPointerUp, true)
    }
  }, [apiRef])

  const redrawSelector = computeBackendSelectorState({
    config: imageConfig,
    mode: bar.maskContext ? 'inpaint' : 'redraw',
    selectedProfile: redrawProfile,
    defaultLabel: t('ai.profileDefaultShort'),
    autoFormatter: label => t('ai.profileAuto').replace('{label}', label),
  })

  const submitRedraw = useCallback(() => {
    const trimmed = redrawPrompt.trim()
    if (trimmed === '') return
    const currentMask = bar.maskContext
    const currentIds = bar.selectedIds
    const chosenProfile = redrawProfile
    const resolvedLabel = redrawSelector.effectiveLabel
    const profileChoice = { profile: chosenProfile, label: resolvedLabel }
    setRedrawPrompt('')
    setRedrawProfile('')
    setActiveDrawer(null)
    if (currentMask && onInpaintMask) {
      void onInpaintMask(trimmed, anchorMode, currentMask, fillClosedLoops, profileChoice)
    } else {
      void onRedrawSelection(trimmed, anchorMode, currentIds, profileChoice)
    }
  }, [anchorMode, bar.maskContext, bar.selectedIds, fillClosedLoops, onInpaintMask, onRedrawSelection, redrawProfile, redrawPrompt, redrawSelector.effectiveLabel])

  const submitUpscale = useCallback((tier) => {
    const imageId = bar.singleImageId
    if (!imageId || !onUpscaleImage) return
    setActiveDrawer(null)
    void onUpscaleImage(imageId, tier, anchorMode)
  }, [anchorMode, bar.singleImageId, onUpscaleImage])

  if (!bar.visible) return null

  return (
    <div
      ref={barRef}
      className={`dxc-selection-bar ${bar.placement === 'below' ? 'dxc-selection-bar--below' : ''}`}
      style={{ left: `${bar.x}px`, top: `${bar.y}px` }}
      onPointerDown={e => e.stopPropagation()}
    >
      <div className="dxc-selection-capsule">
        <button
          type="button"
          className="dxc-capsule-btn"
          aria-expanded={activeDrawer === 'redraw'}
          onClick={() => setActiveDrawer(current => current === 'redraw' ? null : 'redraw')}
          disabled={busy}
        >
          <SparklesIcon size={13} />
          <span>{bar.maskContext ? t('ai.maskInpaint') : t('ai.redraw')}</span>
        </button>
        {bar.singleImageId !== null && (
          <button
            type="button"
            className="dxc-capsule-btn"
            aria-expanded={activeDrawer === 'split'}
            onClick={() => setActiveDrawer(current => current === 'split' ? null : 'split')}
            disabled={busy}
          >
            <LayersIcon size={13} />
            <span>{t('ai.splitLayers')}</span>
          </button>
        )}
        {bar.singleImageId !== null && onUpscaleImage && (
          <button
            type="button"
            className="dxc-capsule-btn"
            aria-expanded={activeDrawer === 'upscale'}
            onClick={() => setActiveDrawer(current => current === 'upscale' ? null : 'upscale')}
            disabled={busy}
          >
            <span>{busy && activeDrawer === 'upscale' ? t('ai.upscaling') : t('ai.upscale')}</span>
          </button>
        )}
        <button type="button" className="dxc-capsule-btn" onClick={props.onSaveSelection} disabled={busy}>
          {t('library.save')}
        </button>
        <button
          type="button"
          className="dxc-capsule-btn"
          onClick={() => void onSendSelection()}
          disabled={busy}
        >
          <SendIcon size={13} />
          <span>{t('ai.sendShort')}</span>
        </button>
      </div>

      {activeDrawer === 'upscale' && bar.singleImageId !== null && (
        <div className="dxc-ai-inline" style={{ width: '240px' }}>
          <div className="dxc-ai-tabs">
            <button
              type="button"
              className={`dxc-ai-tab ${anchorMode === 'beside' ? 'dxc-ai-tab--active' : ''}`}
              onClick={() => setAnchorMode('beside')}
            >
              {t('ai.placeBeside')}
            </button>
            <button
              type="button"
              className={`dxc-ai-tab ${anchorMode === 'replace' ? 'dxc-ai-tab--active' : ''}`}
              onClick={() => setAnchorMode('replace')}
            >
              {t('ai.placeReplace')}
            </button>
          </div>
          <div className="dxc-ai-row" style={{ justifyContent: 'space-between' }}>
            <button
              type="button"
              className="dxc-button"
              style={{ flex: '1 1 0' }}
              disabled={busy}
              onClick={() => void submitUpscale('2K')}
            >
              {busy ? t('ai.upscaling') : t('ai.upscale2k')}
            </button>
            <button
              type="button"
              className="dxc-button dxc-primary"
              style={{ flex: '1 1 0' }}
              disabled={busy}
              onClick={() => void submitUpscale('4K')}
            >
              {busy ? t('ai.upscaling') : t('ai.upscale4k')}
            </button>
          </div>
        </div>
      )}

      {activeDrawer === 'split' && bar.singleImageId !== null && (
        <div className="dxc-ai-inline dxc-split">
          {onConvertToSvg && (
            <button type="button" disabled={busy} className="dxc-split-choice"
              onClick={() => { setActiveDrawer(null); void onConvertToSvg(bar.singleImageId) }}>
              <span aria-hidden="true" className="dxc-split-type">T</span>
              <strong>{t('ai.convertToSvg')}</strong><span>{t('ai.direct')}</span>
              <small>{t('ai.editHint')}</small>
            </button>
          )}
          <button type="button" disabled={busy} className="dxc-split-choice"
            onClick={() => { setActiveDrawer(null); void onSplitLayers(bar.singleImageId) }}>
            <LayersIcon size={16} />
            <strong>{t('ai.splitAuto')}</strong><span>{t('ai.inChat')}</span>
            <small>{t('ai.materialHint')}</small>
          </button>
          <details>
            <summary>{t('ai.splitMore')}</summary>
            {onSplit3dPoster && <button type="button" disabled={busy}
              onClick={() => { setActiveDrawer(null); void onSplit3dPoster(bar.singleImageId) }}>
              {t('ai.split3dPoster')}
            </button>}
            <button type="button" disabled={busy}
              onClick={() => { setActiveDrawer(null); onOpenCustomLayers(bar.singleImageId) }}>
              {t('ai.splitManual')}
            </button>
          </details>
        </div>
      )}

      {activeDrawer === 'redraw' && (
        <div className="dxc-ai-inline">
          <textarea
            className="dxc-ai-textarea"
            style={{ minHeight: '52px' }}
            value={redrawPrompt}
            autoFocus
            placeholder={bar.maskContext ? t('ai.maskPlaceholder') : t('ai.redrawPlaceholder')}
            onChange={e => setRedrawPrompt(e.target.value)}
            onKeyDown={e => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault()
                void submitRedraw()
              } else if (e.key === 'Escape') {
                setActiveDrawer(null)
              }
            }}
          />
          {bar.maskContext && (
            <label className="dxc-ai-check">
              <input
                type="checkbox"
                checked={fillClosedLoops}
                onChange={e => setFillClosedLoops(e.target.checked)}
              />
              <span>{t('ai.fillClosedLoops')}</span>
            </label>
          )}
          {imageConfig?.configured === true && (
            <div className="dxc-ai-row" style={{ justifyContent: 'space-between' }}>
              <select
                className="dxc-select"
                style={{ flex: '1 1 auto', minWidth: 0 }}
                aria-label={t('ai.profile')}
                title={redrawSelector.effectiveModel ? `${redrawSelector.effectiveLabel} · ${redrawSelector.effectiveModel}` : redrawSelector.effectiveLabel}
                value={redrawProfile}
                onChange={e => setRedrawProfile(e.target.value)}
              >
                {redrawSelector.options.map(opt => (
                  <option key={opt.value || '__auto__'} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              {typeof onOpenSettings === 'function' && (
                <button
                  type="button"
                  className="dxc-icon-button"
                  title={t('ai.settings')}
                  aria-label={t('ai.settings')}
                  onClick={() => { setActiveDrawer(null); onOpenSettings() }}
                >
                  <GearIcon size={13} />
                </button>
              )}
            </div>
          )}
          <div className="dxc-ai-row" style={{ justifyContent: 'space-between' }}>
            <div className="dxc-ai-tabs">
              <button
                type="button"
                className={`dxc-ai-tab ${anchorMode === 'beside' ? 'dxc-ai-tab--active' : ''}`}
                onClick={() => setAnchorMode('beside')}
              >
                {t('ai.placeBeside')}
              </button>
              <button
                type="button"
                className={`dxc-ai-tab ${anchorMode === 'replace' ? 'dxc-ai-tab--active' : ''}`}
                onClick={() => setAnchorMode('replace')}
              >
                {t('ai.placeReplace')}
              </button>
            </div>
            <button
              type="button"
              className="dxc-button dxc-primary"
              disabled={busy || redrawPrompt.trim() === ''}
              onClick={() => void submitRedraw()}
            >
              {busy ? t('ai.generating') : (bar.maskContext ? t('ai.maskInpaint') : t('ai.redraw'))}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
