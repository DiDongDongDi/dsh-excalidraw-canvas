/**
 * Pure-Node Layered SVG parser & hybrid Excalidraw Layer Frame planner.
 *
 * Converts structured SVGs returned by Gemini Nano Banana 3 (`SVG_LAYERING`)
 * into a hybrid Layer Frame where:
 * - Embedded `<image href="data:...">` plates become native Excalidraw image elements
 * - Adjacent non-text vector primitives / `<g>` groups are coalesced in exact
 *   document paint order (z-order sandwich slicing) into transparent `<svg>`
 *   slices carrying the full `<defs>`/`<style>` blocks (100% visual fidelity)
 * - Every `<text>` / `<tspan>` becomes a native, double-click-editable
 *   Excalidraw `text` element with baseline/anchor compensation and semantic
 *   font-slot mapping (`7` bold display, `6` sans, `9` serif, `5` hand, `3` mono).
 *
 * Zero external dependencies.
 *
 * @module dsh-excalidraw-canvas/host/svg-layers
 */
import { randomUUID } from 'node:crypto'
import { parseDataUrl } from './asset-store.js'
import { measureText } from './excalidraw-shim.js'

const IDENTITY = [1, 0, 0, 1, 0, 0]

/** Decode standard XML character entities. */
function decodeEntities(raw) {
  return String(raw ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, '\'')
    .replace(/&amp;/g, '&')
}

/** Escape attribute values when serializing synthesized `<svg>` wrapper tags. */
function escapeAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** Parse inline CSS `style="a: b; c: d"` into a lowercase property map. */
function parseInlineStyle(styleStr) {
  const out = {}
  if (typeof styleStr !== 'string' || styleStr.trim() === '') return out
  for (const part of styleStr.split(';')) {
    const colon = part.indexOf(':')
    if (colon <= 0) continue
    const key = part.slice(0, colon).trim().toLowerCase()
    const value = part.slice(colon + 1).trim()
    if (key !== '' && value !== '') out[key] = value
  }
  return out
}

/** Multiply two 2D affine matrices `[a, b, c, d, e, f]`. */
function mulMatrix(m1, m2) {
  const [a1, b1, c1, d1, e1, f1] = m1
  const [a2, b2, c2, d2, e2, f2] = m2
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ]
}

/** Apply a 2D affine matrix to point `(x, y)`. */
function applyMatrix(m, x, y) {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  }
}

/** Parse an SVG `transform="..."` attribute into a composed 2D affine matrix. */
function parseTransform(attr) {
  if (typeof attr !== 'string' || attr.trim() === '') return IDENTITY
  let m = IDENTITY
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g
  let match
  while ((match = re.exec(attr)) !== null) {
    const fn = match[1].toLowerCase()
    const nums = match[2]
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
      .filter(Number.isFinite)
    if (fn === 'translate' && nums.length >= 1) {
      m = mulMatrix(m, [1, 0, 0, 1, nums[0], nums[1] ?? 0])
    } else if (fn === 'scale' && nums.length >= 1) {
      const sx = nums[0]
      const sy = nums.length >= 2 ? nums[1] : sx
      m = mulMatrix(m, [sx, 0, 0, sy, 0, 0])
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      if (nums.length >= 3) {
        const cx = nums[1]
        const cy = nums[2]
        m = mulMatrix(m, [1, 0, 0, 1, cx, cy])
        m = mulMatrix(m, [cos, sin, -sin, cos, 0, 0])
        m = mulMatrix(m, [1, 0, 0, 1, -cx, -cy])
      } else {
        m = mulMatrix(m, [cos, sin, -sin, cos, 0, 0])
      }
    } else if (fn === 'matrix' && nums.length >= 6) {
      m = mulMatrix(m, nums.slice(0, 6))
    } else if (fn === 'skewx' && nums.length >= 1) {
      m = mulMatrix(m, [1, 0, Math.tan((nums[0] * Math.PI) / 180), 1, 0, 0])
    } else if (fn === 'skewy' && nums.length >= 1) {
      m = mulMatrix(m, [1, Math.tan((nums[0] * Math.PI) / 180), 0, 1, 0, 0])
    }
  }
  return m
}

