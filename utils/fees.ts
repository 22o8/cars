// بنود الحسابات: يضبطها مدير النظام، والنظام يحسب رسوم كل معاملة تلقائياً.
// always: تُضاف لكل معاملة من النوع المحدد. optional: تُضاف فقط إذا عُلّمت للمعاملة (مثل رسوم شركة فحص).

export type FeeDirection = 'import' | 'export' | 'both'
export interface FeeItem { id: string; name: string; amount: number; direction: FeeDirection; mode: 'always' | 'optional'; enabled: boolean }
export interface TxFee { id: string; name: string; amount: number }

export const DEFAULT_FEE_ITEMS: FeeItem[] = [
  { id: 'export_fee', name: 'رسم معاملة التصدير', amount: 65000, direction: 'export', mode: 'always', enabled: true }
]

export function feeAppliesTo(item: FeeItem, direction: 'import' | 'export') {
  return item.enabled && (item.direction === 'both' || item.direction === direction)
}

/** رسوم معاملة: البنود الدائمة لنوعها + البنود الاختيارية المحددة لها. */
export function computeFees(items: FeeItem[], direction: 'import' | 'export', optionalIds: string[] = []): TxFee[] {
  return items
    .filter(i => feeAppliesTo(i, direction) && (i.mode === 'always' || optionalIds.includes(i.id)))
    .map(i => ({ id: i.id, name: i.name, amount: Math.max(0, Math.round(Number(i.amount) || 0)) }))
}

export function feesTotal(fees: TxFee[] | undefined) {
  return (fees || []).reduce((s, f) => s + (Number(f.amount) || 0), 0)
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
      mode: raw?.mode === 'optional' ? 'optional' : 'always',
      enabled: raw?.enabled !== false
    } as FeeItem
  }).filter(i => i.name)
}

export function formatIQD(n: number) { return new Intl.NumberFormat('ar-IQ').format(Math.round(Number(n) || 0)) + ' د.ع' }
