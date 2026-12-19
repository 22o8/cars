import type { H3Event } from 'h3'

// قراءة مستند المعاملة (منافيست، صورة أو PDF) بالذكاء الاصطناعي.
// المفتاح ANTHROPIC_API_KEY على الخادم فقط، ولا يصل للمتصفح.
// الحقول المطلوبة فقط: شركة العميل، اسم السائق، رقم السيارة، والاتجاه إن كان مكتوباً.

export interface ScannedTransaction { page: number; companyName: string; driverName: string; vehicleNumber: string; goods: string; direction: 'import' | 'export' | '' }

const PROMPT = `هذا مستند عراقي لمعاملة كمركية (غالباً منافيست أو وصل نقل). قد يحتوي على أكثر من صفحة، وكل صفحة معاملة مستقلة.
استخرج من كل صفحة فقط:
- companyName: اسم شركة العميل، وهو "المرسل" في منافيست التصدير، أو المستورد في معاملة الاستيراد. انسخه كما هو مكتوب.
- driverName: اسم السائق.
- vehicleNumber: رقم المركبة أو العجلة مع المحافظة إن وجدت، مثل "29181 أربيل".
- goods: وصف البضاعة المحملة (المحتويات) باختصار كما هو مكتوب.
- direction: "export" إذا ظهر "تصدير" أو "Manifest of Issue"، و"import" إذا ظهر "استيراد"، وإلا "".
لا تخمّن: أي حقل غير مقروء بوضوح اتركه "".
أعد JSON فقط بدون أي نص آخر بهذا الشكل:
{"transactions":[{"page":1,"companyName":"","driverName":"","vehicleNumber":"","goods":"","direction":""}]}`

export async function scanDocument(event: H3Event, base64: string, mime: string): Promise<ScannedTransaction[]> {
  const cfg = useRuntimeConfig(event) as any
  const apiKey = String(cfg.anthropicApiKey || '')
  if (!apiKey) throw createError({ statusCode: 503, statusMessage: 'السكنر غير مفعّل: أضف ANTHROPIC_API_KEY في إعدادات Vercel' })
  const model = String(cfg.scanModel || 'claude-haiku-5-5')
  const isPdf = mime === 'application/pdf'
  const media = isPdf
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } }
    : { type: 'image', source: { type: 'base64', media_type: mime, data: base64 } }
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 1500, messages: [{ role: 'user', content: [media, { type: 'text', text: PROMPT }] }] }),
    signal: AbortSignal.timeout(55000)
  })
  if (!r.ok) {
    const detail = await r.text().catch(() => '')
    console.warn('[scan] anthropic error', r.status, detail.slice(0, 300))
    throw createError({ statusCode: 502, statusMessage: r.status === 401 ? 'مفتاح ANTHROPIC_API_KEY غير صحيح' : 'تعذرت قراءة المستند، حاول مرة أخرى' })
  }
  const payload: any = await r.json()
  const text = (payload?.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('')
  return parseScan(text)
}

export function parseScan(text: string): ScannedTransaction[] {
  const start = text.indexOf('{'), end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw createError({ statusCode: 502, statusMessage: 'لم يُقرأ أي حقل من المستند' })
  let data: any
  try { data = JSON.parse(text.slice(start, end + 1)) } catch { throw createError({ statusCode: 502, statusMessage: 'لم يُقرأ أي حقل من المستند' }) }
  const list = Array.isArray(data?.transactions) ? data.transactions : []
  const clean = (v: any, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
  return list.slice(0, 50).map((t: any, i: number) => ({
    page: Number(t?.page) || i + 1,
    companyName: clean(t?.companyName, 200),
    driverName: clean(t?.driverName, 120),
    vehicleNumber: clean(t?.vehicleNumber, 60),
    goods: clean(t?.goods, 200),
    direction: t?.direction === 'export' || t?.direction === 'import' ? t.direction : ''
  }))
}
