import { getJson, setJson } from '../../../../utils/redis'
import { requireAgent } from '../../../../utils/devices'
import { jobKey, type UnifiedCloudJob, jobTenant } from '../../../../utils/unified'

export default defineEventHandler(async (event) => {
  const { deviceId, tenantId } = await requireAgent(event)
  const id = getRouterParam(event, 'id') || ''
  const job = await getJson<UnifiedCloudJob>(event, jobKey(id))
  if (!job) return { ok: true, deleted: true }
  if (job.deviceId !== deviceId || jobTenant(job) !== tenantId) throw createError({ statusCode: 403, statusMessage: 'wrong device' })
  const body = await readBody(event)
  const reviewId = String(body?.reviewId || '')
  if (job.review?.id === reviewId) {
    job.review.resolvedAt = new Date().toISOString()
    await setJson(event, jobKey(id), job)
  }
  return { ok: true }
})
