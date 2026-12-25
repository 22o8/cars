import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { installFakeRedis } from './fakeRedis.mjs'
const jiti = createJiti(import.meta.url, { alias: { '~': new URL('..', import.meta.url).pathname.replace(/\/$/, '') } })
const config = { redisUrl: 'https://redis.invalid', redisToken: 'test-only-redis' }
const store = installFakeRedis(config)
const stages = await jiti.import('../utils/stages.ts')
const { matchCompany, normalizeArabic } = await jiti.import('../utils/companyMatch.ts')
const { parseScan } = await jiti.import('../server/utils/scanner.ts')
const accounts = await jiti.import('../server/utils/accounts.ts')
const api = p => jiti.import('../server/api/' + p, { default: true })
const login = await api('auth/login.post.ts'), scanApi = await api('scan.post.ts')
const draftsGet = await api('drafts/index.get.ts'), draftsPost = await api('drafts/index.post.ts'), draftDel = await api('drafts/[id].delete.ts')
const ev = (extra = {}) => ({ headers: {}, context: {}, ...extra })
async function signIn(code, u, p) { const e = ev({ body: { username: u, password: p, tenantCode: code } }); await login(e); const cookies = { tarabil_session: e.setCookies.tarabil_session.value }; return (x = {}) => ev({ cookies, ...x }) }

test('export stages follow the owner order with ASYCUDA first; import keeps its keys', () => {
  const exp = stages.makeStages('export').map(s => s.label)
  assert.deepEqual(exp, ['إنشاء المعاملة', 'الأسكودة', 'كتاب وارد', 'مدير', 'مشرف', 'أمر قوة', 'كشف', 'أمور', 'تدقيق', 'تخمين', 'رسم', 'تنزيل كمية من المنفيست', 'تفريغ المعاملة', 'تسليمها للسواق'])
  const imp = stages.makeStages('import', true, false).map(s => s.key)
  assert.equal(imp[1], 'asycuda'); assert.ok(imp.includes('unified')); assert.ok(imp.includes('veterinary'))
  assert.ok(!stages.makeStages('export', true, true).some(s => s.key === 'veterinary'), 'vet/agri are import only')
  assert.ok(stages.makeStages('export').slice(1).every(s => s.status === 'pending'), 'no forced active stage')
  assert.deepEqual(stages.makeStages(true, false).map(s => s.key), stages.makeStages('import', true, false).map(s => s.key), 'old call signature still works')
  assert.equal(stages.stageLabel('x_affairs'), 'أمور')
})

test('company names from the manifest match registered client companies', () => {
  const list = [{ id: 'c1', name: 'شركة مراعي الرافدين للتجارة العامة', code: '' }, { id: 'c2', name: 'شركة عين الفرات للتجارة العامة والنقل العام', code: '' }]
  assert.equal(matchCompany('شركة مراعي الرافدين للتجارة العامة م م ايمن نافع ز', list)?.id, 'c1')
  assert.equal(matchCompany('شركة غير موجودة', list), null)
  assert.equal(normalizeArabic('الإجراءُ'), 'الاجراء')
})

test('scanner output is parsed defensively', () => {
  const r = parseScan('نص قبل {"transactions":[{"page":1,"companyName":"شركة","driverName":"مشتاق طالب سلوم","vehicleNumber":"29181 أربيل","direction":"export"},{"page":2,"direction":"bogus"}]} بعد')
  assert.equal(r.length, 2); assert.equal(r[0].vehicleNumber, '29181 أربيل'); assert.equal(r[1].direction, '')
  const u = parseScan('{"transactions":[{"page":1,"companyName":"شركه","matchedCompany":"شركة مراعي","uncertain":["driverName","hack"]}]}')
  assert.equal(u[0].matchedCompany, 'شركة مراعي'); assert.deepEqual(u[0].uncertain, ['driverName'])
  // بيان/كشف البضاعة: يُقرأ رقم البيان (E) والاتجاه تصدير، وتبقى الحقول الفارغة فارغة بلا uncertain
  const b = parseScan('{"transactions":[{"page":1,"companyName":"شركة وردة السناء","goods":"مشروبات غازية","direction":"export","declarationNo":"3280","driverName":"","vehicleNumber":""}]}')
  assert.equal(b[0].declarationNo, '3280'); assert.equal(b[0].direction, 'export'); assert.equal(b[0].driverName, '')
  // المنافيست بلا رقم بيان: declarationNo فارغ
  assert.equal(r[0].declarationNo, '')
  assert.throws(() => parseScan('no json here'))
})

