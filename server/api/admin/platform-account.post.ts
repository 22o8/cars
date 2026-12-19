import { createTenant, createUser, getTenant, saveUser, validUsername } from '../../utils/accounts'
import { validatePasswordStrength } from '../../utils/password'
import { redisCommand } from '../../utils/redis'
import { ACCOUNT_KEYS, normalizeUsername } from '../../utils/tenant'
import { requireSystemAdmin } from '../../utils/session'
import { PLATFORM_TENANT_ID } from '../../utils/tenant'

// إنشاء حساب لوحة الإدارة المستقل (مرة واحدة): رمز تعريفي خاص وحساب مالك النظام.
// كلمة المرور يكتبها المالك هنا؛ لا توجد كلمة مرور في الكود.
// اختيارياً: يتحول حساب المالك الحالي إلى مدير لشركة التخليص التابع لها ويُسجَّل خروجه.
export default defineEventHandler(async (event) => {
  const session = await requireSystemAdmin(event)
  if (session.tenant.id === PLATFORM_TENANT_ID) throw createError({ statusCode: 409, statusMessage: 'أنت داخل حساب لوحة الإدارة أصلاً' })
  if (await getTenant(event, PLATFORM_TENANT_ID)) throw createError({ statusCode: 409, statusMessage: 'حساب لوحة الإدارة موجود مسبقاً' })
  const body = await readBody(event)
  // تحقق قبل الإنشاء حتى لا يبقى حساب نصف منشأ.
  const weak = validatePasswordStrength(body?.password)
  if (weak) throw createError({ statusCode: 400, statusMessage: weak })
  if (!validUsername(normalizeUsername(body?.username))) throw createError({ statusCode: 400, statusMessage: 'اسم المستخدم 3-40 حرفاً إنجليزياً أو رقماً أو . _ -' })
  const tenant = await createTenant(event, { id: PLATFORM_TENANT_ID, name: 'لوحة إدارة النظام', code: String(body?.code || '') })
  let admin
  try {
    admin = await createUser(event, { tenantId: tenant.id, username: String(body?.username || ''), displayName: String(body?.displayName || 'مدير النظام'), password: String(body?.password || ''), role: 'system_admin' })
  } catch (e) {
    await redisCommand(event, ['HDEL', ACCOUNT_KEYS.tenants, tenant.id])
    await redisCommand(event, ['DEL', ACCOUNT_KEYS.tenantCode(tenant.code)])
    throw e
  }
  let demoted = false
  if (body?.demoteSelf === true) {
    const me = session.user
    me.role = 'tenant_admin'; me.pages = []; me.sessionVersion++
    await saveUser(event, me)
    demoted = true
  }
  return { ok: true, tenantCode: tenant.code, username: admin.username, demoted }
})