function isIdentity(m) {
  return Math.abs(m[0] - 1) < 1e-6
    && Math.abs(m[1]) < 1e-6
    && Math.abs(m[2]) < 1e-6
    && Math.abs(m[3] - 1) < 1e-6
    && Math.abs(m[4]) < 1e-6
    && Math.abs(m[5]) < 1e-6
}

/** Format an affine matrix cleanly as an SVG `transform` string. */
function matrixToTransformAttr(m) {
  if (isIdentity(m)) return ''
  const isPureTranslate = Math.abs(m[0] - 1) < 1e-6
    && Math.abs(m[1]) < 1e-6
    && Math.abs(m[2]) < 1e-6
    && Math.abs(m[3] - 1) < 1e-6
  if (isPureTranslate) {
    return `translate(${round2(m[4])}, ${round2(m[5])})`
  }
  return `matrix(${m.map(round4).join(' ')})`
}

function round2(n) {
  return Math.round(n * 100) / 100
}

function round4(n) {
  return Math.round(n * 10000) / 10000
}

/** Parse numeric SVG length (e.g. `64`, `64px`, `12.5pt`), returning fallback when unreadable. */
function parseSvgNumber(val, fallback = NaN) {
  if (val === undefined || val === null || val === '') return fallback
  const str = String(val).trim()
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(px|pt|em|rem|%)?$/i.exec(str)
  if (!match) return fallback
  const num = Number(match[1])
  if (!Number.isFinite(num)) return fallback
  const unit = (match[2] ?? '').toLowerCase()
  if (unit === 'pt') return num * (4 / 3)
  return num
}

// Preserve the first declared family when the editor already supports it.
// Never remap a shared font slot to a single poster's requested font.
const nativeFamilies = new Map([
  ['virgil', 1], ['helvetica', 2], ['cascadia', 3], ['excalifont', 5],
  ['nunito', 6], ['lilita one', 7], ['comic shanns', 8], ['liberation sans', 9],
])

/**
 * Map SVG typography (`font-family` + `font-weight`) to Excalidraw v0.18
 * built-in `FONT_FAMILY` slots:
 * - `7` (Lilita One — aliased to bold CJK poster display font when online fonts are enabled)
 * - `6` (Nunito — aliased to clean CJK sans)
 * - `9` (Liberation Sans — aliased to CJK serif)
 * - `5` (Excalifont — handwriting / script)
 * - `3` (Cascadia — monospace)
 */
