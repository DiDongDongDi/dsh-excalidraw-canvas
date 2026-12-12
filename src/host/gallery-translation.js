import { fetchBytes } from './gallery-sources.js'

export function translationService(ctx) {
  const host = ctx.get?.('translator')
  if (host?.resolve && host?.translate) {
    try {
      const spec = host.resolve({ text:'', targetLanguage:'zh-CN' })
      if (['google','bing'].includes(spec.provider)) {
        return {
          name:'DSH · ' + spec.provider, limit:host.maxTextChars,
          send:text => host.translate(host.resolve({ text, targetLanguage:'zh-CN', provider:spec.provider })),
        }
      }
    } catch { /* Paid routes require a session. Offer the anonymous option only. */ }
  }
  return {
    name:'Bing', limit:4000,
    async send(text) {
      const raw = await fetchBytes('https://edge.microsoft.com/translate/translatetext?to=zh-Hans&isEnterpriseClient=false',
        1024 * 1024, { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify([text]) })
      return JSON.parse(raw.toString())[0]?.translations?.[0]?.text
    },
  }
}

// Prefer paragraph boundaries. Keep the separators outside the translated text.
export async function translatePrompt(prompt, service) {
  let rest = prompt
  const limit = Math.max(2, service.limit || 4000)
  let result = ''
  while (rest) {
    let cut = Math.min(rest.length, limit)
    if (cut < rest.length) {
      const head = rest.slice(0,cut)
      const mark = head.lastIndexOf('\n') > 0 ? head.lastIndexOf('\n') : head.lastIndexOf(' ')
      if (mark > 0) cut = mark
      else if (/[\uD800-\uDBFF]/.test(head.at(-1))) cut--
    }
    const part = rest.slice(0,cut)
    const next = rest.slice(cut)
    rest = next.trimStart()
    const translated = part.trim() ? await service.send(part) : part
    if (!translated || typeof translated !== 'string') throw new Error('Translation unavailable')
    result += translated + next.slice(0, next.length - rest.length)
  }
  return result
}
