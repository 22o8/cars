import { listTenants } from '../../../utils/accounts'
import { requireSystemAdmin } from '../../../utils/session'
import { PLATFORM_TENANT_ID } from '../../../utils/tenant'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  await requireSystemAdmin(event)
  const tenants = (await listTenants(event)).filter(t => t.id !== PLATFORM_TENANT_ID).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return { ok: true, tenants }
})
