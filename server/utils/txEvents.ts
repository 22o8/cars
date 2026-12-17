import type { H3Event } from 'h3'
import { canSeePage, notifyTenant } from './push'

// أحداث المعاملة التي تستحق إشعاراً:
// 1) معاملة جديدة ← موظف الأسكودة (ومدير النظام).
// 2) اكتمال الأسكودة ← كل المخلّصين ومدير النظام.
const dir = (t: any) => t?.direction === 'export' ? 'تصدير' : 'استيراد'
const asyDone = (t: any) => Array.isArray(t?.stages) && t.stages.some((s: any) => s.key === 'asycuda' && s.status === 'done')

export async function notifyTransactionChange(event: H3Event, tenantId: string, before: any | null, after: any, actorId: string) {
  const company = String(after?.companyName || '').slice(0, 80)
  const tag = `co-${after?.companyId || 'x'}`
  if (!before) {
    return notifyTenant(event, tenantId, canSeePage('asycuda'), {
      title: 'معاملة جديدة للأسكودة', body: `${company} · ${dir(after)} · ${after?.vehicleNumber || ''}`.trim(), url: '/asycuda', tag: `new-${tag}`
    }, actorId)
  }
  if (!asyDone(before) && asyDone(after)) {
    return notifyTenant(event, tenantId, canSeePage('transactions'), {
      title: 'اكتملت الأسكودة', body: `${company} · ${after?.serial || ''} · ${dir(after)}`, url: `/transactions?company=${encodeURIComponent(after?.companyId || '')}`, tag: `asy-${tag}`
    }, actorId)
  }
  return 0
}
