import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { PDFDocument } from 'pdf-lib'
import { installFakeRedis } from './fakeRedis.mjs'
const jiti = createJiti(import.meta.url)
const config = { redisUrl: 'https://redis.invalid', redisToken: 'test-only-redis', cronSecret: 'test-only-cron' }
const store = installFakeRedis(config)
const accounts = await jiti.import('../server/utils/accounts.ts')
const fees = await jiti.import('../utils/fees.ts')
const { visualRuns } = await jiti.import('../server/utils/arabicText.ts')
const { readCloudFile, writeCloudFile } = await jiti.import('../server/utils/cloudFileStore.ts')
const api = p => jiti.import('../server/api/' + p, { default: true })
const login = await api('auth/login.post.ts'), syncTx = await api('sync/transaction/index.post.ts'), syncState = await api('sync/state.get.ts')
const feesGet = await api('settings/fees.get.ts'), feesPost = await api('settings/fees.post.ts')
const days = await api('archive/days.get.ts'), build = await api('archive/build.post.ts'), exp = await api('archive/export.post.ts'), purge = await api('archive/purge.post.ts'), cron = await api('cron/daily-archive.get.ts')
const ev = (x = {}) => ({ headers: {}, context: {}, ...x })
async function signIn(code, u, p) { const e = ev({ body: { username: u, password: p, tenantCode: code } }); await login(e); const cookies = { tarabil_session: e.setCookies.tarabil_session.value }; return (x = {}) => ev({ cookies, ...x }) }
const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10)
let BOSS, ARCH, CLERK, B
beforeEach(async () => {
  store.clear()
  await accounts.createTenant(ev(), { id: 'default', name: 'مكتب أ', code: 'AAA' })
  const tb = await accounts.createTenant(ev(), { name: 'ب', code: 'BBB' })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'boss', displayName: 'مدير', password: 'boss-pass-1', role: 'system_admin' })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'arch', displayName: 'أرشيف', password: 'arch-pass-12', pages: ['archive'] })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'clerk', displayName: 'مخلص', password: 'clerk-pass-1', pages: ['transactions'] })
  await accounts.createUser(ev(), { tenantId: tb.id, username: 'arch', displayName: 'ب', password: 'arch-pass-b1', pages: ['archive', 'transactions'] })
  BOSS = await signIn('AAA', 'boss', 'boss-pass-1'); ARCH = await signIn('AAA', 'arch', 'arch-pass-12'); CLERK = await signIn('AAA', 'clerk', 'clerk-pass-1'); B = await signIn('BBB', 'arch', 'arch-pass-b1')
})

test('fees: defaults to 65,000 per export; optional items only when ticked; only admin edits', async () => {
  const items = (await feesGet(CLERK())).items
  assert.deepEqual(fees.computeFees(items, 'export'), [{ id: 'export_fee', name: 'رسم معاملة التصدير', amount: 65000 }])
  assert.equal(fees.computeFees(items, 'import').length, 0)
  await assert.rejects(() => feesPost(CLERK({ body: { items } })), { statusCode: 403 })
  const next = [...items, { id: 'sgs', name: 'فحص', amount: 25000, direction: 'both', mode: 'optional', enabled: true }, { name: '', amount: 5 }]
  const saved = (await feesPost(BOSS({ body: { items: next } }))).items
  assert.equal(saved.length, 2, 'unnamed items dropped')
  assert.equal(fees.feesTotal(fees.computeFees(saved, 'export', ['sgs'])), 90000)
  assert.equal(fees.feesTotal(fees.computeFees(saved, 'import')), 0)
})

test('mixed Arabic/number text keeps serials and dates intact', () => {
  assert.deepEqual(visualRuns('أرشيف يوم 2026-12-19').map(r => r.rtl ? 'R' : r.text), ['2026-12-19', 'R'])
  assert.deepEqual(visualRuns('29181 أربيل').map(r => r.rtl ? 'R' : r.text), ['R', '29181'])
})

