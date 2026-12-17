import { saveDraft } from '../../utils/drafts'
import { requirePage } from '../../utils/session'
export default defineEventHandler(async (event) => {
  const { tenant, user } = await requirePage(event, 'transactions_new')
  const body = await readBody(event)
  const list = Array.isArray(body?.drafts) ? body.drafts.slice(0, 50) : [body]
  const drafts = []
  for (const d of list) drafts.push(await saveDraft(event, tenant.id, d, user.displayName))
  return { ok: true, drafts }
})
