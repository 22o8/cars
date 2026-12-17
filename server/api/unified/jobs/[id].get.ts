import { getJson } from '../../../utils/redis'
import { requirePage } from '../../../utils/session'
import { jobKey, type UnifiedCloudJob, getTenantJob } from '../../../utils/unified'

export default defineEventHandler(async (event) => {
  const tenantId = (await requirePage(event, 'unified')).tenant.id
  const id = getRouterParam(event, 'id') || ''
  const job = await getTenantJob(event, tenantId, id)
  if (!job) throw createError({ statusCode: 404, statusMessage: 'الطلب غير موجود.' })
  return { ok: true, job }
})
