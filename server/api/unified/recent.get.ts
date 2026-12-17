import { getJson, redisCommand } from '../../utils/redis'
import { requirePage } from '../../utils/session'
import { recentIds, type UnifiedCloudJob, getTenantJob } from '../../utils/unified'

export default defineEventHandler(async (event) => {
  const tenantId = (await requirePage(event, 'unified')).tenant.id
  const ids = await recentIds(event, tenantId, 30, redisCommand)
  const jobs: UnifiedCloudJob[] = []
  for (const id of ids) {
    const job = await getTenantJob(event, tenantId, id)
    if (job) {
      if (!job.kind) job.kind = job.companyCode ? 'execute' : 'test'
      jobs.push(job)
    }
  }
  return { ok: true, jobs }
})
