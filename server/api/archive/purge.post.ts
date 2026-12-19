import { purgeTransactions } from '../../utils/archives'
import { requireSystemAdmin } from '../../utils/session'
// تصفية الأرشيف لمدير النظام فقط، وبكتابة كلمة "تصفية" للتأكيد.
export default defineEventHandler(async (event) => {
  const { tenant } = await requireSystemAdmin(event)
  const body = await readBody(event)
  if (String(body?.confirm || '').trim() !== 'تصفية') throw createError({ statusCode: 400, statusMessage: 'اكتب كلمة تصفية للتأكيد' })
  return { ok: true, ...(await purgeTransactions(event, tenant.id)) }
})
