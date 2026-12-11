/**
 * Inline glyphs for the canvas panel and its guide card. They inherit
 * `currentColor`, so the host theme decides their colour.
 *
 * @module dsh-excalidraw-canvas/client/icons
 */
import { createElement as h } from 'react'

/**
 * The shared 16px stroked frame.
 * @param props - icon props carrying a size.
 * @param children - paths.
 * @returns an inline SVG element.
 */
function frame(props, children) {
  const size = props?.size ?? props?.width ?? 16
  return h('svg', {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.35,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    style: { display: 'block' },
  }, children)
}

/**
 * Canvas glyph: a frame with two connected nodes.
 * @param props - icon props.
 * @returns the glyph.
 */
export function CanvasIcon(props) {
  return frame(props, [
    h('rect', { key: 'frame', x: 1.4, y: 2.6, width: 13.2, height: 10.8, rx: 2 }),
    h('circle', { key: 'a', cx: 5.2, cy: 8, r: 1.5 }),
    h('circle', { key: 'b', cx: 11, cy: 8, r: 1.5 }),
    h('path', { key: 'edge', d: 'M6.7 8h2.6' }),
  ])
}

/**
 * Plus glyph.
 * @param props - icon props.
 * @returns the glyph.
 */
export function PlusIcon(props) {
  return frame(props, [h('path', { key: 'plus', d: 'M8 3.2v9.6M3.2 8h9.6' })])
}

/**
 * Reload glyph.
 * @param props - icon props.
 * @returns the glyph.
 */
export function ReloadIcon(props) {
  return frame(props, [
    h('path', { key: 'arc', d: 'M13 8a5 5 0 1 1-1.6-3.7' }),
    h('path', { key: 'head', d: 'M13.1 2.4v3h-3' }),
  ])
}

/**
 * Image / export glyph.
 * @param props - icon props.
 * @returns the glyph.
 */
export function ImageIcon(props) {
  return frame(props, [
    h('rect', { key: 'frame', x: 2, y: 3, width: 12, height: 10, rx: 1.6 }),
    h('circle', { key: 'sun', cx: 5.8, cy: 6.4, r: 1.1 }),
    h('path', { key: 'hill', d: 'M2.6 11.4l3.4-3.6 2.6 2.6 2-1.8 3 2.8' }),
  ])
}

/**
 * Fit-to-content glyph.
 * @param props - icon props.
 * @returns the glyph.
 */
export function FitIcon(props) {
  // Four corner brackets around a dot: "bring the content back to a frameable
  // view". The dot replaced a centre X, which at 16px looked like a crosshair
  // and read as "close", not "fit". `MaximizeIcon` stays the opposite glyph, its
  // arrows pointing out.
  return frame(props, [
    h('path', { key: 'tl', d: 'M2.6 2.6h2.6M2.6 2.6v2.6' }),
    h('path', { key: 'tr', d: 'M13.4 2.6h-2.6M13.4 2.6v2.6' }),
    h('path', { key: 'br', d: 'M13.4 13.4h-2.6M13.4 13.4v-2.6' }),
    h('path', { key: 'bl', d: 'M2.6 13.4h2.6M2.6 13.4v-2.6' }),
    h('circle', { key: 'dot', cx: 8, cy: 8, r: 1.8, fill: 'currentColor', stroke: 'none' }),
  ])
}

/**
 * Fullscreen glyph: the frame's arrows point OUT, the opposite of `FitIcon`.
 * @param props - icon props.
 * @returns the glyph.
 */
export function MaximizeIcon(props) {
  return frame(props, [
    h('path', { key: 'tl', d: 'M2.6 6V2.6H6M8 8L2.6 2.6' }),
    h('path', { key: 'tr', d: 'M10 2.6h3.4V6M8 8l5.4-5.4' }),
    h('path', { key: 'br', d: 'M13.4 10v3.4H10M8 8l5.4 5.4' }),
    h('path', { key: 'bl', d: 'M6 13.4H2.6V10M8 8l-5.4 5.4' }),
  ])
}

/**
 * Download glyph: an arrow into a tray, for "put the PNG in my Downloads folder".
 * @param props - icon props.
 * @returns the glyph.
 */
export function DownloadIcon(props) {
  return frame(props, [
    h('path', { key: 'shaft', d: 'M8 2.4v7' }),
    h('path', { key: 'head', d: 'M5 6.6L8 9.6l3-3' }),
    h('path', { key: 'tray', d: 'M3 12.6h10' }),
  ])
}

/**
 * Send glyph: an arrow leaving a frame, for "put this in the conversation".
 * @param props - icon props.
 * @returns the glyph.
 */
export function SendIcon(props) {
  // A speech bubble with a plus: "put this into the conversation", which is what
  // the button does. An arrow leaving a box reads as sharing instead.
  return frame(props, [
    h('path', {
      key: 'bubble',
      d: 'M4.6 2.8h6.8a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H8.2L5.2 13.6v-2.8H4.6a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z',
    }),
    h('path', { key: 'plus-h', d: 'M6.5 6.8h3' }),
    h('path', { key: 'plus-v', d: 'M8 5.3v3' }),
  ])
}

