import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { batchFile, designFile, outputSize, prepareDesign, previewDesign } from './design-export.js'
import { DownloadIcon, LayersIcon, LockIcon } from './icons.jsx'

function Preview({ design, format, transparent, padding, label }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    let objectUrl
    setFailed(false)
    setUrl('')
    previewDesign(design, { format, transparent, padding }).then(blob => {
      if (!active) return
      objectUrl = URL.createObjectURL(blob)
      setUrl(objectUrl)
    }, () => { if (active) setFailed(true) })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [design, format, transparent, padding])
  return <div className="dex-preview">
    {url ? <img src={url} alt={label('导出预览','Export preview')} /> : failed ? label('暂时无法预览','Preview unavailable') : '…'}
  </div>
}

function SizeControls({ design, options, change, size, label }) {
  const { mode, padding } = options
  const { width, height, native } = design.base
  const aspect = (width + padding * 2) / Math.max(height + padding * 2, 1)
  const choices = native
    ? [['native', label('原始分辨率','Original')], ['canvas',label('画布尺寸','Canvas')]]
    : [1,2,3,4].map(n => [n, n + '×'])
  const custom = mode === 'custom'
  return <>
    <div className="dex-label">{label('输出尺寸','Output size')}</div>
    <div className="dex-choices">
      {[...choices,['custom',label('自定义','Custom')]].map(([key, text]) =>
        <button key={key} aria-pressed={mode === key}
          onClick={() => change({mode:key, customWidth:size.width})}>{text}</button>)}
    </div>
    {custom && <div className="dex-dims">
      <label><span>{label('宽','W')}</span>
        <input type="number" min="1" aria-label={label('宽度','Width')} value={size.width || ''}
          onChange={e => change({ customWidth:Number(e.target.value) })} /></label>
      <LockIcon size={14} />
      <label><span>{label('高','H')}</span>
        <input type="number" min="1" aria-label={label('高度','Height')} value={size.height || ''}
          onChange={e => change({ customWidth:Number(e.target.value) * aspect })} /></label>
      px
    </div>}
    {!size.valid ? <p className="dex-warning" role="alert">{design.doc.invalid}</p>
      : size.upscale && <p className="dex-warning" role="status">{label('超出原图分辨率，放大后可能变模糊。','Above source resolution. Details may look soft.')}</p>}
  </>
}

function ImageSettings({ design, label, options, setOptions, zip, setZip, size }) {
  const batch = ['images','frames'].includes(design.kind) || design.layers?.layers.length > 1
  const { format, mode, padding, transparent } = options
  function change(patch) {
    const next = { ...options, ...patch }
    if (patch.format === 'original') return setOptions(design.defaults)
    if (next.format === 'original' && (next.mode !== 'native' || next.padding || !next.transparent)) next.format = 'png'
    setOptions(next)
  }
  return <>
    {batch && <div className="dex-choices">
      <button aria-pressed={!zip} onClick={() => setZip(false)}>{label('合成图','Composite')}</button>
      <button aria-pressed={zip} onClick={() => setZip(true)}><LayersIcon size={14}/>
        {design.frame ? label('分图层 ZIP','Layer ZIP') : label('分别导出 ZIP','ZIP archive')}</button>
    </div>}
    {zip ? <p>{design.frame ? label('每个图层单独保存，包含隐藏图层。','One file per layer, including hidden layers.')
      : design.kind === 'frames' ? label('每个 Frame 导出一张 PNG，分别匹配源图尺寸。','One PNG per frame at its own resolution.')
        : label('每张图片单独保存。未编辑的图片保留原文件。','One file per image. Unedited originals keep their format.')}</p>
      : <>
        <label className="dex-field">{label('文件格式','Format')}
          <select value={format} onChange={e => change({ format:e.target.value })}>
            {design.source && <option value="original">{label('原文件','Original file')} · {design.source.mimeType?.split('/')[1]?.split('+')[0].toUpperCase()}</option>}
            <option value="png">PNG</option><option value="jpg">JPG</option>
          </select>
        </label>
        <SizeControls {...{design,options,change,size,label}}/>
        <div className="dex-flags">
          {format !== 'jpg' && format !== 'original' && <label><input type="checkbox" checked={transparent}
            onChange={e=>change({transparent:e.target.checked})}/>{label('透明背景','Transparent')}</label>}
          {!design.frame && <label><input type="checkbox" checked={!!padding}
            onChange={e=>change({ padding:e.target.checked ? 24 : 0 })}/>{label('添加内边距','Add padding')}</label>}
        </div>
        {format === 'original' && <p>{label('保留原始文件，不重新编码。','Original bytes, without re-encoding.')}</p>}
        {design.frame && mode === 'native' && <p>{label('按画面中最大位图的分辨率计算。','Based on the largest image in the frame.')}</p>}
      </>}
  </>
}

