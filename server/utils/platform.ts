import type { H3Event } from 'h3'
import { redisCommand } from './redis'

// إعدادات المنصة يتحكم بها مالك النظام من لوحة الإدارة.
export interface PlatformSettings { unifiedMaintenance: boolean }
const KEY = 'tarabil:v2:platform:settings'
// صفحة رقم الإجراء الموحد تحت الصيانة افتراضياً حتى يعيد المالك تفعيلها.
const DEFAULTS: PlatformSettings = { unifiedMaintenance: true }

export async function getPlatformSettings(event: H3Event): Promise<PlatformSettings> {
  const raw = await redisCommand(event, ['GET', KEY])
  try { return { ...DEFAULTS, ...(raw ? JSON.parse(String(raw)) : {}) } } catch { return { ...DEFAULTS } }
}

export async function savePlatformSettings(event: H3Event, patch: Partial<PlatformSettings>) {
  const next = { ...(await getPlatformSettings(event)) }
  if (typeof patch.unifiedMaintenance === 'boolean') next.unifiedMaintenance = patch.unifiedMaintenance
  await redisCommand(event, ['SET', KEY, JSON.stringify(next)])
  return next
}

export async function assertUnifiedAvailable(event: H3Event) {
  if ((await getPlatformSettings(event)).unifiedMaintenance) throw createError({ statusCode: 503, statusMessage: 'صفحة رقم الإجراء الموحد تحت الصيانة مؤقتاً' })
}
