import { findUserByUsername, getTenantByCode } from '../../utils/accounts'
import { hashPassword, verifyPassword } from '../../utils/password'
import { assertLoginAllowed, clearLoginFailures, loginScopes, recordLoginFailure, sessionPayload, startSession, getAuthSession } from '../../utils/session'

let dummyHash: Promise<string> | null = null
const WRONG = 'بيانات الدخول غير صحيحة'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const body = await readBody(event)
  const username = String(body?.username || '').slice(0, 80)
  const password = String(body?.password || '').slice(0, 200)
  const tenantCode = String(body?.tenantCode || '').slice(0, 40)
  if (!username || !password || !tenantCode) throw createError({ statusCode: 400, statusMessage: 'أكمل الحقول الثلاثة' })
  const scopes = loginScopes(event, tenantCode, username)
  await assertLoginAllowed(event, scopes)

  const tenant = await getTenantByCode(event, tenantCode)
  const user = tenant && tenant.active ? await findUserByUsername(event, tenant.id, username) : null
  // نفس زمن التحقق تقريباً حتى لو كان الحساب غير موجود.
  dummyHash ||= hashPassword('tarabil-dummy-password')
  const ok = await verifyPassword(password, user?.passwordHash || await dummyHash)
  if (!tenant || !user || !user.active || !ok) {
    await recordLoginFailure(event, scopes)
    throw createError({ statusCode: 401, statusMessage: WRONG })
  }
  await clearLoginFailures(event, scopes)
  await startSession(event, user)
  const session = { user, tenant, tokenHash: '' }
  return { ok: true, ...sessionPayload(session) }
})
