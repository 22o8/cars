import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { assertTenantId, tenantKeys, DEFAULT_TENANT_ID, LEGACY_KEYS } from './tenant'
import { getSharedState, bumpRevision } from './sharedState'
import { getFeeItems } from './feeSettings'
import { getTenant } from './accounts'
import { baghdadDay, buildArchivePdf } from './archiveReport'
import { deleteCloudFile, writeCloudFile } from './cloudFileStore'

// الأرشيف اليومي: ملف PDF لكل يوم (معاملات أُنشئت في ذلك اليوم بتوقيت بغداد) يُحفظ في السحابة 45 يوماً.
export const DAILY_TTL = 45 * 24 * 3600
const key = (tenantId: string) => `tarabil:t:${assertTenantId(tenantId)}:archives`

export interface DailyArchive { day: string; fileId: string; name: string; count: number; total: number; size: number; attachmentsIncluded: number; attachmentsSkipped: number; createdAt: string; auto: boolean }

export async function listDailyArchives(event: H3Event, tenantId: string): Promise<DailyArchive[]> {
  const raw = await redisCommand(event, ['HGETALL', key(tenantId)])
  const vals: string[] = Array.isArray(raw) ? raw.filter((_: any, i: number) => i % 2 === 1) : Object.values(raw || {}) as string[]
  const cutoff = baghdadDay(new Date(Date.now() - DAILY_TTL * 1000).toISOString())
  return vals.map(v => { try { return JSON.parse(v) as DailyArchive } catch { return null } })
    .filter((a): a is DailyArchive => !!a && a.day >= cutoff)
    .sort((a, b) => b.day.localeCompare(a.day))
}

export function transactionsOfDay(transactions: any[], day: string) {
  return transactions.filter(t => baghdadDay(t.createdAt) === day)
}

export async function buildDailyArchive(event: H3Event, tenantId: string, day: string, auto: boolean): Promise<DailyArchive> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw createError({ statusCode: 400, statusMessage: 'تاريخ غير صالح' })
  const [state, feeItems, tenant] = await Promise.all([getSharedState(event, tenantId), getFeeItems(event, tenantId), getTenant(event, tenantId)])
  const list = transactionsOfDay(state.transactions, day)
  // لا نستبدل أرشيفاً محفوظاً بنسخة أقل (مثلاً بعد التصفية)، والتشغيل التلقائي لا يكرر يوماً محفوظاً.
  const prevRaw = await redisCommand(event, ['HGET', key(tenantId), day])
  if (prevRaw) {
    const prev = JSON.parse(String(prevRaw)) as DailyArchive
    if (auto || list.length < prev.count) return prev
  }
  const r = await buildArchivePdf(event, { tenantId, title: `أرشيف يوم ${day}`, tenantName: tenant?.name || '', transactions: list, feeItems, includeAttachments: true })
  // اسم ملف جديد في كل حفظ، حتى لا ينزّل المتصفح نسخة قديمة محفوظة عنده.
  const fileId = `archive_${day}_${Date.now().toString(36)}`
  await writeCloudFile(event, tenantId, fileId, r.bytes, 'application/pdf', DAILY_TTL)
  const rec: DailyArchive = { day, fileId, name: `أرشيف-${day}.pdf`, count: r.count, total: r.total, size: r.bytes.length, attachmentsIncluded: r.attachmentsIncluded, attachmentsSkipped: r.attachmentsSkipped, createdAt: new Date().toISOString(), auto }
  await redisCommand(event, ['HSET', key(tenantId), day, JSON.stringify(rec)])
  if (prevRaw) { try { const prev = JSON.parse(String(prevRaw)); if (prev.fileId && prev.fileId !== fileId) await deleteCloudFile(event, tenantId, prev.fileId) } catch {} }
  return rec
}

/** تصدير المعاملات: ملف PDF مستقل لكل يوم، فلا تختلط معاملات تاريخين في ملف واحد.
 * الملفات مؤقتة (يوم واحد) للتنزيل. الحد 31 يوماً في الطلب الواحد. */
export async function buildExportByDay(event: H3Event, tenantId: string, from = '', to = '') {
  const [state, feeItems, tenant] = await Promise.all([getSharedState(event, tenantId), getFeeItems(event, tenantId), getTenant(event, tenantId)])
  const byDay = new Map<string, any[]>()
  for (const t of state.transactions) {
    const d = baghdadDay(t.createdAt)
    if ((from && d < from) || (to && d > to)) continue
    if (!byDay.has(d)) byDay.set(d, [])
    byDay.get(d)!.push(t)
  }
  const days = [...byDay.keys()].sort()
  if (days.length > 31) throw createError({ statusCode: 400, statusMessage: `المعاملات موزعة على ${days.length} يوماً. اختر فترة لا تزيد على 31 يوماً.` })
  const stamp = Date.now().toString(36)
  const files = []
  for (const day of days) {
    const r = await buildArchivePdf(event, { tenantId, title: `معاملات يوم ${day}`, tenantName: tenant?.name || '', transactions: byDay.get(day)!, feeItems, includeAttachments: true })
    const fileId = `export_${day}_${stamp}`
    await writeCloudFile(event, tenantId, fileId, r.bytes, 'application/pdf', 24 * 3600)
    files.push({ day, fileId, name: `معاملات-${day}.pdf`, size: r.bytes.length, count: r.count, total: r.total, attachmentsSkipped: r.attachmentsSkipped })
  }
  return { files, count: files.reduce((s, f) => s + f.count, 0), total: files.reduce((s, f) => s + f.total, 0) }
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
