<script setup lang="ts">
import { directionLabel } from '~/utils/stages'
const { transactions, update, setStage, canComplete, completeMany, blockedStage } = useTransactions()
const { openFile, downloadFile } = useFileStore()
const dir = ref<'' | 'import' | 'export'>('')
const q = ref('')
const selected = ref<string[]>([])
const toast = ref('')

// v2: كل معاملة لم تُنجز فيها الأسكودة بعد (الأسكودة أول مرحلة دائماً)، مع فلتر الاستيراد/التصدير.
const waiting = computed(() => transactions.value.filter(t => !t.deliveredAt && t.stages.some(s => s.key === 'asycuda' && s.status !== 'done')))
const queue = computed(() => waiting.value.filter(t => {
  if (dir.value && (t.direction || 'import') !== dir.value) return false
  if (!q.value) return true
  const hay = [t.serial,t.companyName,t.companyCode,t.driverName,t.vehicleNumber,t.goods,t.unifiedProcedureNo,t.declarationNo].join(' ').toLowerCase()
  return hay.includes(q.value.toLowerCase())
}))

function notify(s:string){ toast.value=s; setTimeout(()=>toast.value='',2200) }
async function copy(value:string,label='القيمة'){
  if(!value) return notify(`${label} فارغ`)
  try { await navigator.clipboard.writeText(value); notify(`تم نسخ ${label}`) }
  catch { notify('تعذر النسخ') }
}
async function copyAll(t:any){
  const text = [
    `الشركة: ${t.companyName}`,
    `رمز الشركة: ${t.companyCode || ''}`,
    `رقم الإجراء الموحد: ${t.unifiedProcedureNo || ''}`,
    `السائق: ${t.driverName}`,
    `رقم السيارة: ${t.vehicleNumber}`,
    `البضاعة: ${t.goods}`
  ].join('\n')
  await copy(text,'بيانات المعاملة')
}
function save(t:any){ update(t,'حفظ بيانات السكودة'); notify('تم الحفظ') }
function finish(t:any){
  const err=canComplete(t,'asycuda'); if(err)return alert(err)
  setStage(t,'asycuda','done'); selected.value=selected.value.filter(id=>id!==t.id); notify('تم إنجاز الأسكودة')
}
function docs(t:any){ return (t.attachments||[]).filter((a:any)=>a.category==='transaction-doc') }
function toggleAll(e:Event){ selected.value=(e.target as HTMLInputElement).checked?queue.value.map(t=>t.id):[] }
function finishSelected(){
  const list=transactions.value.filter(t=>selected.value.includes(t.id))
  const r=completeMany(list,'asycuda'); selected.value=[]
  if(r.failed.length) notify(`تم ${r.completed.length}، وتعذر ${r.failed.length} (متوقفة بسبب مشكلة)`)
  else notify(`تم إكمال ${r.completed.length} معاملة`)
}
</script>

<template>
  <section class="work-hero">
    <div><span class="eyebrow">مساحة الموظف</span><h1>الأسكودة</h1><p>المعاملات الجديدة تصل هنا أولاً. نزّل مستنداتها، أنجز الأسكودة، ثم اضغط تم.</p></div>
    <div class="work-hero-actions"><div class="search-box"><span>⌕</span><input v-model="q" class="input" placeholder="بحث سريع"></div><button class="btn primary" :disabled="!selected.length" @click="finishSelected">✓ إكمال المحدد <b>{{selected.length}}</b></button></div>
  </section>

  <div class="queue-tabs"><button class="queue-tab" :class="{active:!dir}" @click="dir=''">الكل <b>{{waiting.length}}</b></button><button class="queue-tab" :class="{active:dir==='import'}" @click="dir='import'">استيراد <b>{{waiting.filter(t=>(t.direction||'import')==='import').length}}</b></button><button class="queue-tab" :class="{active:dir==='export'}" @click="dir='export'">تصدير <b>{{waiting.filter(t=>t.direction==='export').length}}</b></button></div>
  <section class="mini-metrics"><article><span class="metric-symbol">A</span><div><small>بانتظار الأسكودة</small><b>{{queue.length}}</b></div></article><article><span class="metric-symbol">✓</span><div><small>المحدد الآن</small><b>{{selected.length}}</b></div></article></section>

  <section class="card card-v2 asycuda-card asycuda-card-v2">
    <div class="list-toolbar"><label class="check-all"><input type="checkbox" @change="toggleAll"><span>تحديد الكل الظاهر</span></label><span class="soft-chip">{{queue.length}} معاملة</span></div>
    <div class="asycuda-list asycuda-list-v2">
      <article v-for="t in queue" :key="t.id" class="asycuda-row asycuda-row-v2">
        <div class="asycuda-check"><input v-model="selected" type="checkbox" :value="t.id"></div>
        <div class="asycuda-id"><b>{{t.serial}} <span class="dir-badge" :class="t.direction">{{directionLabel(t.direction)}}</span></b><strong>{{t.companyName}}</strong><small>{{t.vehicleNumber}}</small><small v-if="blockedStage(t)" class="problem-line">⚠ {{blockedStage(t)!.label}}: {{blockedStage(t)!.note}}</small><div class="row-files"><button v-for="a in docs(t)" :key="a.id" class="file-chip" @click="openFile(a.id)">{{a.mime==='application/pdf'?'PDF':'صورة'}}</button><button v-for="a in docs(t)" :key="a.id+'d'" class="file-chip" @click="downloadFile(a.id,a.name)">تنزيل</button></div></div>
        <div class="quick-data quick-data-v2">
          <button class="copy-field" @click="copy(t.companyCode,'رمز الشركة')"><small>رمز الشركة</small><b>{{t.companyCode||'—'}}</b><span>نسخ</span></button>
          <button class="copy-field important-copy" @click="copy(t.unifiedProcedureNo,'رقم الإجراء')"><small>رقم الإجراء</small><b>{{t.unifiedProcedureNo||'—'}}</b><span>نسخ</span></button>
          <button class="copy-field" @click="copy(t.driverName,'اسم السائق')"><small>السائق</small><b>{{t.driverName}}</b><span>نسخ</span></button>
          <button class="copy-field" @click="copy(t.vehicleNumber,'رقم السيارة')"><small>السيارة</small><b>{{t.vehicleNumber}}</b><span>نسخ</span></button>
          <button class="copy-field wide-copy" @click="copy(t.goods,'البضاعة')"><small>البضاعة</small><b>{{t.goods}}</b><span>نسخ</span></button>
        </div>
        <div class="asycuda-declaration declaration-v2"><template v-if="t.direction==='export'"><label>رقم البيان E <small>اختياري</small></label><input v-model="t.declarationNo" class="input input-lg" placeholder="رقم البيان"></template><div><button class="btn mini ghost" @click="copyAll(t)">نسخ الكل</button><button class="btn mini" @click="save(t)">حفظ</button><button class="btn primary mini" @click="finish(t)">تم إنجاز الأسكودة ✓</button></div></div>
      </article>
      <div v-if="!queue.length" class="empty empty-v2"><b>لا توجد معاملات بانتظار الأسكودة</b><span>أي معاملة تصل لهذه المرحلة ستظهر هنا تلقائياً.</span></div>
    </div>
  </section>
  <div v-if="toast" class="toast">{{toast}}</div>
</template>
