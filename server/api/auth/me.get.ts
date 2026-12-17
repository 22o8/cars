import { getAuthSession, sessionPayload } from '../../utils/session'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const session = await getAuthSession(event)
  if (!session) return { ok: true, authenticated: false }
  return { ok: true, authenticated: true, ...sessionPayload(session) }
})
