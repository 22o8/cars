import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { installFakeRedis } from './fakeRedis.mjs'
const jiti = createJiti(import.meta.url)
const config = { redisUrl: 'https://redis.invalid', redisToken: 'test-only-redis', bootstrapSecret: 'test-only-bootstrap', agentDeviceId: 'office-1', agentDeviceToken: 'test-only-token' }
const store = installFakeRedis(config)
const api = p => jiti.import('../server/api/' + p, { default: true })
const bootstrap = await api('auth/bootstrap.post.ts'), login = await api('auth/login.post.ts'), me = await api('auth/me.get.ts')
const tenantsPost = await api('admin/tenants/index.post.ts'), tenantPatch = await api('admin/tenants/[id].post.ts')
const usersPost = await api('admin/users/index.post.ts'), usersGet = await api('admin/users/index.get.ts'), userPatch = await api('admin/users/[id].post.ts')
const overview = await api('admin/overview.get.ts'), platPost = await api('platform/settings.post.ts')
const testJob = await api('unified/test.post.ts'), feesPost = await api('settings/fees.post.ts'), syncCompany = await api('sync/company/index.post.ts')
const ev = (x = {}) => ({ headers: {}, context: {}, ...x })
async function signIn(code, u, p) { const e = ev({ body: { username: u, password: p, tenantCode: code } }); await login(e); const cookies = { tarabil_session: e.setCookies.tarabil_session.value }; return (x = {}) => ev({ cookies, ...x }) }
let OWNER, tenantB
beforeEach(async () => {
  store.clear()
  await bootstrap(ev({ body: { secret: config.bootstrapSecret, tenantName: 'المالك', tenantCode: 'OWN1', username: 'owner', displayName: 'المالك', password: 'owner-pass-1' } }))
  OWNER = await signIn('OWN1', 'owner', 'owner-pass-1')
  tenantB = (await tenantsPost(OWNER({ body: { name: 'مكتب ب', code: 'BBB' } }))).tenant
  await usersPost(OWNER({ body: { tenantId: tenantB.id, role: 'tenant_admin', username: 'mgr', displayName: 'مدير ب', password: 'mgr-pass-12' } }))
})

test('unified page is under maintenance by default and only the owner can switch it', async () => {
  assert.equal((await me(OWNER())).platform.unifiedMaintenance, true)
  await assert.rejects(() => testJob(OWNER()), { statusCode: 503 })
  const MGR = await signIn('BBB', 'mgr', 'mgr-pass-12')
  await assert.rejects(() => platPost(MGR({ body: { unifiedMaintenance: false } })), { statusCode: 403 })
  await platPost(OWNER({ body: { unifiedMaintenance: false } }))
  assert.equal((await testJob(OWNER())).job.status, 'pending')
})

test('a clearance-company manager manages only their own company', async () => {
  const MGR = await signIn('BBB', 'mgr', 'mgr-pass-12')
  assert.equal((await me(MGR())).user.role, 'tenant_admin')
  // يرى كل صفحات شركته ويدير إعداداتها
  assert.equal((await syncCompany(MGR({ body: { id: 'c1', name: 'عميل' } }))).ok, true)
  assert.ok((await feesPost(MGR({ body: { items: [{ name: 'رسم', amount: 1000 }] } }))).items.length)
  // ينشئ موظفين في شركته فقط، ولا ينشئ مدراء
  const emp = (await usersPost(MGR({ body: { tenantId: 'default', role: 'tenant_admin', username: 'emp', displayName: 'موظف', password: 'emp-pass-12' } }))).user
  assert.equal(emp.tenantId, tenantB.id); assert.equal(emp.role, 'employee')
  assert.ok((await usersGet(MGR({ query: { tenantId: 'default' } }))).users.every(u => u.tenantId === tenantB.id))
  await assert.rejects(() => overview(MGR()), { statusCode: 403 })
  await assert.rejects(() => tenantPatch(MGR({ params: { id: tenantB.id }, body: { code: 'XXX' } })), { statusCode: 403 })
  // لا يعدّل مديراً آخر
  const other = (await usersPost(OWNER({ body: { tenantId: tenantB.id, role: 'tenant_admin', username: 'mgr2', displayName: 'مدير 2', password: 'mgr2-pass-1' } }))).user
  await assert.rejects(() => userPatch(MGR({ params: { id: other.id }, body: { active: false } })), { statusCode: 403 })
})

