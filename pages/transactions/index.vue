<script setup lang="ts">
import { delayInfo, formatDelay } from '~/utils/delay'
// ساحة العمل v2: أسماء الشركات فقط ← معاملات الشركة قيد التخليص ← سهم المراحل ← إنجاز الكل أو المحدد.
import type { Transaction } from '~/types'
import { workStagesFor, directionLabel } from '~/utils/stages'
import { normalizeArabic } from '~/utils/companyMatch'

const route = useRoute(); const router = useRouter()
const { transactions, companies, completeMany, isFinished, blockedStage } = useTransactions()
const { canSee } = useSession()
const nowTick = ref(Date.now()); let tickTimer: any
onMounted(() => { tickTimer = setInterval(() => nowTick.value = Date.now(), 30000) }); onBeforeUnmount(() => clearInterval(tickTimer))
const late = (t: Transaction) => { const d = delayInfo(t, nowTick.value); return d?.late ? d : null }
const unloading = useUnloading()
const uploading = ref('')
async function uploadUnloading(t: Transaction, e: Event) {
  const input = e.target as HTMLInputElement; const files = Array.from(input.files || []); input.value = ''
  if (!files.length) return
  uploading.value = t.id
  try { const n = await unloading.upload(t, files); notify(`تم رفع ${n} صورة تفريغ للمعاملة ${t.serial}`) } catch (err: any) { alert(err?.message || 'تعذر الرفع') } finally { uploading.value = '' }
}
const q = ref(''); const toast = ref('')
function notify(s: string) { toast.value = s; setTimeout(() => toast.value = '', 3200) }

const open = computed(() => transactions.value.filter(t => !isFinished(t)))
const companyKey = computed(() => String(route.query.company || ''))
function selectCompany(key: string) { stagePicker.value = false; picking.value = null; router.push({ query: key ? { company: key } : {} }) }

// التجميع حسب اسم الشركة بعد توحيد الكتابة، حتى لا تظهر الشركة مرتين إذا سُجلت مكررة.
const groups = computed(() => {
  const map = new Map<string, { key: string; ids: Set<string>; name: string; code: string; list: Transaction[] }>()
  for (const t of open.value) {
    const c = companies.value.find(c => c.id === t.companyId)
    const name = c?.name || t.companyName || 'بدون شركة'
    const key = normalizeArabic(name) || 'none'
    if (!map.has(key)) map.set(key, { key, ids: new Set(), name, code: '', list: [] })
    const g = map.get(key)!
    if (t.companyId) g.ids.add(t.companyId)
    if (!g.code) g.code = c?.code || t.companyCode || ''
    g.list.push(t)
  }
  const term = normalizeArabic(q.value)
  return [...map.values()]
    .filter(g => !term || normalizeArabic(g.name).includes(term) || g.list.some(t => normalizeArabic([t.serial, t.driverName, t.vehicleNumber].join(' ')).includes(term)))
    .sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name, 'ar'))
})
// يقبل مفتاح الاسم أو معرّف الشركة (روابط الإشعارات تحمل معرّف الشركة).
const group = computed(() => groups.value.find(g => g.key === companyKey.value || g.ids.has(companyKey.value)) || null)
const list = computed(() => (group.value?.list || []).slice().sort((a, b) => a.serial.localeCompare(b.serial)))

// ---- سهم المراحل ----
const stagePicker = ref(false)
const picking = ref<{ key: string; label: string } | null>(null)
const choice = ref<'' | 'all' | 'some'>('')
const selected = ref<string[]>([])
const stageOptions = computed(() => {
  const dirs = [...new Set(list.value.map(t => t.direction || 'import'))]
  return dirs.map(d => ({
    direction: d,
    stages: workStagesFor(d).map(([key, label]) => ({ key, label, pending: list.value.filter(t => t.stages.some(s => s.key === key && s.status !== 'done')).length }))
  }))
})
const pendingForPick = computed(() => picking.value ? list.value.filter(t => t.stages.some(s => s.key === picking.value!.key && s.status !== 'done')) : [])
function pickStage(key: string, label: string) { picking.value = { key, label }; choice.value = ''; selected.value = []; stagePicker.value = false }
function finish(targets: Transaction[]) {
  if (!picking.value) return
  if (!targets.length) return alert('لم تُحدد أي معاملة')
  const r = completeMany(targets, picking.value.key)
  const label = picking.value.label
  picking.value = null; choice.value = ''; selected.value = []
  notify(r.failed.length ? `تم إنجاز ${label} لـ ${r.completed.length}، وتعذر ${r.failed.length} (متوقفة بسبب مشكلة)` : `تم إنجاز ${label} لـ ${r.completed.length} معاملة`)
}
function progress(t: Transaction) { const done = t.stages.filter(s => s.status === 'done').length; return `${done}/${t.stages.length}` }
function count(g: { list: Transaction[] }, d: string) { return g.list.filter(t => (t.direction || 'import') === d).length }
const blockedCount = computed(() => open.value.filter(t => blockedStage(t)).length)

