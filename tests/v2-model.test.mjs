import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { installFakeRedis } from './fakeRedis.mjs'
const jiti = createJiti(import.meta.url)
const config = { redisUrl: 'https://redis.invalid', redisToken: 'test-only-redis' }
const store = installFakeRedis(config)
const load = path => jiti.import('../' + path)
const { hashPassword, verifyPassword } = await load('server/utils/password.ts')
const { tenantKeys, LEGACY_KEYS, ACCOUNT_KEYS } = await load('server/utils/tenant.ts')
const { createTenant, createUser, findUserByUsername, getTenantByCode, publicUser } = await load('server/utils/accounts.ts')
const { migrateLegacyToTenant } = await load('server/utils/migrate.ts')
const { sanitizePages, pageKeyForPath } = await load('utils/permissions.ts')
const ev = () => ({ headers: {} })
const hset = (key, id, value) => { if (!(store.get(key) instanceof Map)) store.set(key, new Map()); store.get(key).set(id, JSON.stringify(value)) }
const hvals = key => [...(store.get(key) || new Map()).values()].map(v => JSON.parse(v))
beforeEach(() => store.clear())

test('password hash is salted scrypt and verifies only the right password', async () => {
  const a = await hashPassword('correct horse 1'), b = await hashPassword('correct horse 1')
  assert.match(a, /^scrypt\$/); assert.notEqual(a, b); assert.ok(!a.includes('correct horse'))
  assert.equal(await verifyPassword('correct horse 1', a), true)
  assert.equal(await verifyPassword('wrong', a), false)
  assert.equal(await verifyPassword('x', 'plain-text'), false)
})

test('tenant keys are separated and never equal legacy keys', () => {
  const a = tenantKeys('default'), b = tenantKeys('tabc')
  assert.notEqual(a.transactions, b.transactions); assert.notEqual(a.companies, LEGACY_KEYS.companies)
  assert.throws(() => tenantKeys('../x')); assert.throws(() => tenantKeys(''))
})

test('tenant code is unique and username is unique only inside its tenant', async () => {
  const t1 = await createTenant(ev(), { name: 'مكتب أ', code: 'off-a', id: 'default' })
  const t2 = await createTenant(ev(), { name: 'مكتب ب', code: 'OFF-B' })
  await assert.rejects(() => createTenant(ev(), { name: 'مكرر', code: 'OFF-A' }), { statusCode: 409 })
  assert.equal((await getTenantByCode(ev(), ' off-a ')).id, 'default')
  const u = await createUser(ev(), { tenantId: t1.id, username: 'Ali', displayName: 'علي', password: 'password-123', pages: ['asycuda', 'bogus'] })
  assert.deepEqual(u.pages, ['asycuda']); assert.equal(u.username, 'ali')
  await assert.rejects(() => createUser(ev(), { tenantId: t1.id, username: 'ali', displayName: 'x', password: 'password-123' }), { statusCode: 409 })
  const other = await createUser(ev(), { tenantId: t2.id, username: 'ali', displayName: 'علي ب', password: 'password-456' })
  assert.notEqual(other.id, u.id)
  assert.equal((await findUserByUsername(ev(), t2.id, 'ALI')).id, other.id)
  await assert.rejects(() => createUser(ev(), { tenantId: t1.id, username: 'weak', displayName: 'x', password: '123' }), { statusCode: 400 })
  assert.equal('passwordHash' in publicUser(u), false)
})

test('migration copies legacy data to the tenant, marks import and keeps legacy keys', async () => {
  hset(LEGACY_KEYS.companies, 'c1', { id: 'c1', name: 'شركة', code: '0074' })
  hset(LEGACY_KEYS.transactions, 't1', { id: 't1', serial: '2026-00001', companyCode: '0074' })
  hset(LEGACY_KEYS.transactions, 't2', { id: 't2', serial: '2026-00002', direction: 'export' })
  store.set(LEGACY_KEYS.revision, '41')
  const r1 = await migrateLegacyToTenant(ev(), 'default')
  assert.equal(r1.companiesCopied, 1); assert.equal(r1.transactionsCopied, 2)
  const k = tenantKeys('default')
  const txs = Object.fromEntries(hvals(k.transactions).map(t => [t.id, t]))
  assert.equal(txs.t1.direction, 'import'); assert.equal(txs.t2.direction, 'export'); assert.equal(txs.t1.companyCode, '0074')
  assert.equal(store.get(k.revision), '42')
  assert.equal(hvals(LEGACY_KEYS.transactions).length, 2, 'legacy data is not deleted')
  assert.ok(store.get(ACCOUNT_KEYS.migration('default')))
})

test('migration is safe to re-run: no duplicates, no overwrite of newer tenant data', async () => {
  hset(LEGACY_KEYS.transactions, 't1', { id: 't1', notes: 'old' })
  await migrateLegacyToTenant(ev(), 'default')
  const k = tenantKeys('default')
  hset(k.transactions, 't1', { id: 't1', notes: 'edited after migration', direction: 'import' })
  const rev = store.get(k.revision)
  const r2 = await migrateLegacyToTenant(ev(), 'default')
  assert.equal(r2.transactionsCopied, 0); assert.equal(r2.directionFixed, 0)
  assert.equal(hvals(k.transactions).length, 1)
  assert.equal(hvals(k.transactions)[0].notes, 'edited after migration')
  assert.equal(store.get(k.revision), rev, 'no revision bump when nothing changed')
})

test('migration only fills the target tenant', async () => {
  hset(LEGACY_KEYS.transactions, 't1', { id: 't1' })
  await migrateLegacyToTenant(ev(), 'default')
  assert.equal(hvals(tenantKeys('tother').transactions).length, 0)
})

test('page permissions are whitelisted and mapped from routes', () => {
  assert.deepEqual(sanitizePages(['asycuda', 'asycuda', 'root', 5]), ['asycuda'])
  assert.equal(pageKeyForPath('/transactions/new'), 'transactions_new')
  assert.equal(pageKeyForPath('/transactions/t_1'), 'transactions')
  assert.equal(pageKeyForPath('/unified-procedure/abc'), 'unified')
  assert.equal(pageKeyForPath('/'), 'home')
  assert.equal(pageKeyForPath('/login'), 'login')
  assert.equal(pageKeyForPath('/users'), 'admin')
})
