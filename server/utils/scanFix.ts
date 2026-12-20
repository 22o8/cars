import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { assertTenantId } from './tenant'
import { getSharedState } from './sharedState'
import type { ScannedTransaction } from './scanner'

// تصحيح قراءة السكنر بعد الذكاء الاصطناعي (بلا كلفة إضافية):
// 1) التصحيحات التي علّمها الموظفون سابقاً (قراءة خاطئة ← الصحيح) تُطبق مباشرة.
// 2) المطابقة مع القيم المعروفة من معاملات سابقة وصفحات نفس الدفعة:
//    - السائق والبضاعة: اختلاف همزة/تاء مربوطة/ياء، أو حرف أو حرفان فقط ← القيمة المعروفة.
//    - رقم السيارة لا يُصحح تقريبياً أبداً (رقم مختلف = سيارة مختلفة)، فقط بالتصحيحات المتعلّمة.
//    - السائق المعروف لنفس رقم السيارة له الأولوية.

export type FixField = 'driverName' | 'vehicleNumber' | 'goods'
export const FIX_FIELDS: FixField[] = ['driverName', 'vehicleNumber', 'goods']
export interface Correction { field: FixField; from: string }
export interface Hints { driverName?: string[]; vehicleNumber?: string[]; goods?: string[]; pairs?: { vehicleNumber: string; driverName: string }[] }

const fixKey = (tenantId: string, field: FixField) => `tarabil:t:${assertTenantId(tenantId)}:scan:fix:${field}`
const MAX_FIXES = 3000

export function normalize(s: string) {
  return String(s || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase()
}

export function distance(a: string, b: string) {
  if (a === b) return 0
  const m = a.length, n = b.length
  if (Math.abs(m - n) > 3) return 99
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[n]!
}

/** أقرب قيمة معروفة: مطابقة بعد التوحيد، أو فرق حرف/حرفين (لا يزيد عن 20% من الطول). */
export function closest(value: string, known: Map<string, { text: string; count: number }>) {
  const v = normalize(value)
  if (!v) return null
  const same = known.get(v)
  if (same) return same.text
  let best: { text: string; d: number; count: number } | null = null
  for (const [k, e] of known) {
    const d = distance(v, k)
    const limit = Math.min(2, Math.floor(Math.max(v.length, k.length) * 0.2))
    if (d > 0 && d <= limit && (!best || d < best.d || (d === best.d && e.count > best.count))) best = { text: e.text, d, count: e.count }
  }
  return best?.text ?? null
}

function addKnown(map: Map<string, { text: string; count: number }>, text: string, weight = 1) {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  const k = normalize(t)
  if (!k) return
  const e = map.get(k)
  if (e) e.count += weight
  else map.set(k, { text: t, count: weight })
}

export async function loadFixes(event: H3Event, tenantId: string) {
  const out = {} as Record<FixField, Map<string, string>>
  for (const f of FIX_FIELDS) {
    const raw = await redisCommand(event, ['HGETALL', fixKey(tenantId, f)])
    const m = new Map<string, string>()
    if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) m.set(String(raw[i]), String(raw[i + 1]))
    else for (const [k, v] of Object.entries(raw || {})) m.set(k, String(v))
    out[f] = m
  }
  return out
}

/** تعلّم تصحيح الموظف: إذا قرأ السكنر X وصححه الموظف إلى Y، يُصحح تلقائياً في المرات القادمة. */
export async function learnFixes(event: H3Event, tenantId: string, items: unknown) {
  let saved = 0
  for (const it of (Array.isArray(items) ? items : []).slice(0, 50)) {
    const field = String((it as any)?.field) as FixField
    if (!FIX_FIELDS.includes(field)) continue
    const from = normalize(String((it as any)?.from || '')).slice(0, 200)
    const to = String((it as any)?.to || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!from || !to || from === normalize(to)) continue
    const k = fixKey(tenantId, field)
    if (Number(await redisCommand(event, ['HLEN', k]) || 0) >= MAX_FIXES) continue
    await redisCommand(event, ['HSET', k, from, to]); saved++
  }
  return saved
}

export async function knownValues(event: H3Event, tenantId: string, hints: Hints = {}) {
  const state = await getSharedState(event, tenantId).catch(() => ({ transactions: [] as any[] }))
  const recent = [...state.transactions].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 1500)
  const drivers = new Map<string, { text: string; count: number }>(), goods = new Map<string, { text: string; count: number }>()
  const driverByVehicle = new Map<string, string>()
  for (const t of recent) {
    addKnown(drivers, t.driverName, 2); addKnown(goods, t.goods, 2)
    const v = normalize(t.vehicleNumber)
    if (v && t.driverName && !driverByVehicle.has(v)) driverByVehicle.set(v, String(t.driverName).trim())
  }
  for (const d of hints.driverName || []) addKnown(drivers, d)
  for (const g of hints.goods || []) addKnown(goods, g)
  for (const p of hints.pairs || []) { const v = normalize(p.vehicleNumber); if (v && p.driverName && !driverByVehicle.has(v)) driverByVehicle.set(v, p.driverName) }
  return { drivers, goods, driverByVehicle }
}

export async function applyScanFixes(event: H3Event, tenantId: string, list: ScannedTransaction[], hints: Hints = {}) {
  const fixes = await loadFixes(event, tenantId)
  const known = await knownValues(event, tenantId, hints)
  return list.map(t => {
    const corrected: Correction[] = []
    const set = (field: FixField, value: string) => {
      const before = (t as any)[field] as string
      if (!value || value === before) return
      corrected.push({ field, from: before }); (t as any)[field] = value
      t.uncertain = t.uncertain.filter(f => f !== field)
    }
    for (const f of FIX_FIELDS) { const learned = fixes[f].get(normalize((t as any)[f])); if (learned) set(f, learned) }
    const byVehicle = known.driverByVehicle.get(normalize(t.vehicleNumber))
    if (byVehicle && t.driverName && distance(normalize(byVehicle), normalize(t.driverName)) <= 3) set('driverName', byVehicle)
    else if (t.driverName) { const c = closest(t.driverName, known.drivers); if (c) set('driverName', c) }
    if (t.goods) { const c = closest(t.goods, known.goods); if (c) set('goods', c) }
    return { ...t, corrected }
  })
}
