import { publicDevice, registerDevice } from '../../../utils/devices'
import { getTenant } from '../../../utils/accounts'
import { requireSystemAdmin } from '../../../utils/session'
// تسجيل جهاز Agent لشركة تخليص. يعرض الـ token مرة واحدة لوضعه في Credential Manager على الجهاز.
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  await requireSystemAdmin(event)
  const body = await readBody(event)
  const tenantId = String(body?.tenantId || '')
  if (!await getTenant(event, tenantId)) throw createError({ statusCode: 404, statusMessage: 'شركة التخليص غير موجودة' })
  const { device, token } = await registerDevice(event, { tenantId, deviceId: body?.deviceId, name: body?.name })
  return { ok: true, device: publicDevice(device), token }
})