export function mapSvgFontFamily(fontFamily = '', fontWeight = '') {
  const family = String(fontFamily ?? '').toLowerCase()
  const weight = String(fontWeight ?? '').toLowerCase().trim()
  const primary = family.split(',')[0].trim().replace(/^['"]|['"]$/g, '')
  const exact = nativeFamilies.get(primary)
  if (exact) return exact
  const numericWeight = Number(weight)
  const isBold = weight === 'bold' || weight === 'bolder' || (Number.isFinite(numericWeight) && numericWeight >= 600)

  if (/mono|courier|consolas|fira\s*code|jetbrains|menlo|cascadia/i.test(family)) return 3
  if (/cursive|script|brush|hand|comic|kaiti|楷体|行书|毛笔|kai|xingkai|huawenxingkai|excalifont|xiaolai|virgil/i.test(family)) return 5
  if (/display|impact|anton|bebas|oswald|lilita|poster|black|heavy|zcool|hanyi|douyin|biaoti|粗黑|标题黑/i.test(family)) return 7
  if (/serif|georgia|times|garamond|playfair|songti|simsun|mingliu|宋体|明朝|思源宋|noto\s*serif|source\s*han\s*serif/i.test(family) && !/sans-serif/i.test(family)) {
    return 9
  }
  if (isBold) return 7
  return 6
}

/** CJK-aware text width/height estimator shared with `excalidraw-shim.js`. */
function estimateTextBox(text, fontSize = 20) {
  const measured = measureText(text, fontSize)
  return {
    width: Math.max(fontSize * 0.6, measured.width),
    height: measured.height,
  }
}

/** Parse attributes from the inside of an XML start tag (preserving quotes). */
function parseAttrs(raw) {
  const attrs = {}
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match
  while ((match = re.exec(raw)) !== null) {
    attrs[match[1]] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return attrs
}

/**
 * Lightweight pure-JS XML tree parser capturing exact raw outer slice offsets
 * so vector subtrees can be re-emitted verbatim without losing any SVG syntax.
 */
function parseXmlTree(source) {
  const src = String(source ?? '')
  const root = { kind: 'document', children: [] }
  const stack = [root]
  let pos = 0
  const len = src.length

  while (pos < len) {
    const lt = src.indexOf('<', pos)
    if (lt < 0) {
      const text = src.slice(pos)
      if (text !== '') stack[stack.length - 1].children.push({ kind: 'text', text, start: pos, end: len })
      break
    }
    if (lt > pos) {
      stack[stack.length - 1].children.push({ kind: 'text', text: src.slice(pos, lt), start: pos, end: lt })
    }

    // Comment
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4)
      pos = end < 0 ? len : end + 3
      continue
    }
    // CDATA
    if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9)
      const contentEnd = end < 0 ? len : end
      stack[stack.length - 1].children.push({ kind: 'text', text: src.slice(lt + 9, contentEnd), start: lt, end: end < 0 ? len : end + 3 })
      pos = end < 0 ? len : end + 3
      continue
    }
    // Processing instruction or DOCTYPE
    if (src.startsWith('<?', lt) || src.startsWith('<!', lt)) {
      const end = src.indexOf('>', lt + 2)
      pos = end < 0 ? len : end + 1
      continue
    }

    // Find closing `>` respecting quoted attribute values.
    let gt = -1
    let quote = ''
    for (let i = lt + 1; i < len; i += 1) {
      const ch = src[i]
      if (quote !== '') {
        if (ch === quote) quote = ''
      } else if (ch === '"' || ch === '\'') {
        quote = ch
      } else if (ch === '>') {
        gt = i
        break
      }
    }
    if (gt < 0) break

    const inside = src.slice(lt + 1, gt).trim()
    // Closing tag `</tag>`
    if (inside.startsWith('/')) {
      const closeName = inside.slice(1).trim().toLowerCase()
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tag === closeName) {
          stack[i].end = gt + 1
          stack[i].raw = src.slice(stack[i].start, gt + 1)
          stack.length = i
          break
        }
      }
      pos = gt + 1
      continue
    }

    const selfClosing = inside.endsWith('/')
    const body = selfClosing ? inside.slice(0, -1).trim() : inside
    const nameMatch = /^([A-Za-z_:][\w:.-]*)/.exec(body)
    if (!nameMatch) {
      pos = gt + 1
      continue
    }
    const tag = nameMatch[1].toLowerCase()
    const attrText = body.slice(nameMatch[1].length)
    const node = {
      kind: 'element',
      tag,
      rawTag: nameMatch[1],
      attrs: parseAttrs(attrText),
      children: [],
      start: lt,
      end: gt + 1,
      raw: src.slice(lt, gt + 1),
    }
    stack[stack.length - 1].children.push(node)
    if (!selfClosing) stack.push(node)
    pos = gt + 1
  }

  // Close any unclosed tags defensively.
  while (stack.length > 1) {
    const node = stack.pop()
    node.end = len
    node.raw = src.slice(node.start, len)
  }
  return root
}

/** Find the first `<svg>` element in a parsed XML tree. */
function findSvgRoot(node) {
  if (!node) return null
  if (node.kind === 'element' && (node.tag === 'svg' || node.tag.endsWith(':svg'))) return node
  for (const child of node.children ?? []) {
    const hit = findSvgRoot(child)
    if (hit) return hit
  }
  return null
}

/** Parse `<svg viewBox="minX minY w h">` or fallback `width`/`height` attributes. */
function parseViewBox(svgNode) {
  const vb = svgNode?.attrs?.viewBox ?? svgNode?.attrs?.viewbox
  if (typeof vb === 'string' && vb.trim() !== '') {
    const parts = vb.trim().split(/[\s,]+/).map(Number)
    if (parts.length >= 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] }
    }
  }
  const w = parseSvgNumber(svgNode?.attrs?.width, 1000)
  const h = parseSvgNumber(svgNode?.attrs?.height, 1000)
  return { x: 0, y: 0, width: w > 0 ? w : 1000, height: h > 0 ? h : 1000 }
}

const RESOURCE_DEF_TAGS = new Set(['lineargradient', 'radialgradient', 'clippath', 'mask', 'filter', 'pattern'])

