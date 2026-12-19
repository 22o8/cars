import { getUser, publicUser, renameUser, saveUser } from '../../../utils/accounts'
import { hashPassword, validatePasswordStrength } from '../../../utils/password'
import { requireManager } from '../../../utils/session'
import { sanitizePages } from '../../../../utils/permissions'

// تعديل حساب: الاسم، اسم المستخدم، الصفحات، الدور، التفعيل، كلمة المرور.
// مدير الشركة: موظفو شركته فقط. مالك النظام: كل الحسابات عدا تحويل أحد إلى مالك.
// التعطيل أو تغيير كلمة المرور أو الدور ينهي جلساته فوراً.
export default defineEventHandler(async (event) => {
  const session = await requireManager(event)
  const owner = session.user.role === 'system_admin'
  const id = String(getRouterParam(event, 'id') || '')
  const body = await readBody(event)
  const tenantId = owner && body?.tenantId ? String(body.tenantId) : session.tenant.id
  const user = await getUser(event, tenantId, id)
  if (!user) throw createError({ statusCode: 404, statusMessage: 'الحساب غير موجود' })
  const self = user.id === session.user.id
  if (!owner && user.role !== 'employee' && !self) throw createError({ statusCode: 403, statusMessage: 'مدير الشركة يعدّل موظفيه فقط' })
  if (user.role === 'system_admin' && !self) throw createError({ statusCode: 403, statusMessage: 'لا يمكن تعديل حساب مالك النظام' })
  if (body?.displayName !== undefined) {
    const name = String(body.displayName).trim().slice(0, 120)
    if (!name) throw createError({ statusCode: 400, statusMessage: 'الاسم مطلوب' })
    user.displayName = name
  }
  if (body?.username !== undefined && owner) await renameUser(event, user, String(body.username))
  if (body?.pages !== undefined && user.role === 'employee') user.pages = sanitizePages(body.pages)
  if (owner && !self && (body?.role === 'employee' || body?.role === 'tenant_admin') && body.role !== user.role) {
    user.role = body.role; user.pages = []; user.sessionVersion++
  }
  if (typeof body?.active === 'boolean' && body.active !== user.active) {
    if (self) throw createError({ statusCode: 409, statusMessage: 'لا يمكنك تعطيل حسابك' })
    user.active = body.active
    user.sessionVersion++
  }
  if (body?.password) {
    const weak = validatePasswordStrength(body.password)
    if (weak) throw createError({ statusCode: 400, statusMessage: weak })
    user.passwordHash = await hashPassword(String(body.password))
    if (!self) user.sessionVersion++
  }
  await saveUser(event, user)
  return { ok: true, user: publicUser(user) }
})
