import { getJson, redisCommand, setJson } from '../../../utils/redis'
import { requirePage } from '../../../utils/session'
import { jobKey, queueKey, recentIds, type UnifiedCloudJob, getTenantJob } from '../../../utils/unified'

export default defineEventHandler(async (event) => {
  const tenantId = (await requirePage(event, 'unified')).tenant.id
  const ids = await recentIds(event, tenantId, 100, redisCommand)
  let stopped = 0
  for (const id of ids) {
    const job = await getTenantJob(event, tenantId, id)
    if (!job || !['pending', 'processing', 'needs_review', 'cancelling'].includes(job.status)) continue
    job.status = 'cancelled'
    job.cancelRequested = true
    job.cancelRequestedAt = new Date().toISOString()
    job.finishedAt = job.cancelRequestedAt
    job.statusCode = 'cancelled_by_user'
    job.message = 'تم إيقاف الطلب بواسطة المستخدم.'
    job.error = ''
    await redisCommand(event, ['LREM', queueKey(job.deviceId), 0, id])
    await setJson(event, jobKey(id), job)
    stopped++
  }
  return { ok: true, stopped }
})
