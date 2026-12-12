import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { apply } from '../index.js'

export function bootHttpPlugin(workspace, services = {}) {
  const routes = new Map()
  const ctx = {
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: workspace, get: () => workspace }
      return services[name]
    },
    effect(fn) { return fn?.() },
    inject(keys, mount) { if (keys.includes('webServer')) mount(this) },
    tools: { register() { return () => {} } },
    webServer: {
      register(entry) {
        routes.set(entry.path, entry.handler)
        return () => routes.delete(entry.path)
      },
    },
  }
  apply(ctx, { directory: 'excalidraw', openOnDraw: false, applyTimeoutMs: 4000, exportTimeoutMs: 10000 })
  return routes
}

export async function callRoute(routes, method, url, body) {
  const pathname = url.split('?')[0]
  const handler = routes.get(pathname)
  assert.ok(handler, `missing route handler for ${pathname}`)
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : [])
  req.method = method
  req.url = url
  req.headers = { 'content-type': 'application/json' }
  let status = 200
  let headers = {}
  const chunks = []
  const res = {
    writeHead(code, hdrs = {}) { status = code; headers = hdrs },
    end(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)) },
  }
  await handler(req, res)
  const raw = Buffer.concat(chunks)
  const isJson = String(headers['content-type'] ?? '').includes('application/json')
  return { status, headers, raw, json: isJson && raw.length > 0 ? JSON.parse(raw.toString('utf8')) : null }
}
