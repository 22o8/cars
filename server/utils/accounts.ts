import type { H3Event } from 'h3'
import { randomBytes } from 'node:crypto'
import { redisCommand } from './redis'
import { ACCOUNT_KEYS, assertTenantId, normalizeTenantCode, normalizeUsername } from './tenant'
import { hashPassword, validatePasswordStrength } from './password'
import { sanitizePages, type PageKey } from '../../utils/permissions'

// system_admin: مالك المنصة (لوحة الإدارة). tenant_admin: مدير شركة تخليص يدير موظفيها. employee: موظف بصفحات محددة.
export type AccountRole = 'system_admin' | 'tenant_admin' | 'employee'
export const isManagerRole = (r: string) => r === 'system_admin' || r === 'tenant_admin'

export interface TenantRecord {
  id: string
  name: string
  code: string
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface AccountUser {
  id: string
  tenantId: string
  username: string
  displayName: string
  role: AccountRole
  pages: PageKey[]
  active: boolean
  passwordHash: string
  sessionVersion: number
  createdAt: string
  updatedAt: string
}

export type PublicUser = Omit<AccountUser, 'passwordHash' | 'sessionVersion'>

const now = () => new Date().toISOString()
const fail = (statusCode: number, statusMessage: string) => Object.assign(new Error(statusMessage), { statusCode, statusMessage })

function decodeHash(raw: any): Record<string, string> {
  if (!raw) return {}
  if (Array.isArray(raw)) {
    const out: Record<string, string> = {}
    for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = String(raw[i + 1])
    return out
  }
  if (typeof raw === 'object') return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, String(v)]))
  return {}
}
function parse<T>(raw: any): T | null { try { return raw ? JSON.parse(String(raw)) as T : null } catch { return null } }

export function publicUser(user: AccountUser): PublicUser {
  const { passwordHash: _h, sessionVersion: _v, ...rest } = user
  return rest
}

export function validTenantCode(code: string) {
  return /^[A-Z0-9_-]{3,32}$/.test(code)
}
export function validUsername(username: string) {
  return /^[a-z0-9._-]{3,40}$/.test(username)
}

// ---------- شركات التخليص ----------
export async function getTenant(event: H3Event, tenantId: string) {
  return parse<TenantRecord>(await redisCommand(event, ['HGET', ACCOUNT_KEYS.tenants, assertTenantId(tenantId)]))
}

export async function getTenantByCode(event: H3Event, code: string) {
  const normalized = normalizeTenantCode(code)
  if (!validTenantCode(normalized)) return null
  const id = await redisCommand(event, ['GET', ACCOUNT_KEYS.tenantCode(normalized)])
  return id ? getTenant(event, String(id)) : null
}

export async function listTenants(event: H3Event) {
  const hash = decodeHash(await redisCommand(event, ['HGETALL', ACCOUNT_KEYS.tenants]))
  return Object.values(hash).map(v => parse<TenantRecord>(v)).filter(Boolean) as TenantRecord[]
}

export async function createTenant(event: H3Event, input: { name: string; code: string; id?: string }) {
  const name = String(input.name || '').trim().slice(0, 160)
  const code = normalizeTenantCode(input.code)
  if (!name) throw fail(400, 'اسم شركة التخليص مطلوب')
  if (!validTenantCode(code)) throw fail(400, 'الرمز التعريفي يجب أن يكون 3-32 حرفاً إنجليزياً أو رقماً')
  const id = assertTenantId(input.id || 't' + randomBytes(5).toString('hex'))
  // حجز الرمز بشكل ذري يمنع تكرار الرمز لشركتين.
  const reserved = await redisCommand(event, ['SET', ACCOUNT_KEYS.tenantCode(code), id, 'NX'])
  if (!reserved) throw fail(409, 'الرمز التعريفي مستخدم لشركة أخرى')
  const tenant: TenantRecord = { id, name, code, active: true, createdAt: now(), updatedAt: now() }
  const added = await redisCommand(event, ['HSETNX', ACCOUNT_KEYS.tenants, id, JSON.stringify(tenant)])
  if (!Number(added || 0)) {
    await redisCommand(event, ['DEL', ACCOUNT_KEYS.tenantCode(code)])
    throw fail(409, 'معرّف شركة التخليص موجود مسبقاً')
  }
  return tenant
}