export function ExportDialog({ doc, lang, dark, close, submit }) {
  const label = (zh,en) => lang.startsWith('zh') ? zh : en
  const dialog = useRef(null)
  const [source, setSource] = useState(false)
  const [fileFormat, setFileFormat] = useState('excalidraw')
  const [selection, setSelection] = useState(!!doc.selection.length)
  const [design, setDesign] = useState(null)
  const [options, setOptions] = useState(null)
  const [zip, setZip] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const picked = selection && !source ? doc.selection : doc.elements

  useLayoutEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])

  useEffect(() => {
    let active = true
    setError('')
    setDesign(null)
    prepareDesign(doc, picked).then(item => {
      if (!active) return
      setOptions(item.defaults)
      setZip(!source && selection && ['images','frames'].includes(item.kind))
      setDesign(item)
    }, e => { if (active && !source) setError(e.message) })
    return () => { active = false }
  }, [doc, picked, selection, source])

  const size = design && outputSize(design, options)
  const disabled = busy || (!source && (!design || (!zip && !size.valid)))
  const count = design?.layers?.layers.length ?? design?.roots.length
  const selectionName = {
    image:label('选中的图片','Selected image'), images:label('选中的图片','Selected images'),
    frame:label('选中的 Frame','Selected frame'), frames:label('选中的 Frame','Selected frames'),
  }[doc.kind] || label('当前选区','Selection')

  async function finish(save) {
    setBusy(true)
    setError('')
    try {
      const file = source ? null : zip ? await batchFile(design) : await designFile(design, options)
      await submit({ save, file, fileFormat:source ? fileFormat : null })
      close()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="dex" data-dark={dark} aria-label={label('导出','Export')}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}
    onKeyDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
    <header><strong>{label('导出','Export')}</strong>
      <button disabled={busy} onClick={close} aria-label={label('关闭','Close')}>×</button></header>
    <fieldset disabled={busy}><section>
      <div className="dex-art">
        {design ? <Preview design={design} format={source || zip ? 'png' : options.format}
          padding={source || zip ? 0 : options.padding} transparent={source || zip || options.transparent} label={label}/>
          : <div className="dex-preview">—</div>}
        <div className="dex-caption"><span>{design?.name || doc.name}</span>
          {design && !source && <b>{zip ? count + label(' 个文件',' files') : size.width + ' × ' + size.height + ' px'}</b>}
        </div>
      </div>
      <div className="dex-settings">
        <div className="dex-choices">
          <button aria-pressed={!source} onClick={() => setSource(false)}>{label('图片','Image')}</button>
          <button aria-pressed={source} onClick={() => setSource(true)}>{label('画布文件','Canvas file')}</button>
        </div>
        {source ? <>
          <label className="dex-field">{label('文件格式','Format')}
            <select value={fileFormat} onChange={e=>setFileFormat(e.target.value)}>
              <option value="excalidraw">.excalidraw</option>
              <option value="excalidraw.png">.excalidraw.png</option>
              <option value="excalidraw.svg">.excalidraw.svg</option>
            </select>
          </label>
          <p>{label('包含整张画布，可重新打开编辑。','Includes the entire editable canvas.')}</p>
        </> : <>
          <label className="dex-field">{label('导出范围','Scope')}
            <select value={selection ? 'selection' : 'canvas'} onChange={e => setSelection(e.target.value === 'selection')}>
              {!!doc.selection.length && <option value="selection">{selectionName}</option>}
              <option value="canvas">{label('整张画布','Entire canvas')}</option>
            </select>
          </label>
          {design && <ImageSettings {...{design,label,options,setOptions,zip,setZip,size}}/>}
        </>}
        {error && <p role="alert" className="dex-warning">{error}</p>}
      </div>
    </section></fieldset>
    <footer>
      {(!source || fileFormat !== 'excalidraw') && <button disabled={disabled} onClick={() => finish(true)}>{label('保存到工作区','Save to workspace')}</button>}
      <button className="dex-primary" disabled={disabled} onClick={() => finish(false)}>
        <DownloadIcon />{busy ? label('导出中…','Exporting…') : label('下载到本地','Download')}</button>
    </footer>
  </dialog>
}
