import { deleteDraft } from '../../utils/drafts'
import { requireManager } from '../../utils/session'
// حذف المسودة بعد إنشاء معاملتها أو رفضها. مراجعة المسودات لمدير شركة التخليص.
export default defineEventHandler(async (event) => {
  const { tenant } = await requireManager(event)
  return { ok: true, deleted: await deleteDraft(event, tenant.id, String(getRouterParam(event, 'id') || '')) }
})