test('each save is a separate version with two files: transactions (with documents) and fees', async () => {
  // مستند تجريبي من صفحتين (لا نستخدم مستندات عملاء حقيقية في الاختبارات)
  const sample = await PDFDocument.create(); sample.addPage([842, 595]); sample.addPage([842, 595])
  await writeCloudFile(ev(), 'default', 'file_doc1', await sample.save(), 'application/pdf')
  await syncTx(CLERK({ body: { id: 't1', serial: '2026-00001', createdAt: new Date().toISOString(), companyName: 'شركة مراعي', driverName: 'مشتاق', vehicleNumber: '29181 أربيل', goods: 'حليب', direction: 'export', fees: [{ id: 'export_fee', name: 'رسم', amount: 65000 }], attachments: [{ id: 'file_doc1', name: 'm.pdf', category: 'transaction-doc' }] } }))
  await syncTx(CLERK({ body: { id: 't2', serial: '2026-00002', createdAt: '2020-01-01T00:00:00Z', companyName: 'قديمة', direction: 'import' } }))
  await assert.rejects(() => build(CLERK({ body: {} })), { statusCode: 403 })
  const a1 = (await build(ARCH({ body: { day: today } }))).archive
  assert.equal(a1.count, 1, 'only that day'); assert.equal(a1.total, 65000); assert.equal(a1.attachmentsIncluded, 1)
  const tx = await PDFDocument.load((await readCloudFile(ev(), 'default', a1.txFileId)).bytes)
  const fees = await PDFDocument.load((await readCloudFile(ev(), 'default', a1.feesFileId)).bytes)
  assert.ok(tx.getPageCount() >= 4, 'summary + cover + 2 document pages')
  assert.equal(fees.getPageCount(), 1, 'fees file has no documents')
  await syncTx(CLERK({ body: { id: 't3', serial: '2026-00003', createdAt: new Date().toISOString(), direction: 'export', fees: [{ id: 'export_fee', name: 'رسم', amount: 65000 }] } }))
  const a2 = (await build(ARCH({ body: { day: today } }))).archive
  assert.equal(a2.count, 2); assert.notEqual(a2.txFileId, a1.txFileId)
  const list = (await days(ARCH())).archives
  assert.equal(list.length, 2, 'both versions are kept'); assert.equal(list[0].id, a2.id, 'newest first')
  assert.ok(await readCloudFile(ev(), 'default', a1.txFileId), 'older version still downloadable')
  assert.equal((await days(B())).archives.length, 0, 'other tenant sees nothing')
})

test('versions older than 10 days are removed with their files', async () => {
  const a = (await build(ARCH({ body: { day: today } }))).archive
  const h = store.get('tarabil:t:default:archives')
  h.set(a.id, JSON.stringify({ ...a, createdAt: new Date(Date.now() - 11 * 86400_000).toISOString() }))
  assert.equal((await days(ARCH())).archives.length, 0)
  assert.equal(await readCloudFile(ev(), 'default', a.txFileId), null)
  assert.equal(await readCloudFile(ev(), 'default', a.feesFileId), null)
})

test('export makes separate transactions and fees files per day', async () => {
  await syncTx(CLERK({ body: { id: 't1', serial: '1', createdAt: new Date().toISOString(), direction: 'export' } }))
  await syncTx(CLERK({ body: { id: 't2', serial: '2', createdAt: '2020-01-01T00:00:00Z', direction: 'export' } }))
  const all = (await exp(ARCH({ body: {} }))).export
  assert.equal(all.count, 2); assert.equal(all.files.length, 2, 'one pair per day, days never mixed')
  assert.deepEqual(all.files.map(f => f.day), ['2020-01-01', today])
  assert.ok(all.files.every(f => f.count === 1 && f.txFileId && f.feesFileId))
  assert.equal((await exp(ARCH({ body: { from: today } }))).export.files.length, 1)
})

test('cron needs the secret and archives every active tenant', async () => {
  await assert.rejects(() => cron(ev({ headers: { authorization: 'Bearer wrong' } })), { statusCode: 401 })
  const r = await cron(ev({ headers: { authorization: 'Bearer test-only-cron' }, query: { day: today } }))
  assert.equal(r.results.length, 2); assert.ok(r.results.every(x => !x.error))
  await cron(ev({ headers: { authorization: 'Bearer test-only-cron' }, query: { day: today } }))
  assert.equal((await days(ARCH())).archives.filter(a => a.auto).length, 1, 'automatic save happens once per day')
})

test('purge: admin only, needs the word, removes transactions and their files but keeps archives', async () => {
  await writeCloudFile(ev(), 'default', 'file_x', new Uint8Array([1, 2, 3]), 'image/png')
  await syncTx(CLERK({ body: { id: 't1', serial: '1', createdAt: new Date().toISOString(), attachments: [{ id: 'file_x', name: 'x.png' }] } }))
  await build(ARCH({ body: { day: today } }))
  await assert.rejects(() => purge(ARCH({ body: { confirm: 'تصفية' } })), { statusCode: 403 })
  await assert.rejects(() => purge(BOSS({ body: { confirm: 'نعم' } })), { statusCode: 400 })
  const r = await purge(BOSS({ body: { confirm: 'تصفية' } }))
  assert.equal(r.transactions, 1); assert.equal(r.files, 1)
  assert.equal((await syncState(BOSS())).transactions.length, 0)
  assert.equal(await readCloudFile(ev(), 'default', 'file_x'), null)
  const kept = (await days(ARCH())).archives
  assert.equal(kept.length, 1, 'saved versions are kept after purge'); assert.equal(kept[0].count, 1)
  await build(ARCH({ body: { day: today } }))
  const after = (await days(ARCH())).archives
  assert.equal(after.length, 2, 'a new save adds a version and never overwrites the old one')
  assert.equal(after[1].count, 1)
})