// ---- إنجاز مرحلة لكل الشركات والمعاملات دفعة واحدة ----
const allPicker = ref(false)
const allPick = ref<{ key: string; label: string } | null>(null)
const allStageOptions = computed(() => {
  const dirs = [...new Set(open.value.map(t => t.direction || 'import'))]
  return dirs.map(d => ({
    direction: d,
    stages: workStagesFor(d).map(([key, label]) => ({ key, label, pending: open.value.filter(t => (t.direction || 'import') === d && t.stages.some(s => s.key === key && s.status !== 'done')).length }))
  }))
})
const allPendingFor = computed(() => allPick.value ? open.value.filter(t => t.stages.some(s => s.key === allPick.value!.key && s.status !== 'done')) : [])
function pickAllStage(key: string, label: string) { allPick.value = { key, label }; allPicker.value = false }
function finishAll() {
  if (!allPick.value) return
  const targets = allPendingFor.value
  if (!targets.length) { allPick.value = null; return alert('لا توجد معاملات في هذه المرحلة') }
  const r = completeMany(targets, allPick.value.key)
  const label = allPick.value.label; allPick.value = null
  notify(r.failed.length ? `تم إنجاز ${label} لـ ${r.completed.length} في كل الشركات، وتعذر ${r.failed.length} (متوقفة بمشكلة)` : `تم إنجاز ${label} لـ ${r.completed.length} معاملة في كل الشركات`)
}
</script>

