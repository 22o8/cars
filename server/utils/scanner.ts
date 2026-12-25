import type { H3Event } from 'h3'

// قراءة مستند المعاملة (منافيست، صورة أو PDF) بالذكاء الاصطناعي.
// المفتاح ANTHROPIC_API_KEY على الخادم فقط، ولا يصل للمتصفح.
// الحقول المطلوبة فقط: شركة العميل، اسم السائق، رقم السيارة، والاتجاه إن كان مكتوباً.

export type ScanField = 'companyName' | 'driverName' | 'vehicleNumber' | 'goods'
export interface ScannedTransaction { corrected?: { field: string; from: string }[]; page: number; companyName: string; matchedCompany: string; driverName: string; vehicleNumber: string; goods: string; direction: 'import' | 'export' | ''; declarationNo: string; uncertain: ScanField[] }

// تعليمات دقيقة لقراءة منافيست الشركة العامة للنقل البري: أين يقع كل حقل، والنسخ حرفاً بحرف.
const PROMPT = `هذا مستند عراقي لمعاملة كمركية (غالباً "منافيست إصدار" من الشركة العامة للنقل البري، أو وصل نقل). كل صفحة معاملة مستقلة.
المطلوب الدقة الكاملة في النسخ: انسخ كل اسم حرفاً بحرف كما هو مطبوع أو مكتوب في المستند.
- في الأسماء (السائق والشركة): لا تصحح الإملاء، ولا تضف همزة غير مكتوبة (اكتب "ابراهيم" إذا كُتبت بلا همزة)، ولا تغيّر التاء المربوطة أو الألف المقصورة، ولا تضف أو تحذف "ال" أو أي كلمة.
- في البضاعة: إذا ظهر حرف مشوّه من الطباعة أو المسح يجعل الكلمة بلا معنى، فاكتب الكلمة العربية الصحيحة الواضحة من السياق (مثلاً "دبس التعر" هي "دبس التمر").
- لا تترجم ولا تختصر ولا تعيد الصياغة. إذا كان النص على سطرين فاجمعهما بمسافة.

أين تجد الحقول في المنافيست:
- driverName: "اسم السائق" يظهر في القسيمة الجانبية (يسار الصفحة، تحت "تسلسل الدخول" و"رقم العجلة") وفي الصف العلوي بجانب "Driver Name". قارن الموضعين؛ القسيمة الجانبية مطبوعة وأوضح عادة.
- vehicleNumber: "رقم العجلة" مع "المحافظة" من القسيمة الجانبية، وتأكد منه في "رقم المركبة / Vehicle No". الصيغة: الرقم ثم المحافظة، مثل "29181 أربيل". الرقم بالأرقام الإنجليزية فقط.
- companyName: الاسم في عمود "المرسل / Sender" داخل الجدول (وليس "المرسل إليه / Send To"، وليس الشركة العامة للنقل البري). انسخه كاملاً بكل كلماته وحروفه حتى المختصرات مثل "م م" و"ز".
- goods: نص عمود "وصف المحتويات / Contents" كاملاً كما هو.
- direction: "export" إذا ظهر "تصدير" أو "منافيست إصدار" أو "Manifest of Issue"، و"import" إذا ظهر "استيراد"، وإلا "".
في معاملة الاستيراد: companyName هو المستورد أو المرسل إليه حسب المستند.

نوع آخر من المستندات: "استمارة كشف البضاعة" أو بيان أسيكودا (ترويسة "أسيكودا العراق / ASYCUDA" وحقول مثل "الشركة المرسل" و"رقم البيان / E" و"محتويات البضاعة" و"وكيل الاخراج"). في هذا المستند:
- companyName: قيمة خانة "الشركة المرسل".
- declarationNo: الرقم المكتوب في خانة "رقم البيان / E" بالأرقام الإنجليزية فقط، بدون الحرف E وبدون علامة "/". إن لم يُكتب رقم فاتركه "".
- goods: نص "محتويات البضاعة".
- direction: "export" (هذه الاستمارة للتصدير؛ تظهر فيها "وكيل الاخراج" و"رقم البيان / E").
- driverName و vehicleNumber: انسخهما فقط إذا كانا مكتوبين، وإلا اتركهما "" (غالباً يكونان فارغين في هذه الاستمارة) ولا تضعهما في uncertain.
في المنافيست العادي الذي لا يحوي "رقم البيان" اترك declarationNo = "".

{{COMPANIES}}

uncertain: ضع فيها فقط الحقل الذي فيه حرف أو رقم لم تستطع قراءته بثقة، أو الذي اختلف فعلاً بين موضعين في المستند. الحقل المقروء بوضوح لا يوضع فيها حتى لو كان على سطرين أو صححت فيه حرفاً مشوّهاً واضح المعنى. الرقم المشطوب عليه ثم المكتوب بجانبه: اعتمد الرقم الظاهر في "رقم المركبة / Vehicle No".
لا تخمّن: الحقل غير المقروء اتركه "" وضعه في uncertain.
أعد JSON فقط بدون أي نص آخر بهذا الشكل:
{"transactions":[{"page":1,"companyName":"","matchedCompany":"","driverName":"","vehicleNumber":"","goods":"","direction":"","declarationNo":"","uncertain":[]}]}`

function companiesBlock(names: string[]) {
  const list = [...new Set(names.map(n => String(n || '').trim()).filter(Boolean))].slice(0, 400)
  if (!list.length) return 'matchedCompany: اتركه "".'
  return `شركات العملاء المسجلة في النظام (سطر لكل شركة):
${list.map(n => '- ' + n).join('\n')}
matchedCompany: إذا كان المرسل هو نفس شركة من هذه القائمة (حتى لو اختلفت كتابة بسيطة مثل همزة أو "للتجارة العامة") فاكتب اسمها كما هو في القائمة حرفياً، وإلا اتركه "". لا تختر شركة مختلفة لمجرد التشابه في كلمة واحدة.`
}

export async function scanDocument(event: H3Event, base64: string, mime: string, companyNames: string[] = []): Promise<ScannedTransaction[]> {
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
    body: JSON.stringify({ model, max_tokens: 2000, messages: [{ role: 'user', content: [media, { type: 'text', text: PROMPT.replace('{{COMPANIES}}', companiesBlock(companyNames)) }] }] }),
    signal: AbortSignal.timeout(58000)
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

const FIELDS: ScanField[] = ['companyName', 'driverName', 'vehicleNumber', 'goods']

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
    matchedCompany: clean(t?.matchedCompany, 200),
    driverName: clean(t?.driverName, 120),
    vehicleNumber: clean(t?.vehicleNumber, 60),
    goods: clean(t?.goods, 200),
    direction: t?.direction === 'export' || t?.direction === 'import' ? t.direction : '',
    declarationNo: clean(t?.declarationNo, 60),
    uncertain: (Array.isArray(t?.uncertain) ? t.uncertain : []).filter((f: any) => FIELDS.includes(f)) as ScanField[]
  }))
}
