import { getSharedState } from '../../utils/sharedState'
import { getFeeItems } from '../../utils/feeSettings'
import { requireSession } from '../../utils/session'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const { tenant } = await requireSession(event)
  // يضمن تطبيق ترحيل الحسابات (إن وُجد) قبل قراءة المعاملات.
  await getFeeItems(event, tenant.id).catch(() => {})
  return getSharedState(event, tenant.id)
})
