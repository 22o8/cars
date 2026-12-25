<script setup lang="ts">
import type { Attachment, TransactionDirection } from '~/types'
import { matchCompany } from '~/utils/companyMatch'
import { companyDayKey, feesTotal, formatIQD } from '~/utils/fees'

const { companies, transactions, createMany, createManyArchived, addCompany } = useTransactions()
const { currentUser } = useAuth()
const { isAdmin, canSee } = useSession()
const { saveFile, openFile } = useFileStore()
const { splitIntoDocuments, scan, learn } = useScanner()
/** القيم كما قرأها الذكاء قبل أي تصحيح (للتعلّم من تصحيح الموظف). */
function rawOf(r: any) { const raw: Record<string, string> = { driverName: r.driverName || '', vehicleNumber: r.vehicleNumber || '', goods: r.goods || '' }; for (const c of r.corrected || []) raw[c.field] = c.from; return raw }
function correctedOf(r: any) { const m: Record<string, string> = {}; for (const c of r.corrected || []) m[c.field] = c.from; return m }
const router = useRouter()
const fees = useFeeSettings()
onMounted(() => { void fees.load(true) })
const optionalFees = ref<string[]>([])
const previewFees = computed(() => form.direction ? fees.feesFor(form.direction, optionalFees.value) : [])
// المجموع: رسوم كل سيارة × عدد السيارات + رسم الشركة اليومي مرة واحدة (إلا إذا دُفع اليوم مع معاملة سابقة للشركة).
const companyPaidToday = computed(() => {
  const c = companies.value.find(x => x.id === form.companyId); if (!c) return false
  const k = companyDayKey({ companyName: c.name, companyId: c.id, createdAt: new Date().toISOString() })
  return transactions.value.some(t => companyDayKey(t) === k)
})
const perVehicle = computed(() => feesTotal(previewFees.value.filter(f => !f.perCompany)))
const perCompany = computed(() => companyPaidToday.value ? 0 : feesTotal(previewFees.value.filter(f => f.perCompany)))
const previewTotal = computed(() => perVehicle.value * rows.value.length + perCompany.value)

const mode = ref<'single' | 'batch'>('single')
const toast = ref('')
function notify(s: string) { toast.value = s; setTimeout(() => toast.value = '', 2800) }

// ---------- معاملة واحدة / عدد معاملات لنفس الشركة ----------
interface Row { key: number; driverName: string; vehicleNumber: string; goods: string; declarationNo: string; files: Attachment[]; scanning: boolean; scanMsg: string; uncertain: string[]; scanned?: Record<string, string>; corrected: Record<string, string> }
let rowSeq = 0
const newRow = (): Row => ({ key: ++rowSeq, driverName: '', vehicleNumber: '', goods: '', declarationNo: '', files: [], scanning: false, scanMsg: '', uncertain: [], corrected: {} })
const form = reactive({ companyId: '', direction: '' as '' | TransactionDirection, unifiedProcedureNo: '', notes: '', needsVeterinary: false, needsAgriculture: false })
const rows = ref<Row[]>([newRow()])
const count = ref(1)
const scannedCompany = ref('')
watch(count, n => {
  const c = Math.max(1, Math.min(20, Math.floor(Number(n) || 1)))
  while (rows.value.length < c) rows.value.push(newRow())
  if (rows.value.length > c) rows.value.splice(c)
})
const selectedCompany = computed(() => companies.value.find(c => c.id === form.companyId))
const sortedCompanies = computed(() => [...companies.value].sort((a, b) => a.name.localeCompare(b.name, 'ar')))
const ready = computed(() => !!form.companyId && !!form.direction && rows.value.every(r => r.driverName.trim() && r.vehicleNumber.trim() && r.files.length))

async function attach(blob: Blob, name: string, mime: string): Promise<Attachment> {
  const id = 'file_' + crypto.randomUUID()
  await saveFile(id, blob)
  return { id, name, mime, size: blob.size, category: 'transaction-doc', stageKey: 'created', createdAt: new Date().toISOString(), uploadedBy: currentUser.value.name }
}

