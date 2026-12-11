import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_STORAGE_SETTINGS, normalizeStorageSettings } from '../src/host/storage-settings.js'
import { resolveActiveFrame } from '../src/client/frame-layers.js'
import { DEFAULT_POSTER_FONT_SLOTS, rewriteSegmentedFontCss } from '../src/client/poster-fonts.js'

test('storage settings default to cdn poster fonts and sanitize custom CSS URLs', () => {
  assert.equal(DEFAULT_STORAGE_SETTINGS.posterFontSource, 'cdn')
  assert.equal(DEFAULT_STORAGE_SETTINGS.posterFontCssUrl, '')

  const localCfg = normalizeStorageSettings({ posterFontSource: 'local' })
  assert.equal(localCfg.posterFontSource, 'local')

  const customCfg = normalizeStorageSettings({
    posterFontSource: 'custom',
    posterFontCssUrl: 'https://fontsapi.zeoseven.com/292/main/result.css',
  })
  assert.equal(customCfg.posterFontSource, 'custom')
  assert.equal(customCfg.posterFontCssUrl, 'https://fontsapi.zeoseven.com/292/main/result.css')

  const badUrl = normalizeStorageSettings({
    posterFontSource: 'custom',
    posterFontCssUrl: 'javascript:alert(1)',
  })
  assert.equal(badUrl.posterFontCssUrl, '')
})

test('rewriteSegmentedFontCss aliases CJK @font-face rules onto Excalidraw font slots while skipping pure-Latin slices', () => {
  const sampleCss = `
@font-face {
  font-family: "Alimama ShuHeiTi";
  src: url("./latin-0.woff2") format("woff2");
  unicode-range: U+0020-007E;
}
@font-face {
  font-family: "Alimama ShuHeiTi";
  src: url("./slice-1.woff2") format("woff2");
  font-weight: 700;
  font-style: normal;
  unicode-range: U+4E00-4E7F, U+3000-303F;
}
@font-face {
  font-family: "Alimama ShuHeiTi";
  src: url("slice-2.woff2") format("woff2");
  font-display: block;
  unicode-range: U+4E80-4EFF;
}`

  const rewritten = rewriteSegmentedFontCss(
    sampleCss,
    'https://fontsapi.zeoseven.com/520/main/result.css',
    'Lilita One',
  )

  assert.ok(!rewritten.includes('Alimama ShuHeiTi'), 'original family name must be aliased')
  assert.ok(!rewritten.includes('latin-0.woff2'), 'pure-Latin slice must be skipped so built-in Excalidraw Latin glyphs stay intact')
  assert.match(rewritten, /font-family:\s*"Lilita One"/)
  assert.match(rewritten, /url\("https:\/\/fontsapi\.zeoseven\.com\/520\/main\/slice-1\.woff2"\)/)
  assert.match(rewritten, /url\("https:\/\/fontsapi\.zeoseven\.com\/520\/main\/slice-2\.woff2"\)/)
  assert.match(rewritten, /unicode-range:\s*U\+4E00-4E7F/)
  assert.match(rewritten, /font-display:\s*swap/)
  assert.ok(DEFAULT_POSTER_FONT_SLOTS.some(s => s.targetFamily === 'Lilita One'))
  assert.ok(DEFAULT_POSTER_FONT_SLOTS.some(s => s.targetFamily === 'Nunito'))
  assert.ok(DEFAULT_POSTER_FONT_SLOTS.some(s => s.targetFamily === 'Liberation Sans'))
})

test('resolveActiveFrame exposes dshSvgSource metadata for one-click original .svg download', () => {
  const frame = {
    id: 'fr-svg',
    type: 'frame',
    name: '双十二海报',
    customData: { dshSvgSource: { assetPath: '.excalidraw-assets/abc123.svg', filename: 'abc123.svg' } },
  }
  const active = resolveActiveFrame([frame], { selectedElementIds: { 'fr-svg': true } })
  assert.ok(active)
  assert.deepEqual(active.frame.svgSource, { assetPath: '.excalidraw-assets/abc123.svg', filename: 'abc123.svg' })
})