<template>
<section class="ops-page">
  <header class="ops-header">
    <div><div class="eyebrow">ساحة العمل</div><h1>{{ group ? group.name : 'الشركات' }}</h1><p>{{ group ? 'اختر المرحلة التي أنجزتها من السهم، ثم أنجزها لكل المعاملات أو للمحدد فقط.' : 'شركات العملاء التي لديها معاملات جارية. اضغط على الشركة لعرض معاملاتها.' }}</p></div>
    <div class="ops-header-actions">
      <button v-if="group" class="btn ghost" @click="selectCompany('')">→ كل الشركات</button>
      <div v-else class="search-field"><span>⌕</span><input v-model="q" placeholder="بحث بالشركة أو السائق أو السيارة"></div>
      <NuxtLink v-if="canSee('transactions_new')" to="/transactions/new" class="btn primary">+ معاملة جديدة</NuxtLink>
    </div>
  </header>

  <template v-if="!group">
    <div class="ops-chips">
      <span>قيد التخليص <b>{{ open.length }}</b></span>
      <span>استيراد <b>{{ open.filter(t => (t.direction||'import') === 'import').length }}</b></span>
      <span>تصدير <b>{{ open.filter(t => t.direction === 'export').length }}</b></span>
      <span v-if="blockedCount" class="warn">متوقفة بمشكلة <b>{{ blockedCount }}</b></span>
    </div>

    <div v-if="open.length" class="all-stage-bar">
      <div class="stage-arrow-wrap">
        <button class="btn primary" @click="allPicker = !allPicker">إنجاز مرحلة لكل الشركات {{ allPicker ? '▲' : '▼' }}</button>
        <div v-if="allPicker" class="stage-menu-backdrop" @click="allPicker = false"></div>
        <div v-if="allPicker" class="stage-menu">
          <div class="stage-menu-title"><b>أي مرحلة أنجزت؟ (لكل الشركات)</b><button type="button" class="sheet-close" @click="allPicker = false">×</button></div>
          <div v-for="g in allStageOptions" :key="g.direction" class="stage-menu-group">
            <small>مراحل {{ directionLabel(g.direction) }}</small>
            <button v-for="s in g.stages" :key="s.key" type="button" :disabled="!s.pending" @click="pickAllStage(s.key, s.label)"><span>{{ s.label }}</span><b>{{ s.pending }}</b></button>
          </div>
        </div>
      </div>
      <div v-if="allPick" class="pick-choice">
        <b>مرحلة {{ allPick.label }}: {{ allPendingFor.length }} معاملة في كل الشركات لم تُنجز بعد</b>
        <div class="right-actions"><button class="btn primary" @click="finishAll">إنجاز لكل الشركات</button><button class="btn ghost" @click="allPick = null">إلغاء</button></div>
      </div>
    </div>
    <section class="company-cards">
      <button v-for="g in groups" :key="g.key" type="button" class="company-card" @click="selectCompany(g.key)">
        <div class="co-avatar">{{ g.name.replace(/^شركة\s*/, '').slice(0, 1) }}</div>
        <div class="company-card-main"><b>{{ g.name }}</b><small><span v-if="count(g,'import')">استيراد {{ count(g,'import') }}</span><span v-if="count(g,'export')">تصدير {{ count(g,'export') }}</span><span v-if="g.list.some(t=>blockedStage(t))" class="tenant-off">فيها مشكلة</span><span v-if="g.list.some(t=>late(t))" class="late-pill">متأخرة {{ g.list.filter(t=>late(t)).length }}</span></small></div>
        <div class="company-card-count"><strong>{{ g.list.length }}</strong><small>جارية</small></div>
        <span class="company-card-go">‹</span>
      </button>
      <div v-if="!groups.length" class="card empty-state"><b>لا توجد معاملات قيد التخليص</b><span>المعاملات الجديدة تظهر هنا تحت اسم شركتها.</span></div>
    </section>
  </template>

  <template v-else>
    <section class="card ops-list-card">
      <div class="ops-list-head">
        <div><h2>{{ list.length }} معاملة قيد التخليص</h2><p>{{ group.code ? `رمز الشركة ${group.code}` : '' }}</p></div>
        <div class="stage-arrow-wrap">
          <button class="btn primary" @click="stagePicker = !stagePicker">إنجاز مرحلة {{ stagePicker ? '▲' : '▼' }}</button>
          <div v-if="stagePicker" class="stage-menu-backdrop" @click="stagePicker = false"></div>
          <div v-if="stagePicker" class="stage-menu">
            <div class="stage-menu-title"><b>أي مرحلة أنجزت؟</b><button type="button" class="sheet-close" @click="stagePicker = false">×</button></div>
            <div v-for="g in stageOptions" :key="g.direction" class="stage-menu-group">
              <small>مراحل {{ directionLabel(g.direction) }}</small>
              <button v-for="s in g.stages" :key="s.key" type="button" :disabled="!s.pending" @click="pickStage(s.key, s.label)"><span>{{ s.label }}</span><b>{{ s.pending }}</b></button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="picking && !choice" class="pick-choice">
        <b>مرحلة {{ picking.label }}: {{ pendingForPick.length }} معاملة لم تُنجز فيها بعد</b>
        <div class="right-actions">
          <button class="btn primary" @click="finish(pendingForPick)">إنجاز جميع المعاملات لهذه المرحلة</button>
          <button class="btn" @click="choice = 'some'">تحديد المعاملات المنجزة فقط</button>
          <button class="btn ghost" @click="picking = null">إلغاء</button>
        </div>
      </div>
      <div v-if="picking && choice === 'some'" class="pick-choice">
        <b>حدد المعاملات التي أنجزت فيها {{ picking.label }}</b>
        <div class="right-actions"><button class="btn primary" :disabled="!selected.length" @click="finish(pendingForPick.filter(t => selected.includes(t.id)))">تأكيد ({{ selected.length }})</button><button class="btn ghost" @click="picking = null; choice = ''">إلغاء</button></div>
      </div>

      <div class="clear-list">
        <div v-for="t in list" :key="t.id" class="clear-row" :class="{blocked: blockedStage(t), muted: picking && !pendingForPick.includes(t)}">
          <input v-if="picking && choice === 'some' && pendingForPick.includes(t)" v-model="selected" type="checkbox" :value="t.id">
          <div class="clear-main">
            <div class="tx-line"><b>{{ t.serial }}</b><span class="dir-badge" :class="t.direction">{{ directionLabel(t.direction) }}</span><span class="file-count-pill" title="المراحل المنجزة">{{ progress(t) }}</span></div>
            <small>{{ t.driverName }} · {{ t.vehicleNumber }}</small>
            <small v-if="late(t)" class="late-line">متأخرة {{ formatDelay(late(t)!.minutes) }} في مرحلة {{ late(t)!.stageLabel }}</small>
            <small v-if="blockedStage(t)" class="problem-line">⚠ مشكلة في {{ blockedStage(t)!.label }}: {{ blockedStage(t)!.note }}</small>
          </div>
          <label class="btn ghost mini unload-btn" :class="{disabled: uploading === t.id}" title="صور محتويات التفريغ (اختياري)">{{ uploading === t.id ? 'جاري الرفع…' : `صور التفريغ${unloading.photos(t).length ? ` (${unloading.photos(t).length})` : ''}` }}<input type="file" accept="image/*,application/pdf" multiple hidden :disabled="uploading === t.id" @change="uploadUnloading(t, $event)"></label>
          <NuxtLink :to="`/transactions/${t.id}`" class="row-action">فتح</NuxtLink>
        </div>
      </div>
    </section>
  </template>
  <div v-if="toast" class="toast">{{ toast }}</div>
</section>
</template>
