import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bootHttpPlugin, callRoute } from './http-plugin.mjs'

test('workspace exports preserve original image and ZIP bytes and reject other extensions', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dxc-design-'))
  t.after(() => rm(dir, { recursive:true, force:true }))
  const routes = bootHttpPlugin(dir)
  const bytes = Buffer.from([1,2,3,4])
  const save = format => callRoute(routes, 'POST', '/plugins/dsh-excalidraw-canvas/api/asset', {
    name:'art', format, data:bytes.toString('base64'),
  })
  for (const format of ['webp','gif','avif','zip']) {
    assert.equal((await save(format)).status, 200)
    assert.deepEqual(await readFile(join(dir, 'excalidraw', 'art.' + format)), bytes)
  }
  assert.equal((await save('excalidraw')).status, 400)
})