/** Recursively collect `<defs>`, `<style>`, and bare resource definition blocks. */
function collectDefsAndStyles(node, out) {
  for (const child of node.children ?? []) {
    if (child.kind !== 'element') continue
    if (child.tag === 'defs' || child.tag === 'style') {
      out.push(child.raw)
    } else if (RESOURCE_DEF_TAGS.has(child.tag)) {
      out.push(`<defs>${child.raw}</defs>`)
    } else if (child.tag === 'g' || child.tag === 'svg') {
      collectDefsAndStyles(child, out)
    }
  }
}

/** Check whether a subtree contains any `<text>` or embedded `<image>`. */
function subtreeContainsSpecial(node) {
  if (node.kind !== 'element') return false
  if (node.tag === 'text' || node.tag === 'image') return true
  if (node.tag === 'defs' || node.tag === 'style' || node.tag === 'title' || node.tag === 'desc' || node.tag === 'metadata') {
    return false
  }
  for (const child of node.children ?? []) {
    if (subtreeContainsSpecial(child)) return true
  }
  return false
}

/** Merge inherited presentation state with an element's attributes and inline style. */
function mergeState(parentState, node) {
  const attrs = node.attrs ?? {}
  const style = {}
  for (const name of (attrs.class || '').split(/\s+/)) Object.assign(style, parentState.rules.get('.' + name))
  if (attrs.id) Object.assign(style, parentState.rules.get('#' + attrs.id))
  Object.assign(style, parseInlineStyle(attrs.style))
  const pick = (name) => style[name] ?? attrs[name]
  const localTransform = parseTransform(attrs.transform)
  const matrix = mulMatrix(parentState.matrix, localTransform)

  const opacityRaw = pick('opacity')
  const ownOpacity = opacityRaw !== undefined ? Math.max(0, Math.min(1, Number(opacityRaw))) : 1
  const opacity = Number.isFinite(ownOpacity) ? parentState.opacity * ownOpacity : parentState.opacity

  const fontSizeRaw = pick('font-size')
  const parsedFontSize = typeLength(fontSizeRaw, parentState.fontSize, NaN)

  return {
    matrix,
    rules: parentState.rules,
    opacity,
    fill: pick('fill') ?? parentState.fill,
    stroke: pick('stroke') ?? parentState.stroke,
    clipPath: pick('clip-path') ?? parentState.clipPath,
    filter: pick('filter') ?? parentState.filter,
    fontFamily: pick('font-family') ?? parentState.fontFamily,
    fontWeight: pick('font-weight') ?? parentState.fontWeight,
    fontSize: Number.isFinite(parsedFontSize) && parsedFontSize > 0 ? parsedFontSize : parentState.fontSize,
    textAnchor: (pick('text-anchor') ?? parentState.textAnchor ?? 'start').toLowerCase(),
    dominantBaseline: (pick('dominant-baseline') ?? parentState.dominantBaseline ?? 'alphabetic').toLowerCase(),
    groupId: attrs.id || parentState.groupId,
  }
}

