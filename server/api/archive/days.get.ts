import { listDailyArchives } from '../../utils/archives'
import { requirePage } from '../../utils/session'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const { tenant } = await requirePage(event, 'archive')
  return { ok: true, archives: await listDailyArchives(event, tenant.id) }
})
