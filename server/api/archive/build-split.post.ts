import { buildSplitSelection } from '../../utils/archives'
import { baghdadDay } from '../../utils/archiveReport'
import { requirePage } from '../../utils/session'
// تنزيل مخصّص: PDF للمعاملات المحددة من اليوم وPDF آخر للباقي.
export default defineEventHandler(async (event) => {
  const { tenant, user } = await requirePage(event, 'archive')
  const body = await readBody(event)
  const ids = Array.isArray(body?.ids) ? body.ids.map(String) : []
  return { ok: true, split: await buildSplitSelection(event, tenant.id, String(body?.day || baghdadDay()), ids, user, body?.withDocs !== false) }
})
