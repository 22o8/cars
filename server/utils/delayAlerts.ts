import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { assertTenantId, PLATFORM_TENANT_ID } from './tenant'
import { getSharedState } from './sharedState'
import { notifyTenant } from './push'
import { alertsDue, delayInfo, formatDelay } from '../../utils/delay'

// فحص المعاملات المتأخرة وإرسال تنبيه للمدير. يعمل مرة في الدقيقة لكل شركة تخليص
// (يُستدعى أثناء التحديث الدوري للموقع، فلا يحتاج Cron).
const lockKey = (t: string) => `tarabil:t:${assertTenantId(t)}:delay:lock`
const stateKey = (t: string) => `tarabil:t:${assertTenantId(t)}:delay`

export async function maybeCheckDelays(event: H3Event, tenantId: string) {
  if (tenantId === PLATFORM_TENANT_ID) return 0
  const got = await redisCommand(event, ['SET', lockKey(tenantId), '1', 'NX', 'EX', 60]).catch(() => null)
  if (!got) return 0
  return checkDelays(event, tenantId).catch(e => { console.warn('[delay] check failed', e); return 0 })
}

export async function checkDelays(event: H3Event, tenantId: string, now = Date.now()) {
  const [state, raw] = await Promise.all([getSharedState(event, tenantId), redisCommand(event, ['HGETALL', stateKey(tenantId)])])
  const saved = new Map<string, { since: number; level: number }>()
  const pairs: [string, string][] = Array.isArray(raw) ? Array.from({ length: Math.floor(raw.length / 2) }, (_, i) => [String(raw[2 * i]), String(raw[2 * i + 1])]) : Object.entries(raw || {}).map(([k, v]) => [k, String(v)])
  for (const [k, v] of pairs) { try { saved.set(k, JSON.parse(v)) } catch {} }
  const alive = new Set<string>()
  let sent = 0
  for (const t of state.transactions) {
    const info = delayInfo(t, now)
    if (!info) continue
    alive.add(t.id)
    const prev = saved.get(t.id)
    const level = prev && prev.since === info.since ? prev.level : 0
    const due = alertsDue(info.minutes)
    if (due <= level) { if (!prev || prev.since !== info.since) await redisCommand(event, ['HSET', stateKey(tenantId), t.id, JSON.stringify({ since: info.since, level })]); continue }
    // تنبيه واحد فقط حتى لو فات أكثر من موعد (مثلاً بعد توقف طويل).
    await redisCommand(event, ['HSET', stateKey(tenantId), t.id, JSON.stringify({ since: info.since, level: due })])
    await notifyTenant(event, tenantId, u => u.role === 'tenant_admin' || u.role === 'system_admin', {
      title: `تنبيه: معاملة متأخرة ${formatDelay(info.minutes)}`,
      body: `${t.serial || ''} · ${String(t.companyName || '').slice(0, 60)} · ${t.vehicleNumber || ''}\nمتأخرة ${formatDelay(info.minutes)} في مرحلة: ${info.stageLabel}`,
      url: `/transactions/${encodeURIComponent(t.id)}`, tag: `late-${t.id}`
    })
    sent++
  }
  // تنظيف حالات المعاملات المنتهية أو المحذوفة.
  for (const k of saved.keys()) if (!alive.has(k)) await redisCommand(event, ['HDEL', stateKey(tenantId), k])
  return sent
}
