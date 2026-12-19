import { listTenants, listUsers, publicUser } from '../../utils/accounts'
import { listDevices } from '../../utils/devices'
import { getPlatformSettings } from '../../utils/platform'
import { requireSystemAdmin } from '../../utils/session'
import { PLATFORM_TENANT_ID, tenantKeys } from '../../utils/tenant'
import { redisCommand } from '../../utils/redis'

// لوحة إدارة مالك النظام: كل شركات التخليص ومدراؤها وأعداد الموظفين والمعاملات والأجهزة.
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  await requireSystemAdmin(event)
  const cfg = useRuntimeConfig(event) as any
  const devices = await listDevices(event)
  const all = await listTenants(event)
  const platform = all.find(t => t.id === PLATFORM_TENANT_ID) || null
  const tenants = all.filter(t => t.id !== PLATFORM_TENANT_ID).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const rows = []
  for (const t of tenants) {
    const users = (await listUsers(event, t.id)).map(publicUser)
    const txRaw = await redisCommand(event, ['HGETALL', tenantKeys(t.id).transactions])
    const txCount = Array.isArray(txRaw) ? txRaw.length / 2 : Object.keys(txRaw || {}).length
    rows.push({
      ...t,
      managers: users.filter(u => u.role === 'tenant_admin' || u.role === 'system_admin'),
      employees: users.filter(u => u.role === 'employee').length,
      transactions: txCount,
      devices: devices.filter(d => d.tenantId === t.id).length + (t.id === 'default' && cfg.agentDeviceId ? 1 : 0)
    })
  }
  return { ok: true, tenants: rows, settings: await getPlatformSettings(event), platformAccount: platform ? { code: platform.code } : null }
})
