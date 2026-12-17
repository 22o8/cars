import { getUser, publicUser, saveUser } from '../../../utils/accounts'
import { hashPassword, validatePasswordStrength } from '../../../utils/password'
import { requireSystemAdmin } from '../../../utils/session'
import { sanitizePages } from '../../../../utils/permissions'

// تعديل موظف: الاسم، الصفحات، التفعيل، كلمة المرور.
// التعطيل أو تغيير كلمة المرور يُنهي كل جلساته فوراً. تغيير الصفحات يسري فوراً.
export default defineEventHandler(async (event) => {
  const session = await requireSystemAdmin(event)
  const id = String(getRouterParam(event, 'id') || '')
  const body = await readBody(event)
  const user = await getUser(event, String(body?.tenantId || ''), id)
  if (!user) throw createError({ statusCode: 404, statusMessage: 'الموظف غير موجود' })
  const self = user.id === session.user.id
  if (body?.displayName !== undefined) {
    const name = String(body.displayName).trim().slice(0, 120)
    if (!name) throw createError({ statusCode: 400, statusMessage: 'الاسم مطلوب' })
    user.displayName = name
  }
  if (body?.pages !== undefined && user.role !== 'system_admin') user.pages = sanitizePages(body.pages)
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
