import { getTransaction, upsertTransaction } from '../../../utils/sharedState'
import { requirePage, TRANSACTION_EDIT_PAGES } from '../../../utils/session'
import { notifyTransactionChange } from '../../../utils/txEvents'
import { countTransaction } from '../../../utils/billing'
export default defineEventHandler(async (event) => {
  const { tenant, user } = await requirePage(event, ...TRANSACTION_EDIT_PAGES)
  const tx = await readBody(event)
  if (!tx?.id) throw createError({ statusCode: 400, statusMessage: 'معرف المعاملة مطلوب' })
  tx.updatedAt = String(tx.updatedAt || new Date().toISOString())
  const before = await getTransaction(event, tenant.id, String(tx.id))
  await upsertTransaction(event, tenant.id, tx)
  if (!before) await countTransaction(event, tenant.id, tx)
  // الإشعار لا يمنع الحفظ؛ الأخطاء تُسجل فقط.
  await notifyTransactionChange(event, tenant.id, before, tx, user.id)
  return { ok: true, transaction: { ...tx, tenantId: tenant.id } }
})
