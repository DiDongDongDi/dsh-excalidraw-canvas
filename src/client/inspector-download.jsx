import { createPortal } from 'react-dom'
import { DownloadIcon } from './icons.jsx'

export function findActionButtons(root) {
  // Excalidraw uses 操作 for both zh-CN and ja-JP. Avoid matching the Layers button list.
  const legend = Array.from(root.querySelectorAll('fieldset > legend'))
    .find(node => /^(操作|Actions)$/i.test(node.textContent.trim()))
  return legend?.parentElement.querySelector('.buttonList') ?? null
}

export function InspectorDownload({ host, label, disabled, onClick }) {
  return createPortal(
    <button
      type="button"
      className="ToolIcon ToolIcon_type_button ToolIcon_size_medium ToolIcon_type_button--show"
      title={label}
      aria-label={label}
      disabled={disabled}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); void onClick() }}
    >
      <span className="ToolIcon__icon"><DownloadIcon /></span>
    </button>,
    host,
  )
}
