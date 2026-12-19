import { createUser, publicUser } from '../../../utils/accounts'
import { requireManager } from '../../../utils/session'
// مالك النظام ينشئ مدراء شركات التخليص وموظفيها في أي شركة.
// مدير الشركة ينشئ موظفين في شركته فقط. مالك النظام لا يُنشأ إلا بالتهيئة.
export default defineEventHandler(async (event) => {
  const session = await requireManager(event)
  const owner = session.user.role === 'system_admin'
  const body = await readBody(event)
  const tenantId = owner && body?.tenantId ? String(body.tenantId) : session.tenant.id
  const role = owner && body?.role === 'tenant_admin' ? 'tenant_admin' : 'employee'
  const user = await createUser(event, {
    tenantId, username: String(body?.username || ''), displayName: String(body?.displayName || ''),
    password: String(body?.password || ''), role, pages: body?.pages
  })
  return { ok: true, user: publicUser(user) }
})
