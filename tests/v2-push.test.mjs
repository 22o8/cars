import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { installFakeRedis } from './fakeRedis.mjs'
const jiti = createJiti(import.meta.url)
const config = { redisUrl: 'https://redis.invalid', redisToken: 'test-only-redis' }
const store = installFakeRedis(config)
const webpush = (await jiti.import('web-push')).default
const sent = []
webpush.sendNotification = async (sub, payload) => { if (sub.endpoint.includes('gone')) throw Object.assign(new Error('gone'), { statusCode: 410 }); sent.push({ endpoint: sub.endpoint, msg: JSON.parse(payload) }) }
const accounts = await jiti.import('../server/utils/accounts.ts')
const api = p => jiti.import('../server/api/' + p, { default: true })
const login = await api('auth/login.post.ts'), subscribe = await api('push/subscribe.post.ts'), key = await api('push/key.get.ts'), syncTx = await api('sync/transaction/index.post.ts')
const ev = (x = {}) => ({ headers: {}, context: {}, ...x })
async function signIn(code, u, p) { const e = ev({ body: { username: u, password: p, tenantCode: code } }); await login(e); const cookies = { tarabil_session: e.setCookies.tarabil_session.value }; return (x = {}) => ev({ cookies, ...x }) }
const sub = name => ({ endpoint: 'https://push.example/' + name, keys: { p256dh: 'p', auth: 'a' } })
let BOSS, ASY, CLR, OTHER
beforeEach(async () => {
  store.clear(); sent.length = 0
  await accounts.createTenant(ev(), { id: 'default', name: 'أ', code: 'AAA' })
  const tb = await accounts.createTenant(ev(), { name: 'ب', code: 'BBB' })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'boss', displayName: 'مدير', password: 'boss-pass-1', role: 'system_admin' })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'asy', displayName: 'أسكودة', password: 'asy-pass-123', pages: ['asycuda'] })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'clr', displayName: 'مخلص', password: 'clr-pass-123', pages: ['transactions', 'transactions_new'] })
  await accounts.createUser(ev(), { tenantId: tb.id, username: 'asy', displayName: 'ب', password: 'asy-pass-b12', pages: ['asycuda', 'transactions'] })
  BOSS = await signIn('AAA', 'boss', 'boss-pass-1'); ASY = await signIn('AAA', 'asy', 'asy-pass-123'); CLR = await signIn('AAA', 'clr', 'clr-pass-123'); OTHER = await signIn('BBB', 'asy', 'asy-pass-b12')
  for (const [s, n] of [[BOSS, 'boss'], [ASY, 'asy'], [CLR, 'clr'], [OTHER, 'other']]) await subscribe(s({ body: { subscription: sub(n) } }))
})

test('VAPID key is created once and reused', async () => {
  const a = (await key(ASY())).publicKey, b = (await key(BOSS())).publicKey
  assert.ok(a.length > 40); assert.equal(a, b)
  await assert.rejects(() => key(ev()), { statusCode: 401 })
})

test('new transaction notifies ASYCUDA staff and admin of the same tenant only, not the creator', async () => {
  await syncTx(CLR({ body: { id: 't1', serial: '1', companyId: 'c1', companyName: 'شركة', direction: 'export', stages: [{ key: 'asycuda', status: 'pending' }] } }))
  const to = sent.map(s => s.endpoint.split('/').pop()).sort()
  assert.deepEqual(to, ['asy', 'boss']); assert.equal(sent[0].msg.url, '/asycuda'); assert.match(sent[0].msg.body, /تصدير/)
})

test('ASYCUDA completion notifies clearers and admin; plain edits notify nobody', async () => {
  const tx = { id: 't1', serial: '1', companyId: 'c1', companyName: 'شركة', stages: [{ key: 'asycuda', status: 'pending' }] }
  await syncTx(CLR({ body: tx })); sent.length = 0
  await syncTx(CLR({ body: { ...tx, notes: 'x' } })); assert.equal(sent.length, 0)
  await syncTx(ASY({ body: { ...tx, stages: [{ key: 'asycuda', status: 'done' }] } }))
  assert.deepEqual(sent.map(s => s.endpoint.split('/').pop()).sort(), ['boss', 'clr'])
  assert.equal(sent[0].msg.url, '/transactions?company=c1')
})

test('expired subscriptions are removed and never block saving', async () => {
  await subscribe(ASY({ body: { subscription: sub('gone-asy') } }))
  const r = await syncTx(CLR({ body: { id: 't9', companyName: 'ش', stages: [] } }))
  assert.equal(r.ok, true)
  const h = store.get('tarabil:t:default:push'); assert.ok(![...h.values()].some(v => v.includes('gone-asy')))
  await assert.rejects(() => subscribe(ASY({ body: { subscription: { endpoint: 'http://insecure' } } })), { statusCode: 400 })
})
