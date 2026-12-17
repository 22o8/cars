import { createUser, publicUser } from '../../../utils/accounts'
import { requireSystemAdmin } from '../../../utils/session'
// مدير النظام وحده ينشئ الموظفين. الدور دائماً موظف؛ مدير النظام يُنشأ بالتهيئة فقط.
export default defineEventHandler(async (event) => {
  await requireSystemAdmin(event)
  const body = await readBody(event)
  const user = await createUser(event, {
    tenantId: String(body?.tenantId || ''), username: String(body?.username || ''), displayName: String(body?.displayName || ''),
    password: String(body?.password || ''), role: 'employee', pages: body?.pages
  })
  return { ok: true, user: publicUser(user) }
})
