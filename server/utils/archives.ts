import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { assertTenantId, tenantKeys, DEFAULT_TENANT_ID, LEGACY_KEYS } from './tenant'
import { getSharedState, bumpRevision } from './sharedState'
import { getFeeItems } from './feeSettings'
import { getTenant } from './accounts'
import { baghdadDay, buildArchivePdf, UNLOADING_CATEGORY } from './archiveReport'
import { deleteCloudFile, writeCloudFile } from './cloudFileStore'

// الأرشيف: كل حفظ نسخة مستقلة (يمكن الحفظ أكثر من مرة في اليوم):
// ملف المعاملات (الأسماء والرسوم والمستندات، مرتب بالتسلسل)، وملف أرشيف التفريغ إذا رُفعت صور في مرحلة التفريغ.
// كل شيء يُحذف نهائياً بعد 10 أيام. الحفظ التلقائي منتصف الليل مرة واحدة لكل يوم.
export const ARCHIVE_DAYS = 10
export const DAILY_TTL = ARCHIVE_DAYS * 24 * 3600
const key = (tenantId: string) => `tarabil:t:${assertTenantId(tenantId)}:archives`

export interface DailyArchive {
  id: string; day: string; createdAt: string; auto: boolean; count: number; total: number
  txFileId: string; txName: string; txSize: number
  /** أرشيف التفريغ (اختياري: فقط إذا رُفعت صور في مرحلة التفريغ). */
  unloadFileId?: string; unloadName?: string; unloadSize?: number; unloadCount?: number
  /** نسخ قديمة كانت تفصل الرسوم في ملف مستقل. */
  feesFileId?: string; feesName?: string; feesSize?: number
  attachmentsIncluded: number; attachmentsSkipped: number
  /** false: ملف بالجدول والرسوم فقط بلا مستندات. */
  withDocs?: boolean
}

function normalizeRecord(field: string, raw: string): DailyArchive | null {
  try {
    const r = JSON.parse(raw)
    if (r.txFileId) return r as DailyArchive
    // صيغة قديمة (ملف واحد لكل يوم)
    if (r.fileId) return { id: field, day: r.day, createdAt: r.createdAt, auto: !!r.auto, count: r.count, total: r.total, txFileId: r.fileId, txName: r.name, txSize: r.size, attachmentsIncluded: r.attachmentsIncluded || 0, attachmentsSkipped: r.attachmentsSkipped || 0 }
  } catch {}
  return null
}

/** النسخ المحفوظة خلال آخر 10 أيام، الأحدث أولاً. الأقدم تُحذف سجلاتها وملفاتها. */
export async function listDailyArchives(event: H3Event, tenantId: string): Promise<DailyArchive[]> {
  const raw = await redisCommand(event, ['HGETALL', key(tenantId)])
  const entries: [string, string][] = []
  if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) entries.push([String(raw[i]), String(raw[i + 1])])
  else for (const [k, v] of Object.entries(raw || {})) entries.push([k, String(v)])
  const cutoff = Date.now() - DAILY_TTL * 1000
  const keep: DailyArchive[] = []
  for (const [field, value] of entries) {
    const rec = normalizeRecord(field, value)
    if (rec && Date.parse(rec.createdAt) >= cutoff) { keep.push(rec); continue }
    await redisCommand(event, ['HDEL', key(tenantId), field])
    if (rec) for (const id of [rec.txFileId, rec.unloadFileId, rec.feesFileId]) if (id) await deleteCloudFile(event, tenantId, id).catch(() => {})
  }
  return keep.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function transactionsOfDay(transactions: any[], day: string) {
  return transactions.filter(t => baghdadDay(t.createdAt) === day)
}

const hasUnloading = (t: any) => (t.attachments || []).some((a: any) => a?.category === UNLOADING_CATEGORY)

async function buildPair(event: H3Event, tenantId: string, tenantName: string, list: any[], feeItems: any[], title: string, prefix: string, ttl: number, by = '', withDocs = true) {
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const tx = await buildArchivePdf(event, { mode: 'full', tenantId, title, subtitle: by, tenantName, transactions: list, feeItems, includeAttachments: withDocs })
  const txFileId = `${prefix}_tx_${stamp}`
  await writeCloudFile(event, tenantId, txFileId, tx.bytes, 'application/pdf', ttl)
  const withPhotos = list.filter(hasUnloading)
  let unload: { fileId: string; size: number; count: number } | null = null
  if (withDocs && withPhotos.length) {
    const u = await buildArchivePdf(event, { mode: 'unloading', tenantId, title: `أرشيف التفريغ ${title.replace(/^أرشيف /, '')}`, subtitle: by, tenantName, transactions: withPhotos, feeItems, includeAttachments: true })
    const fileId = `${prefix}_unload_${stamp}`
    await writeCloudFile(event, tenantId, fileId, u.bytes, 'application/pdf', ttl)
    unload = { fileId, size: u.bytes.length, count: withPhotos.length }
  }
  return { stamp, tx, txFileId, unload }
}

