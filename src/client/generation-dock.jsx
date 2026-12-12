import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { canvasApi } from './api.js'
import { dataUrl } from './asset-transfer.js'
import { computeBackendSelectorState } from './backend-selector.js'
import { modelKey, NANO, nearestRatio, ratios } from './gallery-models.js'
import { generationJob, newDraft, referencePayload, resolutionOptions } from './generation-draft.js'
import { GearIcon, ImageIcon, PlusIcon, SparklesIcon } from './icons.jsx'
import { gifSize, supportsGif } from '../shared/gif.js'

function selectedImages(api, id) {
  if (!api) return []
  const ids = id ? { [id]: true } : api.getAppState().selectedElementIds
  const files = api.getFiles()
  return api.getSceneElements().filter(el => ids[el.id] && el.type === 'image' && files[el.fileId]?.dataURL)
    .map(el => ({ elementId: el.id, url: files[el.fileId].dataURL }))
}

function modelName(model) {
  return modelKey(model) === NANO ? 'Nano Banana 3' : model
}

const modes = { single: 'ai.modeSingle', gif: 'ai.modeGif', svg: 'ai.modeSvg', transparent: 'ai.transparent', layers: 'ai.modeLayers' }
const accept = 'image/png,image/jpeg,image/webp'

export function GenerationDock({ t, dark, apiRef, target, sessionId, readOnly, draftRef, open, setOpen,
  onGallery, onOpenSettings, onSubmitJob }) {
  const [draft, setDraft] = useState(newDraft)
  const [config, setConfig] = useState(null)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [hasSelection, setHasSelection] = useState(false)
  const promptBox = useRef(null)
  const fileInput = useRef(null)
  const launcher = useRef(null)
  const alternate = useRef(null)
  const { mode, prompt, ratio, refs, preset, attach, profile, includePreview, size } = draft
  const gif = mode === 'gif'
  const single = mode === 'single' || mode === 'transparent' || gif
  const selector = computeBackendSelectorState({
    config, mode: single ? 'single' : mode, selectedProfile: profile,
    transparent: mode === 'transparent' || mode === 'layers',
    defaultLabel: t('ai.profileDefaultShort'),
    autoFormatter: label => t('ai.profileAuto').replace('{label}', label),
  })
  const sizes = resolutionOptions(selector, mode)
  const incompatible = gif && !supportsGif(selector.effectiveProvider, selector.effectiveModel)
  const disabled = !prompt.trim() || reading || readOnly || config?.configured === false || incompatible
  const model = modelName(selector.effectiveModel) || selector.effectiveLabel

  function patch(values) {
    setDraft(current => ({ ...current, ...values }))
  }

  function expand() {
    setError('')
    setOpen(true)
    promptBox.current?.focus()
  }

  function collapse() {
    setOpen(false)
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }))
  }

  function addReferences(images, focus = true) {
    setDraft(current => ({
      ...current,
      refs: [...current.refs, ...images.filter(image => !image.elementId ||
        !current.refs.some(ref => ref.elementId === image.elementId))],
    }))
    if (focus) expand()
  }

  // A layer script and an ordinary prompt have different syntax. Keep both while switching.
  function changeMode(next, changes = {}) {
    let base = draft
    if ((mode === 'layers') !== (next === 'layers')) {
      base = alternate.current || { ...newDraft(), ratio, refs, profile, size }
      alternate.current = draft
    }
    setDraft({ ...base, mode: next, ...changes })
  }

  useImperativeHandle(draftRef, () => ({
    model: selector.effectiveModel, prompt, hasImage: !!(refs.length || attach),
    addReference: image => addReferences([image]),
    customLayers(id) {
      changeMode('layers', { refs: selectedImages(apiRef.current, id) })
      expand()
    },
    restore(snapshot) {
      changeMode(snapshot.mode, snapshot)
      expand()
    },
    applyPreset(value) {
      changeMode(single ? mode : 'single', {
        preset: value, prompt: value.text, ratio: value.ratio || ratio, attach: false, profile,
      })
      expand()
    },
  }))

  useEffect(() => {
    if (!open) return
    let active = true
    promptBox.current?.focus({ preventScroll: true })
    canvasApi.imageConfig().then(data => { if (active) setConfig(data) }).catch(() => {})
    const api = apiRef.current
    let lastSelection
    function update(elements, state) {
      const ids = state.selectedElementIds
      if (ids === lastSelection) return
      lastSelection = ids
      setHasSelection(Object.keys(ids).length > 0 && elements.some(el => ids[el.id] && el.type === 'image' && !el.isDeleted))
    }
    if (api) update(api.getSceneElements(), api.getAppState())
    const unsubscribe = api?.onChange(update)
    return () => { active = false; unsubscribe?.() }
  }, [open, apiRef])

  // Gallery variants can be selected before their dimensions are known.
  useEffect(() => {
    if (!preset || preset.ratio) return
    const image = new Image()
    image.onload = () => {
      const inferred = nearestRatio(image.naturalWidth / image.naturalHeight)
      if (inferred) setDraft(d => d.preset === preset ? { ...d, ratio: inferred } : d)
    }
    image.src = canvasApi.galleryImage(preset.picture)
    return () => { image.onload = null }
  }, [preset])

  async function addFiles(files) {
    if (!files.length || reading) return
    expand()
    setReading(true)
    try {
      // Decode one file at a time so a large multi-select does not spike memory.
      const images = []
      for (const file of files) {
        if (!accept.split(',').includes(file.type)) throw new Error()
        const url = await dataUrl(file)
        const preview = new Image()
        preview.src = url
        await preview.decode()
        images.push({ url, name: file.name })
      }
      addReferences(images, false)
    } catch {
      setError(t('ai.badFile'))
    } finally {
      setReading(false)
    }
  }

  function submit() {
    if (disabled || !target) return
    const job = generationJob(draft, selector, target, sessionId)
    if (single && preset && attach) {
      job.buildPayload = async () => {
        try {
          const response = await fetch(canvasApi.galleryImage(preset.picture))
          if (!response.ok) throw new Error()
          const url = await dataUrl(await response.blob())
          const example = referencePayload({ url, sourceRef: preset.picture })
          return { ...job.payload, reference: [...(job.payload.reference || []), example] }
        } catch {
          throw new Error(t('gallery.missing'))
        }
      }
    }
    onSubmitJob(job)
    collapse()
  }

  return <div className={'dal dxc-dock' + (dark ? ' dal-dark' : '')} data-open={open}
    onDragOver={e => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy' }}
    onDrop={e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); void addFiles([...e.dataTransfer.files]) }}
    onPaste={e => {
      if (!e.clipboardData.files.length) return
      e.preventDefault()
      e.stopPropagation()
      void addFiles([...e.clipboardData.files])
    }}
    onKeyDown={e => {
      e.stopPropagation()
      if (!open || e.nativeEvent.isComposing) return
      if (e.key === 'Escape') collapse()
      if (e.target === promptBox.current && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        if (!e.repeat) submit()
      }
    }}>
    <input hidden ref={fileInput} type="file" multiple accept={accept} onChange={e => {
      void addFiles([...e.target.files])
      e.target.value = ''
    }}/>
    {!open && <button type="button" className="dxc-dock-launch" ref={launcher} aria-haspopup="dialog" onClick={expand}>
      <SparklesIcon/>{t('toolbar.ai')}
    </button>}
    {open && <section role="dialog" aria-label={t('ai.title')}>
      <header>
        <strong><SparklesIcon/>{t('ai.title')}</strong>
        <select aria-label={t('ai.output')} value={mode} onChange={e => changeMode(e.target.value)}>
          {Object.entries(modes).map(([id, key]) => <option key={id} value={id}>{t(key)}</option>)}
        </select>
        <button type="button" aria-label={t('ai.collapse')} title={t('ai.collapse')} onClick={collapse}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
        </button>
      </header>
      {single && preset && <div className="dxc-dock-case">
        <span title={preset.record.title}>{t('gallery.case')} · {preset.record.title}</span>
        <label><input type="checkbox" checked={attach} onChange={e => patch({ attach: e.target.checked })}/>{t('gallery.attach')}</label>
        <button type="button" aria-label={t('ai.detach')} onClick={() => patch({ preset:null, attach:false })}>×</button>
        {!preset.verified.includes(modelKey(selector.effectiveModel)) && <small>{t('gallery.unverified')}</small>}
      </div>}
      <div className="dxc-dock-refs">
        {refs.map((ref, index) => <button type="button" className="dxc-dock-thumb" key={index}
          title={ref.name || t('ai.remove')} aria-label={t('ai.remove') + ' ' + (index+1)}
          onClick={() => patch({ refs:refs.filter((_, i) => i !== index) })}>
          <img src={ref.url} alt="" draggable={false}/><span>{index+1}</span><b>×</b>
        </button>)}
        <button type="button" className="dxc-dock-add" disabled={reading} onClick={() => fileInput.current.click()}>
          <PlusIcon size={14}/>{t('ai.reference')}
        </button>
        {hasSelection && <button type="button" onClick={() => addReferences(selectedImages(apiRef.current))}>{t('ai.selected')}</button>}
        <button type="button" onClick={onGallery}><ImageIcon size={15}/>{t('ai.gallery')}</button>
      </div>
      <textarea ref={promptBox} value={prompt} onChange={e => patch({ prompt:e.target.value })}
        aria-label={t('ai.promptPlaceholder')}
        placeholder={t(gif ? 'ai.gifPrompt' : mode === 'layers' ? 'ai.layersPlaceholder' : mode === 'svg' ? 'ai.svgPlaceholder' : 'ai.promptPlaceholder')}/>
      {gif && <div className="dxc-gif-options">
        <label>{t('ai.frames')}
          <select value={draft.frameCount} onChange={e => patch({frameCount:Number(e.target.value)})}>
            {Array.from({length:15}, (_, i) => <option key={i}>{i+2}</option>)}
          </select>
        </label>
        <label>{t('ai.delay')}
          <select value={draft.frameDurationMs} onChange={e => patch({frameDurationMs:Number(e.target.value)})}>
            {[20,40,60,80,100,120,160,200,250,300,400,500,750,1000,1500,2000].map(ms =>
              <option key={ms} value={ms}>{ms} ms</option>)}
          </select>
        </label>
        <small>{gifSize(ratio)?.replace('x',' × ')} · {draft.frameCount * draft.frameDurationMs / 1000} s</small>
      </div>}
      {incompatible && config?.configured && <small role="alert">{t('ai.gifModel')}</small>}
      {mode === 'svg' && <label><input type="checkbox" checked={includePreview}
        onChange={e => patch({ includePreview:e.target.checked })}/>{t('ai.includePreview')}</label>}
      {selector.warnArkTransparent && <small>{t('ai.arkTransparentHint')}</small>}
      {config?.configured === false && <small>{t('ai.unconfigured')}</small>}
      {error && <small role="alert">{error}</small>}
      <footer>
        {config?.configured && <label className="dxc-dock-model" title={selector.effectiveLabel + ' · ' + model}>
          <span>{model}</span>
          <select aria-label={t('ai.profile')} value={selector.isPinned ? profile : ''} onChange={e => patch({profile:e.target.value})}>
            {selector.options.map(opt => <option key={opt.value} value={opt.value}>{[opt.label,modelName(opt.model)].filter(Boolean).join(' · ')}</option>)}
          </select>
        </label>}
        <select aria-label={t('ai.ratio')} value={ratio} onChange={e => patch({ ratio:e.target.value,
          preset: preset ? {...preset, ratio:e.target.value} : null })}>
          {ratios.map(r => <option key={r}>{r}</option>)}
        </select>
        {!!sizes.length && <select aria-label={t('ai.resolution')} value={sizes.includes(size) ? size : ''} onChange={e => patch({size:e.target.value})}>
          <option value="">{mode === 'svg' ? '2K' : t('ai.autoSize')}</option>
          {sizes.filter(s => mode !== 'svg' || s !== '2K').map(s => <option key={s}>{s}</option>)}
        </select>}
        <button type="button" title={t('ai.settings')} aria-label={t('ai.settings')} onClick={onOpenSettings}><GearIcon/></button>
        <button type="button" className="dxc-dock-submit" disabled={disabled} onClick={submit} title={t('ai.generate')}>
          <SparklesIcon size={15}/>{t('ai.create')}
        </button>
      </footer>
    </section>}
  </div>
}
