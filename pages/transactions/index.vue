<script setup lang="ts">
// ساحة العمل v2: أسماء الشركات فقط ← معاملات الشركة قيد التخليص ← سهم المراحل ← إنجاز الكل أو المحدد.
import type { Transaction } from '~/types'
import { workStagesFor, directionLabel } from '~/utils/stages'

const route = useRoute(); const router = useRouter()
const { transactions, companies, completeMany, isFinished, blockedStage } = useTransactions()
const q = ref(''); const toast = ref('')
function notify(s: string) { toast.value = s; setTimeout(() => toast.value = '', 3200) }

const open = computed(() => transactions.value.filter(t => !isFinished(t)))
const companyId = computed(() => String(route.query.company || ''))
function selectCompany(id: string) { stagePicker.value = false; picking.value = null; router.replace({ query: id ? { company: id } : {} }) }

const groups = computed(() => {
  const map = new Map<string, { id: string; name: string; code: string; list: Transaction[] }>()
  for (const t of open.value) {
    const id = t.companyId || 'none'
    if (!map.has(id)) {
      const c = companies.value.find(c => c.id === t.companyId)
      map.set(id, { id, name: c?.name || t.companyName || 'بدون شركة', code: c?.code || t.companyCode || '', list: [] })
    }
    map.get(id)!.list.push(t)
  }
  const term = q.value.trim().toLowerCase()
  return [...map.values()]
    .filter(g => !term || g.name.toLowerCase().includes(term) || g.list.some(t => [t.serial, t.driverName, t.vehicleNumber].join(' ').toLowerCase().includes(term)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
})
const group = computed(() => groups.value.find(g => g.id === companyId.value) || null)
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
</script>

<template>
<section class="ops-page">
  <header class="ops-header">
    <div><div class="eyebrow">ساحة العمل</div><h1>{{ group ? group.name : 'المعاملات قيد التخليص' }}</h1><p>{{ group ? 'اختر المرحلة التي أنجزتها من السهم، ثم أنجزها لكل المعاملات أو للمحدد فقط.' : 'اضغط على اسم الشركة لعرض معاملاتها.' }}</p></div>
    <div class="ops-header-actions">
      <button v-if="group" class="btn ghost" @click="selectCompany('')">→ كل الشركات</button>
      <div v-else class="search-field"><span>⌕</span><input v-model="q" placeholder="بحث باسم الشركة أو السائق أو السيارة"></div>
      <NuxtLink to="/transactions/new" class="btn primary">+ معاملة جديدة</NuxtLink>
    </div>
  </header>

  <template v-if="!group">
    <section class="ops-summary">
      <article><span>قيد التخليص</span><strong>{{ open.length }}</strong><small>معاملة</small></article>
      <article><span>استيراد</span><strong>{{ open.filter(t => (t.direction||'import') === 'import').length }}</strong><small>معاملة</small></article>
      <article><span>تصدير</span><strong>{{ open.filter(t => t.direction === 'export').length }}</strong><small>معاملة</small></article>
      <article :class="{attention: blockedCount}"><span>متوقفة بمشكلة</span><strong>{{ blockedCount }}</strong><small>تحتاج حل</small></article>
    </section>
    <section class="company-cards">
      <button v-for="g in groups" :key="g.id" type="button" class="company-card" @click="selectCompany(g.id)">
        <div class="company-avatar">{{ g.name.slice(0, 1) }}</div>
        <div class="company-card-main"><b>{{ g.name }}</b><small v-if="g.code">{{ g.code }}</small></div>
        <div class="company-card-counts"><strong>{{ g.list.length }}</strong><small><span v-if="count(g,'import')">استيراد {{ count(g,'import') }}</span><span v-if="count(g,'export')">تصدير {{ count(g,'export') }}</span></small><span v-if="g.list.some(t=>blockedStage(t))" class="tenant-off">فيها مشكلة</span></div>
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
          <div v-if="stagePicker" class="stage-menu">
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
            <small v-if="blockedStage(t)" class="problem-line">⚠ مشكلة في {{ blockedStage(t)!.label }}: {{ blockedStage(t)!.note }}</small>
          </div>
          <NuxtLink :to="`/transactions/${t.id}`" class="row-action">فتح</NuxtLink>
        </div>
      </div>
    </section>
  </template>
  <div v-if="toast" class="toast">{{ toast }}</div>
</section>
</template>
