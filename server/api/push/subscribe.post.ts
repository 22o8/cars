import { saveSubscription, validSubscription } from '../../utils/push'
import { requireSession } from '../../utils/session'
export default defineEventHandler(async (event) => {
  const { tenant, user } = await requireSession(event)
  const body = await readBody(event)
  if (!validSubscription(body?.subscription)) throw createError({ statusCode: 400, statusMessage: 'اشتراك الإشعارات غير صالح' })
  await saveSubscription(event, tenant.id, user.id, body.subscription)
  return { ok: true }
})
