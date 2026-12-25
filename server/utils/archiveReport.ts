import type { H3Event } from 'h3'
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { createHash } from 'node:crypto'
import { visualRuns } from './arabicText'
import { readCloudFile } from './cloudFileStore'
import { applyCompanyFees, computeFees, displayFees, feesTotal, type FeeItem, type TxFee } from '../../utils/fees'

// تقرير الأرشيف PDF: ملخص الرسوم، جدول المعاملات، ثم مستندات كل معاملة (صور وفواتير) مرتبة.

// الحروف مربوطة مسبقاً؛ نوقف ميزات الربط في الخط حتى لا يُعاد تشكيلها فتختفي بعض الحروف.
const NO_SHAPING = { init: false, medi: false, fina: false, isol: false, liga: false, rlig: false, calt: false, ccmp: false, mark: true, mkmk: true, kern: true } as any
const A4: [number, number] = [595.28, 841.89]
const M = 34
const INK = rgb(0.08, 0.14, 0.15), MUTED = rgb(0.42, 0.48, 0.5), LINE = rgb(0.85, 0.89, 0.9), BRAND = rgb(0.04, 0.48, 0.45), SOFT = rgb(0.95, 0.97, 0.97)

async function fontBytes(name: string): Promise<Uint8Array> {
  // في الخادم المبني (Vercel) الخط مضمّن كأصل خادم؛ في الاختبارات يُقرأ من المجلد.
  let raw: any
  try { raw = await useStorage('assets:server').getItemRaw(`fonts/${name}`) } catch {}
  if (raw) return raw instanceof Uint8Array ? raw : new Uint8Array(raw)
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  return new Uint8Array(await readFile(join(process.cwd(), 'server/assets/fonts', name)))
}

export const baghdadDay = (iso?: string) => new Date((Date.parse(String(iso || '')) || Date.now()) + 3 * 3600_000).toISOString().slice(0, 10)
const baghdadTime = (iso?: string) => new Date((Date.parse(String(iso || '')) || Date.now()) + 3 * 3600_000).toISOString().slice(0, 16).replace('T', ' ')
const iqd = (n: number) => new Intl.NumberFormat('en-US').format(Math.round(n || 0)) + ' د.ع'
const dirLabel = (d?: string) => d === 'export' ? 'تصدير' : 'استيراد'

/** رسوم المعاملة: المحفوظة وقت الإنشاء، وإلا تُحسب من الإعدادات الحالية. */
export function txFees(tx: any, items: FeeItem[]): TxFee[] {
  if (Array.isArray(tx?.fees)) return tx.fees
  return computeFees(items, tx?.direction === 'export' ? 'export' : 'import')
}

/** full: المعاملات والرسوم ومستندات كل معاملة (عدا صور التفريغ).
 *  unloading: أرشيف التفريغ: صور محتويات كل معاملة التي رفعها المخلّص في مرحلة التفريغ. */
export type ArchiveMode = 'full' | 'unloading'
export const UNLOADING_CATEGORY = 'unloading-photo'
const isUnloading = (a: any) => a?.category === UNLOADING_CATEGORY
export interface ArchiveOptions { mode: ArchiveMode; title: string; subtitle?: string; tenantName: string; transactions: any[]; feeItems: FeeItem[]; includeAttachments: boolean; maxAttachmentBytes?: number; tenantId: string }
export interface ArchiveResult { bytes: Uint8Array; count: number; total: number; attachmentsIncluded: number; attachmentsSkipped: number }

