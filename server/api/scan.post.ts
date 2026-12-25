import { requirePage } from '../utils/session'
import { scanDocument } from '../utils/scanner'
import { getSharedState } from '../utils/sharedState'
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
  // قراءة خام بدون أي تصحيح تلقائي: ما يقرأه الذكاء هو ما يظهر للموظف.
  const read = await scanDocument(event, data, mime, names)
  return { ok: true, transactions: read }
})
