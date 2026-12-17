import { getTenant, listUsers, publicUser } from '../../../utils/accounts'
import { requireSystemAdmin } from '../../../utils/session'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  await requireSystemAdmin(event)
  const tenantId = String(getQuery(event).tenantId || '')
  if (!await getTenant(event, tenantId)) throw createError({ statusCode: 404, statusMessage: 'شركة التخليص غير موجودة' })
  const users = (await listUsers(event, tenantId)).map(publicUser).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return { ok: true, users }
})
