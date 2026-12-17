import { assertFileId, readFileChunk } from '../../../../utils/cloudFiles'
import { requireSession } from '../../../../utils/session'
export default defineEventHandler(async (event) => {
  const { tenant } = await requireSession(event)
  const id = assertFileId(String(getRouterParam(event, 'id') || ''))
  const index = Number(getRouterParam(event, 'index'))
  if (!Number.isInteger(index) || index < 0) throw createError({ statusCode: 400, statusMessage: 'طلب غير صالح' })
  const data = await readFileChunk(event, tenant.id, id, index)
  if (data == null) throw createError({ statusCode: 404, statusMessage: 'جزء الملف غير موجود' })
  return { data: String(data) }
})
