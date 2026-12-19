import { deleteDayArchives } from '../../utils/archives'
import { baghdadDay } from '../../utils/archiveReport'
import { requireManager } from '../../utils/session'
// حذف أرشيف يوم (الافتراضي اليوم) من السحابة. للمدير فقط.
export default defineEventHandler(async (event) => {
  const { tenant } = await requireManager(event)
  const body = await readBody(event)
  return { ok: true, ...(await deleteDayArchives(event, tenant.id, String(body?.day || baghdadDay()))) }
})
