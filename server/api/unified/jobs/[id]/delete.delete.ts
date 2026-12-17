import { getJson, redisCommand } from '../../../../utils/redis'
import { requirePage } from '../../../../utils/session'
import { jobKey, queueKey, removeFromRecent, finalScreenshotKey, reviewScreenshotKey, type UnifiedCloudJob, getTenantJob } from '../../../../utils/unified'

export default defineEventHandler(async (event) => {
  const tenantId = (await requirePage(event, 'unified')).tenant.id
  const id = getRouterParam(event, 'id') || ''
  const job = await getTenantJob(event, tenantId, id)
  if (job) {
    await redisCommand(event, ['LREM', queueKey(job.deviceId), 0, id])
    const reviewIds = [job.review?.id, ...(job.reviewHistory || []).map(r=>r.id)].filter(Boolean) as string[]
    for (const rid of reviewIds) await redisCommand(event, ['DEL', reviewScreenshotKey(id, rid)])
    await redisCommand(event, ['DEL', finalScreenshotKey(id)])
  }
  await removeFromRecent(event, tenantId, id, redisCommand)
  // لا نحذف مفتاح طلب لا يخص شركة الجلسة.
  if (job) await redisCommand(event, ['DEL', jobKey(id)])
  // A running agent polls the control endpoint; a missing job is an explicit cancel signal.
  return { ok: true, deleted: true }
})
