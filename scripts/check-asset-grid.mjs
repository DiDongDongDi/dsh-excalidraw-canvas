// Standalone browser regression. Run with Chrome installed and playwright-core on NODE_PATH.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const { chromium } = createRequire(import.meta.url)('playwright-core')
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(), loader: 'jsx',
    contents: `
      import { createRoot } from 'react-dom/client'
      import { AssetLibrary } from './src/client/asset-library.jsx'
      import { createTranslate } from './src/client/locale.js'
      import { canvasApi } from './src/client/api.js'
      const t = createTranslate({ getLocale: () => ({ active: 'zh' }) })
      canvasApi.library = async () => ({
        items: Array.from({ length: window.count }, (_, id) => ({ id: String(id), name: '测试图片 ' + id })),
        warnings: ['image-embed-test.excalidraw']
      })
      const sample = width => {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = 60
        canvas.getContext('2d').fillRect(0, 0, width, 60)
        return canvas.toDataURL()
      }
      const images = [sample(30), sample(80)]
      canvasApi.libraryFile = id => images[id % 2]
      createRoot(document.body.appendChild(document.createElement('div'))).render(
        <AssetLibrary open dark={window.dark} t={t} apiRef={{}} canvasRef={{}} />
      )
    `,
  },
  jsx: 'automatic', bundle: true, write: false, minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  alias: { '@excalidraw/mermaid-to-excalidraw': './src/client/stubs/mermaid.js' },
})

const browser = await chromium.launch({ channel: 'chrome' })
async function check(count, width, dark) {
  const page = await browser.newPage({ viewport: { width, height: 820 } })
  await page.evaluate(data => { Object.assign(window, data) }, { count, dark })
  await page.addScriptTag({ content: outputFiles[0].text })
  const grid = page.locator('.dal-grid')
  const cards = grid.locator('article')
  await cards.first().waitFor({ timeout: 5000 })
  assert.equal(await cards.count(), count)
  const sizes = await grid.evaluate(el => ({
    visible: el.clientHeight, total: el.scrollHeight,
    row: el.firstChild.clientHeight, content: el.firstChild.scrollHeight,
  }))
  console.log({ count, width, ...sizes })
  assert.equal(sizes.row, sizes.content, 'thumbnail and name must fit inside the card')
  if (count === 4) assert.equal(sizes.total, sizes.visible)
  else assert.ok(sizes.total > sizes.visible, 'long lists must scroll')
  assert.ok(await grid.evaluate(el => [...el.children].every((card, i, list) =>
    card.scrollHeight <= card.clientHeight && (i < 2 || card.offsetTop >= list[i - 2].offsetTop + list[i - 2].offsetHeight)
  )), 'cards must not clip or overlap')
  await grid.evaluate(el => { el.scrollTop = el.scrollHeight })
  const last = cards.last()
  assert.ok(await grid.evaluate(el => el.lastChild.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1))
  await last.hover()
  await last.locator('.dal-row').waitFor({ state: 'visible', timeout: 2000 })
  await page.close()
}

try {
  await check(25, 420, true)
  await check(5, 420, false)
  await check(4, 420, false)
  await check(25, 340, false)
} finally {
  await browser.close()
}
