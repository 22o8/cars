import { getPlatformSettings } from '../../utils/platform'
import { requireSession } from '../../utils/session'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  await requireSession(event)
  return { ok: true, settings: await getPlatformSettings(event) }
})
