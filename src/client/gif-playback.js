// Excalidraw rasterizes an image once. Keep playback in a separate browser
// image, below the interactive canvas, without rewriting the scene or its files.
export function gifBox(el, state, frame) {
  const z = state.zoom.value
  const w = el.width * z, h = el.height * z
  const cx = (el.x + state.scrollX) * z + w / 2
  const cy = (el.y + state.scrollY) * z + h / 2
  const angle = el.angle || 0
  const cos = Math.cos(angle), sin = Math.sin(angle)
  const dx = (w * Math.abs(cos) + h * Math.abs(sin)) / 2
  const dy = (w * Math.abs(sin) + h * Math.abs(cos)) / 2
  const clip = frame && state.frameRendering?.enabled !== false && state.frameRendering?.clip !== false
  const left = clip ? Math.max(0, (frame.x + state.scrollX) * z) : 0
  const top = clip ? Math.max(0, (frame.y + state.scrollY) * z) : 0
  const right = clip ? Math.min(state.width, (frame.x + frame.width + state.scrollX) * z) : state.width
  const bottom = clip ? Math.min(state.height, (frame.y + frame.height + state.scrollY) * z) : state.height
  const x = Math.max(cx - dx, left), y = Math.max(cy - dy, top)
  if (Math.min(cx + dx, right) <= x || Math.min(cy + dy, bottom) <= y) return null
  return {
    w, h, x, y, cx, cy, angle,
    clipPath: clip ? `inset(${top}px ${state.width-right}px ${state.height-bottom}px ${left}px)` : '',
    contains(px, py) {
      if (px < left || px > right || py < top || py > bottom) return false
      const a = px - cx, b = py - cy
      return Math.abs(a*cos + b*sin) < w/2 && Math.abs(b*cos - a*sin) < h/2
    },
  }
}

function positionPlayer(player, el, state, box) {
  const { w, h, cx, cy, angle } = box
  const [sx, sy] = el.scale || [1, 1]
  const radius = el.roundness ? Math.min(Math.min(w,h)/4,
    el.roundness.type === 3 ? (el.roundness.value ?? 32) * state.zoom.value : Infinity) : 0
  player.style.clipPath = box.clipPath
  const area = player.firstChild
  Object.assign(area.style, {
    width: w+'px', height: h+'px', opacity: el.opacity/100, borderRadius: radius+'px',
    transform: `translate3d(${cx-w/2}px,${cy-h/2}px,0) rotate(${angle}rad) scale(${sx},${sy})`,
  })
  const c = el.crop
  Object.assign(area.firstChild.style, {
    width: c ? 100*c.naturalWidth/c.width+'%' : '100%',
    height: c ? 100*c.naturalHeight/c.height+'%' : '100%',
    left: c ? -100*c.x/c.width+'%' : '0',
    top: c ? -100*c.y/c.height+'%' : '0',
  })
}

export function mountGifPlayback(container, t) {
  let root
  let controls = new Map()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let hovered, pinned, suppressed, state
  const player = document.createElement('div')
  player.className = 'dxc-gif-player'
  const area = player.appendChild(document.createElement('div'))
  const img = area.appendChild(document.createElement('img'))
  img.alt = ''
  img.draggable = false
  let source

  function update() {
    const active = pinned || (reduced.matches || suppressed === hovered ? null : hovered)
    const current = controls.get(active)
    for (const [id, { button }] of controls) {
      const on = id === pinned
      if (button.getAttribute('aria-pressed') !== String(on)) {
        button.setAttribute('aria-pressed', String(on))
        button.title = t(on ? 'gif.stop' : 'gif.play')
        button.setAttribute('aria-label', button.title)
      }
    }
    if (!current || document.hidden) {
      player.remove()
      img.removeAttribute('src')
      source = null
      return
    }
    const { box, el, url } = current
    if (url !== source) img.src = source = url
    positionPlayer(player, el, state, box)
    if (!player.isConnected) root.appendChild(player)
  }

  function hover(id) {
    if (id === hovered) return
    hovered = id
    suppressed = null
    update()
  }

  function move(event) {
    if (!controls.size || event.pointerType === 'touch' || reduced.matches) return
    if (event.target.closest('.dxc-gif-toggle')) return
    if (event.buttons || !event.target.matches('canvas.interactive') || state.activeTool.type !== 'selection') return leave()
    const x = event.clientX - state.offsetLeft, y = event.clientY - state.offsetTop
    let hit = null
    for (const [id, { box }] of controls) if (box.contains(x,y)) hit = id
    hover(hit)
  }
  function leave() { hover(null) }
  container.addEventListener('pointermove', move)
  container.addEventListener('pointerleave', leave)
  document.addEventListener('visibilitychange', update)
  reduced.addEventListener('change', update)

  function sync(elements, appState, files) {
    // The editor finishes mounting asynchronously, after the surrounding panel.
    if (!root?.isConnected) root = container.querySelector('.excalidraw')
    if (!root) return
    state = appState
    let next, frames
    let pinnedExists = false
    for (const el of elements) {
      if (el.isDeleted || el.type !== 'image' || files[el.fileId]?.mimeType !== 'image/gif') continue
      if (el.id === pinned) pinnedExists = true
      if (!el.opacity || state.croppingElementId === el.id) continue
      if (el.frameId && !frames) frames = new Map(elements.filter(f => !f.isDeleted && f.type === 'frame').map(f => [f.id, f]))
      const box = gifBox(el, state, frames?.get(el.frameId))
      const url = files[el.fileId].dataURL
      if (!box || !url) continue
      const id = el.id
      let button = controls.get(id)?.button
      if (!button) {
        button = document.createElement('button')
        button.type = 'button'
        button.className = 'dxc-gif-toggle'
        button.textContent = 'GIF'
        button.onpointerdown = e => e.stopPropagation()
        button.onclick = e => {
          e.stopPropagation()
          pinned = pinned === id ? null : id
          suppressed = hovered
          update()
        }
        root.appendChild(button)
      }
      button.style.transform = `translate3d(${box.x+6}px,${box.y+6}px,0)`
      next ??= new Map()
      next.set(id, { button, el, box, url })
    }
    if (!pinnedExists) pinned = null
    if (!next && !controls.size) return
    for (const [id, { button }] of controls) {
      if (next?.has(id)) continue
      button.remove()
      if (id === hovered) hovered = null
    }
    controls = next ?? new Map()
    update()
  }
  function dispose() {
    container.removeEventListener('pointermove', move)
    container.removeEventListener('pointerleave', leave)
    document.removeEventListener('visibilitychange', update)
    reduced.removeEventListener('change', update)
    for (const { button } of controls.values()) button.remove()
    player.remove()
    img.removeAttribute('src')
  }
  return { sync, dispose }
}
