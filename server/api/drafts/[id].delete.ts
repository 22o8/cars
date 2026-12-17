import { deleteDraft } from '../../utils/drafts'
import { requireSystemAdmin } from '../../utils/session'
// حذف المسودة بعد إنشاء معاملتها أو رفضها. مراجعة المسودات لمدير النظام.
export default defineEventHandler(async (event) => {
  const { tenant } = await requireSystemAdmin(event)
  return { ok: true, deleted: await deleteDraft(event, tenant.id, String(getRouterParam(event, 'id') || '')) }
})
