import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { assertTenantId } from './tenant'
import { getSharedState, upsertTransaction } from './sharedState'
import { COMPANY_DAILY_FEE, DEFAULT_FEE_ITEMS, sanitizeFeeItems, type FeeItem } from '../../utils/fees'

const key = (tenantId: string) => `tarabil:t:${assertTenantId(tenantId)}:settings:fees`
const migratedKey = (tenantId: string) => `tarabil:t:${assertTenantId(tenantId)}:settings:fees:company-v1`

export async function getFeeItems(event: H3Event, tenantId: string): Promise<FeeItem[]> {
  const raw = await redisCommand(event, ['GET', key(tenantId)])
  if (!raw) return DEFAULT_FEE_ITEMS.map(i => ({ ...i }))
  let items: FeeItem[]
  try { items = sanitizeFeeItems(JSON.parse(String(raw))) } catch { return DEFAULT_FEE_ITEMS.map(i => ({ ...i })) }
  return migrateCompanyFee(event, tenantId, items)
}

export async function saveFeeItems(event: H3Event, tenantId: string, items: unknown) {
  const clean = sanitizeFeeItems(items)
  await redisCommand(event, ['SET', key(tenantId), JSON.stringify(clean)])
  // الإعداد المحفوظ يدوياً لا يُرحَّل بعده.
  await redisCommand(event, ['SET', migratedKey(tenantId), '1'])
  return clean
}

/** ترحيل لمرة واحدة إلى نظام تعدد السيارات:
 *  رسم التصدير الدائم (مثلاً 65,500) يُقسم إلى رسم سيارة (60,000) + رسم شركة يومي 5,500 مرة واحدة لكل شركة،
 *  وتُحدّث رسوم المعاملات المسجلة بالسعر القديم حتى يُحسب الأرشيف بالطريقة الجديدة. */
async function migrateCompanyFee(event: H3Event, tenantId: string, items: FeeItem[]): Promise<FeeItem[]> {
  if (await redisCommand(event, ['GET', migratedKey(tenantId)])) return items
  const claimed = await redisCommand(event, ['SET', migratedKey(tenantId), '1', 'NX'])
  if (!claimed) return items
  if (items.some(i => i.mode === 'per_company')) return items
  const base = items.find(i => i.enabled && i.mode === 'always' && i.direction === 'export' && i.amount > COMPANY_DAILY_FEE)
  if (!base) return items
  const oldAmount = base.amount
  base.amount = oldAmount - COMPANY_DAILY_FEE
  const company: FeeItem = { id: 'export_company_fee', name: 'رسم الشركة اليومي', amount: COMPANY_DAILY_FEE, direction: 'export', mode: 'per_company', enabled: true }
  while (items.some(i => i.id === company.id)) company.id += '_'
  const next = [...items]; next.splice(next.indexOf(base) + 1, 0, company)
  await redisCommand(event, ['SET', key(tenantId), JSON.stringify(next)])
  const state = await getSharedState(event, tenantId)
  for (const t of state.transactions) {
    if (!Array.isArray(t.fees) || t.fees.some((f: any) => f?.perCompany)) continue
    const i = t.fees.findIndex((f: any) => f?.id === base.id && Number(f.amount) === oldAmount)
    if (i < 0) continue
    t.fees.splice(i, 1, { id: base.id, name: base.name, amount: base.amount }, { id: company.id, name: company.name, amount: company.amount, perCompany: true })
    t.updatedAt = new Date().toISOString()
    await upsertTransaction(event, tenantId, t)
  }
  return next
}