/** من حفظ الأرشيف: المدير يُكتب "المدير"، والموظف يُكتب اسمه فقط. */
export function archiveByLine(user?: { role?: string; name?: string } | null) {
  if (!user) return 'حفظ تلقائي'
  return user.role === 'tenant_admin' || user.role === 'system_admin' ? 'المدير' : String(user.name || '')
}

export async function buildDailyArchive(event: H3Event, tenantId: string, day: string, auto: boolean, user?: { role?: string; name?: string } | null, withDocs = true): Promise<DailyArchive> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw createError({ statusCode: 400, statusMessage: 'تاريخ غير صالح' })
  if (auto) {
    // الحفظ التلقائي مرة واحدة فقط لكل يوم.
    const existing = (await listDailyArchives(event, tenantId)).find(a => a.auto && a.day === day)
    if (existing) return existing
  }
  const feeItems = await getFeeItems(event, tenantId)
  const [state, tenant] = await Promise.all([getSharedState(event, tenantId), getTenant(event, tenantId)])
  const list = transactionsOfDay(state.transactions, day)
  const p = await buildPair(event, tenantId, tenant?.name || '', list, feeItems, `أرشيف يوم ${day}`, `archive_${day}`, DAILY_TTL, archiveByLine(auto ? null : user), withDocs)
  const time = baghdadTimeShort()
  const rec: DailyArchive = {
    id: `${day}_${p.stamp}`, day, createdAt: new Date().toISOString(), auto, count: p.tx.count, total: p.tx.total,
    txFileId: p.txFileId, txName: `معاملات-${day}-${time}.pdf`, txSize: p.tx.bytes.length,
    ...(p.unload ? { unloadFileId: p.unload.fileId, unloadName: `أرشيف-التفريغ-${day}-${time}.pdf`, unloadSize: p.unload.size, unloadCount: p.unload.count } : {}),
    attachmentsIncluded: p.tx.attachmentsIncluded, attachmentsSkipped: p.tx.attachmentsSkipped, withDocs
  }
  await redisCommand(event, ['HSET', key(tenantId), rec.id, JSON.stringify(rec)])
  return rec
}

const baghdadTimeShort = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(11, 16).replace(':', '')

/** تنزيل مخصّص: PDF للمعاملات المحددة من اليوم وPDF آخر للباقي. ملفات مؤقتة (يوم واحد) لا تُحفظ في قائمة الأرشيف السحابي. */
export async function buildSplitSelection(event: H3Event, tenantId: string, day: string, ids: string[], user?: { role?: string; name?: string } | null, withDocs = true) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw createError({ statusCode: 400, statusMessage: 'تاريخ غير صالح' })
  const idset = new Set((ids || []).map(String))
  if (!idset.size) throw createError({ statusCode: 400, statusMessage: 'لم تُحدد أي معاملة' })
  const feeItems = await getFeeItems(event, tenantId)
  const [state, tenant] = await Promise.all([getSharedState(event, tenantId), getTenant(event, tenantId)])
  const all = transactionsOfDay(state.transactions, day)
  const selected = all.filter(t => idset.has(t.id))
  const rest = all.filter(t => !idset.has(t.id))
  if (!selected.length) throw createError({ statusCode: 400, statusMessage: 'المعاملات المحددة ليست ضمن معاملات اليوم' })
  const tn = tenant?.name || '', by = archiveByLine(user)
  const ps = await buildPair(event, tenantId, tn, selected, feeItems, `أرشيف مختار يوم ${day}`, `split_sel_${day}`, 24 * 3600, by, withDocs)
  const out: any = {
    day,
    selected: { count: ps.tx.count, total: ps.tx.total, txFileId: ps.txFileId, txName: `معاملات-مختارة-${day}.pdf`, txSize: ps.tx.bytes.length, ...(ps.unload ? { unloadFileId: ps.unload.fileId, unloadName: `تفريغ-مختار-${day}.pdf`, unloadSize: ps.unload.size, unloadCount: ps.unload.count } : {}) },
    rest: null as any
  }
  if (rest.length) {
    const pr = await buildPair(event, tenantId, tn, rest, feeItems, `أرشيف الباقي يوم ${day}`, `split_rest_${day}`, 24 * 3600, by, withDocs)
    out.rest = { count: pr.tx.count, total: pr.tx.total, txFileId: pr.txFileId, txName: `معاملات-الباقي-${day}.pdf`, txSize: pr.tx.bytes.length, ...(pr.unload ? { unloadFileId: pr.unload.fileId, unloadName: `تفريغ-الباقي-${day}.pdf`, unloadSize: pr.unload.size, unloadCount: pr.unload.count } : {}) }
  }
  return out
}

/** تصدير المعاملات: ملفات مستقلة لكل يوم (المعاملات + أرشيف التفريغ إن وُجد)، فلا تختلط معاملات تاريخين.
 * الملفات مؤقتة (يوم واحد) للتنزيل. الحد 31 يوماً في الطلب الواحد. */
