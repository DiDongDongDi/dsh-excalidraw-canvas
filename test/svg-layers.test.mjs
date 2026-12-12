import assert from 'node:assert/strict'
import test from 'node:test'
import { blankPng } from '../src/host/excalidraw-image.js'
import { buildLayeredSvgPlacements, mapSvgFontFamily, parseSvgToLayers } from '../src/host/svg-layers.js'
import { imageSkeletonPlan } from '../src/client/image-skeletons.js'

const SAMPLE_PNG_B64 = blankPng().toString('base64')

test('mapSvgFontFamily maps poster typography weights and families to Excalidraw font slots', () => {
  assert.equal(mapSvgFontFamily('"Nunito", sans-serif', '700'), 6)
  assert.equal(mapSvgFontFamily('Comic Shanns', '400'), 8)
  assert.equal(mapSvgFontFamily('思源宋体', '400'), 9)
  assert.equal(mapSvgFontFamily('PingFang SC, sans-serif', '700'), 7)
  assert.equal(mapSvgFontFamily('Impact, display', 'normal'), 7)
  assert.equal(mapSvgFontFamily('Noto Sans SC, Helvetica, sans-serif', '400'), 6)
  assert.equal(mapSvgFontFamily('Noto Serif SC, Georgia, serif', '400'), 9)
  assert.equal(mapSvgFontFamily('Comic Sans MS, cursive', '400'), 5)
  assert.equal(mapSvgFontFamily('JetBrains Mono, monospace', '400'), 3)
})

