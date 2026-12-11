/**
 * Online segmented CJK poster font loader for Layered SVG editable text.
 *
 * Mounts China-accessible segmented Chinese web fonts (`@chinese-fonts` via
 * jsDelivr CDN, ~20–50 KB fetched on demand per poster via `unicode-range`)
 * onto Excalidraw's built-in font slots:
 * - Slot `7` (`Lilita One`)      → Smiley Sans (得意黑, bold display poster headlines)
 * - Slot `6` (`Nunito`)          → ChillRoundF (寒蝉全圆体, clean geometric CJK sans)
 * - Slot `9` (`Liberation Sans`) → Source Han Serif CN (思源宋体, editorial serif)
 *
 * Zero bundle bloat, non-blocking (`font-display: swap`), silently degrades to
 * local system fonts offline, and live-configurable in DSH Plugin Settings.
 *
 * @module dsh-excalidraw-canvas/client/poster-fonts
 */

const STYLE_ELEMENT_ID = 'dxc-poster-fonts-style'
const CHANGE_EVENT = 'dsh-excalidraw-canvas:poster-fonts-change'
const FETCH_TIMEOUT_MS = 6000

/** Verified China-accessible segmented CJK web fonts mapped to Excalidraw slots. */
export const DEFAULT_POSTER_FONT_SLOTS = Object.freeze([
  {
    slot: 7,
    targetFamily: 'Lilita One',
    label: 'Smiley Sans (得意黑)',
    cssUrl: 'https://cdn.jsdelivr.net/npm/@chinese-fonts/dyh/dist/SmileySans-Oblique/result.css',
  },
  {
    slot: 6,
    targetFamily: 'Nunito',
    label: 'ChillRoundF (寒蝉全圆体)',
    cssUrl: 'https://cdn.jsdelivr.net/npm/@chinese-fonts/hcqyt/dist/ChillRoundFRegular/result.css',
  },
  {
    slot: 9,
    targetFamily: 'Liberation Sans',
    label: 'Source Han Serif CN (思源宋体)',
    cssUrl: 'https://cdn.jsdelivr.net/npm/@chinese-fonts/syst/dist/SourceHanSerifCN/result.css',
  },
])

const CJK_FALLBACK_UNICODE_RANGE = 'U+2E80-2EFF, U+3000-30FF, U+3400-4DBF, U+4E00-9FFF, U+F900-FAFF, U+FF00-FFEF'

/** Whether a CSS `unicode-range` declaration contains any CJK / fullwidth codepoint (keeping Latin on Excalidraw's built-in font). */
function unicodeRangeIncludesCjk(rangeValue) {
  const parts = String(rangeValue ?? '').split(',')
  for (const part of parts) {
    const match = /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part.trim())
    if (!match) continue
    const startHex = match[1].replace(/\?/g, '0')
    const endHex = match[2] ?? match[1].replace(/\?/g, 'F')
    const start = parseInt(startHex, 16)
    const end = parseInt(endHex, 16)
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue
    if (end >= 0x2e80 && start <= 0xffef) return true
  }
  return false
}

/**
 * Rewrite a segmented `@font-face` CSS stylesheet so relative `url(...)` paths
 * resolve against `cssBaseUrl`, `font-family` targets Excalidraw's built-in
 * `targetFamily` (when provided), pure-Latin slices are skipped (preserving
 * Excalidraw's native Latin typography), and `font-display: swap` is enforced
 * while keeping every CJK `unicode-range` slice verbatim.
 *
 * Pure function — directly unit-tested in Node.
 */
