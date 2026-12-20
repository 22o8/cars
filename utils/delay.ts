// تأخير المعاملة في مرحلتها: يبدأ العدّ من آخر تقدم (إنشاء، إنجاز مرحلة، أو حل مشكلة).
// أول تنبيه بعد 30 دقيقة، ثم تتضاعف المدة: +ساعة، +ساعتان، +4 ساعات، ثم كل 4 ساعات كحد أقصى.
// أي إنجاز لمرحلة يعيد العدّ من الصفر. المعاملة المنتهية أو المتوقفة بمشكلة لا تُحسب متأخرة.

export const DELAY_STEPS_MIN = [30, 60, 120, 240]
export const DELAY_MAX_STEP_MIN = 240

/** الدقائق التي يُرسل عندها التنبيه رقم n (1 = الأول)، تراكمياً من آخر تقدم. */
export function alertAtMinutes(n: number) {
  let sum = 0
  for (let i = 0; i < n; i++) sum += DELAY_STEPS_MIN[i] ?? DELAY_MAX_STEP_MIN
  return sum
}

/** عدد التنبيهات التي استحقت حتى الآن. */
export function alertsDue(minutes: number) {
  let n = 0
  while (alertAtMinutes(n + 1) <= minutes && n < 1000) n++
  return n
}

interface StageLike { key: string; label: string; status: string; completedAt?: string; resolvedAt?: string }
interface TxLike { id?: string; createdAt?: string; deliveredAt?: string; stages?: StageLike[] }

export function lastProgressAt(t: TxLike) {
  let best = Date.parse(String(t.createdAt || '')) || 0
  for (const s of t.stages || []) for (const v of [s.completedAt, s.resolvedAt]) { const x = Date.parse(String(v || '')); if (x > best) best = x }
  return best
}

/** null إذا لا يوجد تأخير يُحسب. */
export function delayInfo(t: TxLike, now = Date.now()) {
  const stages = t.stages || []
  if (t.deliveredAt || !stages.length || stages.every(s => s.status === 'done')) return null
  if (stages.some(s => s.status === 'blocked')) return null
  const since = lastProgressAt(t)
  if (!since) return null
  const minutes = Math.floor((now - since) / 60000)
  const stage = stages.find(s => s.status !== 'done' && s.key !== 'created') || stages.find(s => s.status !== 'done')
  return { since, minutes, stageKey: stage?.key || '', stageLabel: stage?.label || '', late: minutes >= DELAY_STEPS_MIN[0]! }
}

export function formatDelay(minutes: number) {
  if (minutes < 60) return `${minutes} دقيقة`
  const h = Math.floor(minutes / 60), m = minutes % 60
  const hs = h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : `${h} ساعات`
  return m ? `${hs} و${m} دقيقة` : hs
}
