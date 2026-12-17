import type { H3Event } from 'h3'
import { randomBytes } from 'node:crypto'
import { redisCommand } from './redis'
import { ACCOUNT_KEYS, DEFAULT_TENANT_ID, assertTenantId } from './tenant'
import { hashToken, newToken, safeEqual } from './password'

// كل جهاز Agent مرتبط بشركة تخليص واحدة.
// الجهاز القديم (TARABIL_AGENT_DEVICE_ID/TOKEN في Vercel) يبقى جهاز الشركة الافتراضية دون تغيير في Agent.

export interface AgentDevice { deviceId: string; tenantId: string; name: string; tokenHash: string; active: boolean; createdAt: string }
export interface AgentIdentity { deviceId: string; tenantId: string }

const DEVICE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,63}$/

function decodeHash(raw: any): Record<string, string> {
  if (!raw) return {}
  if (Array.isArray(raw)) { const o: Record<string, string> = {}; for (let i = 0; i + 1 < raw.length; i += 2) o[String(raw[i])] = String(raw[i + 1]); return o }
  if (typeof raw === 'object') return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, String(v)]))
  return {}
}

function legacyDevice(event: H3Event) {
  const cfg = useRuntimeConfig(event) as any
  return { id: String(cfg.agentDeviceId || ''), token: String(cfg.agentDeviceToken || '') }
}

export async function getDevice(event: H3Event, deviceId: string) {
  const raw = await redisCommand(event, ['HGET', ACCOUNT_KEYS.devices, deviceId])
  try { return raw ? JSON.parse(String(raw)) as AgentDevice : null } catch { return null }
}

export async function listDevices(event: H3Event) {
  const hash = decodeHash(await redisCommand(event, ['HGETALL', ACCOUNT_KEYS.devices]))
  return Object.values(hash).map(v => { try { return JSON.parse(v) as AgentDevice } catch { return null } }).filter(Boolean) as AgentDevice[]
}

/** تحقق Agent: يعيد الجهاز وشركته. يرفض أي جهاز غير مسجل أو معطل. */
export async function requireAgent(event: H3Event): Promise<AgentIdentity> {
  const deviceId = String(getHeader(event, 'x-tarabil-device-id') || '')
  const auth = String(getHeader(event, 'authorization') || '')
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  const unauthorized = () => createError({ statusCode: 401, statusMessage: 'agent unauthorized' })
  if (!deviceId || !token) throw unauthorized()
  const legacy = legacyDevice(event)
  if (legacy.id && legacy.token && deviceId === legacy.id) {
    if (!safeEqual(token, legacy.token)) throw unauthorized()
    return { deviceId, tenantId: DEFAULT_TENANT_ID }
  }
  const device = await getDevice(event, deviceId)
  if (!device || !device.active || !safeEqual(hashToken(token), device.tokenHash)) throw unauthorized()
  return { deviceId, tenantId: assertTenantId(device.tenantId) }
}

/** الجهاز الذي تُرسل له طلبات شركة التخليص. */
export async function deviceForTenant(event: H3Event, tenantId: string) {
  const devices = (await listDevices(event)).filter(d => d.tenantId === tenantId && d.active)
  if (devices.length) return devices.sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]!.deviceId
  const legacy = legacyDevice(event)
  if (tenantId === DEFAULT_TENANT_ID && legacy.id) return legacy.id
  throw createError({ statusCode: 503, statusMessage: 'لا يوجد جهاز ASYCUDA مرتبط بشركة التخليص هذه' })
}

/** تسجيل جهاز جديد لشركة. الـ token يظهر مرة واحدة فقط ولا يُخزن إلا مشفراً. */
export async function registerDevice(event: H3Event, input: { tenantId: string; deviceId?: string; name?: string }) {
  const tenantId = assertTenantId(input.tenantId)
  const deviceId = String(input.deviceId || 'asycuda-' + randomBytes(4).toString('hex')).trim()
  if (!DEVICE_ID_RE.test(deviceId)) throw createError({ statusCode: 400, statusMessage: 'معرّف الجهاز غير صالح' })
  if (deviceId === legacyDevice(event).id) throw createError({ statusCode: 409, statusMessage: 'هذا المعرّف محجوز للجهاز الحالي' })
  const token = newToken(32)
  const device: AgentDevice = { deviceId, tenantId, name: String(input.name || deviceId).slice(0, 80), tokenHash: hashToken(token), active: true, createdAt: new Date().toISOString() }
  const added = await redisCommand(event, ['HSETNX', ACCOUNT_KEYS.devices, deviceId, JSON.stringify(device)])
  if (!Number(added || 0)) throw createError({ statusCode: 409, statusMessage: 'معرّف الجهاز مستخدم' })
  return { device, token }
}

export async function setDeviceActive(event: H3Event, deviceId: string, active: boolean) {
  const device = await getDevice(event, deviceId)
  if (!device) throw createError({ statusCode: 404, statusMessage: 'الجهاز غير موجود' })
  device.active = active
  await redisCommand(event, ['HSET', ACCOUNT_KEYS.devices, deviceId, JSON.stringify(device)])
  return device
}

export function publicDevice(d: AgentDevice) { const { tokenHash: _t, ...rest } = d; return rest }