/** الشركة: الاسم المطابق من قائمة الشركات (يعيده القارئ حرفياً) أولاً، ثم المطابقة التقريبية. */
function findCompany(matched?: string, read?: string) {
  const exact = matched ? companies.value.find(c => c.name.trim() === matched.trim()) : undefined
  return exact || (matched ? matchCompany(matched, companies.value) : null) || (read ? matchCompany(read, companies.value) : null)
}
const companyUncertain = ref(false)
function applyCompany(name: string, matched = '') {
  if (!name && !matched) return
  const m = findCompany(matched, name)
  if (m) { form.companyId = m.id; scannedCompany.value = '' } else if (!form.companyId) scannedCompany.value = name
}

async function addFilesToRow(row: Row, e: Event, doScan: boolean) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files || []); input.value = ''
  if (!files.length) return
  row.scanning = true; row.scanMsg = doScan ? 'جاري قراءة المستند…' : 'جاري رفع الملفات…'
  try {
    for (const f of files) {
      const docs = await splitIntoDocuments(f)
      if (doScan && docs.length > 1 && rows.value.length === 1) row.scanMsg = `الملف فيه ${docs.length} صفحات. لعدة معاملات استخدم "أكثر من معاملة".`
      // الملف الأصلي كاملاً يُرفق بالمعاملة
      row.files.push(await attach(f.type === 'application/pdf' ? f : docs[0]!.blob, f.name, f.type || docs[0]!.mime))
      if (doScan) {
        const [first] = await scan(docs[0]!.blob, docs[0]!.mime)
        if (first) {
          if (first.driverName) row.driverName = first.driverName
          if (first.vehicleNumber) row.vehicleNumber = first.vehicleNumber
          if (first.goods && !row.goods) row.goods = first.goods
          if (first.direction && !form.direction) form.direction = first.direction
          if (first.declarationNo) row.declarationNo = first.declarationNo
          applyCompany(first.companyName, first.matchedCompany || '')
          row.uncertain = (first.uncertain || []).filter(f => f !== 'companyName')
          row.scanned = rawOf(first); row.corrected = correctedOf(first)
          if (first.uncertain?.includes('companyName')) companyUncertain.value = true
          row.scanMsg = row.uncertain.length || companyUncertain.value ? 'تمت القراءة. الحقول المعلّمة بالأصفر غير واضحة في المستند؛ قارنها بالمستند قبل الإنشاء.' : 'تمت القراءة. راجع الحقول قبل الإنشاء.'
        } else row.scanMsg = 'لم تُقرأ حقول من المستند؛ أكملها يدوياً.'
        doScan = false
      }
    }
    if (!doScan && row.scanMsg.startsWith('جاري')) row.scanMsg = ''
  } catch (err: any) {
    row.scanMsg = err?.data?.statusMessage || 'تعذرت قراءة المستند؛ الملف مرفق ويمكنك إكمال الحقول يدوياً.'
  } finally { row.scanning = false }
}
function removeFile(row: Row, id: string) { row.files = row.files.filter(f => f.id !== id) }

function addScannedCompany() {
  if (!scannedCompany.value) return
  const c = addCompany(scannedCompany.value, '')
  form.companyId = c.id; scannedCompany.value = ''
  notify('أضيفت الشركة. أضف رمزها لاحقاً من صفحة الشركات.')
}

function submit() {
  if (!form.companyId) return alert('اختر شركة العميل')
  if (!form.direction) return alert('اختر نوع المعاملة: استيراد أو تصدير')
  const bad = rows.value.findIndex(r => !r.driverName.trim() || !r.vehicleNumber.trim())
  if (bad >= 0) return alert(`أكمل اسم السائق ورقم السيارة للمعاملة ${bad + 1}`)
  const noFile = rows.value.findIndex(r => !r.files.length)
  if (noFile >= 0) return alert(`ارفع صورة أو PDF للمعاملة ${noFile + 1}`)
  for (const r of rows.value) void learn(r.scanned, { driverName: r.driverName.trim(), vehicleNumber: r.vehicleNumber.trim(), goods: r.goods.trim() })
  const created = createMany(rows.value.map(r => ({
    companyId: form.companyId, direction: form.direction as TransactionDirection,
    driverName: r.driverName.trim(), vehicleNumber: r.vehicleNumber.trim(), goods: r.goods.trim(),
    unifiedProcedureNo: form.direction === 'import' ? form.unifiedProcedureNo : '', notes: form.notes,
    needsVeterinary: form.direction === 'import' && form.needsVeterinary, needsAgriculture: form.direction === 'import' && form.needsAgriculture,
    attachments: r.files,
    fees: fees.feesFor(form.direction as TransactionDirection, optionalFees.value)
  })))
  if (created.length === 1) router.push(`/transactions/${created[0]!.id}`)
  else { notify(`تم إنشاء ${created.length} معاملات`); router.push('/transactions') }
}

