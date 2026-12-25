// بنود الحسابات: يضبطها مدير النظام، والنظام يحسب رسوم كل معاملة تلقائياً.
// always: تُضاف لكل معاملة (لكل سيارة) من النوع المحدد. optional: تُضاف فقط إذا عُلّمت للمعاملة (مثل رسوم شركة فحص).
// per_company: تُضاف مرة واحدة لكل شركة في اليوم مهما كان عدد سياراتها (مثلاً 5,500 مع 60,000 لكل سيارة).

export type FeeDirection = 'import' | 'export' | 'both'
export type FeeMode = 'always' | 'optional' | 'per_company'
export interface FeeItem { id: string; name: string; amount: number; direction: FeeDirection; mode: FeeMode; enabled: boolean }
export interface TxFee { id: string; name: string; amount: number; perCompany?: boolean; shared?: boolean }

export const COMPANY_DAILY_FEE = 5500

export const DEFAULT_FEE_ITEMS: FeeItem[] = [
  { id: 'export_fee', name: 'رسم معاملة التصدير', amount: 60000, direction: 'export', mode: 'always', enabled: true },
  { id: 'export_company_fee', name: 'رسم الشركة اليومي', amount: COMPANY_DAILY_FEE, direction: 'export', mode: 'per_company', enabled: true }
]

export function feeAppliesTo(item: FeeItem, direction: 'import' | 'export') {
  return item.enabled && (item.direction === 'both' || item.direction === direction)
}

/** رسوم معاملة: البنود الدائمة لنوعها + البنود الاختيارية المحددة لها. */
export function computeFees(items: FeeItem[], direction: 'import' | 'export', optionalIds: string[] = []): TxFee[] {
  return items
    .filter(i => feeAppliesTo(i, direction) && (i.mode !== 'optional' || optionalIds.includes(i.id)))
    .map(i => ({ id: i.id, name: i.name, amount: Math.max(0, Math.round(Number(i.amount) || 0)), ...(i.mode === 'per_company' ? { perCompany: true } : {}) }))
}

export function feesTotal(fees: TxFee[] | undefined) {
  return (fees || []).reduce((s, f) => s + (f.shared ? 0 : Number(f.amount) || 0), 0)
}

/** للعرض: رسم الشركة اليومي لا يظهر كبند مستقل؛ يُضاف مبلغه إلى أول بند عادي في المعاملة التي دُفع فيها،
 *  ويختفي من بقية معاملات الشركة. المجموع لا يتغير. */
export function displayFees(fees: TxFee[] | undefined): TxFee[] {
  const list = fees || []
  const extra = list.filter(f => f.perCompany && !f.shared).reduce((s, f) => s + (Number(f.amount) || 0), 0)
  const shown = list.filter(f => !f.perCompany).map(f => ({ ...f }))
  if (extra) { if (shown[0]) shown[0].amount = (Number(shown[0].amount) || 0) + extra; else shown.push({ id: 'company_fee', name: 'الرسوم', amount: extra }) }
  return shown
}

const dayOf = (iso?: string) => new Date((Date.parse(String(iso || '')) || Date.now()) + 3 * 3600_000).toISOString().slice(0, 10)
const normName = (s: string) => String(s || '').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase()
// كلمات عامة لا تميّز الشركة؛ تُحذف حتى تتوحّد صيغ الاسم المختلفة (مثل "شركة طرق الحسام للتجارة" و"طريق الحسام" → "الحسام").
const COMPANY_STOP = new Set(['شركه', 'مؤسسه', 'مكتب', 'مجموعه', 'للتجاره', 'التجاره', 'العامه', 'العام', 'النقل', 'للنقل', 'لنقل', 'نقل', 'المحدوده', 'المحدود', 'المسؤوليه', 'المسؤولية', 'محدوده', 'محدودة', 'ذمم', 'طرق', 'طريق', 'والنقل', 'وللنقل', 'لل', 'ال', 'ذ', 'م', 'مم', 'و', 'ز'])
/** الاسم الجوهري للشركة: الرموز المميّزة فقط (بلا كلمات عامة)، مرتّبة، لتوحيد صيغ الاسم. */
function companyCore(name?: string) {
  const toks = normName(name || '').split(' ').filter(t => t.length > 1 && !COMPANY_STOP.has(t))
  return toks.sort().join(' ')
}
/** مفتاح الشركة في يوم بغداد: كل سيارات نفس الشركة (مهما اختلفت صيغة كتابة اسمها) في نفس اليوم مجموعة واحدة. */
export function companyDayKey(t: { companyName?: string; companyId?: string; createdAt?: string }) {
  return `${dayOf(t.createdAt)}|${companyCore(t.companyName) || t.companyId || normName(t.companyName || '')}`
}

/** الرسوم الفعلية: بند "مرة لكل شركة باليوم" يُحسب على أول معاملة للشركة في اليوم فقط،
 *  وفي بقية معاملاتها يبقى ظاهراً بعلامة shared ولا يدخل المجموع. */
export function applyCompanyFees<T extends { id?: string; serial?: string; createdAt?: string; companyName?: string; companyId?: string }>(txs: T[], feesOf: (t: T) => TxFee[]): Map<T, TxFee[]> {
  const order = [...txs].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.serial || '').localeCompare(String(b.serial || ''), 'en', { numeric: true }))
  const seen = new Set<string>(), out = new Map<T, TxFee[]>()
  for (const t of order) {
    const k = companyDayKey(t)
    out.set(t, (feesOf(t) || []).map(f => {
      if (!f.perCompany) return { ...f, shared: undefined }
      const id = k + '|' + f.id
      if (seen.has(id)) return { ...f, shared: true }
      seen.add(id); return { ...f, shared: undefined }
    }))
  }
  return out
}

export function sanitizeFeeItems(input: unknown): FeeItem[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  return input.slice(0, 40).map((raw: any, i: number) => {
    let id = String(raw?.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || `fee_${Date.now().toString(36)}_${i}`
    while (seen.has(id)) id += '_'
    seen.add(id)
    return {
      id, name: String(raw?.name || '').trim().slice(0, 80),
      amount: Math.max(0, Math.min(1_000_000_000, Math.round(Number(raw?.amount) || 0))),
      direction: (['import', 'export', 'both'].includes(raw?.direction) ? raw.direction : 'both') as FeeDirection,
      mode: (raw?.mode === 'optional' || raw?.mode === 'per_company' ? raw.mode : 'always') as FeeMode,
      enabled: raw?.enabled !== false
    } as FeeItem
  }).filter(i => i.name)
}

export function formatIQD(n: number) { return new Intl.NumberFormat('ar-IQ').format(Math.round(Number(n) || 0)) + ' د.ع' }
