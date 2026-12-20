import { requirePage } from '../utils/session'
import { learnFixes } from '../utils/scanFix'
// يحفظ تصحيحات الموظف لقراءة السكنر حتى تُطبق تلقائياً في المرات القادمة.
export default defineEventHandler(async (event) => {
  const { tenant } = await requirePage(event, 'transactions_new')
  const body = await readBody(event)
  return { ok: true, saved: await learnFixes(event, tenant.id, body?.items) }
})
