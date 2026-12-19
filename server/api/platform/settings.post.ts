import { savePlatformSettings } from '../../utils/platform'
import { requireSystemAdmin } from '../../utils/session'
export default defineEventHandler(async (event) => {
  await requireSystemAdmin(event)
  const body = await readBody(event)
  return { ok: true, settings: await savePlatformSettings(event, { unifiedMaintenance: body?.unifiedMaintenance }) }
})
