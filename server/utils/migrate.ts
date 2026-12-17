import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { ACCOUNT_KEYS, LEGACY_KEYS, tenantKeys } from './tenant'

// ترحيل بيانات ما قبل v2 إلى شركة تخليص واحدة.
// - لا يحذف المفاتيح القديمة (تبقى نسخة احتياطية).
// - HSETNX يمنع التكرار ويمنع الكتابة فوق بيانات أحدث في مفاتيح الشركة.
// - إعادة التشغيل آمنة: تشغيل ثانٍ لا يغيّر شيئاً.
// الملفات وطلبات الإجراء الموحد القديمة لا تُنسخ؛ تُقرأ للشركة الافتراضية من المفاتيح القديمة (fallback).

function decodeHash(raw: any): Record<string, string> {
  if (!raw) return {}
  if (Array.isArray(raw)) {
    const out: Record<string, string> = {}
    for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = String(raw[i + 1])
    return out
  }
  if (typeof raw === 'object') return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, String(v)]))
  return {}
}

export function withImportDirection(tx: any) {
  return tx.direction === 'import' || tx.direction === 'export' ? tx : { ...tx, direction: 'import' }
}

export async function migrateLegacyToTenant(event: H3Event, tenantId: string) {
  const keys = tenantKeys(tenantId)
  const report = { tenantId, companiesCopied: 0, transactionsCopied: 0, directionFixed: 0, skippedInvalid: 0, at: new Date().toISOString() }

  const legacyCompanies = decodeHash(await redisCommand(event, ['HGETALL', LEGACY_KEYS.companies]))
  for (const [id, raw] of Object.entries(legacyCompanies)) {
    let company: any
    try { company = JSON.parse(raw) } catch { report.skippedInvalid++; continue }
    const added = await redisCommand(event, ['HSETNX', keys.companies, id, JSON.stringify(company)])
    if (Number(added || 0)) report.companiesCopied++
  }

  const legacyTransactions = decodeHash(await redisCommand(event, ['HGETALL', LEGACY_KEYS.transactions]))
  for (const [id, raw] of Object.entries(legacyTransactions)) {
    let tx: any
    try { tx = JSON.parse(raw) } catch { report.skippedInvalid++; continue }
    const added = await redisCommand(event, ['HSETNX', keys.transactions, id, JSON.stringify(withImportDirection(tx))])
    if (Number(added || 0)) report.transactionsCopied++
  }

  // أي معاملة في مفاتيح الشركة بلا اتجاه تُعدّ استيراداً.
  const current = decodeHash(await redisCommand(event, ['HGETALL', keys.transactions]))
  for (const [id, raw] of Object.entries(current)) {
    let tx: any
    try { tx = JSON.parse(raw) } catch { continue }
    if (tx.direction === 'import' || tx.direction === 'export') continue
    await redisCommand(event, ['HSET', keys.transactions, id, JSON.stringify(withImportDirection(tx))])
    report.directionFixed++
  }

  if (report.companiesCopied || report.transactionsCopied || report.directionFixed) {
    // رقم المراجعة يبدأ من رقم المراجعة القديم حتى تلتقط الأجهزة التغيير.
    const legacyRevision = Number(await redisCommand(event, ['GET', LEGACY_KEYS.revision]) || 0)
    const currentRevision = Number(await redisCommand(event, ['GET', keys.revision]) || 0)
    if (legacyRevision > currentRevision) await redisCommand(event, ['SET', keys.revision, String(legacyRevision)])
    await redisCommand(event, ['INCR', keys.revision])
  }
  await redisCommand(event, ['SET', ACCOUNT_KEYS.migration(tenantId), JSON.stringify(report)])
  return report
}
