import { resetTransactions } from '../../utils/sharedState'
import { requireSystemAdmin } from '../../utils/session'
// حذف كل معاملات شركة التخليص الحالية فقط. لمدير النظام فقط.
export default defineEventHandler(async (event) => {
  const { tenant } = await requireSystemAdmin(event)
  const revision = await resetTransactions(event, tenant.id)
  return { ok: true, revision }
})