export async function buildArchivePdf(event: H3Event, o: ArchiveOptions): Promise<ArchiveResult> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const font = await doc.embedFont(await fontBytes('NotoNaskhArabic_400Regular.ttf'), { subset: false, features: NO_SHAPING })
  const bold = await doc.embedFont(await fontBytes('NotoNaskhArabic_700Bold.ttf'), { subset: false, features: NO_SHAPING })
  doc.setTitle(o.title); doc.setCreator('Tarabil')

  // ترتيب حسب التسلسل ثم وقت الإنشاء.
  const txs = [...o.transactions].sort((a, b) => String(a.serial || '').localeCompare(String(b.serial || ''), 'en', { numeric: true }) || String(a.createdAt).localeCompare(String(b.createdAt)))
  const effective = applyCompanyFees(txs, t => txFees(t, o.feeItems))
  const feeRows = txs.map(t => ({ t, fees: effective.get(t) || [] }))
  const total = feeRows.reduce((s, r) => s + feesTotal(r.fees), 0)

  let page!: PDFPage, y = 0
  const newPage = () => { page = doc.addPage(A4); y = A4[1] - M; footer() }
  const footer = () => {
    const n = doc.getPageCount()
    text(`${o.tenantName} · ${o.title} · صفحة ${n}`, A4[0] / 2 + 150, 18, 7.5, font, MUTED, 300, 'center')
  }
  const runsWidth = (runs: { text: string }[], size: number, f: PDFFont) => runs.reduce((w, r) => w + safeWidth(f, r.text, size), 0)
  const safeWidth = (f: PDFFont, t: string, size: number) => { try { return f.widthOfTextAtSize(t, size) } catch { return f.widthOfTextAtSize(t.replace(/[^\u0020-\u007e\u0600-\u06ff]/g, '?'), size) } }
  /** كتابة نص بمحاذاة اليمين عند x (حافة النص اليمنى) مع قصّه ليناسب العرض. */
  function text(s: unknown, xRight: number, yy: number, size: number, f: PDFFont, color = INK, maxWidth = 1000, align: 'right' | 'center' = 'right') {
    let logical = String(s ?? '')
    let runs = visualRuns(logical)
    while (logical.length > 1 && runsWidth(runs, size, f) > maxWidth) { logical = logical.slice(0, -2); runs = visualRuns(logical + '…') }
    const w = runsWidth(runs, size, f)
    let x = align === 'center' ? xRight - maxWidth / 2 - w / 2 : xRight - w
    for (const r of runs) {
      try { page.drawText(r.text, { x, y: yy, size, font: f, color }) }
      catch { page.drawText(r.text.replace(/[^\u0020-\u007e\u0600-\u06ff]/g, '?'), { x, y: yy, size, font: f, color }) }
      x += safeWidth(f, r.text, size)
    }
  }
  /** تقسيم النص إلى أسطر تناسب العرض (بلا قصّ). الكلمة الطويلة جداً تُقسم على حروفها. */
  function wrap(s: unknown, size: number, f: PDFFont, maxWidth: number): string[] {
    const fits = (t: string) => runsWidth(visualRuns(t), size, f) <= maxWidth
    const out: string[] = []
    let line = ''
    for (let word of String(s ?? '').trim().split(/\s+/).filter(Boolean)) {
      const tryLine = line ? line + ' ' + word : word
      if (fits(tryLine)) { line = tryLine; continue }
      if (line) { out.push(line); line = '' }
      while (!fits(word) && word.length > 1) {
        let n = word.length - 1
        while (n > 1 && !fits(word.slice(0, n))) n--
        out.push(word.slice(0, n)); word = word.slice(n)
      }
      line = word
    }
    if (line || !out.length) out.push(line)
    return out
  }
  const R = A4[0] - M, W = A4[0] - 2 * M

  // ---- الغلاف والملخص ----
  newPage()
  page.drawRectangle({ x: M, y: y - 64, width: W, height: 64, color: BRAND })
  text(o.title, R - 14, y - 30, 18, bold, rgb(1, 1, 1), W - 28)
  if (o.subtitle) text(o.subtitle, R - 14, y - 52, 9.5, font, rgb(0.85, 0.96, 0.94), W - 28)
  y -= 92
  const withFees = o.mode === 'full'
  // ملف المعاملات: صور/ملفات إنشاء المعاملة فقط. أرشيف التفريغ: صور التفريغ فقط.
  const isCreationDoc = (a: any) => a.category === 'transaction-doc' || a.stageKey === 'created'
  const docsOf = (t: any) => (t.attachments || []).filter((a: any) => a?.id && a.category !== 'merged' && (withFees ? isCreationDoc(a) && !isUnloading(a) : isUnloading(a)))
  const photoCount = txs.reduce((s, t) => s + docsOf(t).length, 0)
  const boxes: [string, string][] = [['عدد المعاملات', String(txs.length)], ['تصدير', String(txs.filter(t => t.direction === 'export').length)], ['استيراد', String(txs.filter(t => t.direction !== 'export').length)], withFees ? ['مجموع الرسوم', iqd(total)] : ['صور التفريغ', String(photoCount)]]
  const bw = (W - 3 * 8) / 4
  boxes.forEach(([label, value], i) => {
    const xr = R - i * (bw + 8)
    page.drawRectangle({ x: xr - bw, y: y - 46, width: bw, height: 46, color: SOFT, borderColor: LINE, borderWidth: 0.6 })
    text(label, xr - 8, y - 16, 8, font, MUTED, bw - 16)
    text(value, xr - 8, y - 36, 13, bold, INK, bw - 16)
  })
  y -= 64

  // تفصيل الرسوم حسب البند
  if (withFees) {
  const byItem = new Map<string, { name: string; count: number; sum: number; perCompany?: boolean }>()
  for (const r of feeRows) for (const f of displayFees(r.fees)) {
    const k = f.name; const e = byItem.get(k) || { name: f.name, count: 0, sum: 0, perCompany: !!f.perCompany }
    e.count++; e.sum += Number(f.amount) || 0; byItem.set(k, e)
  }
  text('تفصيل الرسوم', R, y, 12, bold); y -= 18
  if (!byItem.size) { text('لا توجد رسوم محسوبة.', R, y, 9, font, MUTED); y -= 16 }
  for (const e of byItem.values()) {
    page.drawLine({ start: { x: M, y: y - 5 }, end: { x: R, y: y - 5 }, thickness: 0.4, color: LINE })
    text(e.name, R, y, 9.5, font, INK, W * 0.5)
    text(`${e.count} معاملة`, R - W * 0.55, y, 9.5, font, MUTED, W * 0.2)
    text(iqd(e.sum), R - W * 0.8, y, 9.5, bold, INK, W * 0.2)
    y -= 17
  }
  y -= 12
  }

  // ---- جدول المعاملات ----
  const cols: [string, number][] = withFees
    ? [['#', 0.04], ['التسلسل', 0.11], ['التاريخ', 0.1], ['الشركة المرسلة', 0.2], ['السائق', 0.14], ['رقم السيارة', 0.11], ['البضاعة', 0.14], ['النوع', 0.06], ['الرسوم', 0.1]]
    : [['#', 0.04], ['التسلسل', 0.11], ['التاريخ', 0.1], ['الشركة المرسلة', 0.22], ['السائق', 0.15], ['رقم السيارة', 0.12], ['البضاعة', 0.16], ['النوع', 0.06], ['الصور', 0.04]]
  const header = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W, height: 18, color: SOFT })
    let xr = R - 3
    for (const [c, w] of cols) { text(c, xr, y, 8, bold, MUTED, W * w - 4); xr -= W * w }
    y -= 20
  }
  text('المعاملات', R, y, 12, bold); y -= 20
  header()
  const LH = 11
  feeRows.forEach((r, i) => {
    const t = r.t
    const base = [String(i + 1), t.serial || '', baghdadDay(t.createdAt), t.companyName || '', t.driverName || '', t.vehicleNumber || '', t.goods || '', dirLabel(t.direction)]
    const vals = withFees ? [...base, iqd(feesTotal(r.fees))] : [...base, String(docsOf(t).length)]
    // كل خلية تنزل لسطر جديد إذا طال النص، والصف يتسع لأطول خلية.
    const cells = vals.map((v, k) => wrap(v, 8, k === 1 ? bold : font, W * cols[k]![1] - 6))
    const lines = Math.max(...cells.map(c => c.length))
    const rowH = (lines - 1) * LH + 16
    if (y - rowH < M + 24) { newPage(); header() }
    let xr = R - 3
    cells.forEach((c, k) => { const w = cols[k]![1]; c.forEach((ln, li) => text(ln, xr, y - li * LH, 8, k === 1 ? bold : font, INK, W * w - 4)); xr -= W * w })
    const bottom = y - (lines - 1) * LH - 5
    page.drawLine({ start: { x: M, y: bottom }, end: { x: R, y: bottom }, thickness: 0.3, color: LINE })
    y -= rowH
  })
  if (withFees) {
    if (y < M + 30) newPage()
    page.drawRectangle({ x: M, y: y - 8, width: W, height: 22, color: SOFT })
    text('المجموع', R - 3, y, 9.5, bold); text(iqd(total), M + W * 0.1 - 2, y, 9.5, bold, INK, W * 0.1)
    y -= 30
  }

  // ---- المستندات ----
  let included = 0, skipped = 0, usedBytes = 0
  const seenIds = new Set<string>(), seenHashes = new Set<string>()
  const cap = o.maxAttachmentBytes ?? 35 * 1024 * 1024
  if (o.includeAttachments) {
    for (const { t, fees } of feeRows) {
      const docs = docsOf(t)
      if (!docs.length) continue
      // صفحة تعريف المعاملة (في أرشيف التفريغ فقط؛ ملف المعاملات يعرض الصور مباشرة بعد الجدول)
      if (withFees) { await addDocs(t, docs); continue }
      newPage()
      page.drawRectangle({ x: M, y: y - 40, width: W, height: 40, color: SOFT, borderColor: LINE, borderWidth: 0.6 })
      text(withFees ? `مستندات المعاملة ${t.serial || ''}` : `صور تفريغ المعاملة ${t.serial || ''}`, R - 12, y - 18, 13, bold, BRAND, W - 24)
      text(`${dirLabel(t.direction)} · ${baghdadTime(t.createdAt)}`, R - 12, y - 33, 8.5, font, MUTED, W - 24)
      y -= 62
      const info: [string, string][] = [['الشركة المرسلة', t.companyName], ['السائق', t.driverName], ['رقم السيارة', t.vehicleNumber], ['البضاعة', t.goods], ['رقم الإجراء الموحد', t.unifiedProcedureNo], ...(t.direction === 'export' ? ([['رقم البيان', t.declarationNo]] as [string, string][]) : [])]
      for (const [k, v] of info) { if (!v) continue; text(k, R, y, 9, font, MUTED, 120); text(v, R - 130, y, 10, bold, INK, W - 130); y -= 18 }
      y -= 6
      if (withFees) {
        y -= 6
        for (const f of fees) { text(f.name, R, y, 9, font, MUTED, 220); text(iqd(f.amount), R - 230, y, 10, font, INK, 150); y -= 16 }
        text('مجموع رسوم المعاملة', R, y, 9.5, bold, INK, 220); text(iqd(feesTotal(fees)), R - 230, y, 10.5, bold, BRAND, 150); y -= 26
      } else y -= 10
      text(withFees ? `عدد المستندات: ${docs.length}` : `عدد صور التفريغ: ${docs.length}`, R, y, 9, font, MUTED); y -= 14
      await addDocs(t, docs)
    }
    if (skipped) {
      newPage()
      text('ملاحظة', R, y, 12, bold); y -= 20
      text(`لم يُضمّن ${skipped} مستند (حجم كبير أو صيغة غير مدعومة أو غير موجود). افتحه من صفحة المعاملة.`, R, y, 9.5, font, MUTED, W)
    }
  }
  async function addDocs(t: any, docs: any[]) {
      for (const a of docs) {
        // نفس الملف (بنفس المحتوى) لا يُكرر في الأرشيف حتى لو أُرفق بأكثر من معاملة.
        if (seenIds.has(a.id)) continue
        seenIds.add(a.id)
        if (usedBytes >= cap) { skipped++; continue }
        const file = await readCloudFile(event, o.tenantId, a.id).catch(() => null)
        if (!file) { skipped++; continue }
        const hash = createHash('sha256').update(file.bytes).digest('hex')
        if (seenHashes.has(hash)) continue
        seenHashes.add(hash)
        if (usedBytes + file.bytes.length > cap) { skipped++; continue }
        try {
          if (file.mime === 'application/pdf' || /\.pdf$/i.test(a.name || '')) {
            const src = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
            const pages = await doc.copyPages(src, src.getPageIndices())
            pages.forEach(p => doc.addPage(p))
          } else if (/^image\/(jpeg|jpg|png)$/i.test(file.mime)) {
            const img = /png/i.test(file.mime) ? await doc.embedPng(file.bytes) : await doc.embedJpg(file.bytes)
            newPage()
            text(`${t.serial || ''} · ${a.name || 'صورة'}`, R, y, 9, font, MUTED, W)
            const maxW = W, maxH = y - M - 30
            const s = Math.min(maxW / img.width, maxH / img.height, 1)
            page.drawImage(img, { x: M + (maxW - img.width * s) / 2, y: y - 14 - img.height * s, width: img.width * s, height: img.height * s })
          } else { skipped++; continue }
          usedBytes += file.bytes.length; included++
        } catch { skipped++ }
      }
  }
  const bytes = await doc.save()
  return { bytes, count: txs.length, total, attachmentsIncluded: included, attachmentsSkipped: skipped }
}