beforeEach(() => store.clear())
test('scan and drafts need permission; drafts are per tenant; only the admin removes drafts', async () => {
  await accounts.createTenant(ev(), { id: 'default', name: 'أ', code: 'AAA' })
  const tb = await accounts.createTenant(ev(), { name: 'ب', code: 'BBB' })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'boss', displayName: 'مدير', password: 'boss-pass-1', role: 'system_admin' })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'clerk', displayName: 'موظف', password: 'clerk-pass-1', pages: ['transactions_new'] })
  await accounts.createUser(ev(), { tenantId: 'default', username: 'asy', displayName: 'أسكودة', password: 'asy-pass-123', pages: ['asycuda'] })
  await accounts.createUser(ev(), { tenantId: tb.id, username: 'clerk', displayName: 'ب', password: 'clerk-pass-b', pages: ['transactions_new'] })
  const BOSS = await signIn('AAA', 'boss', 'boss-pass-1'), CLERK = await signIn('AAA', 'clerk', 'clerk-pass-1'), ASY = await signIn('AAA', 'asy', 'asy-pass-123'), B = await signIn('BBB', 'clerk', 'clerk-pass-b')
  await assert.rejects(() => scanApi(ASY({ body: { mime: 'image/png', data: 'AAAA' } })), { statusCode: 403 })
  await assert.rejects(() => scanApi(CLERK({ body: { mime: 'text/html', data: 'AAAA' } })), { statusCode: 400 })
  await assert.rejects(() => scanApi(CLERK({ body: { mime: 'image/png', data: 'AAAA' } })), { statusCode: 503 }, 'no API key -> clear message')
  // مع المفتاح: النموذج الأقوى افتراضياً، وأسماء الشركات المسجلة تصل للقارئ
  const { upsertCompany } = await jiti.import('../server/utils/sharedState.ts')
  await upsertCompany(ev(), 'default', { id: 'c1', name: 'شركة مراعي الرافدين للتجارة العامة' })
  config.anthropicApiKey = 'test-only-key'
  const realFetch = globalThis.fetch; let sent
  globalThis.fetch = async (url, init) => { if (!String(url).includes('anthropic')) return realFetch(url, init); sent = JSON.parse(init.body); return new Response(JSON.stringify({ content: [{ type: 'text', text: '{"transactions":[{"page":1,"companyName":"شركه مراعي الرافدين","matchedCompany":"شركة مراعي الرافدين للتجارة العامة","driverName":"مشتاق طالب سلوم","vehicleNumber":"29181 أربيل","goods":"حليب","direction":"export","uncertain":["goods"]}]}' }] }), { status: 200 }) }
  try {
    const r = await scanApi(CLERK({ body: { mime: 'image/png', data: 'AAAA' } }))
    assert.equal(sent.model, 'claude-sonnet-5-5')
    assert.ok(sent.messages[0].content[1].text.includes('شركة مراعي الرافدين للتجارة العامة'))
    assert.equal(r.transactions[0].matchedCompany, 'شركة مراعي الرافدين للتجارة العامة'); assert.deepEqual(r.transactions[0].uncertain, ['goods'])
  } finally { globalThis.fetch = realFetch; delete config.anthropicApiKey }
  const { drafts } = await draftsPost(CLERK({ body: { drafts: [{ driverName: 'مشتاق', vehicleNumber: '29181', direction: 'export', attachment: { id: 'file_x1', name: 'p1.pdf', mime: 'application/pdf', size: 10 } }] } }))
  assert.equal(drafts[0].createdBy, 'موظف')
  assert.equal((await draftsGet(BOSS())).drafts.length, 1)
  assert.equal((await draftsGet(B())).drafts.length, 0, 'other tenant sees nothing')
  await assert.rejects(() => draftDel(CLERK({ params: { id: drafts[0].id } })), { statusCode: 403 })
  assert.equal((await draftDel(BOSS({ params: { id: drafts[0].id } }))).deleted, true)
  assert.equal((await draftsGet(BOSS())).drafts.length, 0)
})