export function rewriteSegmentedFontCss(cssText, cssBaseUrl, targetFamily = null) {
  if (typeof cssText !== 'string' || cssText.trim() === '') return ''
  const blocks = []
  const re = /@font-face\s*\{([\s\S]*?)\}/gi
  let match
  while ((match = re.exec(cssText)) !== null) {
    const body = match[1]
    const rangeMatch = /unicode-range\s*:\s*([^;]+);?/i.exec(body)
    if (targetFamily && rangeMatch && !unicodeRangeIncludesCjk(rangeMatch[1])) {
      // Skip pure-Latin slices so built-in Excalidraw Latin glyphs stay intact.
      continue
    }

    let next = body.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (m, _quote, rawUrl) => {
      const trimmed = String(rawUrl ?? '').trim()
      if (trimmed === '' || trimmed.startsWith('data:') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return `url("${trimmed}")`
      }
      try {
        return `url("${new URL(trimmed, cssBaseUrl).toString()}")`
      } catch {
        return m
      }
    })

    if (typeof targetFamily === 'string' && targetFamily.trim() !== '') {
      const escaped = targetFamily.replace(/"/g, '\\"')
      if (/font-family\s*:/i.test(next)) {
        next = next.replace(/font-family\s*:[^;]+;?/i, `font-family: "${escaped}";`)
      } else {
        next = `font-family: "${escaped}";\n${next}`
      }
      if (!rangeMatch) {
        next = `${next.trimEnd()}\n  unicode-range: ${CJK_FALLBACK_UNICODE_RANGE};\n`
      }
    }

    if (/font-display\s*:/i.test(next)) {
      next = next.replace(/font-display\s*:[^;]+;?/i, 'font-display: swap;')
    } else {
      next = `${next.trimEnd()}\n  font-display: swap;\n`
    }

    blocks.push(`@font-face {${next}}`)
  }
  return blocks.join('\n')
}

const cssCache = new Map()
let activeSignature = ''

async function fetchCssWithTimeout(url) {
  if (cssCache.has(url)) return cssCache.get(url)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) return ''
    const text = await res.text()
    cssCache.set(url, text)
    return text
  } catch {
    return ''
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Synchronize injected `@font-face` rules in `document.head` with the user's
 * persisted `posterFontSource` (`cdn` | `local` | `custom`) and optional
 * `posterFontCssUrl`. Safe no-op in non-DOM environments or offline mode.
 */
export async function syncPosterFonts({ posterFontSource = 'cdn', posterFontCssUrl = '' } = {}, onLoaded = null) {
  if (typeof document === 'undefined' || !document.head) return false
  const sig = `${posterFontSource}|${posterFontCssUrl}`
  if (sig === activeSignature) return false
  activeSignature = sig

  const existing = document.getElementById(STYLE_ELEMENT_ID)
  if (posterFontSource === 'local') {
    if (existing) existing.remove()
    if (typeof onLoaded === 'function') onLoaded()
    return true
  }

  let cssChunks = []
  if (posterFontSource === 'custom') {
    const url = String(posterFontCssUrl ?? '').trim()
    if (url !== '') {
      const raw = await fetchCssWithTimeout(url)
      if (raw !== '') {
        // If custom CSS doesn't explicitly reference Excalidraw font names, alias it onto Lilita One (display slot 7).
        const targetsBuiltIn = /Lilita One|Nunito|Liberation Sans/i.test(raw)
        cssChunks = [rewriteSegmentedFontCss(raw, url, targetsBuiltIn ? null : 'Lilita One')]
      }
    }
  } else {
    const fetched = await Promise.all(
      DEFAULT_POSTER_FONT_SLOTS.map(async (slot) => {
        const raw = await fetchCssWithTimeout(slot.cssUrl)
        return raw ? rewriteSegmentedFontCss(raw, slot.cssUrl, slot.targetFamily) : ''
      }),
    )
    cssChunks = fetched.filter(Boolean)
  }

  // Bail if another setting update superseded this request while fetching.
  if (sig !== activeSignature) return false
  const combined = cssChunks.join('\n')
  if (combined === '') {
    if (existing) existing.remove()
    // Reset signature so a later retry succeeds once connectivity is restored.
    activeSignature = ''
    return false
  }

  let styleEl = document.getElementById(STYLE_ELEMENT_ID)
  if (!styleEl) {
    styleEl = document.createElement('style')
    styleEl.id = STYLE_ELEMENT_ID
    document.head.appendChild(styleEl)
  }
  styleEl.textContent = combined

  if (typeof onLoaded === 'function' && document.fonts?.ready) {
    void document.fonts.ready.then(() => {
      if (sig === activeSignature) onLoaded()
    }).catch(() => {})
  }
  return true
}

/** Notify open Canvas panels immediately when poster font settings change in Plugin Settings. */
export function emitPosterFontSettingsChange(settings) {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: settings }))
  } catch {
    // Ignore restricted environments.
  }
}

/** Subscribe to live poster font setting updates across the current window. */
export function onPosterFontSettingsChange(listener) {
  if (typeof window === 'undefined') return () => {}
  const handler = (event) => {
    if (event?.detail && typeof event.detail === 'object') listener(event.detail)
  }
  window.addEventListener(CHANGE_EVENT, handler)
  return () => window.removeEventListener(CHANGE_EVENT, handler)
}
