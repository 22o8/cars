import { listTenants } from '../../utils/accounts'
import { buildDailyArchive } from '../../utils/archives'
import { baghdadDay } from '../../utils/archiveReport'
import { safeEqual } from '../../utils/password'

// يُستدعى من Vercel Cron مرة يومياً (منتصف الليل بتوقيت بغداد) لأرشفة اليوم السابق لكل شركة تخليص.
// Vercel يرسل Authorization: Bearer <CRON_SECRET>.
export default defineEventHandler(async (event) => {
  const cfg = useRuntimeConfig(event) as any
  const secret = String(cfg.cronSecret || '')
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'CRON_SECRET غير مضبوط' })
  const auth = String(getHeader(event, 'authorization') || '')
  if (!safeEqual(auth, `Bearer ${secret}`)) throw createError({ statusCode: 401, statusMessage: 'unauthorized' })
  const day = String(getQuery(event).day || baghdadDay(new Date(Date.now() - 12 * 3600_000).toISOString()))
  const results: any[] = []
  for (const t of await listTenants(event)) {
    if (!t.active) continue
    try { const a = await buildDailyArchive(event, t.id, day, true); results.push({ tenant: t.id, count: a.count }) }
    catch (e: any) { results.push({ tenant: t.id, error: String(e?.statusMessage || e?.message || e).slice(0, 200) }) }
  }
  return { ok: true, day, results }
})
