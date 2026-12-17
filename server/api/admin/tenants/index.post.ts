import { createTenant } from '../../../utils/accounts'
import { requireSystemAdmin } from '../../../utils/session'
export default defineEventHandler(async (event) => {
  await requireSystemAdmin(event)
  const body = await readBody(event)
  // id يولده الخادم؛ لا يُقبل من المتصفح.
  const tenant = await createTenant(event, { name: String(body?.name || ''), code: String(body?.code || '') })
  return { ok: true, tenant }
})
