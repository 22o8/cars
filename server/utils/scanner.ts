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

المستند غالباً صورة ممسوحة ضوئياً، وقد يكون **مائلاً أو مدوّراً 90° أو 180°**، وطباعته باهتة على خلفية حمراء فاتحة. دوّر رؤيتك للمستند حتى يصير معتدلاً، ثم اقرأ كل حقل بدقة. لا تُرجِع صفحة فارغة إذا كانت تحوي نموذج منافيست؛ اقرأ كل ما تقدر عليه.

نموذج "منافيست إصدار / Manifest of Issue" (من "الشركة العامة للنقل البري / General Co. for Land Transportation"، بعناوين خضراء ثنائية اللغة). خذ كل حقل من عنوانه:
- vehicleNumber: حقل "رقم المركبة / Vehicle No" — أرقام إنجليزية فقط (مثل 16887)، وإن وُجدت محافظة بجانبه فأضفها بعد الرقم.
- driverName: حقل "اسم السائق / Driver Name" — غالباً بخط اليد وباهت؛ اقرأه بتأنٍّ، وإن تعذّر فعلاً فاتركه "" وضعه في uncertain.
- companyName: حقل "المرسل / Sender" فقط (ليس "المرسل إليه / Send To"، وليس "الشركة العامة للنقل البري"). انسخه كاملاً بكل كلماته.
- goods: حقل "المحتويات / Contents" (مثل "التين المجفف"، "التبن").
- declarationNo: رقم حقل "أذن التصدير / L.C" الذي يبدأ غالباً بحرف E (مثل E2919) — انسخ الأرقام فقط بدون الحرف E. وإن لم يظهر هناك فابحث عنه في خانة "For Iraqi Customs purpose / للأغراض الكمركية العراقية" أعلى اليسار. (لمعاملات التصدير.)
- direction: "export" دائماً لنموذج "منافيست إصدار / Manifest of Issue" (الإصدار = تصدير)؛ و"import" إن كان المستند استيراداً؛ وإلا "".

نمط آخر للمنافيست فيه قسيمة جانبية (يسار الصفحة تحت "تسلسل الدخول" و"رقم العجلة"): خذ منها driverName و vehicleNumber (الرقم ثم المحافظة مثل "29181 أربيل") فهي مطبوعة وأوضح.
في معاملة الاستيراد: companyName هو المستورد أو المرسل إليه حسب المستند.

نوع آخر من المستندات: "استمارة كشف البضاعة" أو بيان أسيكودا (ترويسة "أسيكودا العراق / ASYCUDA" وحقول مثل "الشركة المرسل" و"رقم البيان / E" و"محتويات البضاعة" و"وكيل الاخراج"). في هذا المستند:
- companyName: قيمة خانة "الشركة المرسل".
- declarationNo: الرقم المكتوب في خانة "رقم البيان / E" بالأرقام الإنجليزية فقط، بدون الحرف E وبدون علامة "/". إن لم يُكتب رقم فاتركه "".
- goods: نص "محتويات البضاعة".
- direction: "export" (هذه الاستمارة للتصدير؛ تظهر فيها "وكيل الاخراج" و"رقم البيان / E").
- driverName و vehicleNumber: انسخهما فقط إذا كانا مكتوبين، وإلا اتركهما "" (غالباً يكونان فارغين في هذه الاستمارة) ولا تضعهما في uncertain.
إذا لم تجد رقم "أذن التصدير / L.C" ولا "رقم البيان" فاترك declarationNo = "".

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

async function callModel(apiKey: string, model: string, media: any, promptText: string, timeoutMs: number): Promise<ScannedTransaction[]> {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 2000, messages: [{ role: 'user', content: [media, { type: 'text', text: promptText }] }] }),
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!r.ok) {
    const detail = await r.text().catch(() => '')
    console.warn('[scan] anthropic error', model, r.status, detail.slice(0, 300))
    throw createError({ statusCode: 502, statusMessage: r.status === 401 ? 'مفتاح ANTHROPIC_API_KEY غير صحيح' : 'تعذرت قراءة المستند، حاول مرة أخرى' })
  }
  const payload: any = await r.json()
  const text = (payload?.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('')
  return parseScan(text)
}

/** قراءة ضعيفة: لم تُقرأ الصفحة إطلاقاً (لا شركة ولا سيارة ولا سائق ولا رقم بيان). */
function poorRead(list: ScannedTransaction[]) {
  if (!list.length) return true
  const t = list[0]
  return !t.companyName && !t.vehicleNumber && !t.driverName && !t.declarationNo
}

export async function scanDocument(event: H3Event, base64: string, mime: string, companyNames: string[] = []): Promise<ScannedTransaction[]> {
  const cfg = useRuntimeConfig(event) as any
  const apiKey = String(cfg.anthropicApiKey || '')
  if (!apiKey) throw createError({ statusCode: 503, statusMessage: 'السكنر غير مفعّل: أضف ANTHROPIC_API_KEY في إعدادات Vercel' })
  const model = String(cfg.scanModel || 'claude-haiku-5-5')
  const strongModel = String(cfg.scanModelStrong || 'claude-sonnet-5-5')
  const isPdf = mime === 'application/pdf'
  const media = isPdf
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } }
    : { type: 'image', source: { type: 'base64', media_type: mime, data: base64 } }
  const promptText = PROMPT.replace('{{COMPANIES}}', companiesBlock(companyNames))
  let out = await callModel(apiKey, model, media, promptText, 52000)
  // المنافيست المائل الباهت قد يقرأه النموذج السريع فارغاً؛ أعد المحاولة مرة واحدة بنموذج أقوى.
  if (poorRead(out) && strongModel && strongModel !== model) {
    try {
      const retry = await callModel(apiKey, strongModel, media, promptText + '\nالمحاولة السابقة لم تقرأ أي حقل. هذا منافيست مائل وباهت؛ دوّر رؤيته واقرأ الحقول بعناية فائقة ولا تتركها فارغة.', 45000)
      if (!poorRead(retry)) out = retry
    } catch { /* احتفظ بنتيجة النموذج السريع */ }
  }
  return out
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
