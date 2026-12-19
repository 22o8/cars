import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { installFakeRedis } from './fakeRedis.mjs'
const jiti = createJiti(import.meta.url)
const config = { agentDeviceId: 'legacy-device', agentDeviceToken: 'test-only-legacy-token', redisUrl: 'https://redis.invalid', redisToken: 'test-only-redis' }
const store = installFakeRedis(config)
const api = p => jiti.import('../server/api/' + p, { default: true })
const accounts = await jiti.import('../server/utils/accounts.ts')
const { registerDevice, setDeviceActive } = await jiti.import('../server/utils/devices.ts')
const { LEGACY_KEYS } = await jiti.import('../server/utils/tenant.ts')
const login = await api('auth/login.post.ts')
const syncState = await api('sync/state.get.ts')
const syncTx = await api('sync/transaction/index.post.ts')
const syncCompany = await api('sync/company/index.post.ts')
const syncReset = await api('sync/transactions-reset.post.ts')
const syncBootstrap = await api('sync/bootstrap.post.ts')
const testJob = await api('unified/test.post.ts')
const getJob = await api('unified/jobs/[id].get.ts')
const delJob = await api('unified/jobs/[id]/delete.delete.ts')
const cancelJob = await api('unified/jobs/[id]/cancel.post.ts')
const recent = await api('unified/recent.get.ts')
const control = await api('agent/jobs/[id]/control.get.ts')
const complete = await api('agent/complete.post.ts')
const fileInit = await api('files/[id]/init.post.ts')
const fileMeta = await api('files/[id]/meta.get.ts')
const adminDevices = await api('admin/devices/index.post.ts')

const ev = (extra = {}) => ({ headers: {}, context: {}, ...extra })
let A, B, A_EMP, deviceB
async function signIn(code, username, password) {
  const e = ev({ body: { username, password, tenantCode: code } }); await login(e)
  const cookies = { tarabil_session: e.setCookies.tarabil_session.value }
  return (extra = {}) => ev({ cookies, ...extra })
}
const agent = (id, token, extra = {}) => ev({ headers: { authorization: 'Bearer ' + token, 'x-tarabil-device-id': id }, ...extra })

beforeEach(async () => {
  store.clear()
  store.set('tarabil:v2:platform:settings', JSON.stringify({ unifiedMaintenance: false }))
  await accounts.createTenant(ev(), { id: 'default', name: 'أ', code: 'AAA' })
  const tb = await accounts.createTenant(ev(), { name: 'ب', code: 'BBB' })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'boss', displayName: 'مدير', password: 'boss-pass-1', role: 'system_admin' })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'emp', displayName: 'موظف', password: 'emp-pass-12', pages: ['unified', 'transactions'] })
  await accounts.createUser(ev(), { tenantId: tb.id, username: 'emp', displayName: 'موظف ب', password: 'emp-pass-b1', pages: ['unified', 'transactions', 'companies'] })
  A = await signIn('AAA', 'boss', 'boss-pass-1')
  A_EMP = await signIn('AAA', 'emp', 'emp-pass-12')
  B = await signIn('BBB', 'emp', 'emp-pass-b1')
  deviceB = { tenantId: tb.id }
})

test('transactions and companies are invisible across tenants; client tenantId is ignored', async () => {
  await syncTx(A_EMP({ body: { id: 't1', serial: 'A-1' } }))
  await syncTx(B({ body: { id: 't2', serial: 'B-1', tenantId: 'default' } }))
  const a = await syncState(A()), b = await syncState(B())
  assert.deepEqual(a.transactions.map(t => t.id), ['t1'])
  assert.deepEqual(b.transactions.map(t => t.id), ['t2'])
  assert.notEqual(b.transactions[0].tenantId, 'default')
  await syncCompany(B({ body: { id: 'c1', name: 'شركة ب' } }))
  assert.equal((await syncState(A())).companies.length, 0)
})

test('server enforces page permissions and admin-only actions', async () => {
  await assert.rejects(() => syncCompany(A_EMP({ body: { id: 'c1', name: 'x' } })), { statusCode: 403 })
  await assert.rejects(() => syncReset(A_EMP()), { statusCode: 403 })
  await assert.rejects(() => syncState(ev()), { statusCode: 401 })
  await syncTx(A_EMP({ body: { id: 't1' } })); await syncTx(B({ body: { id: 't2' } }))
  await syncReset(A())
  assert.equal((await syncState(A())).transactions.length, 0)
  assert.equal((await syncState(B())).transactions.length, 1, 'reset only touches own tenant')
})

