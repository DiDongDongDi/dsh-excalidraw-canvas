import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { canvasApi } from './api.js'
import { ImageIcon, ReloadIcon } from './icons.jsx'
import { GALLERY_CSS } from './gallery-styles.js'
import { galleryPreset, isVerified, supportsNano, NANO, variantFor } from './gallery-models.js'
import { computeBackendSelectorState } from './backend-selector.js'
import { Thumbnail } from './asset-library.jsx'
import { dataUrl, download, downloadDiagram, imageBlob, loadAsset, namedImage, placeAssets, placement, useAssetDrag } from './asset-transfer.js'

const dimensions = new Map()

// Keep navigation when the standalone panel is unmounted to show the composer.
const view = { tab: 'featured', query: '', category: '', styles: '', scenes: '', seed: 0, top: 0 }

function filterCases(items, filters, stars) {
  const { tab, query, seed } = filters
  const term = query.trim().toLowerCase()
  const result = items.filter(c => {
    if (tab === 'featured' && !c.featured && !isVerified(c, NANO)) return false
    if (tab === 'diagram' && !c.diagramSpec) return false
    if (tab === 'nano' && !supportsNano(c)) return false
    if (tab === 'stars' && !stars.has(c.id)) return false
    if (filters.category && c.category !== filters.category) return false
    if (filters.styles && !c.styles.includes(filters.styles)) return false
    if (filters.scenes && !c.scenes.includes(filters.scenes)) return false
    const spec = c.diagramSpec
    return !term || [c.title, c.prompt, c.author, spec?.subtitle, ...c.tags, ...c.topics,
      ...(spec?.nodes.flatMap(n => [n.label, n.description]) ?? []),
      ...(spec?.groups?.map(g => g.label) ?? []), ...(spec?.edges.map(e => e.label) ?? []),
      ...c.variants.flatMap(v => [v.prompt,v.author])]
      .some(s => s?.toLowerCase().includes(term))
  })
  if (tab === 'featured') result.sort((a,b) => Number(isVerified(b,NANO)) - Number(isVerified(a,NANO)))
  if (seed) {
    let random = seed
    for (let i = result.length - 1; i > 0; i--) {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0
      const j = random % (i + 1)
      ;[result[j], result[i]] = [result[i], result[j]]
    }
  }
  return result
}

function DiagramPreview({ item, label, drag }) {
  const [zoom, setZoom] = useState(false)
  const [size, measure] = useState(null)
  const style = zoom && size ? { '--ratio': size.width / size.height } : undefined
  return <div className="dg-art">
    <div className="dg-viewport">
      <div className="dg-sheet" data-zoom={zoom || undefined} style={style}>
        <Thumbnail item={item} large onMeasure={measure} onDragStart={drag}/>
      </div>
    </div>
    <button className="dg-zoom" disabled={!size} onClick={() => setZoom(!zoom)}>
      {zoom ? label('适应窗口','Fit to view') : label('放大查看','Zoom in')}
    </button>
  </div>
}

function Picture({ item, label, large, drag }) {
  const [failed, setFailed] = useState(false)
  if (item.diagramSpec) return <Thumbnail item={item} large={large} onDragStart={drag}/>
  if (failed) return <span className="dg-missing" onClick={e => { e.stopPropagation(); setFailed(false) }}>
    {label('图片暂不可用，点击重试', 'Image unavailable. Retry')}</span>
  return <img loading={large ? 'eager' : 'lazy'} draggable onDragStart={drag} alt={item.title || item.model}
    style={large ? undefined : { aspectRatio:'auto ' + (dimensions.get(item.picture) || 1) }}
    onLoad={e => dimensions.set(item.picture, e.target.naturalWidth / e.target.naturalHeight)}
    src={canvasApi.galleryImage(item.picture)} onError={() => setFailed(true)} />
}

