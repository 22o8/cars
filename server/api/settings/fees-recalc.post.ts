import { getFeeItems } from '../../utils/feeSettings'
import { getSharedState, upsertTransaction } from '../../utils/sharedState'
import { requireManager } from '../../utils/session'
import { baghdadDay } from '../../utils/archiveReport'
import { computeFees } from '../../../utils/fees'
// إعادة حساب رسوم معاملات يوم (الافتراضي اليوم) حسب إعدادات الحسابات الحالية. للمدير فقط.
// البنود الاختيارية المعلّمة سابقاً للمعاملة تبقى معلّمة.
export default defineEventHandler(async (event) => {
  const { tenant } = await requireManager(event)
  const body = await readBody(event)
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.day || '')) ? String(body.day) : baghdadDay()
  const [state, items] = await Promise.all([getSharedState(event, tenant.id), getFeeItems(event, tenant.id)])
  const optional = new Set(items.filter(i => i.mode === 'optional').map(i => i.id))
  let changed = 0
  for (const t of state.transactions) {
    if (baghdadDay(t.createdAt) !== day) continue
    const chosen = (Array.isArray(t.fees) ? t.fees : []).map((f: any) => f.id).filter((id: string) => optional.has(id))
    t.fees = computeFees(items, t.direction === 'export' ? 'export' : 'import', chosen)
    t.updatedAt = new Date().toISOString()
    await upsertTransaction(event, tenant.id, t); changed++
  }
  return { ok: true, day, changed }
})
