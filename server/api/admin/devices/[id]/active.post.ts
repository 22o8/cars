import { publicDevice, setDeviceActive } from '../../../../utils/devices'
import { requireSystemAdmin } from '../../../../utils/session'
export default defineEventHandler(async (event) => {
  await requireSystemAdmin(event)
  const body = await readBody(event)
  const device = await setDeviceActive(event, String(getRouterParam(event, 'id') || ''), body?.active === true)
  return { ok: true, device: publicDevice(device) }
})
