import { getSharedState, upsertCompany, upsertTransaction } from '../../utils/sharedState'
import { requirePage, TRANSACTION_EDIT_PAGES, hasPage } from '../../utils/session'
// يرفع ما في ذاكرة المتصفح لشركة الجلسة فقط، ولا يكتب فوق بيانات موجودة (HSETNX).
export default defineEventHandler(async (event) => {
  const { tenant, user } = await requirePage(event, ...TRANSACTION_EDIT_PAGES, 'companies')
  const body = await readBody(event)
  const companies = hasPage(user, 'companies') && Array.isArray(body?.companies) ? body.companies.slice(0, 1000) : []
  const canTx = TRANSACTION_EDIT_PAGES.some(p => hasPage(user, p))
  const transactions = canTx && Array.isArray(body?.transactions) ? body.transactions.slice(0, 5000) : []
  for (const company of companies) await upsertCompany(event, tenant.id, company, true)
  for (const tx of transactions) await upsertTransaction(event, tenant.id, tx, true)
  return { ok: true, ...(await getSharedState(event, tenant.id)) }
})
