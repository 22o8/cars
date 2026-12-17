import { deleteCompany } from '../../../utils/sharedState'
import { requireSystemAdmin } from '../../../utils/session'
export default defineEventHandler(async (event) => {
  const { tenant } = await requireSystemAdmin(event)
  const id = String(getRouterParam(event, 'id') || '')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'معرف الشركة مطلوب' })
  const revision = await deleteCompany(event, tenant.id, id)
  return { ok: true, revision }
})
