<script setup lang="ts">
// إعدادات الحسابات: بنود الرسوم التي يحسبها النظام لكل معاملة. لمدير النظام فقط.
import { formatIQD, type FeeItem } from '~/utils/fees'
const fees = useFeeSettings()
const list = ref<FeeItem[]>([])
const busy = ref(false), toast = ref(''), dirty = ref(false)
onMounted(async () => { list.value = JSON.parse(JSON.stringify(await fees.load(true))) })
watch(list, () => { dirty.value = true }, { deep: true })
function add() { list.value.push({ id: 'fee_' + Math.random().toString(36).slice(2, 8), name: '', amount: 0, direction: 'export', mode: 'always', enabled: true }) }
function remove(i: number) { if (confirm(`حذف بند "${list.value[i]!.name || 'بدون اسم'}"؟`)) list.value.splice(i, 1) }
async function save() {
  if (list.value.some(i => !i.name.trim())) return alert('اكتب اسم كل بند')
  busy.value = true
  try { list.value = JSON.parse(JSON.stringify(await fees.save(list.value))); await nextTick(); dirty.value = false; toast.value = 'تم حفظ الحسابات'; setTimeout(() => toast.value = '', 2500) }
  catch (e: any) { alert(e?.data?.statusMessage || 'تعذر الحفظ') } finally { busy.value = false }
}
const sum = (d: 'import' | 'export', mode: string) => list.value.filter(i => i.enabled && i.mode === mode && (i.direction === 'both' || i.direction === d)).reduce((s, i) => s + (Number(i.amount) || 0), 0)
const example = (d: 'import' | 'export', n: number) => sum(d, 'always') * n + sum(d, 'per_company')
const { refreshCloud } = useTransactions()
async function recalcToday() {
  if (dirty.value) return alert('احفظ التغييرات أولاً')
  if (!confirm('إعادة حساب رسوم كل معاملات اليوم حسب الأسعار الحالية؟')) return
  busy.value = true
  try { const r: any = await $fetch('/api/settings/fees-recalc', { method: 'POST', body: {} }); await refreshCloud(); toast.value = `أُعيد حساب ${r.changed} معاملة`; setTimeout(() => toast.value = '', 2500) }
  catch (e: any) { alert(e?.data?.statusMessage || 'تعذرت إعادة الحساب') } finally { busy.value = false }
}
</script>

<template>
  <section class="ops-page">
    <header class="ops-header">
      <div><div class="eyebrow">الحسابات</div><h1>مصاريف المعاملات</h1><p>اكتب مصاريف كل بند، والنظام يحسبها تلقائياً لكل معاملة جديدة ويجمعها في الأرشيف.</p></div>
      <div class="ops-header-actions"><button class="btn ghost" @click="add">+ بند جديد</button><button class="btn primary" :disabled="busy || !dirty" @click="save">{{ busy ? 'جاري الحفظ…' : 'حفظ' }}</button></div>
    </header>
    <div class="ops-chips"><span>تصدير: سيارة واحدة <b>{{ formatIQD(example('export', 1)) }}</b></span><span>سيارتان لنفس الشركة <b>{{ formatIQD(example('export', 2)) }}</b></span><span>3 سيارات لنفس الشركة <b>{{ formatIQD(example('export', 3)) }}</b></span><span>استيراد: سيارة واحدة <b>{{ formatIQD(example('import', 1)) }}</b></span></div>
    <section class="fee-list">
      <article v-for="(f, i) in list" :key="f.id" class="card fee-item" :class="{off: !f.enabled}">
        <label class="fee-enabled"><input v-model="f.enabled" type="checkbox"> مفعّل</label>
        <div class="field"><label>اسم البند</label><input v-model="f.name" class="input" placeholder="مثلاً: رسم المعاملة، الضريبة، شركة الفحص"></div>
        <div class="field"><label>المبلغ (دينار عراقي)</label><input v-model.number="f.amount" class="input ltr-field" type="number" min="0" step="250"></div>
        <div class="field"><label>يطبق على</label><select v-model="f.direction" class="input"><option value="export">التصدير</option><option value="import">الاستيراد</option><option value="both">الاثنين</option></select></div>
        <div class="field"><label>طريقة الحساب</label><select v-model="f.mode" class="input"><option value="always">لكل سيارة (كل معاملة)</option><option value="per_company">مرة واحدة لكل شركة باليوم</option><option value="optional">عند تحديده للمعاملة (مثل الفحص)</option></select></div>
        <button class="btn danger mini" type="button" @click="remove(i)">حذف</button>
      </article>
      <div v-if="!list.length" class="card empty-state"><b>لا توجد بنود</b><span>أضف بنداً مثل "رسم المعاملة 65,000".</span></div>
    </section>
    <p class="fee-note">مثال التصدير: "رسم السيارة" 60,000 لكل سيارة، و"رسم الشركة اليومي" 5,500 مرة واحدة لكل شركة باليوم؛ فثلاث سيارات لنفس الشركة = 180,000 + 5,500 = 185,500.</p>
    <p class="fee-note">تغيير الأسعار يسري على المعاملات الجديدة فقط. لتطبيقه على معاملات اليوم المسجلة: <button class="btn mini" :disabled="busy" @click="recalcToday">إعادة حساب رسوم معاملات اليوم</button></p>
    <div v-if="toast" class="toast">{{ toast }}</div>
  </section>
</template>