test('owner sees every company, renames codes and usernames; old code stops working', async () => {
  const o = await overview(OWNER())
  assert.equal(o.tenants.length, 2)
  const b = o.tenants.find(t => t.id === tenantB.id); assert.equal(b.managers.length, 1)
  await tenantPatch(OWNER({ params: { id: tenantB.id }, body: { code: 'NEWB', name: 'مكتب ب الجديد' } }))
  await assert.rejects(() => signIn('BBB', 'mgr', 'mgr-pass-12'), { statusCode: 401 })
  const mgr = b.managers[0]
  await userPatch(OWNER({ params: { id: mgr.id }, body: { tenantId: tenantB.id, username: 'boss.b', displayName: 'أبو علي' } }))
  const MGR = await signIn('NEWB', 'boss.b', 'mgr-pass-12')
  assert.equal((await me(MGR())).user.displayName, 'أبو علي')
  await assert.rejects(() => tenantPatch(OWNER({ params: { id: tenantB.id }, body: { code: 'OWN1' } })), { statusCode: 409 })
  await assert.rejects(() => signIn('NEWB', 'mgr', 'mgr-pass-12'), { statusCode: 401 })
})

test('owner account cannot be edited by others and cannot be demoted', async () => {
  const self = (await me(OWNER())).user
  const MGR = await signIn('BBB', 'mgr', 'mgr-pass-12')
  await assert.rejects(() => userPatch(MGR({ params: { id: self.id }, body: { tenantId: 'default', active: false } })), { statusCode: 404 })
  await assert.rejects(() => userPatch(OWNER({ params: { id: self.id }, body: { active: false } })), { statusCode: 409 })
})

test('separate admin-dashboard account 22o8 / 127001; old owner becomes manager of their company', async () => {
  const platAcct = await api('admin/platform-account.post.ts')
  const syncState = await api('sync/state.get.ts')
  await assert.rejects(() => platAcct(OWNER({ body: { username: '22o8', code: '127001', password: '1' } })), { statusCode: 400 })
  // فشل كلمة المرور الضعيفة لا يترك حساباً نصف منشأ يمنع المحاولة التالية
  const r = await platAcct(OWNER({ body: { username: '22o8', code: '127001', password: 'dash-pass-123', demoteSelf: true } }))
  assert.equal(r.username, '22o8'); assert.equal(r.tenantCode, '127001'); assert.equal(r.demoted, true)
  assert.equal((await me(OWNER())).authenticated, false, 'old owner session ends')
  const OLD = await signIn('OWN1', 'owner', 'owner-pass-1')
  assert.equal((await me(OLD())).user.role, 'tenant_admin')
  await assert.rejects(() => overview(OLD()), { statusCode: 403 })
  const DASH = await signIn('127001', '22o8', 'dash-pass-123')
  assert.equal((await me(DASH())).user.role, 'system_admin')
  const o = await overview(DASH())
  assert.equal(o.platformAccount.code, '127001')
  assert.ok(!o.tenants.some(t => t.id === 'platform'), 'dashboard tenant is not listed as a clearance company')
  assert.equal((await syncState(DASH())).transactions.length, 0, 'dashboard account has no transactions')
  await assert.rejects(() => platAcct(DASH({ body: { username: 'x22', code: 'ZZZ1', password: 'dash-pass-123' } })), { statusCode: 409 })
})
