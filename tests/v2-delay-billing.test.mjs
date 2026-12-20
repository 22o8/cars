import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { installFakeRedis } from './fakeRedis.mjs'
const jiti = createJiti(import.meta.url, { alias: { '~': new URL('..', import.meta.url).pathname.replace(/\/$/, '') } })
const config = { redisUrl: 'https://redis.invalid', redisToken: 'test-only-redis' }
const store = installFakeRedis(config)
const delay = await jiti.import('../utils/delay.ts')
const { checkDelays } = await jiti.import('../server/utils/delayAlerts.ts')
const { upsertTransaction } = await jiti.import('../server/utils/sharedState.ts')
const accounts = await jiti.import('../server/utils/accounts.ts')
const api = p => jiti.import('../server/api/' + p, { default: true })
const login = await api('auth/login.post.ts'), syncTx = await api('sync/transaction/index.post.ts')
const billGet = await api('admin/billing/index.get.ts'), billPost = await api('admin/billing/[id].post.ts')
const ev = (x = {}) => ({ headers: {}, context: {}, ...x })
async function signIn(code, u, p) { const e = ev({ body: { username: u, password: p, tenantCode: code } }); await login(e); const cookies = { tarabil_session: e.setCookies.tarabil_session.value }; return (x = {}) => ev({ cookies, ...x }) }
beforeEach(() => store.clear())
const M = 60_000, B = Date.UTC(2026, 0, 1)
const tx = (o = {}) => ({ id: 't1', serial: '1', companyName: 'مراعي', createdAt: new Date(B).toISOString(), stages: [{ key: 'created', label: 'إنشاء المعاملة', status: 'done', completedAt: new Date(B).toISOString() }, { key: 'asycuda', label: 'الأسكودة', status: 'pending' }, { key: 'x_manager', label: 'مدير', status: 'pending' }], ...o })

test('alert schedule: 30 min, then the wait doubles (1h, 2h, 4h) and stays at most 4h', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(delay.alertAtMinutes), [30, 90, 210, 450, 690, 930])
  assert.equal(delay.alertsDue(29), 0); assert.equal(delay.alertsDue(30), 1); assert.equal(delay.alertsDue(89), 1); assert.equal(delay.alertsDue(90), 2)
})

test('delay counts from the last completed stage; finished or problem transactions are not late', () => {
  const t = tx()
  const d = delay.delayInfo(t, B + 45 * M)
  assert.equal(d.minutes, 45); assert.equal(d.stageLabel, 'الأسكودة'); assert.ok(d.late)
  t.stages[1].status = 'done'; t.stages[1].completedAt = new Date(B + 40 * M).toISOString()
  const d2 = delay.delayInfo(t, B + 45 * M)
  assert.equal(d2.minutes, 5, 'reset after completing a stage'); assert.equal(d2.stageLabel, 'مدير'); assert.ok(!d2.late)
  assert.equal(delay.delayInfo(tx({ stages: [{ key: 'a', label: 'a', status: 'blocked' }] }), 99 * M), null)
  assert.equal(delay.delayInfo(tx({ deliveredAt: new Date(B + 1).toISOString() }), B + 99 * M), null)
})

test('server check: one alert per due step, nothing in between, resets after progress', async () => {
  await upsertTransaction(ev(), 'default', tx())
  assert.equal(await checkDelays(ev(), 'default', B + 20 * M), 0)
  assert.equal(await checkDelays(ev(), 'default', B + 31 * M), 1, 'first alert at 30 min')
  assert.equal(await checkDelays(ev(), 'default', B + 60 * M), 0, 'no repeat before 1h more')
  assert.equal(await checkDelays(ev(), 'default', B + 91 * M), 1, 'second after doubling')
  assert.equal(await checkDelays(ev(), 'default', B + 2000 * M), 1, 'long gap: only one alert')
  const t = tx(); t.stages[1].status = 'done'; t.stages[1].completedAt = new Date(B + 2000 * M).toISOString()
  await upsertTransaction(ev(), 'default', t)
  assert.equal(await checkDelays(ev(), 'default', B + 2010 * M), 0)
  assert.equal(await checkDelays(ev(), 'default', B + 2031 * M), 1, 'new stage starts again at 30 min')
})

test('billing: counts new transactions since last payment at 1,000 each; paid resets to zero; owner only', async () => {
  const p = await accounts.createTenant(ev(), { id: 'platform', name: 'الإدارة', code: 'OWN' })
  await accounts.createTenant(ev(), { id: 'default', name: 'مكتب أ', code: 'AAA' })
  await accounts.createUser(ev(), { tenantId: 'platform', username: '22o8', displayName: 'المالك', password: 'owner-pass-1', role: 'system_admin' })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'boss', displayName: 'محمد', password: 'boss-pass-1', role: 'tenant_admin' })
  const OWN = await signIn('OWN', '22o8', 'owner-pass-1'), BOSS = await signIn('AAA', 'boss', 'boss-pass-1')
  for (const id of ['a', 'b', 'c']) await syncTx(BOSS({ body: { id, serial: id, createdAt: new Date().toISOString() } }))
  await syncTx(BOSS({ body: { id: 'a', serial: 'a', createdAt: new Date().toISOString(), goods: 'edit' } }))
  await assert.rejects(() => billGet(BOSS()), { statusCode: 403 })
  let row = (await billGet(OWN())).tenants.find(t => t.id === 'default')
  assert.deepEqual([row.count, row.price, row.total, row.paid, row.managers], [3, 1000, 3000, false, ['محمد']])
  const paid = await billPost(OWN({ params: { id: 'default' }, body: { action: 'paid' } }))
  assert.equal(paid.billing.count, 0); assert.equal(paid.billing.history[0].total, 3000)
  await syncTx(BOSS({ body: { id: 'd', serial: 'd', createdAt: new Date().toISOString() } }))
  await billPost(OWN({ params: { id: 'default' }, body: { action: 'price', price: 1500 } }))
  row = (await billGet(OWN())).tenants.find(t => t.id === 'default')
  assert.deepEqual([row.count, row.total], [1, 1500])
  assert.ok(!(await billGet(OWN())).tenants.some(t => t.id === 'platform'))
})