/** أرشفة مباشرة: تُنشأ المعاملة مكتملة وتدخل الأرشيف فوراً. للبيانات الجاهزة؛ السائق والسيارة اختياريان. */
function submitArchived() {
  if (!form.companyId) return alert('اختر شركة العميل')
  if (!form.direction) return alert('اختر نوع المعاملة: استيراد أو تصدير')
  const noFile = rows.value.findIndex(r => !r.files.length)
  if (noFile >= 0) return alert(`ارفع صورة أو PDF للمعاملة ${noFile + 1}`)
  for (const r of rows.value) void learn(r.scanned, { driverName: r.driverName.trim(), vehicleNumber: r.vehicleNumber.trim(), goods: r.goods.trim() })
  const created = createManyArchived(rows.value.map(r => ({
    companyId: form.companyId, direction: form.direction as TransactionDirection,
    driverName: r.driverName.trim(), vehicleNumber: r.vehicleNumber.trim(), goods: r.goods.trim(),
    declarationNo: form.direction === 'export' ? r.declarationNo.trim() : '', notes: form.notes,
    attachments: r.files.map(f => ({ ...f, category: 'archive-scan', stageKey: 'archive' })),
    fees: fees.feesFor(form.direction as TransactionDirection, optionalFees.value)
  })))
  notify(`تمت أرشفة ${created.length} معاملة مباشرة`)
  router.push('/archive')
}

// ---------- سكنر جماعي ومسودات ----------
interface Draft { id: string; companyId: string; companyName: string; scannedCompanyName: string; driverName: string; vehicleNumber: string; goods?: string; declarationNo?: string; direction: TransactionDirection; uncertain?: string[]; scanned?: Record<string, string>; corrected?: Record<string, string>; attachment?: { id: string; name: string; mime: string; size: number }; attachments?: { id: string; name: string; mime: string; size: number }[]; createdAt: string; createdBy: string }
const drafts = ref<Draft[]>([])
const batchDirection = ref<TransactionDirection>('export')
const batchItems = ref<{ name: string; state: 'wait' | 'run' | 'ok' | 'err'; msg: string }[]>([])
const batchBusy = ref(false)

async function loadDrafts() {
  try {
    drafts.value = ((await $fetch('/api/drafts', { cache: 'no-store' as any })) as any).drafts
    // مسودات بلا شركة: اربطها تلقائياً إذا صارت الشركة موجودة (مثلاً أضيفت من مسودة سابقة).
    for (const d of drafts.value) if (!d.companyId && d.scannedCompanyName) { const m = matchCompany(d.scannedCompanyName, companies.value); if (m) d.companyId = m.id }
  } catch {}
}
watch(mode, m => { if (m === 'batch') void loadDrafts() })

