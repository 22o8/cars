import { getVapid } from '../../utils/push'
import { requireSession } from '../../utils/session'
export default defineEventHandler(async (event) => {
  await requireSession(event)
  return { ok: true, publicKey: (await getVapid(event)).publicKey }
})
