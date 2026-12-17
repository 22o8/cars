import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { installFakeRedis } from './fakeRedis.mjs'
const jiti = createJiti(import.meta.url)
const config = { redisUrl: 'https://redis.invalid', redisToken: 'test-only-redis', bootstrapSecret: 'test-only-bootstrap-secret-value' }
const store = installFakeRedis(config)
const load = path => jiti.import('../' + path, { default: true })
const bootstrap = await load('server/api/auth/bootstrap.post.ts')
const login = await load('server/api/auth/login.post.ts')
const logout = await load('server/api/auth/logout.post.ts')
const me = await load('server/api/auth/me.get.ts')
const status = await load('server/api/auth/bootstrap-status.get.ts')
const { createTenant, createUser, getUser, saveUser } = await jiti.import('../server/utils/accounts.ts')
const { tenantKeys, LEGACY_KEYS } = await jiti.import('../server/utils/tenant.ts')
const { requirePage, requireSystemAdmin } = await jiti.import('../server/utils/session.ts')
const ADMIN = { secret: config.bootstrapSecret, tenantName: 'المكتب الرئيسي', tenantCode: 'MAIN1', username: 'admin1', displayName: 'المدير', password: 'admin-pass-123' }
const ev = (extra = {}) => ({ headers: {}, context: {}, ...extra })
const cookieFrom = event => ({ tarabil_session: event.setCookies.tarabil_session.value })
beforeEach(() => store.clear())

test('bootstrap needs the env secret, runs once and migrates legacy data', async () => {
  store.set(LEGACY_KEYS.transactions, new Map([['t1', JSON.stringify({ id: 't1' })]]))
  assert.equal((await status(ev())).needed, true)
  await assert.rejects(() => bootstrap(ev({ body: { ...ADMIN, secret: 'wrong' } })), { statusCode: 401 })
  const e = ev({ body: ADMIN }); const r = await bootstrap(e)
  assert.equal(r.user.role, 'system_admin'); assert.equal(r.tenant.id, 'default'); assert.equal(r.migration.transactionsCopied, 1)
  assert.equal('passwordHash' in r.user, false)
  const opts = e.setCookies.tarabil_session.opts
  assert.equal(opts.httpOnly, true); assert.equal(opts.secure, true); assert.equal(opts.sameSite, 'lax'); assert.equal(opts.maxAge, 30 * 24 * 3600)
  await assert.rejects(() => bootstrap(ev({ body: ADMIN })), { statusCode: 409 })
  assert.equal((await status(ev())).needed, false)
})

test('bootstrap with invalid input can be retried', async () => {
  await assert.rejects(() => bootstrap(ev({ body: { ...ADMIN, password: '1' } })), { statusCode: 400 })
  assert.equal((await bootstrap(ev({ body: ADMIN }))).ok, true)
})

test('login needs all three fields and the right tenant code; session survives and logout ends it', async () => {
  await bootstrap(ev({ body: ADMIN }))
  await assert.rejects(() => login(ev({ body: { username: 'admin1', password: ADMIN.password } })), { statusCode: 400 })
  await assert.rejects(() => login(ev({ body: { username: 'admin1', password: ADMIN.password, tenantCode: 'OTHER' } })), { statusCode: 401 })
  await assert.rejects(() => login(ev({ body: { username: 'admin1', password: 'bad-pass-xx', tenantCode: 'MAIN1' } })), { statusCode: 401 })
  const e = ev({ body: { username: 'ADMIN1', password: ADMIN.password, tenantCode: 'main1' } })
  assert.equal((await login(e)).tenant.code, 'MAIN1')
  const cookies = cookieFrom(e)
  assert.ok(![...store.keys()].some(k => k.includes(cookies.tarabil_session)), 'raw token is never stored')
  const who = await me(ev({ cookies }))
  assert.equal(who.authenticated, true); assert.equal(who.user.username, 'admin1')
  await logout(ev({ cookies }))
  assert.equal((await me(ev({ cookies }))).authenticated, false)
})

test('repeated failures are rate limited even with the right password afterwards', async () => {
  await bootstrap(ev({ body: ADMIN }))
  for (let i = 0; i < 5; i++) await assert.rejects(() => login(ev({ body: { username: 'admin1', password: 'nope-nope-' + i, tenantCode: 'MAIN1' } })), { statusCode: 401 })
  await assert.rejects(() => login(ev({ body: { username: 'admin1', password: ADMIN.password, tenantCode: 'MAIN1' } })), { statusCode: 429 })
})

test('disabling a user or bumping sessionVersion revokes existing sessions', async () => {
  await bootstrap(ev({ body: ADMIN }))
  const e = ev({ body: { username: 'admin1', password: ADMIN.password, tenantCode: 'MAIN1' } }); const r = await login(e)
  const cookies = cookieFrom(e)
  const user = await getUser(ev(), 'default', r.user.id); user.sessionVersion++; await saveUser(ev(), user)
  assert.equal((await me(ev({ cookies }))).authenticated, false)
})

test('page permission and admin checks are enforced on the server', async () => {
  await bootstrap(ev({ body: ADMIN }))
  await createUser(ev(), { tenantId: 'default', username: 'asy', displayName: 'موظف أسكودة', password: 'asy-pass-123', pages: ['asycuda'] })
  const e = ev({ body: { username: 'asy', password: 'asy-pass-123', tenantCode: 'MAIN1' } }); await login(e)
  const cookies = cookieFrom(e)
  assert.equal((await requirePage(ev({ cookies }), 'asycuda')).user.username, 'asy')
  await assert.rejects(() => requirePage(ev({ cookies }), 'companies'), { statusCode: 403 })
  await assert.rejects(() => requireSystemAdmin(ev({ cookies })), { statusCode: 403 })
  await assert.rejects(() => requirePage(ev(), 'asycuda'), { statusCode: 401 })
})

test('same username in another tenant is a different account', async () => {
  await bootstrap(ev({ body: ADMIN }))
  const t2 = await createTenant(ev(), { name: 'مكتب ثان', code: 'SECOND' })
  await createUser(ev(), { tenantId: t2.id, username: 'admin1', displayName: 'آخر', password: 'second-pass-1' })
  await assert.rejects(() => login(ev({ body: { username: 'admin1', password: ADMIN.password, tenantCode: 'SECOND' } })), { statusCode: 401 })
  const r = await login(ev({ body: { username: 'admin1', password: 'second-pass-1', tenantCode: 'SECOND' } }))
  assert.equal(r.tenant.id, t2.id); assert.equal(r.user.role, 'employee')
})
