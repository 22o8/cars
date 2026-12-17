import { upsertTransaction } from '../../../utils/sharedState'
import { requirePage, TRANSACTION_EDIT_PAGES } from '../../../utils/session'
export default defineEventHandler(async (event) => {
  const { tenant } = await requirePage(event, ...TRANSACTION_EDIT_PAGES)
  const tx = await readBody(event)
  if (!tx?.id) throw createError({ statusCode: 400, statusMessage: 'معرف المعاملة مطلوب' })
  tx.updatedAt = String(tx.updatedAt || new Date().toISOString())
  await upsertTransaction(event, tenant.id, tx)
  return { ok: true, transaction: { ...tx, tenantId: tenant.id } }
})
