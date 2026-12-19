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

test('daily archive builds a real PDF with documents, per tenant only', async () => {
  // مستند تجريبي من صفحتين (لا نستخدم مستندات عملاء حقيقية في الاختبارات)
  const sample = await PDFDocument.create(); sample.addPage([842, 595]); sample.addPage([842, 595])
  const pdf = await sample.save()
  await writeCloudFile(ev(), 'default', 'file_doc1', pdf, 'application/pdf')
  await syncTx(CLERK({ body: { id: 't1', serial: '2026-00001', createdAt: new Date().toISOString(), companyName: 'شركة مراعي', driverName: 'مشتاق', vehicleNumber: '29181 أربيل', goods: 'حليب', direction: 'export', fees: [{ id: 'export_fee', name: 'رسم', amount: 65000 }], attachments: [{ id: 'file_doc1', name: 'm.pdf', category: 'transaction-doc' }] } }))
  await syncTx(CLERK({ body: { id: 't2', serial: '2026-00002', createdAt: '2020-01-01T00:00:00Z', companyName: 'قديمة', direction: 'import' } }))
  await assert.rejects(() => build(CLERK({ body: {} })), { statusCode: 403 })
  const { archive } = await build(ARCH({ body: { day: today } }))
  const again = (await build(ARCH({ body: { day: today } }))).archive
  assert.notEqual(again.fileId, archive.fileId, 'every save is a new file so browsers never serve a stale copy')
  assert.equal(await readCloudFile(ev(), 'default', archive.fileId), null, 'previous file removed')
  assert.equal(archive.count, 1); assert.equal(archive.total, 65000); assert.equal(archive.attachmentsIncluded, 1)
  const file = await readCloudFile(ev(), 'default', again.fileId)
  const doc = await PDFDocument.load(file.bytes)
  assert.ok(doc.getPageCount() >= 4, 'summary + cover + manifest pages')
  assert.equal((await days(ARCH())).archives.length, 1)
  assert.equal((await days(B())).archives.length, 0, 'other tenant sees nothing')
  assert.equal(await readCloudFile(ev(), (await accounts.getTenantByCode(ev(), 'BBB')).id, again.fileId), null)
})

test('export makes a separate PDF per day', async () => {
  await syncTx(CLERK({ body: { id: 't1', serial: '1', createdAt: new Date().toISOString(), direction: 'export' } }))
  await syncTx(CLERK({ body: { id: 't2', serial: '2', createdAt: '2020-01-01T00:00:00Z', direction: 'export' } }))
  const all = (await exp(ARCH({ body: {} }))).export
  assert.equal(all.count, 2); assert.equal(all.files.length, 2, 'one file per day, days never mixed')
  assert.deepEqual(all.files.map(f => f.day), ['2020-01-01', today])
  assert.ok(all.files.every(f => f.count === 1))
  assert.equal((await exp(ARCH({ body: { from: today } }))).export.files.length, 1)
})

test('cron needs the secret and archives every active tenant', async () => {
  await assert.rejects(() => cron(ev({ headers: { authorization: 'Bearer wrong' } })), { statusCode: 401 })
  const r = await cron(ev({ headers: { authorization: 'Bearer test-only-cron' }, query: { day: today } }))
  assert.equal(r.results.length, 2); assert.ok(r.results.every(x => !x.error))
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
  assert.equal((await days(ARCH())).archives.length, 1, 'daily archives are kept')
  const kept = (await days(ARCH())).archives[0]
  assert.equal(kept.count, 1)
  await build(ARCH({ body: { day: today } }))
  await cron(ev({ headers: { authorization: 'Bearer test-only-cron' }, query: { day: today } }))
  assert.equal((await days(ARCH())).archives[0].count, 1, 'archive is never replaced by an emptier one')
})
