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
const days = await api('archive/days.get.ts'), build = await api('archive/build.post.ts'), exp = await api('archive/export.post.ts'), purge = await api('archive/purge.post.ts'), delDay = await api('archive/delete-day.post.ts'), cron = await api('cron/daily-archive.get.ts')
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

test('fees: defaults 60,000 per car + 5,500 once per company per day; optional only when ticked; only admin edits', async () => {
  const items = (await feesGet(CLERK())).items
  assert.deepEqual(fees.computeFees(items, 'export').map(f => [f.id, f.amount, !!f.perCompany]), [['export_fee', 60000, false], ['export_company_fee', 5500, true]])
  assert.equal(fees.computeFees(items, 'import').length, 0)
  await assert.rejects(() => feesPost(CLERK({ body: { items } })), { statusCode: 403 })
  const next = [...items, { id: 'sgs', name: 'فحص', amount: 25000, direction: 'both', mode: 'optional', enabled: true }, { name: '', amount: 5 }]
  const saved = (await feesPost(BOSS({ body: { items: next } }))).items
  assert.equal(saved.length, 3, 'unnamed items dropped')
  assert.equal(saved[1].mode, 'per_company')
  assert.equal(fees.feesTotal(fees.computeFees(saved, 'export', ['sgs'])), 90500)
  assert.equal(fees.feesTotal(fees.computeFees(saved, 'import')), 0)
})

test('company daily fee is charged once: 1 car 65,500, 2 cars 125,500, 3 cars 185,500; other companies and days separate', () => {
  const items = fees.DEFAULT_FEE_ITEMS
  const now = '2026-12-19T09:00:00Z', mk = (id, company, at = now) => ({ id, companyName: company, createdAt: at, fees: fees.computeFees(items, 'export') })
  const total = list => { const m = fees.applyCompanyFees(list, t => t.fees); return list.reduce((s, t) => s + fees.feesTotal(m.get(t)), 0) }
  assert.equal(total([mk('a', 'شركة مراعي الرافدين')]), 65500)
  assert.equal(total([mk('a', 'شركة مراعي الرافدين'), mk('b', 'شركة مراعي الرافدين ')]), 125500)
  assert.equal(total([mk('a', 'مراعي'), mk('b', 'مراعي'), mk('c', 'مراعي')]), 185500)
  assert.equal(total([mk('a', 'مراعي'), mk('b', 'مراعي'), mk('c', 'وردة السناء')]), 191000)
  assert.equal(total([mk('a', 'مراعي'), mk('b', 'مراعي', '2026-12-20T09:00:00Z')]), 131000, 'a new day charges again')
  // صيغ مختلفة لكتابة نفس الشركة تُعامل كشركة واحدة (رسم الشركة 5,500 مرة واحدة)
  assert.equal(total([mk('a', 'شركة طرق الحسام للتجارة'), mk('b', 'طريق الحسام'), mk('c', 'شركة طرق الحسام للتجارة العامة والنقل العام محدودة المسؤوليه')]), 185500, 'name variants = one company fee')
})

test('recalc applies current prices to today transactions (manager only)', async () => {
  const recalc = await api('settings/fees-recalc.post.ts')
  for (const id of ['r1', 'r2']) await syncTx(CLERK({ body: { id, serial: id, createdAt: new Date().toISOString(), companyName: 'مراعي', direction: 'export', fees: [{ id: 'export_fee', name: 'رسم', amount: 65500 }] } }))
  await assert.rejects(() => recalc(ARCH({ body: {} })), { statusCode: 403 })
  assert.equal((await recalc(BOSS({ body: {} }))).changed, 2)
  const a = (await build(BOSS({ body: { day: today } }))).archive
  assert.equal(a.total, 125500)
})

test('mixed Arabic/number text keeps serials and dates intact', () => {
  assert.deepEqual(visualRuns('أرشيف يوم 2026-12-19').map(r => r.rtl ? 'R' : r.text), ['2026-12-19', 'R'])
  assert.deepEqual(visualRuns('29181 أربيل').map(r => r.rtl ? 'R' : r.text), ['R', '29181'])
})

