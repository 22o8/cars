import { randomUUID } from 'node:crypto'
import { redisCommand, setJson } from '../../utils/redis'
import { requirePage } from '../../utils/session'
import { assertUnifiedAvailable } from '../../utils/platform'
import { deviceForTenant } from '../../utils/devices'
import { jobKey, queueKey, recentKey, type UnifiedCloudJob } from '../../utils/unified'

export default defineEventHandler(async (event) => {
  const tenantId = (await requirePage(event, 'unified')).tenant.id
  await assertUnifiedAvailable(event)
  const deviceId = await deviceForTenant(event, tenantId)
  const id = randomUUID()
  const job: UnifiedCloudJob = {
    id,
    kind: 'test_navigation',
    status: 'pending',
    tenantId, deviceId,
    companyCode: '',
    companyName: 'اختبار الاتصال',
    serial: '',
    requestedAt: new Date().toISOString(),
    attempts: 0
  }
  await setJson(event, jobKey(id), job)
  await redisCommand(event, ['LPUSH', queueKey(job.deviceId), id])
  await redisCommand(event, ['LPUSH', recentKey(tenantId), id])
  await redisCommand(event, ['LTRIM', recentKey(tenantId), 0, 49])
  return { ok: true, job }
})
