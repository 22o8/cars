import { getJson, redisCommand } from '../../../utils/redis'
import { requirePage } from '../../../utils/session'
import { jobKey, queueKey, recentIds, removeFromRecent, finalScreenshotKey, reviewScreenshotKey, type UnifiedCloudJob, getTenantJob } from '../../../utils/unified'

export default defineEventHandler(async (event) => {
  const tenantId = (await requirePage(event, 'unified')).tenant.id
  const ids = await recentIds(event, tenantId, 200, redisCommand)
  let deleted = 0
  for (const id of ids) {
    const job = await getTenantJob(event, tenantId, id)
    if (job) {
      await redisCommand(event, ['LREM', queueKey(job.deviceId), 0, id])
      const reviewIds = [job.review?.id, ...(job.reviewHistory || []).map(r=>r.id)].filter(Boolean) as string[]
      for (const rid of reviewIds) await redisCommand(event, ['DEL', reviewScreenshotKey(id, rid)])
      await redisCommand(event, ['DEL', finalScreenshotKey(id)])
    }
    await removeFromRecent(event, tenantId, id, redisCommand)
    if (job) await redisCommand(event, ['DEL', jobKey(id)])
    deleted++
  }
  return { ok: true, deleted, stopping: 0 }
})
