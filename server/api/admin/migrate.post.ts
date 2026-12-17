import { migrateLegacyToTenant } from '../../utils/migrate'
import { requireSystemAdmin } from '../../utils/session'
import { DEFAULT_TENANT_ID } from '../../utils/tenant'
// إعادة تشغيل ترحيل البيانات القديمة إلى الشركة الافتراضية. آمن للتكرار.
export default defineEventHandler(async (event) => {
  await requireSystemAdmin(event)
  return { ok: true, report: await migrateLegacyToTenant(event, DEFAULT_TENANT_ID) }
})
