import { purgeTransactions } from '../../utils/archives'
import { requireManager } from '../../utils/session'
// تصفية الأرشيف لمدير شركة التخليص، وبكتابة كلمة "تصفية" للتأكيد.
export default defineEventHandler(async (event) => {
  const { tenant } = await requireManager(event)
  const body = await readBody(event)
  if (String(body?.confirm || '').trim() !== 'تصفية') throw createError({ statusCode: 400, statusMessage: 'اكتب كلمة تصفية للتأكيد' })
  return { ok: true, ...(await purgeTransactions(event, tenant.id)) }
})