export async function updateTenant(event: H3Event, tenantId: string, patch: { name?: string; active?: boolean; code?: string }) {
  const tenant = await getTenant(event, tenantId)
  if (!tenant) throw fail(404, 'شركة التخليص غير موجودة')
  if (patch.code !== undefined) {
    const code = normalizeTenantCode(patch.code)
    if (!validTenantCode(code)) throw fail(400, 'الرمز التعريفي يجب أن يكون 3-32 حرفاً إنجليزياً أو رقماً')
    if (code !== tenant.code) {
      // حجز الرمز الجديد ذرياً ثم تحرير القديم؛ الجلسات الحالية لا تتأثر.
      const reserved = await redisCommand(event, ['SET', ACCOUNT_KEYS.tenantCode(code), tenant.id, 'NX'])
      if (!reserved) throw fail(409, 'الرمز التعريفي مستخدم لشركة أخرى')
      await redisCommand(event, ['DEL', ACCOUNT_KEYS.tenantCode(tenant.code)])
      tenant.code = code
    }
  }
  if (patch.name !== undefined) {
    const name = String(patch.name).trim().slice(0, 160)
    if (!name) throw fail(400, 'اسم شركة التخليص مطلوب')
    tenant.name = name
  }
  if (patch.active !== undefined) tenant.active = !!patch.active
  tenant.updatedAt = now()
  await redisCommand(event, ['HSET', ACCOUNT_KEYS.tenants, tenant.id, JSON.stringify(tenant)])
  return tenant
}

// ---------- المستخدمون ----------
export async function getUser(event: H3Event, tenantId: string, userId: string) {
  return parse<AccountUser>(await redisCommand(event, ['HGET', ACCOUNT_KEYS.users(tenantId), String(userId)]))
}

export async function findUserByUsername(event: H3Event, tenantId: string, username: string) {
  const name = normalizeUsername(username)
  if (!validUsername(name)) return null
  const id = await redisCommand(event, ['GET', ACCOUNT_KEYS.username(tenantId, name)])
  return id ? getUser(event, tenantId, String(id)) : null
}

export async function listUsers(event: H3Event, tenantId: string) {
  const hash = decodeHash(await redisCommand(event, ['HGETALL', ACCOUNT_KEYS.users(tenantId)]))
  return Object.values(hash).map(v => parse<AccountUser>(v)).filter(Boolean) as AccountUser[]
}

export async function saveUser(event: H3Event, user: AccountUser) {
  user.updatedAt = now()
  await redisCommand(event, ['HSET', ACCOUNT_KEYS.users(user.tenantId), user.id, JSON.stringify(user)])
  return user
}

export async function createUser(event: H3Event, input: { tenantId: string; username: string; displayName: string; password: string; role?: AccountRole; pages?: unknown }) {
  const tenantId = assertTenantId(input.tenantId)
  const tenant = await getTenant(event, tenantId)
  if (!tenant) throw fail(404, 'شركة التخليص غير موجودة')
  const username = normalizeUsername(input.username)
  if (!validUsername(username)) throw fail(400, 'اسم المستخدم 3-40 حرفاً إنجليزياً أو رقماً أو . _ -')
  const displayName = String(input.displayName || '').trim().slice(0, 120) || username
  const weak = validatePasswordStrength(input.password)
  if (weak) throw fail(400, weak)
  const role: AccountRole = input.role === 'system_admin' || input.role === 'tenant_admin' ? input.role : 'employee'
  const id = 'u' + randomBytes(6).toString('hex')
  const reserved = await redisCommand(event, ['SET', ACCOUNT_KEYS.username(tenantId, username), id, 'NX'])
  if (!reserved) throw fail(409, 'اسم المستخدم موجود في شركة التخليص هذه')
  const user: AccountUser = {
    id, tenantId, username, displayName, role,
    pages: isManagerRole(role) ? [] : sanitizePages(input.pages),
    active: true, passwordHash: await hashPassword(String(input.password)), sessionVersion: 1,
    createdAt: now(), updatedAt: now()
  }
  await redisCommand(event, ['HSET', ACCOUNT_KEYS.users(tenantId), id, JSON.stringify(user)])
  return user
}

/** تغيير اسم المستخدم مع الحفاظ على عدم التكرار داخل شركة التخليص. */
export async function renameUser(event: H3Event, user: AccountUser, username: string) {
  const next = normalizeUsername(username)
  if (next === user.username) return user
  if (!validUsername(next)) throw fail(400, 'اسم المستخدم 3-40 حرفاً إنجليزياً أو رقماً أو . _ -')
  const reserved = await redisCommand(event, ['SET', ACCOUNT_KEYS.username(user.tenantId, next), user.id, 'NX'])
  if (!reserved) throw fail(409, 'اسم المستخدم موجود في شركة التخليص هذه')
  await redisCommand(event, ['DEL', ACCOUNT_KEYS.username(user.tenantId, user.username)])
  user.username = next
  return user
}
