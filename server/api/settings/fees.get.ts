import { getFeeItems } from '../../utils/feeSettings'
import { requireSession } from '../../utils/session'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const { tenant } = await requireSession(event)
  return { ok: true, items: await getFeeItems(event, tenant.id) }
})
