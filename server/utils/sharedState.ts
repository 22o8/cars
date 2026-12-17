import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { tenantKeys } from './tenant'

// بيانات الشركات والمعاملات لكل شركة تخليص. tenantId يأتي من الجلسة فقط.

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

function parseValues<T>(raw: any): T[] {
  const hash = decodeHash(raw)
  const list: T[] = []
  for (const value of Object.values(hash)) {
    try { list.push(JSON.parse(value) as T) } catch {}
  }
  return list
}

export async function getSharedState(event: H3Event, tenantId: string) {
  const k = tenantKeys(tenantId)
  const [companiesRaw, transactionsRaw, revisionRaw] = await Promise.all([
    redisCommand(event, ['HGETALL', k.companies]),
    redisCommand(event, ['HGETALL', k.transactions]),
    redisCommand(event, ['GET', k.revision])
  ])
  return {
    revision: Number(revisionRaw || 0),
    companies: parseValues<any>(companiesRaw),
    transactions: parseValues<any>(transactionsRaw)
  }
}

export async function getRevision(event: H3Event, tenantId: string) {
  return Number(await redisCommand(event, ['GET', tenantKeys(tenantId).revision]) || 0)
}

export async function bumpRevision(event: H3Event, tenantId: string) {
  return Number(await redisCommand(event, ['INCR', tenantKeys(tenantId).revision]) || 0)
}

function stripClientTenant(record: any, tenantId: string) {
  // لا نثق بأي tenantId قادم من المتصفح.
  return { ...record, tenantId }
}

export async function upsertCompany(event: H3Event, tenantId: string, company: any, onlyIfMissing = false) {
  if (!company?.id) return false
  const key = tenantKeys(tenantId).companies
  const value = JSON.stringify(stripClientTenant(company, tenantId))
  const result = await redisCommand(event, onlyIfMissing ? ['HSETNX', key, String(company.id), value] : ['HSET', key, String(company.id), value])
  if (!onlyIfMissing || Number(result || 0) > 0) await bumpRevision(event, tenantId)
  return true
}

export async function deleteCompany(event: H3Event, tenantId: string, id: string) {
  await redisCommand(event, ['HDEL', tenantKeys(tenantId).companies, id])
  return bumpRevision(event, tenantId)
}

export async function upsertTransaction(event: H3Event, tenantId: string, tx: any, onlyIfMissing = false) {
  if (!tx?.id) return false
  const key = tenantKeys(tenantId).transactions
  const value = JSON.stringify(stripClientTenant(tx, tenantId))
  const result = await redisCommand(event, onlyIfMissing ? ['HSETNX', key, String(tx.id), value] : ['HSET', key, String(tx.id), value])
  if (!onlyIfMissing || Number(result || 0) > 0) await bumpRevision(event, tenantId)
  return true
}

export async function getTransaction(event: H3Event, tenantId: string, id: string) {
  const raw = await redisCommand(event, ['HGET', tenantKeys(tenantId).transactions, id])
  try { return raw ? JSON.parse(String(raw)) : null } catch { return null }
}

export async function resetTransactions(event: H3Event, tenantId: string) {
  await redisCommand(event, ['DEL', tenantKeys(tenantId).transactions])
  return bumpRevision(event, tenantId)
}
