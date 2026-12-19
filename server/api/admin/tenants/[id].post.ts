import { updateTenant } from '../../../utils/accounts'
import { requireSystemAdmin } from '../../../utils/session'
export default defineEventHandler(async (event) => {
  const session = await requireSystemAdmin(event)
  const id = String(getRouterParam(event, 'id') || '')
  const body = await readBody(event)
  if (body?.active === false && id === session.tenant.id) throw createError({ statusCode: 409, statusMessage: 'لا يمكن تعطيل شركة التخليص التي يتبع لها مدير النظام' })
  const tenant = await updateTenant(event, id, { name: body?.name, code: body?.code, active: typeof body?.active === 'boolean' ? body.active : undefined })
  return { ok: true, tenant }
})