export function ReferenceGallery({ lang, dark, t, libraryOpen, closeLibrary, target, visitCase, draftRef, draftDiagramPrompt, generate, open, setOpen,
  canvasRef, apiRef, send, readOnly }) {
  const label = (zh, en) => lang.startsWith('zh') ? zh : en
  const title = t('ai.gallery')
  const [filters, setFilters] = useState(() => ({ ...view }))
  const [items, setItems] = useState([])
  const [stars, setStars] = useState(new Map())
  const [current, inspect] = useState(null)
  const [columns, resize] = useState(4)
  const [notice, notify] = useState('')
  const [provider, setProvider] = useState('')
  const [pending, confirm] = useState(null)
  const [menu, setMenu] = useState(null)
  const [config, setConfig] = useState(null)
  const [loading, load] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [unavailable, setUnavailable] = useState([])
  const [warnings, setWarnings] = useState([])
  const start = useAssetDrag(canvasRef, transfer, setDragging)
  const feed = useRef(null)
  const launch = useRef(null)
  async function transfer(action, [art], point) {
    if (busy) return
    const api = apiRef.current
    setBusy(true)
    notify('')
    try {
      let payload
      if (art.diagramSpec) {
        if (action === 'prompt') {
          await draftDiagramPrompt(art.prompt)
          close(false)
          return
        }
        payload = await loadAsset(art)
        if (action === 'editable') return downloadDiagram(art.title, payload)
      } else {
        const response = await fetch(canvasApi.galleryImage(art.picture))
        if (!response.ok) throw new Error(label('图片不可用，请重试','Image unavailable. Retry.'))
        payload = await response.blob()
      }
      if (action === 'canvas') {
        const part = await placement({}, payload)
        placeAssets(api, [part], point, { apiRef, canvasRef, readOnly, t })
        if (art.diagramSpec) close()
        else notify(label('已添加到画布','Added to canvas'))
        return
      }
      const blob = await imageBlob(payload)
      if (action === 'again') {
        const url = await dataUrl(blob)
        if (api !== apiRef.current) return
        close()
        draftRef.current?.addReference({ name: art.title || art.model, url, sourceRef: art.picture })
      } else {
        const file = namedImage(art.title || art.model, blob)
        if (action === 'download') download(file)
        else await send([file])
      }
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }

  function actions(art) {
    const keys = art.diagramSpec ? ['chat','download','editable'] : ['canvas','chat','download']
    return <div className="dg-actions">{keys.map(key =>
      <button key={key} disabled={busy || (key === 'canvas' && readOnly)}
        onClick={() => { setMenu(null); transfer(key, [art]) }}>
        {art.diagramSpec && key === 'chat' ? label('添加预览图到对话','Add preview to chat')
          : t('library.' + (art.diagramSpec && key === 'download' ? 'png' : key))}
      </button>)}</div>
  }

  function insertDiagram(item) {
    return <button className="dg-primary" disabled={busy || readOnly} onClick={() => transfer('canvas', [item])}>
      {label('插入图表','Insert diagram')}
    </button>
  }

  function apply(preset, append = false) {
    const text = append ? draftRef.current.prompt + '\n' + preset.text : preset.text
    close()
    generate({ ...preset, text })
  }

  async function useCase(item, chosen, translation) {
    const source = launch.current
    const settings = config || await canvasApi.imageConfig().catch(() => null)
    const model = draftRef.current?.model || computeBackendSelectorState({ config:settings }).effectiveModel
    const sample = chosen || variantFor(item, model)
    if (!source?.isConnected || source.getAttribute('aria-expanded') !== 'true') return
    const draft = draftRef.current
    const preset = galleryPreset(item, sample, translation, dimensions)
    if (draft?.prompt.trim() || draft?.hasImage) confirm(preset)
    else apply(preset)
  }

  function preview(item) {
    if (filters.tab === 'nano' || (filters.tab === 'featured' && isVerified(item, NANO))) return variantFor(item, NANO)
    return item
  }

  function show(item) {
    notify('')
    setMenu(null)
    inspect(item)
  }

  function change(values) {
    setMenu(null)
    Object.assign(view, values, { top: 0 })
    setFilters({ ...view })
    if (feed.current) feed.current.scrollTop = 0
  }

  function close(restoreFocus = true) {
    setMenu(null)
    confirm(null)
    setOpen(false)
    inspect(null)
    if (restoreFocus) launch.current?.focus()
  }

  function remember(result) {
    setStars(new Map(result.bookmarks.map(b => [b.id, b])))
  }

  function receive(result) {
    setItems(result.items)
    inspect(previous => previous && (result.items.find(c => c.id === previous.id) || null))
    setProvider(result.translator)
    setUnavailable(result.unavailable)
    setWarnings(result.warnings)
    remember(result)
  }

  async function refresh(daily, active = () => true) {
    setSyncing(true)
    try {
      const result = await canvasApi.gallery({ action:'refresh', daily, lang })
      if (!active() || result.unchanged) return
      receive(result)
      if (!daily) notify(label('刷新完成','Refresh complete'))
    } catch (e) {
      if (active()) notify(e.message)
    } finally {
      if (active()) setSyncing(false)
    }
  }

  useEffect(() => {
    if (target) setOpen(true)
  }, [target])

  useEffect(() => {
    if (!open) return
    let active = true
    load(true)
    notify('')
    canvasApi.imageConfig().then(c => { if (active) setConfig(c) }).catch(() => {})
    canvasApi.gallery({ action:'list', lang }).then(result => {
      if (!active) return
      receive(result)
      void refresh(true, () => active)
      if (target) {
        const item = result.items.find(i => i.id === target)
        if (item) show(item)
        else notify(label('来源已下架或暂不可用','Source removed or unavailable'))
        visitCase(null)
      }
    }).catch(e => { if (active) notify(e.message) }).finally(() => { if (active) load(false) })
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) resize(Math.max(1, Math.min(6, Math.floor(entry.contentRect.width / 190))))
    })
    observer.observe(feed.current)
    return () => { active = false; observer.disconnect() }
  }, [open, lang])

  const results = useMemo(() => filterCases(items, filters, stars), [items, filters, stars])
  const removed = useMemo(() => {
    if (filters.tab !== 'stars' || filters.styles || filters.scenes || filters.category) return []
    const known = new Set(items.map(c => c.id))
    return [...stars.values()].filter(b => !known.has(b.id) && b.title.toLowerCase().includes(filters.query.trim().toLowerCase()))
  }, [items, filters, stars])
  useLayoutEffect(() => {
    if (feed.current && !current && results.length) feed.current.scrollTop = view.top
  }, [open, current, columns, results])

  const diagrams = filters.tab === 'diagram'
  const count = diagrams ? Math.min(columns, columns < 4 ? 2 : 3) : columns
  const facets = useMemo(() => ['category', 'styles', 'scenes'].map(field =>
    [...new Set(items.filter(c => !diagrams || c.diagramSpec).flatMap(c => c[field]).filter(Boolean))].sort()), [items, diagrams])
  const tabs = { featured: label('精选推荐','Featured'), nano:'Nano Banana 3', diagram:t('library.diagram'), all: label('全部案例','All cases'), stars: label('我的收藏','Bookmarks') }
  function star(item) {
    const saved = stars.has(item.id)
    return <button className="dg-star" aria-label={t(saved ? 'library.unstar' : 'library.favorite')}
      aria-pressed={saved} onClick={() => canvasApi.gallery({ action: 'bookmark', lang, id: item.id, value: !saved })
        .then(remember).catch(err => notify(err.message))}>{saved ? '★' : '☆'}</button>
  }
  function copy(item) {
    return <button onClick={() => navigator.clipboard.writeText(item.prompt)
      .then(() => notify(label('已复制提示词','Prompt copied'))).catch(e => notify(e.message))}>{t('library.copy')}</button>
  }
  function card(item) {
    if (item.diagramSpec) return <article key={item.id} className="dg-card dg-diagram">
      <button className="dg-photo" onClick={() => show(item)}>
        <Picture item={item} label={label} drag={e => start(e, item)}/>
        <span className="dg-name">{item.title}</span>
        <small>{item.category} · {label('可编辑','Editable')}</small>
      </button>
      {star(item)}
      <div className="dg-actions">{insertDiagram(item)}{copy(item)}
        <button onClick={() => show(item)}>{label('详情','Details')}</button></div>
    </article>
    const sample = preview(item)
    const art = sample.picture ? sample : item
    return <article key={item.id} className="dg-card">
      <button className="dg-photo" onClick={() => show(item)}>
        <Picture key={art.picture} item={art} label={label} drag={e => start(e, art)}/>
        <span className="dg-name" title={item.title}>{item.title}</span>
        <small>{art.author || art.source} · {art.model || label('模型未知','Unknown model')}</small>
        {sample !== item && <small>{sample.model} · {sample.source} · {!sample.picture ? label('展示原图','Original image') :
          sample.verified ? label('已验证','Verified') : label('已适配','Adapted')}</small>}
      </button>
      {star(item)}
      <div className="dg-actions dg-quick">
        <button className="dg-primary" disabled={!generate} onClick={() => useCase(item)}>{label('用同款','Use')}</button>{copy(sample)}
        <button aria-label={t('library.more')} aria-expanded={menu === item.id}
          onClick={() => setMenu(menu === item.id ? null : item.id)}>•••</button>
        {menu === item.id && actions(art)}</div>
    </article>
  }

  return <div className={'dal' + (dark ? ' dal-dark' : '')}>
    <style>{GALLERY_CSS}</style>
    <button type="button" ref={launch} className="dal-launch dg-launch" hidden={libraryOpen}
      aria-label={title} title={title} aria-expanded={open}
      onClick={() => { closeLibrary(); setOpen(true) }}><ImageIcon/><span>{title}</span></button>
    {open && <div className="dg-shade" style={dragging ? { opacity:0, pointerEvents:'none' } : undefined}
      onClick={e => { if (!e.target.closest('.dg-quick')) setMenu(null); if (e.target === e.currentTarget) close() }}
      onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') pending ? confirm(null) : menu ? setMenu(null) : current ? inspect(null) : close() }}>
      <section className="dg-dialog" role="dialog" aria-label={title}>
        <div className="dg-bar">
          {current && <button aria-label={t('library.back')} onClick={() => { inspect(null); notify('') }}>←</button>}
          <strong>{title}</strong><small>{results.length + removed.length}</small>
          {!current && <div className="dg-tabs">{Object.entries(tabs).map(([key, name]) =>
            <button key={key} aria-pressed={filters.tab === key} onClick={() => change({ tab:key, category:'', styles:'', scenes:'' })}>{name}</button>)}</div>}
          <span className="dg-gap"/>
          {!current && <>
            <button aria-label={t('gallery.refresh')} disabled={syncing}
              title={t('gallery.refresh')} onClick={() => refresh(false)}><ReloadIcon/></button>
            <button onClick={() => canvasApi.gallery({ action:'clear' })
              .then(() => notify(label('图片缓存已清理','Image cache cleared'))).catch(e => notify(e.message))}>
              {label('清理图片缓存','Clear image cache')}</button>
          </>}
          <button className="dg-close" autoFocus aria-label={t('library.close')} onClick={close}>×</button>
        </div>
        {notice && <div role="status" className="dg-notice">{notice}</div>}
        {!!warnings.length && <div className="dg-notice">{label('部分来源未更新','Source warnings')} · {warnings.join(' · ')}</div>}
        {pending && <div className="dg-confirm" role="alertdialog">
          <div>{label('生图框已有草稿，如何带入提示词？','How should this prompt be added to your draft?')}
            <div className="dg-actions">
              <button onClick={() => confirm(null)}>{t('prompt.cancel')}</button>
              <button onClick={() => apply(pending)}>{label('替换','Replace')}</button>
              <button className="dg-primary" onClick={() => apply(pending,true)}>{label('追加','Append')}</button>
            </div>
          </div>
        </div>}
        <div className="dg-tools" hidden={!!current}>
          <input type="search" placeholder={diagrams ? label('搜索图表或节点文字','Search diagrams or labels') : label('搜索标题、提示词或作者','Search titles, prompts or authors')}
            value={filters.query} onChange={e => change({ query:e.target.value })}/>
          {(diagrams ? ['category'] : ['category','styles','scenes']).map((key,i) => {
            const name = [label('分类','Category'),label('风格','Style'),label('场景','Scene')][i]
            return <select key={key} aria-label={name} value={filters[key]} onChange={e => change({ [key]: e.target.value })}>
              <option value="">{name}</option>{facets[i].map(v => <option key={v}>{v}</option>)}</select>
          })}
          <button aria-pressed={!!filters.seed} onClick={() => change({ seed:filters.seed ? 0 : Date.now() })}>
            {filters.seed ? t('library.newest') : label('随机浏览','Shuffle')}</button>
        </div>
        <div className="dg-feed" ref={feed} hidden={!!current} onScroll={e => {
          if (e.currentTarget.clientHeight) view.top = e.currentTarget.scrollTop
        }}>
          {results.length + removed.length ? Array.from({ length:count }, (_, i) =>
            <div key={i} className="dg-col">{results.filter((_,j) => j % count === i).map(card)}
              {removed.filter((_,j) => (j+results.length) % count === i).map(b =>
                <article className="dg-card dg-missing" key={b.id}>{star(b)}<br/>{b.title}<br/>
                  {unavailable.includes('*') || unavailable.includes(b.id.split(':')[0]) ? label('暂不可用','Unavailable') : label('来源已下架','Source removed')}
                </article>)}
            </div>)
          : <div className="dg-empty">{loading ? '…' : t('library.noResults')}<br/>
            <button onClick={() => change({ category:'', styles:'', scenes:'', query:'', seed:0 })}>{label('清空筛选','Reset filters')}</button></div>}
        </div>
        {current?.diagramSpec ? <div className="dg-detail dg-diagram">
          <DiagramPreview key={current.id} item={current} label={label} drag={e => start(e, current)}/>
          <div className="dg-info">
            <h2>{current.title}</h2>
            <strong>{current.category} · {label('可编辑图表','Editable diagram')}</strong>
            <div className="dg-actions">{insertDiagram(current)}{star(current)}</div>
            {actions(current)}
            <div className="dg-actions dg-prompt">
              <strong>{label('绘图提示词','Diagram prompt')}</strong>
              <span className="dg-gap"/>
              {copy(current)}
              <button disabled={busy} onClick={() => transfer('prompt', [current])}>{label('填入对话','Add to draft')}</button>
            </div>
            <pre>{current.prompt}</pre>
            <small>{label('填入后可在 DSH 对话框修改提示词，再手动发送。','Edit the prompt in DSH chat before sending it yourself.')}</small>
          </div>
        </div> : current && <CaseDetail key={current.id} current={current} initialVersion={preview(current).id}
          label={label} start={start} star={star} copy={copy} actions={actions} provider={provider}
          useCase={generate ? useCase : null} />}
      </section>
    </div>}
  </div>
}

