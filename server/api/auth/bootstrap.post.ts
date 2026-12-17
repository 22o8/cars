import { redisCommand } from '../../utils/redis'
import { ACCOUNT_KEYS, DEFAULT_TENANT_ID } from '../../utils/tenant'
import { createTenant, createUser, getTenant } from '../../utils/accounts'
import { safeEqual } from '../../utils/password'
import { migrateLegacyToTenant } from '../../utils/migrate'
import { assertLoginAllowed, loginScopes, recordLoginFailure, sessionPayload, startSession } from '../../utils/session'

// إنشاء أول مدير نظام وشركة التخليص الافتراضية، مرة واحدة فقط.
// السر في TARABIL_BOOTSTRAP_SECRET على Vercel؛ لا توجد قيمة في الكود.
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const cfg = useRuntimeConfig(event) as any
  const expected = String(cfg.bootstrapSecret || '')
  if (!expected) throw createError({ statusCode: 503, statusMessage: 'TARABIL_BOOTSTRAP_SECRET غير مضبوط على الخادم' })
  const body = await readBody(event)
  const scopes = loginScopes(event, 'BOOTSTRAP', 'bootstrap')
  await assertLoginAllowed(event, scopes)
  if (!safeEqual(String(body?.secret || ''), expected)) {
    await recordLoginFailure(event, scopes)
    throw createError({ statusCode: 401, statusMessage: 'سر التهيئة غير صحيح' })
  }

  const lock = await redisCommand(event, ['SET', ACCOUNT_KEYS.bootstrapDone, 'in-progress', 'NX'])
  if (!lock) throw createError({ statusCode: 409, statusMessage: 'تمت تهيئة النظام مسبقاً' })
  try {
    const tenant = await getTenant(event, DEFAULT_TENANT_ID)
      || await createTenant(event, { id: DEFAULT_TENANT_ID, name: String(body?.tenantName || ''), code: String(body?.tenantCode || '') })
    const user = await createUser(event, {
      tenantId: tenant.id, username: String(body?.username || ''), displayName: String(body?.displayName || ''),
      password: String(body?.password || ''), role: 'system_admin'
    })
    const migration = await migrateLegacyToTenant(event, tenant.id)
    await redisCommand(event, ['SET', ACCOUNT_KEYS.bootstrapDone, JSON.stringify({ at: new Date().toISOString(), userId: user.id })])
    await startSession(event, user)
    return { ok: true, migration, ...sessionPayload({ user, tenant, tokenHash: '' }) }
  } catch (e) {
    // فشل التحقق من المدخلات: نسمح بإعادة المحاولة.
    await redisCommand(event, ['DEL', ACCOUNT_KEYS.bootstrapDone])
    throw e
  }
})
