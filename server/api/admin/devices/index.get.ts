import { listDevices, publicDevice } from '../../../utils/devices'
import { requireSystemAdmin } from '../../../utils/session'
import { redisCommand } from '../../../utils/redis'
import { agentSeenKey } from '../../../utils/unified'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  await requireSystemAdmin(event)
  const cfg = useRuntimeConfig(event) as any
  const devices: any[] = (await listDevices(event)).map(publicDevice)
  if (cfg.agentDeviceId) devices.unshift({ deviceId: String(cfg.agentDeviceId), tenantId: 'default', name: 'الجهاز الحالي (إعداد Vercel)', active: true, createdAt: '', legacy: true })
  for (const d of devices) d.lastSeen = String(await redisCommand(event, ['GET', agentSeenKey(d.deviceId)]) || '')
  return { ok: true, devices }
})
