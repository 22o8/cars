import type { H3Event } from 'h3'
import { randomBytes } from 'node:crypto'
import { redisCommand } from './redis'
import { assertTenantId } from './tenant'

// مسودات المعاملات من السكنر الجماعي. لكل شركة تخليص قائمتها.
export interface TransactionDraft {
  id: string; companyId: string; companyName: string; scannedCompanyName: string; driverName: string; vehicleNumber: string; goods: string; declarationNo?: string; uncertain?: string[]; scanned?: Record<string, string>; corrected?: Record<string, string>
  direction: 'import' | 'export'; attachment?: { id: string; name: string; mime: string; size: number }; attachments?: { id: string; name: string; mime: string; size: number }[]
  createdAt: string; createdBy: string
}
const key = (tenantId: string) => `tarabil:t:${assertTenantId(tenantId)}:drafts`

export async function listDrafts(event: H3Event, tenantId: string) {
  const raw = await redisCommand(event, ['HGETALL', key(tenantId)])
  const values: string[] = Array.isArray(raw) ? raw.filter((_: any, i: number) => i % 2 === 1) : Object.values(raw || {}) as string[]
  return values.map(v => { try { return JSON.parse(v) as TransactionDraft } catch { return null } }).filter(Boolean)
    .sort((a, b) => a!.createdAt.localeCompare(b!.createdAt)) as TransactionDraft[]
}

const clean = (v: any, n: number) => String(v ?? '').trim().slice(0, n)
const pickFields = (o: any) => { const r: Record<string, string> = {}; for (const f of ['driverName', 'vehicleNumber', 'goods']) if (o && typeof o[f] === 'string' && o[f]) r[f] = clean(o[f], 200); return r }

export async function saveDraft(event: H3Event, tenantId: string, input: any, by: string) {
  const id = /^d[a-f0-9]{12}$/.test(String(input?.id || '')) ? String(input.id) : 'd' + randomBytes(6).toString('hex')
  const rawAtts = Array.isArray(input?.attachments) ? input.attachments : (input?.attachment ? [input.attachment] : [])
  const attList = rawAtts.slice(0, 40)
    .map((a: any) => a?.id && /^[a-zA-Z0-9_-]{3,120}$/.test(String(a.id)) ? { id: String(a.id), name: clean(a.name, 160), mime: clean(a.mime, 80), size: Number(a.size) || 0 } : null)
    .filter(Boolean) as { id: string; name: string; mime: string; size: number }[]
  const draft: TransactionDraft = {
    id, companyId: clean(input?.companyId, 80), companyName: clean(input?.companyName, 200), scannedCompanyName: clean(input?.scannedCompanyName, 200),
    driverName: clean(input?.driverName, 120), vehicleNumber: clean(input?.vehicleNumber, 60), goods: clean(input?.goods, 200), declarationNo: clean(input?.declarationNo, 60),
    direction: input?.direction === 'export' ? 'export' : 'import',
    scanned: pickFields(input?.scanned), corrected: pickFields(input?.corrected),
    uncertain: (Array.isArray(input?.uncertain) ? input.uncertain : []).filter((f: any) => ['companyName', 'driverName', 'vehicleNumber', 'goods'].includes(f)),
    attachment: attList[0],
    attachments: attList,
    createdAt: clean(input?.createdAt, 40) || new Date().toISOString(), createdBy: by
  }
  await redisCommand(event, ['HSET', key(tenantId), id, JSON.stringify(draft)])
  return draft
}

export async function deleteDraft(event: H3Event, tenantId: string, id: string) {
  return Number(await redisCommand(event, ['HDEL', key(tenantId), id]) || 0) > 0
}
