import { requirePage } from '../utils/session'
import { scanDocument } from '../utils/scanner'
import { getSharedState } from '../utils/sharedState'
import { applyScanFixes } from '../utils/scanFix'
// يقرأ حقول المعاملة من صورة أو PDF. لا يخزن المستند؛ الملف يُحفظ مع المعاملة عبر نظام الملفات الحالي.
export default defineEventHandler(async (event) => {
  const { tenant } = await requirePage(event, 'transactions_new')
  const body = await readBody(event)
  const mime = String(body?.mime || '')
  const data = String(body?.data || '')
  if (!/^(application\/pdf|image\/(jpeg|png|webp|gif))$/.test(mime)) throw createError({ statusCode: 400, statusMessage: 'الملف يجب أن يكون صورة أو PDF' })
  if (!data || data.length > 9_000_000) throw createError({ statusCode: 400, statusMessage: 'الملف فارغ أو أكبر من 6 ميغابايت' })
  // أسماء شركات العملاء المسجلة تُرسل للقارئ حتى يطابق المرسل مع اسم الشركة الصحيح حرفياً.
  const names = (await getSharedState(event, tenant.id).catch(() => ({ companies: [] as any[] }))).companies.map((c: any) => String(c?.name || ''))
  const read = await scanDocument(event, data, mime, names)
  // تصحيح تلقائي من تصحيحات الموظفين السابقة والقيم المعروفة (معاملات سابقة + صفحات نفس الدفعة).
  const hints = body?.hints && typeof body.hints === 'object' ? body.hints : {}
  const clip = (a: any) => (Array.isArray(a) ? a : []).slice(0, 100).map((x: any) => String(x || '').slice(0, 200))
  return { ok: true, transactions: await applyScanFixes(event, tenant.id, read, { driverName: clip(hints.driverName), goods: clip(hints.goods), pairs: (Array.isArray(hints.pairs) ? hints.pairs : []).slice(0, 100).map((p: any) => ({ vehicleNumber: String(p?.vehicleNumber || '').slice(0, 60), driverName: String(p?.driverName || '').slice(0, 120) })) }) }
})
