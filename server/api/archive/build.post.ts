import { buildDailyArchive } from '../../utils/archives'
import { baghdadDay } from '../../utils/archiveReport'
import { requirePage } from '../../utils/session'
// إنشاء/تحديث أرشيف يوم معين الآن (الافتراضي اليوم).
export default defineEventHandler(async (event) => {
  const { tenant, user } = await requirePage(event, 'archive')
  const body = await readBody(event)
  return { ok: true, archive: await buildDailyArchive(event, tenant.id, String(body?.day || baghdadDay()), false, user, body?.withDocs !== false) }
})