test('parseSvgToLayers splits raster plate, z-order coalesced vector slices with <defs>, and native editable <text>/<tspan>', () => {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000">
  <defs>
    <linearGradient id="badgeGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ff4d4f"/>
      <stop offset="100%" stop-color="#fa8c16"/>
    </linearGradient>
  </defs>
  <image id="bg-plate" x="0" y="0" width="800" height="1000" href="data:image/png;base64,${SAMPLE_PNG_B64}" />
  <g id="promo-card" transform="translate(80, 120)">
    <rect x="0" y="0" width="640" height="220" rx="24" fill="url(#badgeGrad)" />
    <circle cx="580" cy="40" r="28" fill="#ffd666" />
    <text id="headline" x="320" y="100" text-anchor="middle" font-family="PingFang SC, sans-serif" font-weight="bold" font-size="64" fill="#ffffff">
      <tspan x="320" dy="0">双十二狂欢大促</tspan>
      <tspan x="320" dy="76">全场低至 5 折</tspan>
    </text>
  </g>
  <g id="foreground-ribbon">
    <path d="M0 900 L800 860 L800 1000 L0 1000 Z" fill="#111111" opacity="0.85" />
  </g>
  <text id="footer-note" x="400" y="960" text-anchor="middle" font-family="Noto Serif SC, serif" font-size="28" fill="#f5f5f5">限时 48 小时 · 满 300 减 50</text>
</svg>`

  const parsed = parseSvgToLayers(svg)
  assert.deepEqual(parsed.viewBox, { x: 0, y: 0, width: 800, height: 1000 })
  assert.match(parsed.defsMarkup, /linearGradient id="badgeGrad"/)

  // Exact z-order sandwich:
  // 0: raster bg-plate
  // 1: vector-slice (rect + circle coalesced inside promo-card, preserving <defs> & translate(80,120))
  // 2: text headline (resolved into root coordinates + baseline compensation + bold slot 7)
  // 3: vector-slice (foreground-ribbon path)
  // 4: text footer-note (serif slot 9)
  assert.equal(parsed.layers.length, 5)
  assert.equal(parsed.layers[0].kind, 'raster')
  assert.equal(parsed.layers[0].label, 'bg-plate')
  assert.equal(parsed.layers[0].width, 800)
  assert.equal(parsed.layers[0].height, 1000)

  assert.equal(parsed.layers[1].kind, 'vector-slice')
  assert.match(parsed.layers[1].svgString, /badgeGrad/)
  assert.match(parsed.layers[1].svgString, /<rect/)
  assert.match(parsed.layers[1].svgString, /<circle/)
  assert.match(parsed.layers[1].svgString, /translate\(80/)

  const headline = parsed.layers[2]
  assert.equal(headline.kind, 'text')
  assert.equal(headline.text, '双十二狂欢大促\n全场低至 5 折')
  assert.equal(headline.fontFamily, 7)
  assert.equal(headline.textAlign, 'center')
  assert.equal(headline.strokeColor, '#ffffff')
  assert.equal(headline.fontSize, 64)
  // Center X in root coords = 80 + 320 = 400; left edge must be centered around 400.
  assert.ok(Math.abs((headline.x + headline.width / 2) - 400) < 2, `headline center expected ~400, got ${headline.x + headline.width / 2}`)
  // Baseline Y = 120 + 100 = 220; top-left Y must be compensated upward by ~0.88 * 64.
  assert.ok(headline.y < 220 && headline.y > 140, `expected baseline-compensated y around 164, got ${headline.y}`)

  assert.equal(parsed.layers[3].kind, 'vector-slice')
  assert.match(parsed.layers[3].svgString, /<path/)

  const footer = parsed.layers[4]
  assert.equal(footer.kind, 'text')
  assert.equal(footer.text, '限时 48 小时 · 满 300 减 50')
  assert.equal(footer.fontFamily, 9)
})

test('imageSkeletonPlan supports mixed image + editable text layers inside a Layer Frame with frame customData', () => {
  const { frameSkeletons, imageSkeletons } = imageSkeletonPlan(
    [
      { id: 'img-1', type: 'image', fileId: 'f1', frameId: 'fr-1', x: 0, y: 0, width: 400, height: 500 },
      {
        id: 'txt-1',
        type: 'text',
        frameId: 'fr-1',
        text: '双十二大促',
        x: 60,
        y: 80,
        width: 280,
        height: 60,
        fontSize: 48,
        fontFamily: 7,
        textAlign: 'center',
        strokeColor: '#ffffff',
        roughness: 0,
        customData: { dshSvgText: { originalFontFamily: 'PingFang SC' } },
      },
    ],
    [{
      id: 'fr-1',
      name: 'Layered Poster',
      x: 0,
      y: 0,
      width: 400,
      height: 500,
      customData: { dshSvgSource: { assetPath: '.excalidraw-assets/abc.svg', filename: 'abc.svg' } },
    }],
  )

  assert.equal(frameSkeletons.length, 1)
  assert.deepEqual(frameSkeletons[0].children, ['img-1', 'txt-1'])
  assert.deepEqual(frameSkeletons[0].customData, { dshSvgSource: { assetPath: '.excalidraw-assets/abc.svg', filename: 'abc.svg' } })
  assert.equal(imageSkeletons.length, 2)
  assert.equal(imageSkeletons[0].type, 'image')
  assert.equal(imageSkeletons[1].type, 'text')
  assert.equal(imageSkeletons[1].text, '双十二大促')
  assert.equal(imageSkeletons[1].fontFamily, 7)
  assert.equal(imageSkeletons[1].roughness, 0)
})

import { buildLayeredSvgPrompt, inferGeminiAspectRatio } from '../src/host/image-generator.js'

test('inferGeminiAspectRatio maps reference dimensions to nearest official Gemini aspect ratio', () => {
  assert.equal(inferGeminiAspectRatio(1200, 900), '4:3')
  assert.equal(inferGeminiAspectRatio(800, 1000), '4:5')
  assert.equal(inferGeminiAspectRatio(1920, 1080), '16:9')
  assert.equal(inferGeminiAspectRatio(1024, 1024), '1:1')
})

test('buildLayeredSvgPrompt enforces exact framing, live editable <text>, and foreground RGBA sandwich on reference conversion', () => {
  const prompt = buildLayeredSvgPrompt({ hasReference: true, aspectRatio: '4:3' })
  assert.match(prompt, /4:3/)
  assert.match(prompt, /STRICTLY NEVER rasterize or bake any text pixels/i)
  assert.match(prompt, /foreground-subject/)
  assert.match(prompt, /AFTER the occluded `<text>`/)
})

test('parseSvgToLayers splits multi-style <tspan> children (headline + small subtitle) into separate editable text layers', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900">
    <image id="background-plate" x="0" y="0" width="1200" height="900" href="data:image/png;base64,${SAMPLE_PNG_B64}" />
    <text id="bridge-title" x="600" y="180" text-anchor="middle" font-family="Noto Serif SC, serif">
      <tspan x="600" y="180" font-size="112" font-weight="bold" fill="#f5e6cc">金门大桥</tspan>
      <tspan x="740" y="230" font-size="24" font-weight="400" fill="#e8dcc8">GOLDEN GATE BRIDGE</tspan>
    </text>
    <image id="foreground-subject" x="0" y="0" width="1200" height="900" href="data:image/png;base64,${SAMPLE_PNG_B64}" />
  </svg>`

  const parsed = parseSvgToLayers(svg)
  assert.equal(parsed.layers.length, 4)
  assert.equal(parsed.layers[0].kind, 'raster')
  assert.equal(parsed.layers[1].kind, 'text')
  assert.equal(parsed.layers[1].text, '金门大桥')
  assert.equal(parsed.layers[1].fontSize, 112)
  assert.equal(parsed.layers[2].kind, 'text')
  assert.equal(parsed.layers[2].text, 'GOLDEN GATE BRIDGE')
  assert.equal(parsed.layers[2].fontSize, 24)
  assert.equal(parsed.layers[3].kind, 'raster')
  assert.equal(parsed.layers[3].label, 'foreground-subject')
})