test('browser bootstrap writes only into the session tenant', async () => {
  await syncBootstrap(B({ body: { companies: [{ id: 'c9', name: 'محلي' }], transactions: [{ id: 'tx9' }] } }))
  assert.equal((await syncState(A())).transactions.length, 0)
  assert.equal((await syncState(B())).transactions.length, 1)
})

test('unified jobs are isolated and routed to the tenant device only', async () => {
  await assert.rejects(() => testJob(B()), { statusCode: 503 }, 'tenant without a device cannot queue')
  const { token } = await registerDevice(ev(), { tenantId: deviceB.tenantId, deviceId: 'office-b' })
  const jobA = (await testJob(A_EMP())).job, jobB = (await testJob(B())).job
  assert.equal(jobA.deviceId, 'legacy-device'); assert.equal(jobA.tenantId, 'default')
  assert.equal(jobB.deviceId, 'office-b')
  assert.deepEqual((await recent(B())).jobs.map(j => j.id), [jobB.id])
  await assert.rejects(() => getJob(B({ params: { id: jobA.id } })), { statusCode: 404 })
  await assert.rejects(() => cancelJob(B({ params: { id: jobA.id } })), { statusCode: 404 })
  await delJob(B({ params: { id: jobA.id } }))
  assert.ok(store.get('tarabil:unified:job:' + jobA.id), 'other tenant cannot delete the job')
  // جهاز شركة ب لا يتحكم بطلب شركة أ
  await assert.rejects(() => control(agent('office-b', token, { params: { id: jobA.id } })), { statusCode: 403 })
  const j = JSON.parse(store.get('tarabil:unified:job:' + jobA.id)); j.status = 'processing'; store.set('tarabil:unified:job:' + jobA.id, JSON.stringify(j))
  await assert.rejects(() => complete(agent('office-b', token, { body: { id: jobA.id, ok: false } })), { statusCode: 403 })
  await assert.rejects(() => control(agent('office-b', 'wrong-token', { params: { id: jobB.id } })), { statusCode: 401 })
  assert.equal((await control(agent('office-b', token, { params: { id: jobB.id } }))).status, 'pending')
  await setDeviceActive(ev(), 'office-b', false)
  await assert.rejects(() => control(agent('office-b', token, { params: { id: jobB.id } })), { statusCode: 401 })
})

test('legacy jobs without tenantId belong to the default tenant', async () => {
  store.set('tarabil:unified:job:old1', JSON.stringify({ id: 'old1', kind: 'execute', status: 'done', deviceId: 'legacy-device', companyCode: '1', requestedAt: '2026-01-01', attempts: 1 }))
  store.set(LEGACY_KEYS.unifiedRecent, ['old1'])
  assert.deepEqual((await recent(A_EMP())).jobs.map(j => j.id), ['old1'])
  await registerDevice(ev(), { tenantId: deviceB.tenantId, deviceId: 'office-b' })
  assert.equal((await recent(B())).jobs.length, 0)
  await assert.rejects(() => getJob(B({ params: { id: 'old1' } })), { statusCode: 404 })
  assert.equal((await control(agent('legacy-device', config.agentDeviceToken, { params: { id: 'old1' } }))).status, 'done')
})

test('files are per tenant; pre-v2 files stay readable for the default tenant only', async () => {
  await fileInit(B({ params: { id: 'file_b1' }, body: { size: 3, chunks: 1, mime: 'image/png' } }))
  await assert.rejects(() => fileMeta(A({ params: { id: 'file_b1' } })), { statusCode: 404 })
  assert.equal((await fileMeta(B({ params: { id: 'file_b1' } }))).mime, 'image/png')
  store.set(LEGACY_KEYS.fileMeta('file_old'), JSON.stringify({ id: 'file_old', mime: 'application/pdf' }))
  assert.equal((await fileMeta(A({ params: { id: 'file_old' } }))).mime, 'application/pdf')
  await assert.rejects(() => fileMeta(B({ params: { id: 'file_old' } })), { statusCode: 404 })
  await assert.rejects(() => fileMeta(B({ params: { id: '../x' } })), { statusCode: 400 })
})

test('only the system admin registers devices; token is returned once and stored hashed', async () => {
  await assert.rejects(() => adminDevices(B({ body: { tenantId: deviceB.tenantId } })), { statusCode: 403 })
  const r = await adminDevices(A({ body: { tenantId: deviceB.tenantId, deviceId: 'office-b2' } }))
  assert.ok(r.token.length > 30); assert.equal('tokenHash' in r.device, false)
  const all = [...store.values()].flatMap(v => v instanceof Map ? [...v.values()] : [v])
  assert.ok(!all.some(v => typeof v === 'string' && v.includes(r.token)))
  await assert.rejects(() => adminDevices(A({ body: { tenantId: deviceB.tenantId, deviceId: 'legacy-device' } })), { statusCode: 409 })
})
