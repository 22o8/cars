import { listTenants } from '../../../utils/accounts'
import { requireSystemAdmin } from '../../../utils/session'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  await requireSystemAdmin(event)
  const tenants = (await listTenants(event)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return { ok: true, tenants }
})
