import { useEffect, useRef, useState } from 'react'
import { canvasApi } from './api.js'
import { DownloadIcon, ImageIcon, LayersIcon, PlusIcon, ReloadIcon, SendIcon, SparklesIcon } from './icons.jsx'
import { dataUrl, download, imageBlob, loadAsset, namedImage, placeAssets, placement } from './asset-transfer.js'
import { LIBRARY_CSS } from './asset-library-styles.js'

function Tool({ label, children, ...props }) {
  return <button type="button" aria-label={label} title={label} {...props}>{children}</button>
}

function Thumbnail({ item, session, large }) {
  const ref = useRef(null)
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!item.scene) return
    let disposed = false
    let current
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      loadAsset(item, session).then(payload => imageBlob(payload, !large)).then(blob => {
        if (!disposed) {
          current = URL.createObjectURL(blob)
          setUrl(current)
        }
      }).catch(() => { if (!disposed) setUrl('error') })
    })
    observer.observe(ref.current)
    return () => {
      disposed = true
      observer.disconnect()
      if (current) URL.revokeObjectURL(current)
    }
  }, [item.id, session, large])
  const src = item.scene ? url : canvasApi.libraryFile(item.id, session)
  return <span ref={ref} className="dal-thumb">
    {src && src !== 'error' ? <img src={src} draggable={false} loading="lazy" alt={item.name} /> : src ? '!' : '…'}
  </span>
}

const DRAG_TYPE = 'application/x-dsh-canvas-asset'

// Keep the source in this panel. Only the chosen destination receives real files.
function useAssetDrag(canvasRef, perform) {
  const drag = useRef(null)
  const run = useRef(perform)
  run.current = perform
  useEffect(() => {
    function receive(event) {
      if (!drag.current || !event.dataTransfer?.types.includes(DRAG_TYPE)) return
      event.preventDefault()
      event.stopPropagation()
      const target = event.target
      const chat = target.closest?.('[data-composer-card],[data-composer-seat]')
      const canvas = canvasRef.current?.querySelector('.excalidraw')?.contains(target)
      event.dataTransfer.dropEffect = chat || canvas ? 'copy' : 'none'
      if (event.type !== 'drop') return
      const item = drag.current
      drag.current = null
      if (chat) void run.current('chat', [item])
      else if (canvas) void run.current('canvas', [item], { clientX: event.clientX, clientY: event.clientY })
    }
    const clear = () => { drag.current = null }
    window.addEventListener('dragover', receive, true)
    window.addEventListener('drop', receive, true)
    window.addEventListener('dragend', clear, true)
    return () => {
      window.removeEventListener('dragover', receive, true)
      window.removeEventListener('drop', receive, true)
      window.removeEventListener('dragend', clear, true)
    }
  }, [canvasRef])
  return (event, item) => {
    drag.current = item
    event.dataTransfer.clearData()
    event.dataTransfer.setData(DRAG_TYPE, item.id)
    event.dataTransfer.effectAllowed = 'copy'
  }
}

function layerItems(item, scene) {
  return scene.elements.map((el, i) => ({
    ...item, name: el.customData?.dshImage?.layerId || el.text || String(i + 1),
    payload: { elements: [el], singleLayer: true, files: el.fileId ? { [el.fileId]: scene.files[el.fileId] } : {} },
  }))
}

