import { assertFileId, readFileMeta } from '../../../utils/cloudFiles'
import { requireSession } from '../../../utils/session'
export default defineEventHandler(async (event) => {
  const { tenant } = await requireSession(event)
  const id = assertFileId(String(getRouterParam(event, 'id') || ''))
  const raw = await readFileMeta(event, tenant.id, id)
  if (!raw) throw createError({ statusCode: 404, statusMessage: 'الملف غير موجود سحابياً' })
  try { return JSON.parse(String(raw)) } catch { throw createError({ statusCode: 500, statusMessage: 'بيانات الملف تالفة' }) }
})