async function batchUpload(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files || []); input.value = ''
  if (!files.length) return
  batchBusy.value = true
  const made: any[] = []
  const hints = { driverName: [] as string[], goods: [] as string[], pairs: [] as { vehicleNumber: string; driverName: string }[] }
  try {
    for (const f of files) {
      let docs: { blob: Blob; name: string; mime: string }[] = []
      try { docs = await splitIntoDocuments(f) } catch { batchItems.value.push({ name: f.name, state: 'err', msg: 'ملف تالف أو غير مدعوم' }); continue }
      // صفحات مستند واحد تُجمَّع في مسودة واحدة: صفحة فيها رقم سيارة (منافيست) أو رقم بيان مختلف تبدأ مستنداً جديداً؛
      // والصفحة بلا سيارة وبلا بيان جديد تُلحَق بالمستند السابق (تكملة البيان متعدد الصفحات).
      let current: any = null
      for (const d of docs) {
        const item = reactive({ name: d.name, state: 'run' as 'run' | 'ok' | 'err', msg: 'جاري القراءة…' })
        batchItems.value.push(item)
        try {
          const att = await attach(d.blob, d.name, d.mime)
          let r: any = {}
          try { r = (await scan(d.blob, d.mime, hints))[0] || {} } catch (err: any) { item.msg = err?.data?.statusMessage || 'تعذرت القراءة' }
          const company = findCompany(r.matchedCompany, r.companyName)
          const fileMeta = { id: att.id, name: att.name, mime: att.mime, size: att.size }
          const hasVehicle = !!(r.vehicleNumber && String(r.vehicleNumber).trim())
          const hasDecl = !!(r.declarationNo && String(r.declarationNo).trim())
          const startNew = !current || hasVehicle || (hasDecl && current.declarationNo !== r.declarationNo)
          if (startNew) {
            current = { companyId: company?.id || '', companyName: company?.name || '', scannedCompanyName: r.companyName || '', driverName: r.driverName || '', vehicleNumber: r.vehicleNumber || '', goods: r.goods || '', declarationNo: r.declarationNo || '', direction: r.direction || batchDirection.value, uncertain: r.uncertain || [], scanned: rawOf(r), corrected: correctedOf(r), attachments: [fileMeta] }
            made.push(current)
            item.state = (r.driverName || r.vehicleNumber || r.companyName || r.declarationNo) ? 'ok' : 'err'
            if (item.state === 'ok') item.msg = [r.companyName, r.driverName, r.vehicleNumber, r.declarationNo && ('بيان ' + r.declarationNo)].filter(Boolean).join(' · ')
            else if (item.msg.startsWith('جاري')) item.msg = 'لم تُقرأ الحقول؛ أكملها في المسودة'
          } else {
            current.attachments.push(fileMeta)
            if (!current.companyId && company) { current.companyId = company.id; current.companyName = company.name }
            if (!current.scannedCompanyName && r.companyName) current.scannedCompanyName = r.companyName
            if (!current.goods && r.goods) current.goods = r.goods
            if (!current.declarationNo && hasDecl) current.declarationNo = r.declarationNo
            if (!current.driverName && r.driverName) current.driverName = r.driverName
            item.state = 'ok'; item.msg = 'صفحة مُلحقة بالمستند السابق'
          }
          if (r.driverName) hints.driverName.push(r.driverName)
          if (r.goods) hints.goods.push(r.goods)
          if (r.driverName && r.vehicleNumber) hints.pairs.push({ vehicleNumber: r.vehicleNumber, driverName: r.driverName })
        } catch { item.state = 'err'; item.msg = 'تعذر رفع الملف' }
      }
    }
    if (made.length) await $fetch('/api/drafts', { method: 'POST', body: { drafts: made } })
    await loadDrafts()
    notify(isAdmin.value ? `أضيفت ${made.length} مسودة للمراجعة` : `أُرسلت ${made.length} مسودة لمدير النظام للمراجعة`)
  } catch (err: any) { alert(err?.data?.statusMessage || 'تعذر حفظ المسودات') } finally { batchBusy.value = false }
}