export async function buildExportByDay(event: H3Event, tenantId: string, from = '', to = '', user?: { role?: string; name?: string } | null, withDocs = true) {
  const feeItems = await getFeeItems(event, tenantId)
  const [state, tenant] = await Promise.all([getSharedState(event, tenantId), getTenant(event, tenantId)])
  const byDay = new Map<string, any[]>()
  for (const t of state.transactions) {
    const d = baghdadDay(t.createdAt)
    if ((from && d < from) || (to && d > to)) continue
    if (!byDay.has(d)) byDay.set(d, [])
    byDay.get(d)!.push(t)
  }
  const days = [...byDay.keys()].sort()
  if (days.length > 31) throw createError({ statusCode: 400, statusMessage: `المعاملات موزعة على ${days.length} يوماً. اختر فترة لا تزيد على 31 يوماً.` })
  const files = []
  for (const day of days) {
    const p = await buildPair(event, tenantId, tenant?.name || '', byDay.get(day)!, feeItems, `معاملات يوم ${day}`, `export_${day}`, 24 * 3600, archiveByLine(user), withDocs)
    files.push({ day, count: p.tx.count, total: p.tx.total, txFileId: p.txFileId, txName: `معاملات-${day}.pdf`, txSize: p.tx.bytes.length, ...(p.unload ? { unloadFileId: p.unload.fileId, unloadName: `أرشيف-التفريغ-${day}.pdf`, unloadSize: p.unload.size, unloadCount: p.unload.count } : {}), attachmentsSkipped: p.tx.attachmentsSkipped })
  }
  return { files, count: files.reduce((s, f) => s + f.count, 0), total: files.reduce((s, f) => s + f.total, 0) }
}

/** حذف كل نسخ أرشيف يوم معيّن من السحابة (مع ملفاتها). المعاملات نفسها لا تُمس. */
export async function deleteDayArchives(event: H3Event, tenantId: string, day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw createError({ statusCode: 400, statusMessage: 'تاريخ غير صالح' })
  const list = (await listDailyArchives(event, tenantId)).filter(a => a.day === day)
  for (const rec of list) {
    for (const id of [rec.txFileId, rec.unloadFileId, rec.feesFileId]) if (id) await deleteCloudFile(event, tenantId, id).catch(() => {})
    await redisCommand(event, ['HDEL', key(tenantId), rec.id])
  }
  return { deleted: list.length }
}

/** تصفية الأرشيف: حذف كل المعاملات ومستنداتها ومسوداتها. الشركات والموظفون والإعدادات والأرشيف اليومي تبقى. */
export async function purgeTransactions(event: H3Event, tenantId: string) {
  const state = await getSharedState(event, tenantId)
  let files = 0
  for (const t of state.transactions) for (const a of (t.attachments || [])) {
    if (!a?.id || !/^[a-zA-Z0-9_-]{3,120}$/.test(String(a.id))) continue
    await deleteCloudFile(event, tenantId, String(a.id)); files++
    if (tenantId === DEFAULT_TENANT_ID) {
      const raw = await redisCommand(event, ['GET', LEGACY_KEYS.fileMeta(a.id)])
      let n = 0; try { n = Number(JSON.parse(String(raw || '{}')).chunks || 0) } catch {}
      for (let i = 0; i < Math.min(n, 400); i++) await redisCommand(event, ['DEL', LEGACY_KEYS.fileChunk(a.id, i)])
      await redisCommand(event, ['DEL', LEGACY_KEYS.fileMeta(a.id)])
    }
  }
  await redisCommand(event, ['DEL', tenantKeys(tenantId).transactions])
  await redisCommand(event, ['DEL', `tarabil:t:${assertTenantId(tenantId)}:drafts`])
  const revision = await bumpRevision(event, tenantId)
  return { transactions: state.transactions.length, files, revision }
}

/** حذف كل شيء في الأرشفة حرفياً: كل المعاملات ومستنداتها ومسوداتها + كل نسخ الأرشيف اليومي المحفوظة (كل الأيام) من السحابة. الشركات والموظفون والحسابات تبقى. */
export async function wipeArchiveEverything(event: H3Event, tenantId: string) {
  // 1) حذف كل نسخ الأرشيف اليومي المحفوظة (كل الأيام) وملفاتها من السحابة
  const list = await listDailyArchives(event, tenantId)
  let copies = 0
  for (const rec of list) {
    for (const id of [rec.txFileId, rec.unloadFileId, rec.feesFileId]) if (id) await deleteCloudFile(event, tenantId, id).catch(() => {})
    await redisCommand(event, ['HDEL', key(tenantId), rec.id]); copies++
  }
  // 2) حذف كل المعاملات ومستنداتها ومسوداتها
  const purged = await purgeTransactions(event, tenantId)
  return { ...purged, copies }
}
