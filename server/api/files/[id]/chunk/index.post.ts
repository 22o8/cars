import { redisCommand } from '../../../../utils/redis'
import { assertFileId, cloudFileChunkKey } from '../../../../utils/cloudFiles'
import { requirePage, TRANSACTION_EDIT_PAGES } from '../../../../utils/session'
export default defineEventHandler(async (event) => {
  const { tenant } = await requirePage(event, ...TRANSACTION_EDIT_PAGES)
  const id = assertFileId(String(getRouterParam(event, 'id') || ''))
  const body = await readBody(event)
  const index = Number(body?.index)
  const data = String(body?.data || '')
  if (!Number.isInteger(index) || index < 0 || index > 399 || data.length > 500_000) throw createError({ statusCode: 400, statusMessage: 'جزء الملف غير صالح' })
  await redisCommand(event, ['SET', cloudFileChunkKey(tenant.id, id, index), data])
  return { ok: true }
})