// SVG generators often put title and price typography in simple class rules.
// Only read local declarations. No external stylesheet loads or CSS execution.
function textStyles(markup) {
  const rules = new Map()
  for (const [, css] of markup.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const [, selectors, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const key of selectors.split(',').map(s => s.trim())) {
        if (/^[.#][\w-]+$/.test(key)) rules.set(key, { ...rules.get(key), ...parseInlineStyle(body) })
      }
    }
  }
  return rules
}

function spanCopy(node) {
  return node.children.map(c => c.kind === 'text' ? decodeEntities(c.text) :
    c.tag === 'tspan' ? spanCopy(c) : '').join('').replace(/\s+/g, ' ')
}

function textPosition(value, fallback, origin, length) {
  return /%$/.test(value) ? origin + length * parseSvgNumber(value, 0) / 100 : parseSvgNumber(value, fallback)
}

/** Resolve common SVG type units relative to the current text run. */
function typeLength(value, em, fallback = 0) {
  if (value == null) return fallback
  const n = parseSvgNumber(value)
  if (!Number.isFinite(n)) return fallback
  if (/em$/i.test(value)) return n * em
  if (/%$/.test(value)) return n * em / 100
  return n
}

// An explicit x resets the pen, not the baseline. Preserve independent columns
// and editable fields, but keep uniformly spaced paragraphs as one text box.
function extractTextEntries(node, state, viewBox) {
  const attrs = node.attrs
  const positionX = (v, fallback) => textPosition(v, fallback, viewBox.x, viewBox.width)
  const positionY = (v, fallback) => textPosition(v, fallback, viewBox.y, viewBox.height)
  const baseX = positionX(attrs.x, viewBox.x) + typeLength(attrs.dx, state.fontSize)
  const baseY = positionY(attrs.y, viewBox.y + state.fontSize) + typeLength(attrs.dy, state.fontSize)
  if (node.children.some(c => c.tag === 'tspan')) {
    let y = baseY
    let x = baseX
    let pendingSpace = false
    const runs = []
    for (const span of node.children) {
      if (span.kind !== 'text' && span.tag !== 'tspan') continue
      const a = span.attrs ?? {}
      const style = span.kind === 'text' ? state : mergeState(state, span)
      const copy = span.kind === 'text' ? decodeEntities(span.text) : spanCopy(span)
      const text = copy.replace(/\s+/g, ' ').trim()
      if (!text) {
        if (copy.length) pendingSpace = true
        continue
      }
      const dy = typeLength(a.dy, style.fontSize)
      y = positionY(a.y, y) + dy
      const start = positionX(a.x, x) + typeLength(a.dx, style.fontSize)
      const prev = runs.at(-1)
      if (prev && a.x == null && a.y == null && !dy && !a.dx && !a.id) {
        // A currency mark or inline emphasis is part of the same field.
        prev.text += (pendingSpace || /^\s/.test(copy) ? ' ' : '') + text
      } else {
        runs.push({ id: a.id || '', text, rawX: start, rawY: y, state: style, explicitY: a.y != null })
      }
      pendingSpace = /\s$/.test(copy)
      x = start + measureText(text, style.fontSize).width
    }
    if (!runs.length) return []
    const first = runs[0]
    const gap = runs.length > 1 ? runs[1].rawY - first.rawY : 0
    const ratio = gap / first.state.fontSize
    const paragraph = ratio >= 0.8 && ratio <= 2 && runs.every((r, i) =>
      !r.id && (!i || !r.explicitY) && r.rawX === first.rawX &&
      Math.abs(r.rawY - first.rawY - i * gap) < 0.01 &&
      ['fontFamily','fontSize','fontWeight','fill','textAnchor','opacity'].every(k => r.state[k] === first.state[k]) &&
      r.state.matrix.every((n, j) => n === first.state.matrix[j]))
    if (paragraph) return [{ ...first, id: attrs.id, text: runs.map(r => r.text).join('\n'), lineHeight: ratio }]
    return runs.map((r, i) => ({ ...r, id: r.id || (attrs.id && runs.length > 1 ? attrs.id + '-' + (i + 1) : attrs.id) }))
  }
  const text = spanCopy(node).trim()
  return text ? [{ id: attrs.id, text, rawX: baseX, rawY: baseY, state }] : []
}

/** Normalize SVG fill color to a valid hex/CSS color for Excalidraw text `strokeColor`. */
function normalizeTextColor(fill) {
  const raw = String(fill ?? '').trim()
  if (raw === '' || raw === 'none' || raw.startsWith('url(')) return '#1e1e1e'
  return raw
}

/** Wrap a vector node's raw SVG markup in its inherited group transform & presentation attrs when non-trivial. */
function wrapVectorMarkup(raw, state) {
  const tAttr = matrixToTransformAttr(state.matrix)
  const hasOpacity = Math.abs(state.opacity - 1) > 0.005
  const attrs = []
  if (tAttr !== '') attrs.push(`transform="${escapeAttr(tAttr)}"`)
  if (hasOpacity) attrs.push(`opacity="${round4(state.opacity)}"`)
  if (state.fill && state.fill !== '#1e1e1e') attrs.push(`fill="${escapeAttr(state.fill)}"`)
  if (state.stroke) attrs.push(`stroke="${escapeAttr(state.stroke)}"`)
  if (state.clipPath) attrs.push(`clip-path="${escapeAttr(state.clipPath)}"`)
  if (state.filter) attrs.push(`filter="${escapeAttr(state.filter)}"`)
  if (attrs.length === 0) return raw
  return `<g ${attrs.join(' ')}>${raw}</g>`
}

/**
 * Parse a Layered SVG document into an ordered list of hybrid layers in exact
 * back-to-front document paint order.
 *
 * @param svgSource - raw UTF-8 SVG XML string or Buffer.
 * @returns `{ viewBox, defsMarkup, layers }`.
 */
export function parseSvgToLayers(svgSource) {
  const text = Buffer.isBuffer(svgSource) ? svgSource.toString('utf8') : String(svgSource ?? '')
  const doc = parseXmlTree(text)
  const svgRoot = findSvgRoot(doc)
  if (!svgRoot) {
    throw new Error('Layered SVG response did not contain a valid <svg> root element.')
  }

  const viewBox = parseViewBox(svgRoot)
  const defsBlocks = []
  collectDefsAndStyles(svgRoot, defsBlocks)
  const defsMarkup = defsBlocks.join('\n')

  const layers = []
  let pendingVectors = []
  let pendingLabel = ''
  let sliceCounter = 0

  const flushVectorSlice = () => {
    if (pendingVectors.length === 0) return
    sliceCounter += 1
    const vbAttr = `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`
    const svgString = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${vbAttr}" width="${viewBox.width}" height="${viewBox.height}">`
      + (defsMarkup ? `\n${defsMarkup}` : '')
      + `\n${pendingVectors.join('\n')}\n</svg>`
    layers.push({
      kind: 'vector-slice',
      label: pendingLabel || `Vector Layer ${sliceCounter}`,
      svgString,
      bytes: Buffer.from(svgString, 'utf8'),
      mimeType: 'image/svg+xml',
      x: viewBox.x,
      y: viewBox.y,
      width: viewBox.width,
      height: viewBox.height,
    })
    pendingVectors = []
    pendingLabel = ''
  }

  const IGNORED_TAGS = new Set(['defs', 'style', 'title', 'desc', 'metadata', 'clippath', 'mask', 'filter', 'lineargradient', 'radialgradient', 'pattern'])

  const walkChildren = (parentNode, parentState) => {
    for (const child of parentNode.children ?? []) {
      if (child.kind !== 'element') continue
      if (IGNORED_TAGS.has(child.tag)) continue

      const attrs = child.attrs ?? {}
      if (child.tag === 'image') {
        const href = attrs.href ?? attrs['xlink:href'] ?? ''
        const parsedData = parseDataUrl(href)
        if (!parsedData) {
          // External or non-data-URI image: preserve inside vector slice.
          pendingVectors.push(wrapVectorMarkup(child.raw, parentState))
          continue
        }
        flushVectorSlice()
        const state = mergeState(parentState, child)
        const ix = parseSvgNumber(attrs.x, viewBox.x)
        const iy = parseSvgNumber(attrs.y, viewBox.y)
        const iw = parseSvgNumber(attrs.width, viewBox.width)
        const ih = parseSvgNumber(attrs.height, viewBox.height)
        const scaleX = Math.hypot(state.matrix[0], state.matrix[1]) || 1
        const scaleY = Math.hypot(state.matrix[2], state.matrix[3]) || 1
        const angle = Math.atan2(state.matrix[1], state.matrix[0])
        const center = applyMatrix(state.matrix, ix + iw / 2, iy + ih / 2)
        const outW = Math.max(1, round2(Math.abs(iw * scaleX)))
        const outH = Math.max(1, round2(Math.abs(ih * scaleY)))
        layers.push({
          kind: 'raster',
          label: attrs.id || parentState.groupId || `Raster ${layers.length + 1}`,
          bytes: parsedData.buffer,
          mimeType: parsedData.mimeType || 'image/png',
          x: round2(center.x - outW / 2),
          y: round2(center.y - outH / 2),
          width: outW,
          height: outH,
          opacity: Math.round(state.opacity * 100),
          angle: Math.abs(angle) > 0.001 ? round4(angle) : 0,
        })
        continue
      }

      if (child.tag === 'text') {
        const baseTextState = mergeState(parentState, child)
        const entries = extractTextEntries(child, baseTextState, viewBox)
        if (entries.length === 0) continue
        flushVectorSlice()
        for (const entry of entries) {
          const state = entry.state
          const anchorPt = applyMatrix(state.matrix, entry.rawX, entry.rawY)
          const scaleY = Math.hypot(state.matrix[2], state.matrix[3]) || 1
          const fontSize = Math.max(8, round2(state.fontSize * scaleY))
          const angle = Math.atan2(state.matrix[1], state.matrix[0])
          const box = estimateTextBox(entry.text, fontSize)

          let textAlign = 'left'
          let x = anchorPt.x
          if (state.textAnchor === 'middle') {
            textAlign = 'center'
            x = anchorPt.x - box.width / 2
          } else if (state.textAnchor === 'end') {
            textAlign = 'right'
            x = anchorPt.x - box.width
          }

          // Compensate SVG text baseline (`y` is baseline by default) to Excalidraw top-left box.
          let baselineRatio = 0.88
          if (state.dominantBaseline === 'middle' || state.dominantBaseline === 'central') baselineRatio = 0.5
          else if (state.dominantBaseline === 'hanging' || state.dominantBaseline === 'text-before-edge') baselineRatio = 0.05
          const y = anchorPt.y - fontSize * baselineRatio

          layers.push({
            kind: 'text',
            label: entry.id || entry.text.split('\n')[0].slice(0, 28),
            text: entry.text,
            x: round2(x),
            y: round2(y),
            anchorX: round2(anchorPt.x),
            width: box.width,
            height: entry.lineHeight ? round2(fontSize * entry.lineHeight * entry.text.split('\n').length) : box.height,
            lineHeight: entry.lineHeight,
            fontSize,
            fontFamily: mapSvgFontFamily(state.fontFamily, state.fontWeight),
            textAlign,
            strokeColor: normalizeTextColor(state.fill),
            opacity: Math.round(state.opacity * 100),
            angle: Math.abs(angle) > 0.001 ? round4(angle) : 0,
            svgMeta: {
              field: entry.id || state.groupId || null,
              originalFontFamily: state.fontFamily || null,
              originalFontWeight: state.fontWeight || null,
              textAnchor: state.textAnchor,
              dominantBaseline: state.dominantBaseline,
            },
          })
        }
        continue
      }

      if (child.tag === 'g' || child.tag === 'svg') {
        const nextState = mergeState(parentState, child)
        if (subtreeContainsSpecial(child)) {
          // Contains editable text or raster plates: recurse to preserve exact z-order!
          walkChildren(child, nextState)
        } else {
          // Pure vector group: keep intact in the current coalesced vector slice.
          if (pendingLabel === '' && attrs.id) pendingLabel = attrs.id
          pendingVectors.push(wrapVectorMarkup(child.raw, parentState))
        }
        continue
      }

      // Leaf vector primitive (`rect`, `circle`, `ellipse`, `path`, `polygon`, `polyline`, `line`, `use`, ...).
      if (pendingLabel === '' && (attrs.id || parentState.groupId)) {
        pendingLabel = attrs.id || parentState.groupId
      }
      pendingVectors.push(wrapVectorMarkup(child.raw, parentState))
    }
  }

  const rootState = {
    matrix: IDENTITY,
    rules: textStyles(defsMarkup),
    opacity: 1,
    fill: svgRoot.attrs?.fill ?? '#1e1e1e',
    stroke: svgRoot.attrs?.stroke ?? '',
    clipPath: svgRoot.attrs?.['clip-path'] ?? '',
    filter: svgRoot.attrs?.filter ?? '',
    fontFamily: '',
    fontWeight: '',
    fontSize: 24,
    textAnchor: (svgRoot.attrs?.['text-anchor'] ?? 'start').toLowerCase(),
    dominantBaseline: (svgRoot.attrs?.['dominant-baseline'] ?? 'alphabetic').toLowerCase(),
    groupId: '',
  }
  walkChildren(svgRoot, mergeState(rootState, svgRoot))
  flushVectorSlice()

  return { viewBox, defsMarkup, layers }
}

/**
 * Turn parsed Layered SVG layers into Excalidraw files, mixed image+text
 * placements, and a single hybrid Layer Frame (plus optional preview image
 * beside it when `includePreview` is true).
 */
export function buildLayeredSvgPlacements({
  parsed,
  origin,
  displayHeight,
  frameName = 'Layered SVG',
  sourceSvgAsset = null,
  previewBytes = null,
  previewMimeType = 'image/png',
  includePreview = false,
  gap = 44,
  provenance = {},
}) {
  const vb = parsed.viewBox
  const scale = displayHeight / Math.max(1, vb.height)
  const frameWidth = round2(vb.width * scale)
  const frameHeight = round2(displayHeight)
  const frameId = `frame-${randomUUID().slice(0, 8)}`
  const createdAt = provenance.createdAt ?? new Date().toISOString()

  const files = []
  const placements = []
  const frames = [{
    id: frameId,
    name: frameName,
    x: round2(origin.x),
    y: round2(origin.y),
    width: frameWidth,
    height: frameHeight,
    ...(sourceSvgAsset ? { customData: { dshSvgSource: sourceSvgAsset } } : {}),
  }]

  for (let i = 0; i < parsed.layers.length; i += 1) {
    const layer = parsed.layers[i]
    const relX = (layer.x - vb.x) * scale
    const relY = (layer.y - vb.y) * scale
    const layerProv = {
      ...provenance,
      layerId: `L${i + 1}`,
      role: layer.kind === 'text' ? 'text' : (layer.kind === 'raster' ? 'raster' : 'vector'),
      z: i + 1,
      createdAt,
    }

    if (layer.kind === 'text') {
      const anchorX = Number.isFinite(layer.anchorX)
        ? round2(origin.x + (layer.anchorX - vb.x) * scale)
        : undefined
      placements.push({
        id: `text-${randomUUID().slice(0, 8)}`,
        type: 'text',
        frameId,
        text: layer.text,
        x: round2(origin.x + relX),
        y: round2(origin.y + relY),
        ...(anchorX !== undefined ? { anchorX } : {}),
        width: round2(layer.width * scale),
        height: round2(layer.height * scale),
        fontSize: Math.max(8, round2(layer.fontSize * scale)),
        fontFamily: layer.fontFamily,
        ...(layer.lineHeight ? { lineHeight: layer.lineHeight } : {}),
        textAlign: layer.textAlign,
        strokeColor: layer.strokeColor,
        roughness: 0,
        opacity: layer.opacity,
        angle: layer.angle,
        customData: {
          dshImage: layerProv,
          dshSvgText: layer.svgMeta,
        },
      })
      continue
    }

    const fileId = `image:${randomUUID().slice(0, 8)}`
    const mimeType = layer.mimeType || 'image/png'
    files.push({
      id: fileId,
      mimeType,
      dataURL: `data:${mimeType};base64,${Buffer.from(layer.bytes).toString('base64')}`,
      created: Date.now(),
    })
    placements.push({
      id: `image-${randomUUID().slice(0, 8)}`,
      type: 'image',
      fileId,
      frameId,
      x: round2(origin.x + relX),
      y: round2(origin.y + relY),
      width: Math.max(1, round2(layer.width * scale)),
      height: Math.max(1, round2(layer.height * scale)),
      opacity: layer.opacity ?? 100,
      ...(Number.isFinite(layer.angle) && layer.angle !== 0 ? { angle: layer.angle } : {}),
      customData: {
        dshImage: {
          ...layerProv,
          label: layer.label,
        },
      },
    })
  }

  let previewFileId = null
  if (includePreview === true && previewBytes && previewBytes.length > 0) {
    previewFileId = `image:${randomUUID().slice(0, 8)}`
    files.push({
      id: previewFileId,
      mimeType: previewMimeType || 'image/png',
      dataURL: `data:${previewMimeType || 'image/png'};base64,${Buffer.from(previewBytes).toString('base64')}`,
      created: Date.now(),
    })
    placements.push({
      id: `image-${randomUUID().slice(0, 8)}`,
      type: 'image',
      fileId: previewFileId,
      x: round2(origin.x + frameWidth + gap),
      y: round2(origin.y),
      width: frameWidth,
      height: frameHeight,
      customData: {
        dshImage: {
          ...provenance,
          layerId: 'Preview',
          role: 'preview',
          createdAt,
        },
      },
    })
  }

  return {
    frameId,
    frameWidth,
    frameHeight,
    files,
    placements,
    frames,
    previewFileId,
  }
}
