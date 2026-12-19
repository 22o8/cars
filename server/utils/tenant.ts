// أسماء مفاتيح Redis لكل شركة تخليص (tenant).
// tenantId يأتي دائماً من الجلسة على الخادم، ولا يُقبل من جسم الطلب.

export const DEFAULT_TENANT_ID = 'default'
/** حساب لوحة الإدارة: شركة تخليص خاصة بلا بيانات، لمالك النظام فقط. */
export const PLATFORM_TENANT_ID = 'platform'

/** المفاتيح القديمة قبل v2 (بيانات شركة التخليص الافتراضية). لا تُحذف أثناء الترحيل. */
export const LEGACY_KEYS = {
  companies: 'tarabil:shared:companies:v1',
  transactions: 'tarabil:shared:transactions:v1',
  revision: 'tarabil:shared:revision:v1',
  unifiedRecent: 'tarabil:unified:recent',
  fileMeta: (id: string) => `tarabil:shared:file:${id}:meta`,
  fileChunk: (id: string, index: number) => `tarabil:shared:file:${id}:chunk:${index}`
}

const TENANT_ID_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/

export function assertTenantId(tenantId: unknown): string {
  const id = String(tenantId || '')
  if (!TENANT_ID_RE.test(id)) throw Object.assign(new Error('invalid tenant id'), { statusCode: 500, statusMessage: 'invalid tenant id' })
  return id
}

export function tenantKeys(tenantId: string) {
  const t = assertTenantId(tenantId)
  const p = `tarabil:t:${t}`
  return {
    companies: `${p}:shared:companies:v1`,
    transactions: `${p}:shared:transactions:v1`,
    revision: `${p}:shared:revision:v1`,
    unifiedRecent: `${p}:unified:recent`,
    fileMeta: (id: string) => `${p}:file:${id}:meta`,
    fileChunk: (id: string, index: number) => `${p}:file:${id}:chunk:${index}`
  }
}

/** مفاتيح الحسابات والجلسات على مستوى المنصة. */
export const ACCOUNT_KEYS = {
  tenants: 'tarabil:v2:tenants',
  tenantCode: (code: string) => `tarabil:v2:tenant-code:${normalizeTenantCode(code)}`,
  users: (tenantId: string) => `tarabil:v2:users:${assertTenantId(tenantId)}`,
  username: (tenantId: string, username: string) => `tarabil:v2:username:${assertTenantId(tenantId)}:${normalizeUsername(username)}`,
  session: (tokenHash: string) => `tarabil:v2:session:${tokenHash}`,
  loginFailures: (scope: string) => `tarabil:v2:login-fail:${scope}`,
  bootstrapDone: 'tarabil:v2:bootstrap-done',
  migration: (tenantId: string) => `tarabil:v2:migration:${assertTenantId(tenantId)}`,
  devices: 'tarabil:v2:devices'
}

export function normalizeTenantCode(code: unknown) {
  return String(code || '').trim().toUpperCase().replace(/\s+/g, '')
}

export function normalizeUsername(username: unknown) {
  return String(username || '').trim().toLowerCase()
}
