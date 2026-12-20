import { listTenants, listUsers, publicUser } from '../../../utils/accounts'
import { billingSummary } from '../../../utils/billing'
import { requireSystemAdmin } from '../../../utils/session'
import { PLATFORM_TENANT_ID } from '../../../utils/tenant'
// المحاسبة: لكل شركة تخليص مدراؤها، عدد المعاملات منذ آخر تسديد، السعر، والمجموع.
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  await requireSystemAdmin(event)
  const tenants = (await listTenants(event)).filter(t => t.id !== PLATFORM_TENANT_ID).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const rows = []
  for (const t of tenants) {
    const managers = (await listUsers(event, t.id)).map(publicUser).filter(u => u.role === 'tenant_admin' || u.role === 'system_admin').map(u => u.displayName)
    rows.push({ id: t.id, name: t.name, code: t.code, active: t.active, managers, ...(await billingSummary(event, t.id)) })
  }
  return { ok: true, tenants: rows }
})
