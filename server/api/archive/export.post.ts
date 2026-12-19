import { buildExportByDay } from '../../utils/archives'
import { requirePage } from '../../utils/session'
export default defineEventHandler(async (event) => {
  const { tenant, user } = await requirePage(event, 'archive')
  const body = await readBody(event)
  const d = (v: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : ''
  return { ok: true, export: await buildExportByDay(event, tenant.id, d(body?.from), d(body?.to), user, body?.withDocs !== false) }
})
