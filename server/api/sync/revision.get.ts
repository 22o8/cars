import { getRevision } from '../../utils/sharedState'
import { requireSession } from '../../utils/session'
import { maybeCheckDelays } from '../../utils/delayAlerts'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const { tenant } = await requireSession(event)
  // فحص التأخير (مرة في الدقيقة لكل شركة) مع التحديث الدوري.
  await maybeCheckDelays(event, tenant.id)
  return { revision: await getRevision(event, tenant.id) }
})
