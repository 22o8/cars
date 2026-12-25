import { wipeArchiveEverything } from '../../utils/archives'
import { requireManager } from '../../utils/session'
// حذف كل شيء في الأرشفة حرفياً. للمدير فقط، وبإدخال الرمز 127001 للتأكيد.
export default defineEventHandler(async (event) => {
  const { tenant } = await requireManager(event)
  const body = await readBody(event)
  if (String(body?.code || '').trim() !== '127001') throw createError({ statusCode: 400, statusMessage: 'الرمز غير صحيح' })
  return { ok: true, ...(await wipeArchiveEverything(event, tenant.id)) }
})