function CaseDetail({ current, initialVersion, label, start, star, copy, actions, provider, useCase }) {
  const [version, choose] = useState(initialVersion)
  const [translation, translate] = useState(null)
  const [manual, setManual] = useState(false)
  const [status, setStatus] = useState('')
  const selected = current?.variants.find(v => v.id === version) || current
  const picture = selected?.picture ? selected : current
  const translated = selected && translation?.id === selected.id && translation.prompt === selected.prompt ? translation.text : ''

  async function requestTranslation() {
    setManual(true)
    if (translated) return translate(null)
    setStatus('pending')
    try {
      const { text } = await canvasApi.gallery({ action:'translate', id:selected.id, provider })
      translate({ id:selected.id, prompt:selected.prompt, text })
      setStatus('')
    } catch {
      setStatus('error')
    }
  }

  return <div className="dg-detail">
    <div className="dg-art"><Picture key={picture.picture} item={picture} label={label} large drag={e => start(e,picture)}/></div>
    <div className="dg-info">
      <h2>{current.title}</h2>
      <div>{current.author} · {current.source} · {current.model || label('模型未知','Unknown model')}</div>
      <div>{[current.category,...current.styles,...current.scenes,...current.tags,...current.topics].filter(Boolean).join(' · ')}</div>
      {current.recommended.length > 0 && <span>{label('推荐模型','Recommended')} · {current.recommended.join(', ')}</span>}
      {current.verifiedModels.length > 0 && <span>{label('已验证模型','Verified')} · {current.verifiedModels.join(', ')}</span>}
      {!!current.variants.length && <div className="dg-actions">{[current,...current.variants].map(v =>
        <button key={v.id} aria-pressed={v === selected} onClick={() => { choose(v.id); setManual(true); translate(null); setStatus('') }}>
          {v === current ? label('原版','Original') : v.model}</button>)}</div>}
      <div>{selected.verified ? label('已验证','Verified') : selected !== current && label('已适配 · 未验证','Adapted · unverified')}
        {selected !== current && <span> · {selected.author || selected.source} {selected.link && <a href={selected.link} target="_blank" rel="noreferrer">↗</a>}</span>}
        {!selected.picture && <strong> · {label('暂无效果图，展示原图','No variant preview. Showing original.')}</strong>}</div>
      <div className="dg-actions">
        <button className="dg-primary" disabled={!useCase} onClick={() => useCase(current,manual ? selected : null,translated)}>{label('用同款','Use')}</button>
        {star(current)}{copy({ prompt:translated || selected.prompt })}
        {current.link && <a href={current.link} target="_blank" rel="noreferrer">{label('查看来源','View source')} ↗</a>}</div>
      {actions(picture)}
      {selected.public && <div className="dg-actions">
        <button disabled={status === 'pending'} onClick={requestTranslation}>{translated ? label('查看原文','Original text') : label('翻译成中文','Translate to Chinese')}</button>
        <small>{provider} {status === 'pending' && '…'}</small>
        {status === 'error' && <small role="alert">{label('翻译未完成，仍可使用原文或重试','Translation unavailable. Use the original or retry.')}</small>}
      </div>}
      <pre>{translated || selected.prompt}</pre>
      <small>{[current.usage, selected !== current && selected.usage].filter(Boolean).join(' · ')}</small>
      <small>{label('第三方内容归原作者所有，使用前请核对来源与授权。','Check the original author’s terms before using third-party content.')}</small>
    </div>
  </div>
}
