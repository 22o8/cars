import { getAuthSession, sessionPayload } from '../../utils/session'
import { getPlatformSettings } from '../../utils/platform'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const session = await getAuthSession(event)
  if (!session) return { ok: true, authenticated: false }
  return { ok: true, authenticated: true, ...sessionPayload(session), platform: await getPlatformSettings(event) }
})
