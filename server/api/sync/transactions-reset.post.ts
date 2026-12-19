import { resetTransactions } from '../../utils/sharedState'
import { requireManager } from '../../utils/session'
// حذف كل معاملات شركة التخليص الحالية فقط. لمدير شركة التخليص.
export default defineEventHandler(async (event) => {
  const { tenant } = await requireManager(event)
  const revision = await resetTransactions(event, tenant.id)
  return { ok: true, revision }
})
