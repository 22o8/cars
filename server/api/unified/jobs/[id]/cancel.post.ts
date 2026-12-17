import { getJson, redisCommand, setJson } from '../../../../utils/redis'
import { requirePage } from '../../../../utils/session'
import { jobKey, queueKey, type UnifiedCloudJob, getTenantJob } from '../../../../utils/unified'

export default defineEventHandler(async (event) => {
  const tenantId = (await requirePage(event, 'unified')).tenant.id
  const id = getRouterParam(event, 'id') || ''
  const job = await getTenantJob(event, tenantId, id)
  if (!job) throw createError({ statusCode: 404, statusMessage: 'الطلب غير موجود.' })

  if (['pending', 'processing', 'needs_review', 'cancelling'].includes(job.status)) {
    job.status = 'cancelled'
    job.cancelRequested = true
    job.cancelRequestedAt = new Date().toISOString()
    job.finishedAt = job.cancelRequestedAt
    job.statusCode = 'cancelled_by_user'
    job.message = 'تم إيقاف الطلب بواسطة المستخدم.'
    job.error = ''
    await redisCommand(event, ['LREM', queueKey(job.deviceId), 0, id])
    await setJson(event, jobKey(id), job)
  }
  return { ok: true, job }
})
