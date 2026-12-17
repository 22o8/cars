import type { H3Event } from 'h3'
import { getJson } from './redis'
import { DEFAULT_TENANT_ID, LEGACY_KEYS, tenantKeys } from './tenant'

export type UnifiedJobStatus = 'pending' | 'processing' | 'needs_review' | 'cancelling' | 'done' | 'failed' | 'cancelled'
export type UnifiedJobKind = 'execute' | 'test' | 'test_navigation' | 'close_asycuda'
export type ReviewDecision = 'dismiss_and_resume' | 'keep_and_stop' | 'resume' | 'stop' | 'finalize_and_complete'

export interface UnifiedReview {
  id: string
  state: string
  title: string
  message: string
  createdAt: string
  screenshotMime?: string
  screenshotAvailable?: boolean
  metadata?: Record<string, any>
  decision?: ReviewDecision
  decisionAt?: string
  resolvedAt?: string
}

export interface UnifiedCloudJob {
  id: string
  /** شركة التخليص صاحبة الطلب. الطلبات القديمة بلا قيمة تعود للشركة الافتراضية. */
  tenantId?: string
  kind: UnifiedJobKind
  status: UnifiedJobStatus
  deviceId: string
  batchId?: string
  vehicleCount?: number
  vehicleIndex?: number
  companyCode: string
  companyName?: string
  serial?: string
  requestedAt: string
  startedAt?: string
  finishedAt?: string
  unifiedProcedureNo?: string
  screenshotTaken?: boolean
  screenshotName?: string
  screenshotMime?: string
  screenshotAvailable?: boolean
  statusCode?: string
  message?: string
  error?: string
  attempts: number
  cancelRequested?: boolean
  cancelRequestedAt?: string
  deleteAfterCancel?: boolean
  review?: UnifiedReview
  reviewHistory?: UnifiedReview[]
  completionRecovery?: { previousStatusCode: string; reviewId: string; recoveredAt: string }
}

export const queueKey = (deviceId: string) => `tarabil:unified:queue:${deviceId}`
export const jobKey = (id: string) => `tarabil:unified:job:${id}`
export const agentSeenKey = (deviceId: string) => `tarabil:agent:lastseen:${deviceId}`
export const finalScreenshotKey = (jobId: string) => `tarabil:unified:final-shot:${jobId}`
export const reviewScreenshotKey = (jobId: string, reviewId: string) => `tarabil:unified:review-shot:${jobId}:${reviewId}`

/** قائمة آخر الطلبات لشركة التخليص. */
export const recentKey = (tenantId: string) => tenantKeys(tenantId).unifiedRecent
export const jobTenant = (job: UnifiedCloudJob) => job.tenantId || DEFAULT_TENANT_ID

/** يقرأ طلباً ويتأكد أنه لشركة الجلسة؛ طلب شركة أخرى يُعامل كغير موجود. */
export async function getTenantJob(event: H3Event, tenantId: string, id: string) {
  const job = await getJson<UnifiedCloudJob>(event, jobKey(id))
  return job && jobTenant(job) === tenantId ? job : null
}

/** معرفات آخر الطلبات؛ الشركة الافتراضية ترى أيضاً القائمة القديمة قبل v2. */
export async function recentIds(event: H3Event, tenantId: string, count: number, redis: (e: H3Event, c: (string|number)[]) => Promise<any>) {
  const ids = ((await redis(event, ['LRANGE', recentKey(tenantId), 0, count - 1])) || []) as string[]
  if (tenantId !== DEFAULT_TENANT_ID) return ids
  const legacy = ((await redis(event, ['LRANGE', LEGACY_KEYS.unifiedRecent, 0, count - 1])) || []) as string[]
  return [...new Set([...ids, ...legacy])].slice(0, count)
}

/** إزالة طلب من قائمة الطلبات الأخيرة (ومن القائمة القديمة للشركة الافتراضية). */
export async function removeFromRecent(event: H3Event, tenantId: string, id: string, redis: (e: H3Event, c: (string|number)[]) => Promise<any>) {
  await redis(event, ['LREM', recentKey(tenantId), 0, id])
  if (tenantId === DEFAULT_TENANT_ID) await redis(event, ['LREM', LEGACY_KEYS.unifiedRecent, 0, id])
}
