import { getTenant } from '../../../utils/accounts'
import { billingSummary, markPaid, setPrice } from '../../../utils/billing'
import { requireSystemAdmin } from '../../../utils/session'
import { PLATFORM_TENANT_ID } from '../../../utils/tenant'
// action: 'paid' (تم التسديد ويبدأ العدّ من الصفر) أو 'price' (تغيير سعر المعاملة).
export default defineEventHandler(async (event) => {
  const { user } = await requireSystemAdmin(event)
  const id = String(getRouterParam(event, 'id') || '')
  if (id === PLATFORM_TENANT_ID || !(await getTenant(event, id).catch(() => null))) throw createError({ statusCode: 404, statusMessage: 'شركة التخليص غير موجودة' })
  const body = await readBody(event)
  if (body?.action === 'paid') await markPaid(event, id, user.displayName || user.username)
  else if (body?.action === 'price') await setPrice(event, id, body?.price)
  else throw createError({ statusCode: 400, statusMessage: 'عملية غير معروفة' })
  return { ok: true, billing: await billingSummary(event, id) }
})
