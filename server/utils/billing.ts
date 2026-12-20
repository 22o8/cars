import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { assertTenantId, PLATFORM_TENANT_ID } from './tenant'
import { getSharedState } from './sharedState'

// محاسبة مالك النظام لكل شركة تخليص: عدد المعاملات المُدخلة منذ آخر تسديد × سعر المعاملة.
// عند "تم التسديد" تُحفظ الفترة في السجل ويبدأ العدّ من الصفر.
export const DEFAULT_TX_PRICE = 1000
const periodKey = (t: string) => `tarabil:v2:billing:period:${assertTenantId(t)}`
const idsKey = (t: string) => `tarabil:v2:billing:ids:${assertTenantId(t)}`
const historyKey = (t: string) => `tarabil:v2:billing:history:${assertTenantId(t)}`

export interface BillingPeriod { startedAt: string; price: number }
export interface BillingHistory { from: string; to: string; count: number; price: number; total: number; paidAt: string; paidBy: string }

const monthStart = (now = Date.now()) => {
  // بداية الشهر الحالي بتوقيت بغداد.
  const b = new Date(now + 3 * 3600_000)
  return new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), 1) - 3 * 3600_000).toISOString()
}

export async function getPeriod(event: H3Event, tenantId: string): Promise<BillingPeriod> {
  const raw = await redisCommand(event, ['GET', periodKey(tenantId)])
  if (raw) { try { return JSON.parse(String(raw)) } catch {} }
  // أول مرة: الفترة تبدأ من أول الشهر الحالي وتُحسب معاملاته الموجودة.
  const period: BillingPeriod = { startedAt: monthStart(), price: DEFAULT_TX_PRICE }
  const created = await redisCommand(event, ['SET', periodKey(tenantId), JSON.stringify(period), 'NX'])
  if (!created) return getPeriod(event, tenantId)
  const state = await getSharedState(event, tenantId).catch(() => ({ transactions: [] as any[] }))
  const ids = state.transactions.filter((t: any) => String(t.createdAt || '') >= period.startedAt).map((t: any) => String(t.id))
  if (ids.length) await redisCommand(event, ['SADD', idsKey(tenantId), ...ids])
  return period
}

/** تُستدعى عند إنشاء معاملة جديدة. التكرار لا يُحسب مرتين. */
export async function countTransaction(event: H3Event, tenantId: string, tx: any) {
  if (tenantId === PLATFORM_TENANT_ID || !tx?.id) return
  try {
    const p = await getPeriod(event, tenantId)
    if (String(tx.createdAt || new Date().toISOString()) >= p.startedAt) await redisCommand(event, ['SADD', idsKey(tenantId), String(tx.id)])
  } catch (e) { console.warn('[billing] count failed', e) }
}

export async function billingSummary(event: H3Event, tenantId: string) {
  const p = await getPeriod(event, tenantId)
  const count = Number(await redisCommand(event, ['SCARD', idsKey(tenantId)]) || 0)
  const raw = await redisCommand(event, ['LRANGE', historyKey(tenantId), 0, 23])
  const history: BillingHistory[] = (Array.isArray(raw) ? raw : []).map((x: any) => { try { return JSON.parse(String(x)) } catch { return null } }).filter(Boolean)
  return { startedAt: p.startedAt, price: p.price, count, total: count * p.price, paid: count === 0, history }
}

export async function markPaid(event: H3Event, tenantId: string, by: string) {
  const s = await billingSummary(event, tenantId)
  const now = new Date().toISOString()
  const rec: BillingHistory = { from: s.startedAt, to: now, count: s.count, price: s.price, total: s.total, paidAt: now, paidBy: by }
  await redisCommand(event, ['LPUSH', historyKey(tenantId), JSON.stringify(rec)])
  await redisCommand(event, ['LTRIM', historyKey(tenantId), 0, 59])
  await redisCommand(event, ['DEL', idsKey(tenantId)])
  await redisCommand(event, ['SET', periodKey(tenantId), JSON.stringify({ startedAt: now, price: s.price })])
  return rec
}

export async function setPrice(event: H3Event, tenantId: string, price: unknown) {
  const n = Math.round(Number(price))
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw createError({ statusCode: 400, statusMessage: 'سعر غير صالح' })
  const p = await getPeriod(event, tenantId)
  await redisCommand(event, ['SET', periodKey(tenantId), JSON.stringify({ ...p, price: n })])
  return n
}
