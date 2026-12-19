import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { ACCOUNT_KEYS, PLATFORM_TENANT_ID, normalizeTenantCode, normalizeUsername } from './tenant'
import { hashToken, newToken } from './password'
import { getTenant, getUser, publicUser, type AccountUser, type TenantRecord } from './accounts'
import type { PageKey } from '../../utils/permissions'

export const SESSION_COOKIE = 'tarabil_session'
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60 // حفظ الدخول 30 يوماً
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000 // تجديد مدة الجلسة مرة يومياً مع الاستخدام

export const LOGIN_LIMIT_PER_ACCOUNT = 5
export const LOGIN_LIMIT_PER_IP = 30
export const LOGIN_WINDOW_SECONDS = 15 * 60

interface StoredSession { userId: string; tenantId: string; sessionVersion: number; createdAt: string; renewedAt: string }
export interface SessionContext { user: AccountUser; tenant: TenantRecord; tokenHash: string }

const fail = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

function cookieOptions(event: H3Event) {
  const cfg = useRuntimeConfig(event) as any
  return { httpOnly: true, secure: cfg.sessionCookieInsecure !== true, sameSite: 'lax' as const, path: '/', maxAge: SESSION_TTL_SECONDS }
}

export async function startSession(event: H3Event, user: AccountUser) {
  const token = newToken(32)
  const tokenHash = hashToken(token)
  const stamp = new Date().toISOString()
  const data: StoredSession = { userId: user.id, tenantId: user.tenantId, sessionVersion: user.sessionVersion, createdAt: stamp, renewedAt: stamp }
  await redisCommand(event, ['SET', ACCOUNT_KEYS.session(tokenHash), JSON.stringify(data), 'EX', SESSION_TTL_SECONDS])
  setCookie(event, SESSION_COOKIE, token, cookieOptions(event))
  return tokenHash
}

/** يعيد الجلسة الحالية أو null. tenantId يأتي من الجلسة فقط. */
export async function getAuthSession(event: H3Event): Promise<SessionContext | null> {
  const cached = (event as any).context?.tarabilSession
  if (cached !== undefined) return cached
  const remember = (value: SessionContext | null) => { ((event as any).context ||= {}).tarabilSession = value; return value }
  const token = String(getCookie(event, SESSION_COOKIE) || '')
  if (!token || token.length > 200) return remember(null)
  const tokenHash = hashToken(token)
  const raw = await redisCommand(event, ['GET', ACCOUNT_KEYS.session(tokenHash)])
  if (!raw) return remember(null)
  let stored: StoredSession
  try { stored = JSON.parse(String(raw)) } catch { return remember(null) }
  const [user, tenant] = await Promise.all([getUser(event, stored.tenantId, stored.userId), getTenant(event, stored.tenantId)])
  if (!user || !tenant || !user.active || !tenant.active || user.sessionVersion !== stored.sessionVersion || user.tenantId !== tenant.id) {
    await redisCommand(event, ['DEL', ACCOUNT_KEYS.session(tokenHash)])
    return remember(null)
  }
  if (Date.now() - Date.parse(stored.renewedAt) > RENEW_AFTER_MS) {
    stored.renewedAt = new Date().toISOString()
    await redisCommand(event, ['SET', ACCOUNT_KEYS.session(tokenHash), JSON.stringify(stored), 'EX', SESSION_TTL_SECONDS])
    setCookie(event, SESSION_COOKIE, token, cookieOptions(event))
  }
  return remember({ user, tenant, tokenHash })
}

export async function endSession(event: H3Event) {
  const token = String(getCookie(event, SESSION_COOKIE) || '')
  if (token) await redisCommand(event, ['DEL', ACCOUNT_KEYS.session(hashToken(token))])
  deleteCookie(event, SESSION_COOKIE, { path: '/' })
}

export async function requireSession(event: H3Event) {
  const session = await getAuthSession(event)
  if (!session) throw fail(401, 'يجب تسجيل الدخول')
  return session
}

export async function requireSystemAdmin(event: H3Event) {
  const session = await requireSession(event)
  if (session.user.role !== 'system_admin') throw fail(403, 'هذه العملية لمالك النظام فقط')
  return session
}

export function hasPage(user: AccountUser, page: PageKey) {
  // حساب لوحة الإدارة لا يعمل على معاملات؛ يرى فحص السيرفر فقط من صفحات العمل.
  if (user.tenantId === PLATFORM_TENANT_ID) return page === 'server_check'
  return user.role === 'system_admin' || user.role === 'tenant_admin' || user.pages.includes(page)
}

/** مدير شركة التخليص أو مالك المنصة: إدارة بيانات شركة الجلسة فقط. */
export async function requireManager(event: H3Event) {
  const session = await requireSession(event)
  if (session.user.role !== 'system_admin' && session.user.role !== 'tenant_admin') throw fail(403, 'هذه العملية لمدير شركة التخليص فقط')
  return session
}

/** يسمح إذا كان للمستخدم أي صفحة من الصفحات المذكورة. */
export async function requirePage(event: H3Event, ...pages: PageKey[]) {
  const session = await requireSession(event)
  if (!pages.some(p => hasPage(session.user, p))) throw fail(403, 'ليست لديك صلاحية هذه الصفحة')
  return session
}

export function sessionPayload(session: SessionContext) {
  return { user: publicUser(session.user), tenant: { id: session.tenant.id, name: session.tenant.name, code: session.tenant.code } }
}

// ---------- حد محاولات الدخول ----------
function clientIp(event: H3Event) {
  try { return String(getRequestIP(event, { xForwardedFor: true }) || 'unknown') } catch { return 'unknown' }
}

export function loginScopes(event: H3Event, tenantCode: string, username: string) {
  return {
    account: ACCOUNT_KEYS.loginFailures(`acct:${normalizeTenantCode(tenantCode)}:${normalizeUsername(username)}`),
    ip: ACCOUNT_KEYS.loginFailures(`ip:${clientIp(event)}`)
  }
}

export async function assertLoginAllowed(event: H3Event, scopes: { account: string; ip: string }) {
  const [a, i] = await Promise.all([redisCommand(event, ['GET', scopes.account]), redisCommand(event, ['GET', scopes.ip])])
  if (Number(a || 0) >= LOGIN_LIMIT_PER_ACCOUNT || Number(i || 0) >= LOGIN_LIMIT_PER_IP) {
    throw fail(429, 'محاولات كثيرة غير صحيحة. حاول بعد 15 دقيقة')
  }
}

export async function recordLoginFailure(event: H3Event, scopes: { account: string; ip: string }) {
  for (const key of [scopes.account, scopes.ip]) {
    const n = Number(await redisCommand(event, ['INCR', key]) || 0)
    if (n === 1) await redisCommand(event, ['EXPIRE', key, LOGIN_WINDOW_SECONDS])
  }
}

export async function clearLoginFailures(event: H3Event, scopes: { account: string; ip: string }) {
  await redisCommand(event, ['DEL', scopes.account])
}

/** الصفحات التي تعدّل المعاملات وملفاتها. */
export const TRANSACTION_EDIT_PAGES: PageKey[] = ['transactions', 'transactions_new', 'asycuda', 'archive', 'unified']
