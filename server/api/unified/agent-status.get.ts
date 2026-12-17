import { redisCommand } from '../../utils/redis'
import { requirePage } from '../../utils/session'
import { deviceForTenant } from '../../utils/devices'
import { agentSeenKey } from '../../utils/unified'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
  setHeader(event, 'Pragma', 'no-cache')
  setHeader(event, 'Expires', '0')
  const tenantId = (await requirePage(event, 'unified')).tenant.id
  const deviceId = await deviceForTenant(event, tenantId)
  const raw = await redisCommand(event, ['GET', agentSeenKey(deviceId)])
  const metaRaw = await redisCommand(event, ['GET', `${agentSeenKey(deviceId)}:meta`])
  const lastSeen = raw ? String(raw) : ''
  const age = lastSeen ? Date.now() - new Date(lastSeen).getTime() : Number.POSITIVE_INFINITY
  const online = Number.isFinite(age) && age >= 0 && age < 45000
  let meta:any = {}
  try { meta = metaRaw ? JSON.parse(String(metaRaw)) : {} } catch {}
  return { ok: true, deviceId, lastSeen, online, state: online ? 'ONLINE' : 'OFFLINE', version: meta.version || '', capabilities: meta.capabilities || [] }
})
