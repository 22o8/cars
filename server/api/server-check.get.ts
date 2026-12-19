import { requirePage } from '../utils/session'

// فحص سيرفر الأسيكودا من خادم النظام (Vercel). محاولتان، مع تفسير الخطأ بالعربي.
const TARGET = 'https://asy.mof.gov.iq/aw/'

function explain(e: any) {
  const code = String(e?.cause?.code || e?.code || e?.name || '')
  if (/Timeout|ABORT|UND_ERR_CONNECT_TIMEOUT|ETIMEDOUT/i.test(code)) return { code: 'timeout', text: 'السيرفر لم يستجب خلال المهلة' }
  if (/ENOTFOUND|EAI_AGAIN/i.test(code)) return { code: 'dns', text: 'تعذر العثور على عنوان السيرفر (DNS)' }
  if (/ECONNREFUSED/i.test(code)) return { code: 'refused', text: 'السيرفر رفض الاتصال' }
  if (/ECONNRESET|UND_ERR_SOCKET/i.test(code)) return { code: 'reset', text: 'انقطع الاتصال مع السيرفر' }
  if (/CERT|SSL|TLS/i.test(code)) return { code: 'tls', text: 'مشكلة في شهادة الأمان للسيرفر' }
  return { code: code || 'error', text: 'تعذر الاتصال بالسيرفر' }
}

async function attempt() {
  const started = Date.now()
  try {
    const r = await fetch(TARGET, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'user-agent': 'Tarabil-ServerCheck/1.0' } })
    try { await r.body?.cancel() } catch {}
    return { ok: r.status < 500, status: r.status, ms: Date.now() - started }
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - started, error: explain(e) }
  }
}

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  await requirePage(event, 'server_check')
  const first = await attempt()
  const second = first.ok ? null : await attempt()
  const best = second && second.ok ? second : first
  let verdict: 'up' | 'slow' | 'error' | 'down'
  if (best.ok) verdict = best.ms > 5000 ? 'slow' : 'up'
  else verdict = best.status >= 500 ? 'error' : 'down'
  return { ok: true, target: TARGET, checkedAt: new Date().toISOString(), verdict, attempts: [first, second].filter(Boolean), best, region: process.env.VERCEL_REGION || '' }
})
