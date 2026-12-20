import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { installFakeRedis } from './fakeRedis.mjs'
const jiti = createJiti(import.meta.url, { alias: { '~': new URL('..', import.meta.url).pathname.replace(/\/$/, '') } })
const config = { redisUrl: 'https://redis.invalid', redisToken: 'test-only-redis' }
const store = installFakeRedis(config)
const { applyScanFixes, learnFixes } = await jiti.import('../server/utils/scanFix.ts')
const { upsertTransaction } = await jiti.import('../server/utils/sharedState.ts')
const ev = () => ({ headers: {}, context: {} })
const read = (o) => ({ page: 1, companyName: '', matchedCompany: '', driverName: '', vehicleNumber: '', goods: '', direction: 'export', uncertain: [], ...o })
beforeEach(() => store.clear())

test('wrong letter in goods is replaced by the known correct goods; the change is reported', async () => {
  await upsertTransaction(ev(), 'default', { id: 't1', createdAt: new Date().toISOString(), driverName: 'زياد محمود رحمون', vehicleNumber: '6031943 الأردن', goods: 'دبس التمر من انتاج شركة سما الدار' })
  const [r] = await applyScanFixes(ev(), 'default', [read({ goods: 'دبس التعر من انتاج شركة سما الدار', uncertain: ['goods'] })])
  assert.equal(r.goods, 'دبس التمر من انتاج شركة سما الدار')
  assert.deepEqual(r.corrected, [{ field: 'goods', from: 'دبس التعر من انتاج شركة سما الدار' }])
  assert.deepEqual(r.uncertain, [])
})

test('pages of the same batch correct each other (hints)', async () => {
  const [r] = await applyScanFixes(ev(), 'default', [read({ goods: 'دبس التعر من انتاج شركة سما الدار' })], { goods: ['دبس التمر من انتاج شركة سما الدار'] })
  assert.equal(r.goods, 'دبس التمر من انتاج شركة سما الدار')
})

test('added hamza is replaced by the known spelling; different people are never merged', async () => {
  await upsertTransaction(ev(), 'default', { id: 't1', createdAt: new Date().toISOString(), driverName: 'ابراهيم محمود رحمون', vehicleNumber: '1 بغداد' })
  const [a, b] = await applyScanFixes(ev(), 'default', [read({ driverName: 'إبراهيم محمود رحمون' }), read({ driverName: 'زياد محمود رحمون' })])
  assert.equal(a.driverName, 'ابراهيم محمود رحمون')
  assert.equal(b.driverName, 'زياد محمود رحمون'); assert.deepEqual(b.corrected, [])
})

test('vehicle numbers are never fuzzy-corrected; the known driver of the same vehicle wins', async () => {
  await upsertTransaction(ev(), 'default', { id: 't1', createdAt: new Date().toISOString(), driverName: 'مشتاق طالب سلوم', vehicleNumber: '29181 أربيل' })
  const [a] = await applyScanFixes(ev(), 'default', [read({ vehicleNumber: '29188 أربيل', driverName: 'علي' })])
  assert.equal(a.vehicleNumber, '29188 أربيل')
  const [b] = await applyScanFixes(ev(), 'default', [read({ vehicleNumber: '29181 اربيل', driverName: 'مشتاق طالب سلم' })])
  assert.equal(b.driverName, 'مشتاق طالب سلوم')
})

test('employee corrections are learned and applied next time (including vehicle numbers)', async () => {
  assert.equal(await learnFixes(ev(), 'default', [{ field: 'vehicleNumber', from: '6O53597 الاردن', to: '6053597 الأردن' }, { field: 'bogus', from: 'a', to: 'b' }, { field: 'goods', from: 'x', to: 'x' }]), 1)
  const [r] = await applyScanFixes(ev(), 'default', [read({ vehicleNumber: '6O53597 الاردن' })])
  assert.equal(r.vehicleNumber, '6053597 الأردن')
})
