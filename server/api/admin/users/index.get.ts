import { getTenant, listUsers, publicUser } from '../../../utils/accounts'
import { requireManager } from '../../../utils/session'
// مدير شركة التخليص يرى موظفي شركته فقط؛ مالك النظام يختار أي شركة.
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const session = await requireManager(event)
  const asked = String(getQuery(event).tenantId || '')
  const tenantId = session.user.role === 'system_admin' && asked ? asked : session.tenant.id
  if (!await getTenant(event, tenantId)) throw createError({ statusCode: 404, statusMessage: 'شركة التخليص غير موجودة' })
  const users = (await listUsers(event, tenantId)).map(publicUser).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return { ok: true, users }
})
