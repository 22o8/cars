import { getSharedState } from '../../utils/sharedState'
import { requireSession } from '../../utils/session'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const { tenant } = await requireSession(event)
  return getSharedState(event, tenant.id)
})