export function AssetLibrary({ t, dark, session, apiRef, canvasRef, readOnly, source, paths, status,
  send, jump, regenerate, open, setOpen, selectionSaved }) {
  const tr = key => t('library.' + key)
  const [items, setItems] = useState([])
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [scope, setScope] = useState(false)
  const [selected, select] = useState(null)
  const [detail, setDetail] = useState(null)
  const [layers, setLayers] = useState(null)
  const [error, setError] = useState('')
  const [warning, setWarning] = useState('')
  const [busy, setBusy] = useState(false)
  const [newName, setNewName] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const fileInput = useRef(null)
  const request = useRef(0)
  const performDrag = useAssetDrag(canvasRef, perform)

  async function refresh(scan = false) {
    const serial = ++request.current
    try {
      const result = await canvasApi.library(session, scan)
      if (serial !== request.current) return
      setItems(result.items)
      if (scan) setWarning(result.warnings.join(', '))
    } catch (err) {
      setError(err.message)
    }
  }

  useEffect(() => {
    if (open) void refresh(true)
    return () => { request.current++ }
  }, [open, session, selectionSaved])
  useEffect(() => {
    if (open && status === 'saved') void refresh()
  }, [status])
  const current = items.find(item => item.id === detail)
  useEffect(() => {
    let active = true
    setLayers(null)
    if (current?.layers) loadAsset(current, session).then(scene => {
      if (active) setLayers(scene)
    }).catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [detail, session])

  function resetView() {
    setDetail(null)
    setNewName(null)
    select(null)
    setConfirm(null)
    setError('')
  }

  function close() {
    resetView()
    setOpen(false)
  }

  async function perform(action, list, point) {
    if (busy || !list.length) return
    const api = apiRef.current
    const successes = []
    const failures = []
    const parts = []
    const files = []
    setBusy(true)
    setError('')
    try {
      for (const item of list) {
        try {
          const { id, name } = item
          if (action === 'upload') {
            await canvasApi.changeLibrary(session, { action, name, dataURL: await dataUrl(item) })
          } else if (action === 'remove') {
            await canvasApi.changeLibrary(session, { action, id })
          } else if (action === 'favorite' || action === 'rename') {
            const patch = action === 'favorite' ? { favorite: !item.favorite } : { name: newName.trim() }
            if (action === 'rename' && !patch.name) continue
            await canvasApi.changeLibrary(session, { action: 'update', id, ...patch })
            setNewName(null)
          } else if (action === 'copy') {
            await navigator.clipboard.writeText(item.prompt)
          } else {
            const payload = await loadAsset(item, session)
            if (action === 'canvas') parts.push(await placement(item, payload))
            else {
              const blob = await imageBlob(payload)
              if (action === 'again') {
                const url = await dataUrl(blob)
                regenerate({ name, dataBase64: url.split(',')[1], mimeType: blob.type })
                close()
              } else if (action === 'download') download(namedImage(name, blob))
              else files.push(namedImage(name, blob))
            }
          }
          successes.push(id)
        } catch (err) {
          failures.push(item.name + ' · ' + err.message)
        }
      }
      if (parts.length) {
        if (!api || apiRef.current !== api || readOnly || api.getAppState().viewModeEnabled) throw new Error(tr('readonly'))
        placeAssets(api, parts, point)
      }
      if (files.length) await send(files)
      if (action === 'remove') { setDetail(null); setNewName(null) }
      if (['remove', 'upload', 'favorite', 'rename'].includes(action)) await refresh()
      if (selected) select(failures.length ? selected.filter(id => !successes.includes(id)) : null)
      if (failures.length) setError(failures.join(' · '))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const query = search.trim().toLowerCase()
  const filtered = items.filter(item => (!scope || item.canvases.includes(source))
    && (filter === 'all' || (filter === 'favorite' ? item.favorite : item.kind === filter))
    && (!query || [item.name, item.prompt].some(value => value?.toLowerCase().includes(query))))
  const batch = filtered.filter(item => selected?.includes(item.id))
  function controls(list) {
    const disabled = !list.length || busy
    return <>
      <Tool label={tr('canvas')} disabled={disabled || readOnly} onClick={() => perform('canvas', list)}><PlusIcon /></Tool>
      <Tool label={tr('chat')} disabled={disabled} onClick={() => perform('chat', list)}><SendIcon /></Tool>
      <Tool label={tr('download')} disabled={disabled} onClick={() => perform('download', list)}><DownloadIcon /></Tool>
    </>
  }
  function favorite(item) {
    return <Tool label={tr(item.favorite ? 'unstar' : 'favorite')} className="dal-star"
      aria-pressed={!!item.favorite} onClick={() => perform('favorite', [item])}>{item.favorite ? '★' : '☆'}</Tool>
  }
  function actions(item) {
    return <div className="dal-row">
      {controls([item])}{favorite(item)}
      <Tool label={tr('more')} onClick={() => setDetail(item.id)}>•••</Tool>
    </div>
  }
  function drop(event) {
    event.preventDefault()
    event.stopPropagation()
    if (event.type === 'drop') void perform('upload', Array.from(event.dataTransfer.files))
  }
  function choose(item) {
    if (!selected) setDetail(item.id)
    else select(selected.includes(item.id) ? selected.filter(id => id !== item.id) : [...selected, item.id])
  }
  return <div className={'dal' + (dark ? ' dal-dark' : '')}>
    <style>{LIBRARY_CSS}</style>
    <button type="button" className="dal-launch" aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>
      <LayersIcon />{tr('button')}
    </button>
    {open && <section aria-label={tr('title')} className="dal-panel" onDrop={drop} onDragOver={drop} onDragEnter={drop}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape') confirm ? setConfirm(null) : detail || selected ? resetView() : close()
      }}>
      <div className="dal-row dal-head">
        {current && <Tool label={tr('back')} onClick={resetView}>←</Tool>}
        <strong>{tr('title')}</strong><small>{items.length}</small>
        <span className="dal-fill" />
        {!current && <>
          <Tool label={tr('refresh')} onClick={() => refresh(true)}><ReloadIcon /></Tool>
          <button disabled={busy} onClick={() => fileInput.current.click()}><PlusIcon size={14}/>{tr('upload')}</button>
          <input hidden type="file" multiple accept="image/*" ref={fileInput} onChange={event => {
            void perform('upload', Array.from(event.target.files))
            event.target.value = ''
          }}/>
        </>}
        <Tool label={tr('close')} onClick={close}>×</Tool>
      </div>
      {warning && <small>{tr('warning')} {warning}</small>}
      {error && <div role="alert">{error}</div>}
      {confirm ? <div className="dal-confirm">
        <p>{tr('confirm').replace('{count}', confirm.length)}</p>
        <div className="dal-row"><button onClick={() => setConfirm(null)}>{t('prompt.cancel')}</button>
          <button className="dal-danger" onClick={() => { void perform('remove', confirm); setConfirm(null) }}>{tr('remove')}</button></div>
      </div> : current ? <div className="dal-detail">
        <div draggable onDragStart={e => performDrag(e, current)}><Thumbnail key={current.id} item={current} session={session} large /></div>
        <div className="dal-row">{controls([current])}{favorite(current)}
          <button onClick={() => perform('again', [current])}><SparklesIcon size={14}/>{tr('again')}</button></div>
        {newName === null ? <strong>{current.name}</strong> : <form className="dal-row" onSubmit={event => {
          event.preventDefault()
          void perform('rename', [current])
        }}>
          <input className="dal-fill" aria-label={tr('rename')} autoFocus value={newName} maxLength={180} onChange={e => setNewName(e.target.value)}/>
          <button disabled={!newName.trim()}>{tr('rename')}</button>
          <button type="button" onClick={() => setNewName(null)}>{t('prompt.cancel')}</button>
        </form>}
        <small>{[current.width && current.width + ' × ' + current.height,
          current.scene ? 'PNG' : current.mimeType.slice(6).toUpperCase(), Math.ceil(current.size / 1024) + ' KB',
          current.degraded && tr('degraded')].filter(Boolean).join(' · ')}</small>
        {current.generated && <small>{new Date(current.generated).toLocaleString()}</small>}
        {current.model && <span>{current.model}</span>}
        {current.prompt && <div className="dal-prompt">{current.prompt}
          <button onClick={() => perform('copy', [current])}>{tr('copy')}</button></div>}
        {current.source && <div>{tr('source')} <button disabled={!paths.includes(current.source)}
          onClick={() => { close(); jump(current.source) }}>{current.source}</button></div>}
        {!!current.canvases.length && <small>{tr('used')} {current.canvases.join(' · ')}</small>}
        {layers && <>
          <strong>{tr('layers')}</strong>
          {layerItems(current, layers).map((part, index) =>
            <div key={index} className="dal-row dal-layer" draggable onDragStart={e => performDrag(e, part)}>
              <Thumbnail item={part} session={session}/><span className="dal-fill">{part.name}</span>{controls([part])}
            </div>)}
          {layers.svg && <a href={layers.svg} download={current.name + '.svg'}>{tr('svg')}</a>}
        </>}
        <div className="dal-row">{newName === null && <button onClick={() => setNewName(current.name)}>{tr('rename')}</button>}
          <button className="dal-danger" onClick={() => setConfirm([current])}>{tr('remove')}</button></div>
      </div> : <>
        <input type="search" aria-label={tr('search')} placeholder={tr('search')} value={search}
          onChange={e => { setSearch(e.target.value); select(null) }} />
        <div className="dal-row dal-filters">{['all','favorite','ai','import','manual'].map(key =>
          <button key={key} aria-pressed={filter === key} onClick={() => { setFilter(key); select(null) }}>{tr(key)}</button>)}</div>
        <div className="dal-row">
          <select value={scope ? 'current' : 'workspace'} onChange={e => { setScope(e.target.value === 'current'); select(null) }}>
            <option value="workspace">{tr('workspace')}</option><option value="current">{tr('current')}</option>
          </select>
          <small>{tr('newest')}</small><span className="dal-fill"/>
          <button onClick={() => select(selected ? null : [])}>{selected ? t('prompt.cancel') : tr('select')}</button>
        </div>
        <div className="dal-grid">
          {filtered.map(item => <article key={item.id} data-checked={selected?.includes(item.id)}>
            <button className="dal-card" draggable={!selected} onDragStart={e => performDrag(e, item)} onClick={() => choose(item)}>
              <Thumbnail item={item} session={session}/>
              <span title={item.name}>{item.name}</span>
              {selected ? <b>{selected.includes(item.id) ? '✓' : '○'}</b> : item.favorite && <b>★</b>}
              {item.layers && <small><LayersIcon size={12}/>{item.layers}</small>}
            </button>
            {!selected && actions(item)}
          </article>)}
          {!filtered.length && <div className="dal-empty"><ImageIcon size={32}/>{tr(items.length ? 'noResults' : 'empty')}</div>}
        </div>
        {selected && <div className="dal-row dal-batch"><strong>{tr('selected')} {batch.length}</strong>
          <span className="dal-fill"/>{controls(batch)}
          <button className="dal-danger" disabled={!batch.length || busy} onClick={() => setConfirm(batch)}>{tr('remove')}</button></div>}
      </>}
    </section>}
  </div>
}
