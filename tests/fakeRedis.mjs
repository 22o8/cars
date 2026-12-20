// Redis وهمي في الذاكرة لاختبارات v2. لا يتصل بأي خدمة.
export function installFakeRedis(config) {
  const store = new Map()
  const hash = key => { let h = store.get(key); if (!(h instanceof Map)) { h = new Map(); store.set(key, h) } return h }
  globalThis.defineEventHandler = handler => handler
  globalThis.useRuntimeConfig = () => config
  globalThis.getHeader = (event, key) => event.headers?.[key.toLowerCase()] ?? event.headers?.[key]
  globalThis.setHeader = (event, key, value) => { (event.responseHeaders ||= {})[key] = value }
  globalThis.readBody = async event => event.body
  globalThis.getRouterParam = (event, key) => event.params?.[key]
  globalThis.getQuery = event => event.query || {}
  globalThis.createError = data => Object.assign(new Error(data.statusMessage), data)
  globalThis.fetch = async (url, options) => {
    const [cmd, key, ...args] = JSON.parse(options.body)
    let result = null
    switch (cmd) {
      case 'GET': { const v = store.get(key); result = typeof v === 'string' ? v : null; break }
      case 'SET': {
        const nx = args.includes('NX')
        if (nx && store.has(key)) { result = null; break }
        store.set(key, String(args[0])); result = 'OK'
        const ex = args.indexOf('EX'); if (ex >= 0) store.set('__ttl__' + key, Number(args[ex + 1]))
        break
      }
      case 'DEL': result = store.delete(key) ? 1 : 0; break
      case 'INCR': { const n = Number(store.get(key) || 0) + 1; store.set(key, String(n)); result = n; break }
      case 'EXPIRE': store.set('__ttl__' + key, Number(args[0])); result = 1; break
      case 'HGET': { const h = store.get(key); result = h instanceof Map ? (h.get(String(args[0])) ?? null) : null; break }
      case 'HSET': { const h = hash(key); let added = 0; for (let i = 0; i + 1 < args.length; i += 2) { if (!h.has(String(args[i]))) added++; h.set(String(args[i]), String(args[i + 1])) } result = added; break }
      case 'HSETNX': { const h = hash(key); if (h.has(String(args[0]))) result = 0; else { h.set(String(args[0]), String(args[1])); result = 1 } break }
      case 'HDEL': { const h = store.get(key); result = h instanceof Map && h.delete(String(args[0])) ? 1 : 0; break }
      case 'HGETALL': { const h = store.get(key); result = h instanceof Map ? [...h.entries()].flat() : []; break }
      case 'HLEN': { const h = store.get(key); result = h instanceof Map ? h.size : 0; break }
      case 'LPUSH': { const l = store.get(key) || []; l.unshift(...args.map(String)); store.set(key, l); result = l.length; break }
      case 'LTRIM': store.set(key, (store.get(key) || []).slice(Number(args[0]), Number(args[1]) + 1)); result = 'OK'; break
      case 'LRANGE': result = (store.get(key) || []).slice(Number(args[0]), Number(args[1]) + 1); break
      case 'SADD': { const s = store.get(key) instanceof Set ? store.get(key) : new Set(); let n = 0; for (const a of args) if (!s.has(String(a))) { s.add(String(a)); n++ } store.set(key, s); result = n; break }
      case 'SCARD': { const s = store.get(key); result = s instanceof Set ? s.size : 0; break }
      case 'LREM': { const l = store.get(key) || []; const v = String(args[1]); const n = l.filter(x => String(x) !== v); result = l.length - n.length; store.set(key, n); break }
      case 'PING': result = 'PONG'; break
      case 'EVAL': {
        // محاكاة سكربت نشر دفعة الإجراء الموحد فقط (create.post.ts).
        if (!String(key).includes('local cached=')) throw Error('Unexpected EVAL script')
        const [keyCount, queue, recent, requestKey, raw, fingerprint] = args
        if (Number(keyCount) !== 3) throw Error('bad key count')
        const cached = store.get(requestKey)
        if (cached) { result = JSON.parse(cached).fingerprint === fingerprint ? cached : JSON.stringify({ conflict: true }); break }
        const jobs = JSON.parse(raw)
        for (const job of jobs) {
          store.set('tarabil:unified:job:' + job.id, JSON.stringify(job))
          store.set(queue, [job.id, ...(store.get(queue) || [])])
          store.set(recent, [job.id, ...(store.get(recent) || [])])
        }
        store.set(recent, store.get(recent).slice(0, 50))
        result = JSON.stringify({ jobs, fingerprint }); store.set(requestKey, result)
        break
      }
      default: throw Error('Unexpected command: ' + cmd)
    }
    return { ok: true, json: async () => ({ result }) }
  }
  return store
}

// كوكيز وهمية: event.cookies للطلب، event.setCookies لما يرسله الخادم.
globalThis.getCookie = (event, name) => event.cookies?.[name]
globalThis.setCookie = (event, name, value, opts) => { (event.setCookies ||= {})[name] = { value, opts } }
globalThis.deleteCookie = (event, name) => { (event.setCookies ||= {})[name] = { value: '', deleted: true } }
globalThis.getRequestIP = event => event.ip || '127.0.0.1'