/** Sun glyph for explicit light canvas theme. */
export function SunIcon(props) {
  return frame(props, [
    h('circle', { key: 'core', cx: 8, cy: 8, r: 2.6 }),
    h('path', {
      key: 'rays',
      d: 'M8 2v1.6M8 12.4V14M2 8h1.6M12.4 8H14M3.8 3.8l1.1 1.1M11.1 11.1l1.1 1.1M12.2 3.8l-1.1 1.1M4.9 11.1l-1.1 1.1',
    }),
  ])
}

/** Crescent moon glyph for explicit dark canvas theme. */
export function MoonIcon(props) {
  return frame(props, [
    h('path', {
      key: 'moon',
      d: 'M12.6 9.8A4.8 4.8 0 0 1 6.2 3.4a4.9 4.9 0 1 0 6.4 6.4z',
    }),
  ])
}

/** Half-filled contrast circle for "follow system/IDE theme". */
export function ThemeAutoIcon(props) {
  return frame(props, [
    h('circle', { key: 'ring', cx: 8, cy: 8, r: 5.2 }),
    h('path', { key: 'half', d: 'M8 2.8a5.2 5.2 0 0 1 0 10.4z', fill: 'currentColor', stroke: 'none' }),
  ])
}

/** Four-point sparkle glyph for AI image generation & redraw. */
export function SparklesIcon(props) {
  return frame(props, [
    h('path', { key: 'main', d: 'M8 2.2l1.3 3.9 3.9 1.3-3.9 1.3L8 12.6l-1.3-3.9-3.9-1.3 3.9-1.3z' }),
    h('path', { key: 'dot', d: 'M12.8 2.6v2M11.8 3.6h2' }),
  ])
}

/** Stacked planes glyph for multi-layer RGBA decomposition. */
export function LayersIcon(props) {
  return frame(props, [
    h('path', { key: 'top', d: 'M8 2.8L2.5 5.8 8 8.8l5.5-3z' }),
    h('path', { key: 'mid', d: 'M2.5 8.4L8 11.4l5.5-3' }),
    h('path', { key: 'bot', d: 'M2.5 11L8 14l5.5-3' }),
  ])
}

/** Gear glyph for Image Backend settings. */
export function GearIcon(props) {
  return frame(props, [
    h('circle', { key: 'core', cx: 8, cy: 8, r: 2.3 }),
    h('path', {
      key: 'teeth',
      d: 'M8 2.2v1.4M8 12.4v1.4M2.2 8h1.4M12.4 8h1.4M3.9 3.9l1 1M11.1 11.1l1 1M12.1 3.9l-1 1M4.9 11.1l-1 1',
    }),
  ])
}

/** Open eye glyph for visible layer toggle. */
export function EyeIcon(props) {
  return frame(props, [
    h('path', { key: 'arc', d: 'M1.8 8s2.3-4.2 6.2-4.2S14.2 8 14.2 8s-2.3 4.2-6.2 4.2S1.8 8 1.8 8z' }),
    h('circle', { key: 'pupil', cx: 8, cy: 8, r: 1.8 }),
  ])
}

/** Crossed-out eye glyph for hidden layer toggle. */
export function EyeOffIcon(props) {
  return frame(props, [
    h('path', { key: 'arc', d: 'M2.2 8c1.2-2.1 3.3-3.8 5.8-3.8 1 0 2 .3 2.8.8M13.8 8c-1.2 2.1-3.3 3.8-5.8 3.8-1 0-2-.3-2.8-.8' }),
    h('path', { key: 'slash', d: 'M2.5 2.5l11 11' }),
  ])
}

/** Closed padlock glyph for locked layer toggle. */
export function LockIcon(props) {
  return frame(props, [
    h('rect', { key: 'body', x: 3.5, y: 7.2, width: 9, height: 6.3, rx: 1.4 }),
    h('path', { key: 'shackle', d: 'M5.5 7.2V5.3a2.5 2.5 0 0 1 5 0v1.9' }),
  ])
}

/** Open padlock glyph for unlocked layer toggle. */
export function UnlockIcon(props) {
  return frame(props, [
    h('rect', { key: 'body', x: 3.5, y: 7.2, width: 9, height: 6.3, rx: 1.4 }),
    h('path', { key: 'shackle', d: 'M5.5 7.2V5.3a2.5 2.5 0 0 1 4.8-1' }),
  ])
}

/** Six-dot vertical drag grip glyph for layer reordering. */
export function GripIcon(props) {
  return frame(props, [
    h('circle', { key: 'a', cx: 6, cy: 4.2, r: 0.9, fill: 'currentColor', stroke: 'none' }),
    h('circle', { key: 'b', cx: 10, cy: 4.2, r: 0.9, fill: 'currentColor', stroke: 'none' }),
    h('circle', { key: 'c', cx: 6, cy: 8, r: 0.9, fill: 'currentColor', stroke: 'none' }),
    h('circle', { key: 'd', cx: 10, cy: 8, r: 0.9, fill: 'currentColor', stroke: 'none' }),
    h('circle', { key: 'e', cx: 6, cy: 11.8, r: 0.9, fill: 'currentColor', stroke: 'none' }),
    h('circle', { key: 'f', cx: 10, cy: 11.8, r: 0.9, fill: 'currentColor', stroke: 'none' }),
  ])
}
