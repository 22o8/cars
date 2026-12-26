<script setup lang="ts">
// مركز الأرشيف v2: رسوم اليوم، الأرشيف اليومي التلقائي، تصدير PDF كامل، وتصفية الأرشيف.
import type { Transaction } from '~/types'
import { applyCompanyFees, displayFees, feesTotal, formatIQD, type TxFee } from '~/utils/fees'
import { directionLabel } from '~/utils/stages'

const { transactions } = useTransactions()
const { downloadFile } = useFileStore()
const fees = useFeeSettings()
const busy = ref(''), toast = ref(''), error = ref('')
const archives = ref<any[]>([])
const from = ref(''), to = ref('')
// حفظ PDF مع مستندات المعاملات أو بالجدول والرسوم فقط.
const withDocs = ref(true)

const baghdadDay = (iso?: string) => new Date((Date.parse(String(iso || '')) || Date.now()) + 3 * 3600_000).toISOString().slice(0, 10)
const today = computed(() => baghdadDay())
function rawFees(t: Transaction): TxFee[] { return Array.isArray(t.fees) ? t.fees : fees.feesFor(t.direction === 'export' ? 'export' : 'import') }
const todayList = computed(() => transactions.value.filter(t => baghdadDay(t.createdAt) === today.value).sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
// رسم الشركة اليومي يُحسب مرة واحدة لكل شركة.
const effective = computed(() => applyCompanyFees(todayList.value, rawFees))
function txFees(t: Transaction): TxFee[] { return effective.value.get(t) || rawFees(t) }
const todayTotal = computed(() => todayList.value.reduce((s, t) => s + feesTotal(txFees(t)), 0))
const todayBreakdown = computed(() => {
  const m = new Map<string, { name: string; count: number; sum: number }>()
  for (const t of todayList.value) for (const f of displayFees(txFees(t))) { const e = m.get(f.name) || { name: f.name, count: 0, sum: 0 }; e.count++; e.sum += f.amount; m.set(f.name, e) }
  return [...m.values()]
})

function notify(s: string) { toast.value = s; setTimeout(() => toast.value = '', 3200) }
function fail(e: any) { error.value = e?.data?.statusMessage || 'تعذرت العملية'; setTimeout(() => error.value = '', 6000) }
async function loadArchives() { try { archives.value = ((await $fetch('/api/archive/days', { cache: 'no-store' as any })) as any).archives } catch {} }
onMounted(() => { void fees.load(); void loadArchives() })

// الحفظ ينشئ نسخة جديدة في السحابة وينزّل ملفاتها مباشرة: المعاملات (مع الرسوم) وأرشيف التفريغ إن وُجد.
async function buildToday() {
  busy.value = 'today'
  try {
    const r: any = await $fetch('/api/archive/build', { method: 'POST', body: { day: today.value, withDocs: withDocs.value } })
    await loadArchives()
    await downloadPair(r.archive)
    notify(`تم الحفظ والتنزيل: ${r.archive.count} معاملة`)
  } catch (e) { fail(e) } finally { busy.value = '' }
}
async function dl(fileId: string, name: string) {
  if (!fileId) return
  busy.value = fileId
  try { await downloadFile(fileId, name) } catch (e) { fail(e) } finally { busy.value = '' }
}
async function downloadPair(a: any) { await dl(a.txFileId, a.txName); if (a.unloadFileId) await dl(a.unloadFileId, a.unloadName); else if (a.feesFileId) await dl(a.feesFileId, a.feesName) }
const archiveDays = computed(() => {
  const m = new Map<string, any[]>()
  for (const a of archives.value) { if (!m.has(a.day)) m.set(a.day, []); m.get(a.day)!.push(a) }
  return [...m.entries()].map(([day, list]) => ({ day, list }))
})
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' })
const exported = ref<any[]>([])
async function exportAll() {
  busy.value = 'export'; exported.value = []
  try {
    const r: any = await $fetch('/api/archive/export', { method: 'POST', body: { from: from.value, to: to.value, withDocs: withDocs.value } })
    exported.value = r.export.files
    if (!r.export.files.length) notify('لا توجد معاملات في هذه الفترة')
    else if (r.export.files.length === 1) await downloadPair(r.export.files[0])
    else notify(`تم تجهيز ملفات ${r.export.files.length} أيام، لكل يوم ملفاته. نزّلها من القائمة.`)
  } catch (e) { fail(e) } finally { busy.value = '' }
}
async function downloadAllExports() {
  for (const f of exported.value) await downloadPair(f)
}
// طيّ قائمة الأرشيف في السحابة (تُفتح بالسهم وتنزل تحت)
const archOpen = ref(false)
// تنزيل مخصّص: تحديد معاملات اليوم لتُجمع في PDF ويُنزَّل الباقي في PDF آخر
const pickDownload = ref(false)
const sel = ref<string[]>([])
function togglePick() { pickDownload.value = !pickDownload.value; sel.value = [] }
async function downloadSplit() {
  if (!sel.value.length) { notify('حدد معاملة واحدة على الأقل'); return }
  busy.value = 'split'
  try {
    const r: any = await $fetch('/api/archive/build-split', { method: 'POST', body: { day: today.value, ids: sel.value, withDocs: withDocs.value } })
    const sp = r.split
    await dl(sp.selected.txFileId, sp.selected.txName)
    if (sp.selected.unloadFileId) await dl(sp.selected.unloadFileId, sp.selected.unloadName)
    if (sp.rest) { await dl(sp.rest.txFileId, sp.rest.txName); if (sp.rest.unloadFileId) await dl(sp.rest.unloadFileId, sp.rest.unloadName) }
    pickDownload.value = false; sel.value = []
    notify(sp.rest ? `تم: ${sp.selected.count} معاملة في ملف و${sp.rest.count} في ملف آخر` : `تم تنزيل ${sp.selected.count} معاملة في ملف`)
  } catch (e) { fail(e) } finally { busy.value = '' }
}
const size = (n: number) => n > 1048576 ? `${(n / 1048576).toFixed(1)} م.ب` : `${Math.max(1, Math.round(n / 1024))} ك.ب`
</script>

<template>
  <div class="archive-center">
    <div v-if="error" class="notice danger notice-v2">{{ error }}</div>

    <section class="card card-v2">
      <div class="section-title section-title-v2"><div><span class="eyebrow">اليوم {{ today }}</span><h2>معاملات اليوم ورسومها</h2></div>
        <div class="right-actions"><div class="docs-switch" role="group"><button type="button" :class="{on: withDocs}" @click="withDocs = true">مع المستندات</button><button type="button" :class="{on: !withDocs}" @click="withDocs = false">بدون مستندات</button></div><button v-if="todayList.length" class="btn ghost" :class="{on: pickDownload}" :disabled="!!busy" @click="togglePick">{{ pickDownload ? 'إلغاء التحديد' : 'تنزيل مخصّص' }}</button><button class="btn" :disabled="!!busy" @click="buildToday">{{ busy === 'today' ? 'جاري الحفظ والتنزيل…' : 'حفظ وتنزيل أرشيف اليوم' }}</button></div></div>
      <div class="ops-chips"><span>معاملات اليوم <b>{{ todayList.length }}</b></span><span>رسوم اليوم <b>{{ formatIQD(todayTotal) }}</b></span><span v-for="b in todayBreakdown" :key="b.name">{{ b.name }} ({{ b.count }}): <b>{{ formatIQD(b.sum) }}</b></span></div>
      <div v-if="pickDownload" class="pick-choice split-bar">
        <b>حدد المعاملات التي تريدها في ملف PDF — والباقي يُنزَّل في ملف آخر</b>
        <div class="right-actions"><button class="btn primary" :disabled="!sel.length || busy === 'split'" @click="downloadSplit">{{ busy === 'split' ? 'جاري التجهيز…' : `تنزيل المحدد (${sel.length}) والباقي` }}</button><button class="btn ghost" @click="togglePick">إلغاء</button></div>
      </div>
      <div class="arch-list">
        <div v-for="t in todayList" :key="t.id" class="arch-row" :class="{picking: pickDownload}">
          <label v-if="pickDownload" class="arch-pick"><input v-model="sel" type="checkbox" :value="t.id"></label>
          <div><b>{{ t.serial }}</b> <span class="dir-badge" :class="t.direction">{{ directionLabel(t.direction) }}</span><small>{{ t.companyName }}</small></div>
          <div><small>السائق</small>{{ t.driverName || '—' }}</div>
          <div><small>السيارة</small>{{ t.vehicleNumber || '—' }}</div>
          <div><small>البضاعة</small>{{ t.goods || '—' }}</div>
          <div><small>الرسوم</small><b>{{ formatIQD(feesTotal(txFees(t))) }}</b></div>
        </div>
        <div v-if="!todayList.length" class="empty-state compact"><b>لا توجد معاملات اليوم بعد</b></div>
      </div>
    </section>

    <section class="card card-v2">
      <div class="section-title section-title-v2 archive-cloud-head" @click="archOpen = !archOpen"><div><span class="eyebrow">يُحفظ تلقائياً كل 24 ساعة</span><h2>الأرشيف في السحابة <span v-if="archives.length" class="count-pill">{{ archives.length }}</span></h2></div><button type="button" class="collapse-arrow" :aria-expanded="archOpen" @click.stop="archOpen = !archOpen">{{ archOpen ? '▲' : '▼' }}</button></div>
      <div v-show="archOpen">
      <p class="arch-note">كل حفظ نسخة مستقلة: ملف المعاملات (الأسماء والرسوم والمستندات مرتبة بالتسلسل)، وملف أرشيف التفريغ إذا رُفعت صور في مرحلة التفريغ. يمكنك الحفظ أكثر من مرة في اليوم، ويُحفظ تلقائياً منتصف الليل. كل النسخ تُحذف نهائياً بعد 10 أيام؛ نزّلها على جهازك.</p>
      <div class="arch-days">
        <section v-for="g in archiveDays" :key="g.day" class="arch-day-group">
          <b class="arch-day-title">{{ g.day }}</b>
          <div v-for="a in g.list" :key="a.id" class="arch-day">
            <div><b>{{ timeOf(a.createdAt) }} <span v-if="a.auto" class="pill">تلقائي</span><span v-if="a.withDocs === false" class="pill">بدون مستندات</span></b><small>{{ a.count }} معاملة · {{ formatIQD(a.total) }} · {{ size(a.txSize + (a.unloadSize || a.feesSize || 0)) }}{{ a.unloadCount ? ` · صور تفريغ ${a.unloadCount} معاملة` : '' }}{{ a.attachmentsSkipped ? ` · ${a.attachmentsSkipped} مستند غير مضمّن` : '' }}</small></div>
            <div class="right-actions">
              <button class="btn primary mini" :disabled="!!busy" @click="dl(a.txFileId, a.txName)">{{ busy === a.txFileId ? 'جاري التنزيل…' : 'ملف المعاملات' }}</button>
              <button v-if="a.unloadFileId" class="btn mini" :disabled="!!busy" @click="dl(a.unloadFileId, a.unloadName)">{{ busy === a.unloadFileId ? 'جاري التنزيل…' : 'أرشيف التفريغ' }}</button>
              <button v-else-if="a.feesFileId" class="btn mini" :disabled="!!busy" @click="dl(a.feesFileId, a.feesName)">{{ busy === a.feesFileId ? 'جاري التنزيل…' : 'ملف الرسوم' }}</button>
            </div>
          </div>
        </section>
        <div v-if="!archives.length" class="empty-state compact"><b>لا يوجد أرشيف محفوظ</b><span>يُنشأ تلقائياً بعد منتصف الليل، أو اضغط "حفظ وتنزيل أرشيف اليوم".</span></div>
      </div>
      </div>
    </section>

    <section class="card card-v2">
      <div class="section-title section-title-v2"><div><span class="eyebrow">تصدير</span><h2>تصدير المعاملات إلى PDF</h2></div></div>
      <p class="arch-note">لكل يوم ملفاته المستقلة، فلا تختلط معاملات تاريخين: ملف المعاملات (ملخص الرسوم، جدول بالتسلسل، ثم مستندات كل معاملة) وأرشيف التفريغ إن وُجدت صور. اترك التاريخين فارغين لتصدير كل الأيام (حتى 31 يوماً).</p>
      <div class="arch-export">
        <div class="field"><label>من تاريخ</label><input v-model="from" type="date" class="input"></div>
        <div class="field"><label>إلى تاريخ</label><input v-model="to" type="date" class="input"></div>
        <div class="docs-switch" role="group"><button type="button" :class="{on: withDocs}" @click="withDocs = true">مع المستندات</button><button type="button" :class="{on: !withDocs}" @click="withDocs = false">بدون مستندات</button></div>
        <button class="btn primary" :disabled="!!busy" @click="exportAll">{{ busy === 'export' ? 'جاري التجهيز… قد يستغرق دقيقة' : 'تصدير PDF' }}</button>
      </div>
      <div v-if="exported.length" class="arch-days export-files">
        <div v-for="f in exported" :key="f.txFileId" class="arch-day">
          <div><b>{{ f.day }}</b><small>{{ f.count }} معاملة · {{ formatIQD(f.total) }} · {{ size(f.txSize + (f.unloadSize || 0)) }}</small></div>
          <div class="right-actions">
            <button class="btn primary mini" :disabled="!!busy" @click="dl(f.txFileId, f.txName)">{{ busy === f.txFileId ? 'جاري التنزيل…' : 'ملف المعاملات' }}</button>
            <button v-if="f.unloadFileId" class="btn mini" :disabled="!!busy" @click="dl(f.unloadFileId, f.unloadName)">{{ busy === f.unloadFileId ? 'جاري التنزيل…' : 'أرشيف التفريغ' }}</button>
          </div>
        </div>
        <button v-if="exported.length > 1" class="btn" :disabled="!!busy" @click="downloadAllExports">تنزيل كل الملفات</button>
      </div>
    </section>

    <div v-if="toast" class="toast">{{ toast }}</div>
  </div>
</template>