function reviewed(d: Draft, field: string) { d.uncertain = (d.uncertain || []).filter(x => x !== field); void saveDraftEdit(d) }
async function saveDraftEdit(d: Draft) { try { await $fetch('/api/drafts', { method: 'POST', body: d }) } catch {} }
function draftAttachments(d: Draft) { return (d.attachments && d.attachments.length) ? d.attachments : (d.attachment ? [d.attachment] : []) }
/** المسودة تحتاج تعديل: شركة غير مطابقة، أو حقل غير مؤكد، أو منافيست بلا سيارة/سائق. */
function draftIncomplete(d: Draft) {
  if (!d.companyId) return true
  if (d.uncertain && d.uncertain.length) return true
  const isBayan = !!(d.declarationNo && d.declarationNo.trim())
  if (!isBayan) { if (!d.vehicleNumber || !d.vehicleNumber.trim()) return true; if (!d.driverName || !d.driverName.trim()) return true }
  return false
}
async function createFromDraft(d: Draft) {
  if (!d.companyId && d.scannedCompanyName) { const m = matchCompany(d.scannedCompanyName, companies.value); if (m) d.companyId = m.id }
  if (!d.companyId) return alert('اختر شركة العميل لهذه المسودة')
  const atts = draftAttachments(d)
  if (!atts.length) return alert('المسودة بلا ملف مرفق')
  await fees.load()
  createMany([{ companyId: d.companyId, direction: d.direction, driverName: d.driverName.trim(), vehicleNumber: d.vehicleNumber.trim(), goods: d.goods || '', declarationNo: d.direction === 'export' ? (d.declarationNo || '') : '', fees: fees.feesFor(d.direction),
    attachments: atts.map(a => ({ ...a, category: 'transaction-doc', stageKey: 'created', createdAt: d.createdAt, uploadedBy: d.createdBy })) }])
  void learn(d.scanned, { driverName: d.driverName.trim(), vehicleNumber: d.vehicleNumber.trim(), goods: (d.goods || '').trim() })
  await $fetch(`/api/drafts/${d.id}`, { method: 'DELETE' })
  drafts.value = drafts.value.filter(x => x.id !== d.id)
  notify('تم إنشاء المعاملة')
}
async function createFromDraftArchived(d: Draft) {
  if (!d.companyId && d.scannedCompanyName) { const m = matchCompany(d.scannedCompanyName, companies.value); if (m) d.companyId = m.id }
  if (!d.companyId) return alert('اختر شركة العميل لهذه المسودة')
  const atts = draftAttachments(d)
  if (!atts.length) return alert('المسودة بلا ملف مرفق')
  await fees.load()
  createManyArchived([{ companyId: d.companyId, direction: d.direction, driverName: d.driverName.trim(), vehicleNumber: d.vehicleNumber.trim(), goods: d.goods || '',
    declarationNo: d.direction === 'export' ? (d.declarationNo || '') : '', fees: fees.feesFor(d.direction),
    attachments: atts.map(a => ({ ...a, category: 'archive-scan', stageKey: 'archive', createdAt: d.createdAt, uploadedBy: d.createdBy })) }])
  void learn(d.scanned, { driverName: d.driverName.trim(), vehicleNumber: d.vehicleNumber.trim(), goods: (d.goods || '').trim() })
  await $fetch(`/api/drafts/${d.id}`, { method: 'DELETE' })
  drafts.value = drafts.value.filter(x => x.id !== d.id)
  notify('تمت أرشفة المعاملة مباشرة')
}
async function rejectDraft(d: Draft) {
  if (!confirm('حذف هذه المسودة؟')) return
  await $fetch(`/api/drafts/${d.id}`, { method: 'DELETE' })
  drafts.value = drafts.value.filter(x => x.id !== d.id)
}
function addDraftCompany(d: Draft) {
  if (!d.scannedCompanyName) return
  const c = addCompany(d.scannedCompanyName, '')
  // كل المسودات التي تحمل نفس الاسم تُربط بنفس الشركة.
  for (const x of drafts.value) if (!x.companyId && x.scannedCompanyName && matchCompany(x.scannedCompanyName, [c])) { x.companyId = c.id; void saveDraftEdit(x) }
}

</script>