test('poster fields keep their columns, currency, inherited style and paragraph spacing', () => {
  const parsed = parseSvgToLayers('<svg viewBox="0 0 600 800">' +
    '<style>.amount { font-family: 宋体; font-size: 40px; fill: #995511 } #price { text-anchor: middle }</style>' +
    '<text id="price" class="amount" x="50%" y="20%"><tspan>¥</tspan><tspan>39.90</tspan></text>' +
    '<text font-size="20" x="12" y="300"><tspan id="spec-label" x="48">净重</tspan><tspan id="spec-value" x="200">2.5 kg</tspan></text>' +
    '<text font-size="20" x="48" y="420"><tspan x="48">山野脆红</tspan><tspan x="48" dy="1.5em">新果上市</tspan></text></svg>')
  const [price, name, value, paragraph] = parsed.layers
  assert.equal(price.text, '¥39.90')
  assert.equal(price.anchorX, 300)
  assert.equal(price.textAlign, 'center')
  assert.equal(price.strokeColor, '#995511')
  assert.equal(price.fontSize, 40)
  assert.equal(price.fontFamily, 9)
  assert.equal(name.x, 48)
  assert.equal(value.x, 200)
  assert.equal(name.y, value.y)
  assert.equal(value.svgMeta.field, 'spec-value')
  assert.equal(paragraph.text, '山野脆红\n新果上市')
  assert.equal(paragraph.lineHeight, 1.5)
  const plan = buildLayeredSvgPlacements({ parsed, origin: { x:0, y:0 }, displayHeight:400 })
  const child = imageSkeletonPlan(plan.placements, plan.frames).imageSkeletons[3]
  assert.equal(child.lineHeight, 1.5)
  assert.equal(child.height, 30)
})

test('mixed content keeps separate positioned fields and preserves inline words', () => {
  const { layers } = parseSvgToLayers('<svg><text x="50" y="80">Origin <tspan>blend</tspan><tspan x="200" dx="5">¥68</tspan></text></svg>')
  assert.deepEqual(layers.map(l => l.text), ['Origin blend', '¥68'])
  assert.equal(layers[1].x, 205)
  assert.equal(layers[1].y, layers[0].y)
})
