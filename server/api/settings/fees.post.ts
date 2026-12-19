import { saveFeeItems } from '../../utils/feeSettings'
import { requireManager } from '../../utils/session'
// الأسعار الجديدة تُطبق على المعاملات الجديدة فقط؛ كل معاملة تحفظ رسومها وقت إنشائها.
export default defineEventHandler(async (event) => {
  const { tenant } = await requireManager(event)
  const body = await readBody(event)
  return { ok: true, items: await saveFeeItems(event, tenant.id, body?.items) }
})