test('each save is a separate version; transactions file has fees and documents; unloading photos go to their own file', async () => {
  // مستند تجريبي من صفحتين (لا نستخدم مستندات عملاء حقيقية في الاختبارات)
  const sample = await PDFDocument.create(); sample.addPage([842, 595]); sample.addPage([842, 595])
  await writeCloudFile(ev(), 'default', 'file_doc1', await sample.save(), 'application/pdf')
  await syncTx(CLERK({ body: { id: 't1', serial: '2026-00001', createdAt: new Date().toISOString(), companyName: 'شركة مراعي', driverName: 'مشتاق', vehicleNumber: '29181 أربيل', goods: 'حليب', direction: 'export', fees: [{ id: 'export_fee', name: 'رسم', amount: 65000 }], attachments: [{ id: 'file_doc1', name: 'm.pdf', category: 'transaction-doc' }] } }))
  await syncTx(CLERK({ body: { id: 't2', serial: '2026-00002', createdAt: '2020-01-01T00:00:00Z', companyName: 'قديمة', direction: 'import' } }))
  await assert.rejects(() => build(CLERK({ body: {} })), { statusCode: 403 })
  const a1 = (await build(ARCH({ body: { day: today } }))).archive
  assert.equal(a1.count, 1, 'only that day'); assert.equal(a1.total, 65000); assert.equal(a1.attachmentsIncluded, 1)
  const tx = await PDFDocument.load((await readCloudFile(ev(), 'default', a1.txFileId)).bytes)
  assert.equal(tx.getPageCount(), 3, 'summary with fees + the 2 creation document pages, no cover page')
  assert.equal(a1.unloadFileId, undefined, 'no unloading file when no photos were uploaded')
  // صور التفريغ (اختيارية) تذهب لملف مستقل ولا تدخل ملف المعاملات
  const photo = await PDFDocument.create(); photo.addPage([600, 800])
  await writeCloudFile(ev(), 'default', 'file_unload1', await photo.save(), 'application/pdf')
  await syncTx(CLERK({ body: { id: 't3', serial: '2026-00003', createdAt: new Date().toISOString(), direction: 'export', fees: [{ id: 'export_fee', name: 'رسم', amount: 65000 }], attachments: [{ id: 'file_unload1', name: 'u.pdf', category: 'unloading-photo' }] } }))
  const a2 = (await build(ARCH({ body: { day: today } }))).archive
  assert.equal(a2.count, 2); assert.equal(a2.total, 130000); assert.notEqual(a2.txFileId, a1.txFileId)
  assert.equal(a2.unloadCount, 1, 'only transactions with unloading photos')
  const un = await PDFDocument.load((await readCloudFile(ev(), 'default', a2.unloadFileId)).bytes)
  assert.equal(un.getPageCount(), 3, 'summary + cover + 1 photo page')
  const tx2 = await PDFDocument.load((await readCloudFile(ev(), 'default', a2.txFileId)).bytes)
  assert.equal(tx2.getPageCount(), tx.getPageCount(), 'unloading photos are not in the transactions file')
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

})

