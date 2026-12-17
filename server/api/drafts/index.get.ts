import { listDrafts } from '../../utils/drafts'
import { requirePage } from '../../utils/session'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const { tenant } = await requirePage(event, 'transactions_new')
  return { ok: true, drafts: await listDrafts(event, tenant.id) }
})