<template>
<section class="create-page">
  <header class="ops-header create-header">
    <div><div class="eyebrow">استقبال المعاملات</div><h1>إنشاء معاملة جديدة</h1><p>امسح المستند ليُملأ الشركة والسائق ورقم السيارة تلقائياً، أو أدخلها يدوياً.</p></div>
    <NuxtLink to="/transactions" class="btn ghost">الرجوع لساحة العمل</NuxtLink>
  </header>

  <div class="create-layout">
    <main v-if="mode === 'single'" class="card create-form-card">
      <div class="form-section-head"><div><span>01</span><div><h2>شركة العميل ونوع المعاملة</h2><p>إذا مسحت المستند تُختار الشركة تلقائياً عند تطابق الاسم.</p></div></div></div>
      <div class="form-grid create-grid">
        <div class="field" :class="{ 'needs-review': companyUncertain }"><label>الشركة <em>مطلوب</em></label><select v-model="form.companyId" class="input" @change="companyUncertain = false"><option value="">اختر الشركة</option><option v-for="c in sortedCompanies" :key="c.id" :value="c.id">{{c.name}} {{c.code?`— ${c.code}`:''}}</option></select></div>
        <div class="field"><label>عدد المعاملات لهذه الشركة</label><input v-model.number="count" class="input" type="number" min="1" max="20"></div>
      </div>
      <div v-if="scannedCompany" class="scan-hint">الاسم المقروء من المستند: <b>{{scannedCompany}}</b> — غير موجود في الشركات. اختره من القائمة<button v-if="canSee('companies')" type="button" class="btn mini" @click="addScannedCompany">أو أضفه كشركة جديدة</button></div>
      <div class="direction-switch" role="radiogroup" aria-label="نوع المعاملة">
        <button type="button" :class="{on: form.direction==='import'}" @click="form.direction='import'"><b>استيراد</b><small>مراحل الاستيراد</small></button>
        <button type="button" :class="{on: form.direction==='export'}" @click="form.direction='export'"><b>تصدير</b><small>مراحل التصدير</small></button>
      </div>

      <div class="form-divider"></div>
      <div class="form-section-head"><div><span>02</span><div><h2>{{ rows.length > 1 ? `المعاملات (${rows.length})` : 'السائق والسيارة والمستند' }}</h2><p>كل معاملة تحتاج صورة أو PDF خاص بها.</p></div></div></div>
      <div class="tx-rows">
        <article v-for="(r, i) in rows" :key="r.key" class="tx-row-card">
          <div class="tx-row-head"><b v-if="rows.length > 1">معاملة {{ i + 1 }}</b>
            <div class="scan-actions">
              <label class="btn primary mini" :class="{disabled: r.scanning}">📄 مسح مستند<input type="file" accept="application/pdf,image/*" hidden :disabled="r.scanning" @change="addFilesToRow(r, $event, true)"></label>
              <label class="btn mini" :class="{disabled: r.scanning}">📷 الكاميرا<input type="file" accept="image/*" capture="environment" hidden :disabled="r.scanning" @change="addFilesToRow(r, $event, true)"></label>
              <label class="btn ghost mini" :class="{disabled: r.scanning}">إرفاق بدون قراءة<input type="file" accept="application/pdf,image/*" multiple hidden :disabled="r.scanning" @change="addFilesToRow(r, $event, false)"></label>
            </div>
          </div>
          <p v-if="r.scanMsg" class="scan-msg" :class="{busy: r.scanning}">{{ r.scanMsg }}</p>
          <div class="form-grid create-grid">
            <div class="field" :class="{ 'needs-review': r.uncertain.includes('driverName') }"><label>اسم السائق <em>مطلوب</em><small v-if="r.corrected.driverName" class="auto-fixed" :title="'قرأ السكنر: ' + r.corrected.driverName">صُحح تلقائياً</small></label><input v-model="r.driverName" class="input" autocomplete="off" @input="r.uncertain = r.uncertain.filter(x => x !== 'driverName')"></div>
            <div class="field" :class="{ 'needs-review': r.uncertain.includes('vehicleNumber') }"><label>رقم السيارة <em>مطلوب</em><small v-if="r.corrected.vehicleNumber" class="auto-fixed" :title="'قرأ السكنر: ' + r.corrected.vehicleNumber">صُحح تلقائياً</small></label><input v-model="r.vehicleNumber" class="input" autocomplete="off" @input="r.uncertain = r.uncertain.filter(x => x !== 'vehicleNumber')"></div>
            <div class="field" :class="{ 'needs-review': r.uncertain.includes('goods') }"><label>البضاعة <span>اختياري</span><small v-if="r.corrected.goods" class="auto-fixed" :title="'قرأ السكنر: ' + r.corrected.goods">صُحح تلقائياً</small></label><input v-model="r.goods" class="input" autocomplete="off" @input="r.uncertain = r.uncertain.filter(x => x !== 'goods')"></div>
            <div v-if="form.direction === 'export'" class="field"><label>رقم البيان E <span>اختياري</span></label><input v-model="r.declarationNo" class="input ltr-field" placeholder="رقم البيان"></div>
          </div>
          <div class="row-files">
            <button v-for="f in r.files" :key="f.id" type="button" class="file-chip" @click="openFile(f.id)">{{ f.mime === 'application/pdf' ? 'PDF' : 'صورة' }} · {{ f.name }}<span @click.stop="removeFile(r, f.id)">×</span></button>
            <span v-if="!r.files.length" class="file-missing">لا يوجد مستند مرفق بعد</span>
          </div>
        </article>
      </div>

      <template v-if="form.direction === 'import'">
        <div class="form-divider"></div>
        <div class="form-section-head"><div><span>03</span><div><h2>خيارات الاستيراد</h2><p>اختيارية.</p></div></div></div>
        <div class="form-grid create-grid"><div class="field"><label>رقم الإجراء الموحد <span>اختياري</span></label><input v-model="form.unifiedProcedureNo" class="input ltr-field"></div></div>
        <div class="inspection-options">
          <label :class="{checked:form.needsVeterinary}"><input v-model="form.needsVeterinary" type="checkbox"><span><b>فحص البيطرة</b><small>للبضائع الخاضعة للفحص البيطري</small></span></label>
          <label :class="{checked:form.needsAgriculture}"><input v-model="form.needsAgriculture" type="checkbox"><span><b>فحص الزراعة</b><small>للبضائع الخاضعة للفحص الزراعي</small></span></label>
        </div>
      </template>
      <template v-if="form.direction">
        <div class="form-divider"></div>
        <div class="form-section-head"><div><span>€</span><div><h2>الرسوم</h2><p>تُحسب تلقائياً من إعدادات الحسابات لكل معاملة.</p></div></div></div>
        <div v-if="fees.optionalFor(form.direction).length" class="inspection-options">
          <label v-for="f in fees.optionalFor(form.direction)" :key="f.id" :class="{checked: optionalFees.includes(f.id)}"><input v-model="optionalFees" type="checkbox" :value="f.id"><span><b>{{ f.name }}</b><small>{{ formatIQD(f.amount) }} — إذا كانت تنطبق على هذه المعاملة</small></span></label>
        </div>
        <div class="fee-preview"><span v-for="f in previewFees.filter(x => !x.perCompany)" :key="f.id">{{ f.name }}: <b>{{ formatIQD(f.amount) }}</b></span><strong>المجموع: {{ formatIQD(previewTotal) }}</strong></div>
      </template>
      <div class="field notes-field"><label>ملاحظات <span>اختياري</span></label><textarea v-model="form.notes" class="input" rows="2"></textarea></div>
      <div class="create-actions"><NuxtLink to="/transactions" class="btn ghost">إلغاء</NuxtLink><button class="btn ghost large" type="button" :disabled="rows.some(r=>r.scanning)" @click="submitArchived">أرشفة مباشرة</button><button class="btn primary large" type="button" :disabled="rows.some(r=>r.scanning)" @click="submit">{{ rows.length > 1 ? `إنشاء ${rows.length} معاملات` : 'إنشاء المعاملة' }}</button></div>
    </main>

    <main v-else-if="mode === 'batch'" class="card create-form-card">
      <div class="form-section-head"><div><span>01</span><div><h2>سكنر لمجموعة معاملات</h2><p>ارفع عدة ملفات PDF أو صور. كل صفحة تُعامل كمعاملة مستقلة وتُحفظ كمسودة.</p></div></div></div>
      <div class="batch-bar">
        <div class="field"><label>النوع إذا لم يُقرأ من المستند</label><select v-model="batchDirection" class="input"><option value="export">تصدير</option><option value="import">استيراد</option></select></div>
        <label class="btn primary large" :class="{disabled: batchBusy}">{{ batchBusy ? 'جاري القراءة…' : 'اختيار الملفات' }}<input type="file" accept="application/pdf,image/*" multiple hidden :disabled="batchBusy" @change="batchUpload"></label>
      </div>
      <ul v-if="batchItems.length" class="batch-progress">
        <li v-for="(b, i) in batchItems" :key="i" :class="b.state"><span>{{ b.state === 'ok' ? '✓' : b.state === 'err' ? '!' : '…' }}</span><b>{{ b.name }}</b><small>{{ b.msg }}</small></li>
      </ul>

      <div class="form-divider"></div>
      <div class="form-section-head"><div><span>02</span><div><h2>المسودات ({{ drafts.length }})</h2><p>{{ isAdmin ? 'راجع كل مسودة ثم أنشئ معاملتها.' : 'بانتظار مراجعة مدير النظام وإنشائها.' }}</p></div></div></div>
      <div class="tx-rows">
        <article v-for="d in drafts" :key="d.id" class="tx-row-card">
          <div class="tx-row-head"><b>{{ draftAttachments(d)[0]?.name || 'مسودة' }}<small v-if="draftAttachments(d).length > 1"> · {{ draftAttachments(d).length }} صفحات</small></b><button v-if="draftAttachments(d).length" class="btn ghost mini" @click="openFile(draftAttachments(d)[0].id)">عرض المستند</button></div>
          <div v-if="draftIncomplete(d)" class="notice danger" style="margin:0 0 10px">⚠ تحتاج مراجعة وتعديل قبل الإنشاء — راجع الحقول الناقصة مع المستند.</div>
          <div class="form-grid create-grid">
            <div class="field" :class="{ 'needs-review': d.uncertain?.includes('companyName') }"><label>الشركة</label><select v-model="d.companyId" class="input" :disabled="!isAdmin" @change="reviewed(d, 'companyName')"><option value="">اختر الشركة</option><option v-for="c in sortedCompanies" :key="c.id" :value="c.id">{{ c.name }}</option></select>
              <small v-if="!d.companyId && d.scannedCompanyName" class="scan-hint-inline">المقروء: {{ d.scannedCompanyName }} <button v-if="isAdmin && canSee('companies')" type="button" class="btn mini" @click="addDraftCompany(d)">إضافة كشركة</button></small></div>
            <div class="field"><label>النوع</label><select v-model="d.direction" class="input" :disabled="!isAdmin" @change="saveDraftEdit(d)"><option value="import">استيراد</option><option value="export">تصدير</option></select></div>
            <div class="field" :class="{ 'needs-review': d.uncertain?.includes('driverName') }"><label>اسم السائق<small v-if="d.corrected?.driverName" class="auto-fixed" :title="'قرأ السكنر: ' + d.corrected.driverName">صُحح تلقائياً</small></label><input v-model="d.driverName" class="input" :disabled="!isAdmin" @change="reviewed(d, 'driverName')"></div>
            <div class="field" :class="{ 'needs-review': d.uncertain?.includes('vehicleNumber') }"><label>رقم السيارة<small v-if="d.corrected?.vehicleNumber" class="auto-fixed" :title="'قرأ السكنر: ' + d.corrected.vehicleNumber">صُحح تلقائياً</small></label><input v-model="d.vehicleNumber" class="input" :disabled="!isAdmin" @change="reviewed(d, 'vehicleNumber')"></div>
            <div class="field" :class="{ 'needs-review': d.uncertain?.includes('goods') }"><label>البضاعة<small v-if="d.corrected?.goods" class="auto-fixed" :title="'قرأ السكنر: ' + d.corrected.goods">صُحح تلقائياً</small></label><input v-model="d.goods" class="input" :disabled="!isAdmin" @change="reviewed(d, 'goods')"></div>
            <div v-if="d.direction === 'export'" class="field"><label>رقم البيان E</label><input v-model="d.declarationNo" class="input ltr-field" :disabled="!isAdmin" @change="saveDraftEdit(d)"></div>
          </div>
          <div v-if="isAdmin" class="create-actions draft-actions"><button class="btn danger mini" @click="rejectDraft(d)">حذف</button><button class="btn ghost" @click="createFromDraftArchived(d)">أرشفة مباشرة</button><button class="btn primary" @click="createFromDraft(d)">إنشاء المعاملة</button></div>
        </article>
        <div v-if="!drafts.length" class="empty-state compact"><b>لا توجد مسودات</b><span>المسودات تظهر هنا بعد رفع الملفات.</span></div>
      </div>
    </main>

    <aside class="create-aside">
      <section class="card create-mode-card">
        <b>طريقة الإنشاء</b>
        <button type="button" class="mode-option" :class="{on: mode==='single'}" @click="mode='single'"><b>معاملة واحدة</b><small>أو عدة معاملات لنفس الشركة مع مستند لكل واحدة</small></button>
        <button type="button" class="mode-option" :class="{on: mode==='batch'}" @click="mode='batch'"><b>أكثر من معاملة بالسكنر</b><small>ارفع عدة ملفات؛ تُقرأ وتُحفظ مسودات للمراجعة</small></button>
      </section>
      <section v-if="mode==='single'" class="card create-summary-card">
        <div class="summary-status"><span :class="{ready}"></span><div><b>{{ ready ? 'جاهزة للإنشاء' : 'بيانات غير مكتملة' }}</b><small>الشركة، النوع، السائق، السيارة، المستند</small></div></div>
        <div class="summary-list"><div><span>الشركة</span><b>{{ selectedCompany?.name || 'لم تُحدد' }}</b></div><div><span>النوع</span><b>{{ form.direction === 'export' ? 'تصدير' : form.direction === 'import' ? 'استيراد' : '—' }}</b></div><div><span>عدد المعاملات</span><b>{{ rows.length }}</b></div><div><span>المستندات</span><b>{{ rows.filter(r=>r.files.length).length }} من {{ rows.length }}</b></div></div>
      </section>
      <section class="create-tip"><b>زرّان للإنشاء</b><p><b>إنشاء المعاملة</b>: تبدأ من الأسكودة وتمرّ بالمراحل. <b>أرشفة مباشرة</b>: للبيانات الجاهزة — تُنشأ مكتملة وتدخل الأرشيف فوراً (السائق والسيارة اختياريان).</p></section>
    </aside>
  </div>
  <div v-if="toast" class="toast">{{ toast }}</div>
</section>
</template>