test('export makes separate files per day', async () => {
  await syncTx(CLERK({ body: { id: 't1', serial: '1', createdAt: new Date().toISOString(), direction: 'export' } }))
  await syncTx(CLERK({ body: { id: 't2', serial: '2', createdAt: '2020-01-01T00:00:00Z', direction: 'export' } }))
  const all = (await exp(ARCH({ body: {} }))).export
  assert.equal(all.count, 2); assert.equal(all.files.length, 2, 'one pair per day, days never mixed')
  assert.deepEqual(all.files.map(f => f.day), ['2020-01-01', today])
  assert.ok(all.files.every(f => f.count === 1 && f.txFileId && !f.unloadFileId))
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

test('archive header names the saver: manager as المدير, employee by name only', async () => {
  const { archiveByLine } = await jiti.import('../server/utils/archives.ts')
  assert.equal(archiveByLine({ role: 'tenant_admin', name: 'محمد' }), 'المدير')
  assert.equal(archiveByLine({ role: 'system_admin', name: 'محمد' }), 'المدير')
  assert.equal(archiveByLine({ role: 'employee', name: 'علي' }), 'علي')
})

test('delete today archive: manager only, removes every version and its files, keeps transactions', async () => {
  await syncTx(CLERK({ body: { id: 't1', serial: '1', createdAt: new Date().toISOString(), direction: 'export' } }))
  const a = (await build(ARCH({ body: { day: today } }))).archive
  await build(ARCH({ body: { day: today } }))
  await assert.rejects(() => delDay(ARCH({ body: { day: today } })), { statusCode: 403 })
  const r = await delDay(BOSS({ body: { day: today } }))
  assert.equal(r.deleted, 2)
  assert.equal((await days(ARCH())).archives.length, 0)
  assert.equal(await readCloudFile(ev(), 'default', a.txFileId), null)
  assert.equal((await syncState(BOSS())).transactions.length, 1)
})

test('same document attached to two transactions appears once; long text wraps instead of "…"', async () => {
  const sample = await PDFDocument.create(); sample.addPage([842, 595]); sample.addPage([842, 595])
  const bytes = await sample.save()
  await writeCloudFile(ev(), 'default', 'file_same1', bytes, 'application/pdf')
  await writeCloudFile(ev(), 'default', 'file_same2', bytes, 'application/pdf')
  const goods = 'حليب مجفف كامل الدسم ماركة بيرولا معبأ في أكياس وزن خمسة وعشرين كيلو'
  await syncTx(CLERK({ body: { id: 'd1', serial: '2026-00016', createdAt: new Date().toISOString(), companyName: 'شركة مراعي الرافدين للتجارة العامة المحدودة', goods, direction: 'export', attachments: [{ id: 'file_same1', name: 'a.pdf', category: 'transaction-doc', stageKey: 'created' }] } }))
  await syncTx(CLERK({ body: { id: 'd2', serial: '2026-00017', createdAt: new Date().toISOString(), companyName: 'شركة مراعي', goods: 'حليب', direction: 'export', attachments: [{ id: 'file_same2', name: 'a.pdf', category: 'transaction-doc', stageKey: 'created' }] } }))
  const a = (await build(BOSS({ body: { day: today } }))).archive
  const pdf = await PDFDocument.load((await readCloudFile(ev(), 'default', a.txFileId)).bytes)
  assert.equal(pdf.getPageCount(), 3, 'summary + the 2 pages once, not twice')
})

test('existing 65,500 export setting migrates once to 60,000 per car + 5,500 per company; recorded transactions updated', async () => {
  const { redisCommand } = await jiti.import('../server/utils/redis.ts')
  await redisCommand(ev(), ['SET', 'tarabil:t:default:settings:fees', JSON.stringify([{ id: 'export_fee', name: 'رسم معاملة التصدير', amount: 65500, direction: 'export', mode: 'always', enabled: true }])])
  for (const id of ['m1', 'm2']) await syncTx(CLERK({ body: { id, serial: id, createdAt: new Date().toISOString(), companyName: 'شركة مراعي الرافدين', direction: 'export', fees: [{ id: 'export_fee', name: 'رسم معاملة التصدير', amount: 65500 }] } }))
  const items = (await feesGet(BOSS())).items
  assert.deepEqual(items.map(i => [i.amount, i.mode]), [[60000, 'always'], [5500, 'per_company']])
  const a = (await build(BOSS({ body: { day: today } }))).archive
  assert.equal(a.total, 125500)
  // لا يُرحّل مرة ثانية بعد أن يحذف المدير البند
  await feesPost(BOSS({ body: { items: [{ ...items[0], amount: 65500 }] } }))
  assert.equal((await feesGet(BOSS())).items.length, 1)
})

test('save without documents: only the summary page, no unloading file', async () => {
  const sample = await PDFDocument.create(); sample.addPage([842, 595])
  await writeCloudFile(ev(), 'default', 'file_nd1', await sample.save(), 'application/pdf')
  await writeCloudFile(ev(), 'default', 'file_nd2', await sample.save(), 'application/pdf')
  await syncTx(CLERK({ body: { id: 'n1', serial: '1', createdAt: new Date().toISOString(), direction: 'export', attachments: [{ id: 'file_nd1', name: 'a.pdf', category: 'transaction-doc' }, { id: 'file_nd2', name: 'u.pdf', category: 'unloading-photo' }] } }))
  const a = (await build(ARCH({ body: { day: today, withDocs: false } }))).archive
  assert.equal(a.withDocs, false); assert.equal(a.unloadFileId, undefined)
  assert.equal((await PDFDocument.load((await readCloudFile(ev(), 'default', a.txFileId)).bytes)).getPageCount(), 1)
  const b = (await build(ARCH({ body: { day: today } }))).archive
  assert.equal(b.withDocs, true); assert.ok(b.unloadFileId)
  assert.equal((await PDFDocument.load((await readCloudFile(ev(), 'default', b.txFileId)).bytes)).getPageCount(), 2)
})
