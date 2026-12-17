import { removeSubscription } from '../../utils/push'
import { requireSession } from '../../utils/session'
export default defineEventHandler(async (event) => {
  const { tenant } = await requireSession(event)
  const body = await readBody(event)
  if (body?.endpoint) await removeSubscription(event, tenant.id, String(body.endpoint))
  return { ok: true }
})
