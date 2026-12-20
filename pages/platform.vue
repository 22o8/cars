<script setup lang="ts">
// لوحة إدارة مالك النظام: شركات التخليص ورموزها ومدراؤها وإعدادات المنصة.
interface Manager { id: string; tenantId: string; username: string; displayName: string; role: string; active: boolean }
interface TenantRow { id: string; name: string; code: string; active: boolean; createdAt: string; managers: Manager[]; employees: number; transactions: number; devices: number }
const { user: me, refresh } = useSession()
const tenants = ref<TenantRow[]>([])
const settings = ref({ unifiedMaintenance: true })
const busy = ref(false), toast = ref(''), error = ref('')
const draft = reactive<Record<string, { name: string; code: string }>>({})
const mgrEdit = reactive<Record<string, { displayName: string; username: string; password: string }>>({})
const newMgr = reactive<Record<string, { displayName: string; username: string; password: string; open: boolean }>>({})
const newTenant = reactive({ name: '', code: '', displayName: '', username: '', password: '' })
const q = ref('')
const platformAccount = ref<{ code: string } | null>(null)
const acct = reactive({ username: '22o8', code: '127001', displayName: 'مدير النظام', password: '', confirm: '', demoteSelf: true })
const isPlatform = computed(() => useSession().isPlatform.value)
const createAccount = () => run(async () => {
  if (acct.password !== acct.confirm) throw { data: { statusMessage: 'كلمتا المرور غير متطابقتين' } }
  const r: any = await $fetch('/api/admin/platform-account', { method: 'POST', body: { username: acct.username, code: acct.code, displayName: acct.displayName, password: acct.password, demoteSelf: acct.demoteSelf } })
  acct.password = ''; acct.confirm = ''
  if (r.demoted) { alert(`تم إنشاء حساب لوحة الإدارة.\nاسم المستخدم: ${r.username}\nالرمز التعريفي: ${r.tenantCode}\n\nحسابك الحالي صار مدير شركتك. سجّل الدخول بحساب لوحة الإدارة.`); window.location.assign('/login'); return }
  await load(); notify('تم إنشاء حساب لوحة الإدارة')
})
const platformCode = ref('')
const savePlatformCode = () => run(async () => { await $fetch('/api/admin/tenants/platform', { method: 'POST', body: { code: platformCode.value } }); await load(); notify('تم تغيير رمز لوحة الإدارة') })

function notify(s: string) { toast.value = s; setTimeout(() => toast.value = '', 2600) }
function fail(e: any) { error.value = e?.data?.statusMessage || 'تعذر تنفيذ العملية'; setTimeout(() => error.value = '', 6000) }
async function run(fn: () => Promise<any>) { busy.value = true; error.value = ''; try { await fn() } catch (e) { fail(e) } finally { busy.value = false } }
async function load() {
  const r: any = await $fetch('/api/admin/overview', { cache: 'no-store' as any })
  tenants.value = r.tenants; settings.value = r.settings; platformAccount.value = r.platformAccount; platformCode.value = r.platformAccount?.code || ''
  for (const t of r.tenants) {
    draft[t.id] = { name: t.name, code: t.code }
    newMgr[t.id] ||= { displayName: '', username: '', password: '', open: false }
    for (const m of t.managers) mgrEdit[m.id] = { displayName: m.displayName, username: m.username, password: '' }
  }
}
// المحاسبة: معاملات كل شركة منذ آخر تسديد × سعر المعاملة.
interface BillRow { id: string; name: string; code: string; active: boolean; managers: string[]; startedAt: string; price: number; count: number; total: number; paid: boolean; history: { from: string; to: string; count: number; price: number; total: number; paidAt: string; paidBy: string }[] }
const bills = ref<BillRow[]>([])
const priceEdit = reactive<Record<string, number>>({})
const histOpen = reactive<Record<string, boolean>>({})
const iqd = (n: number) => new Intl.NumberFormat('en-US').format(Math.round(Number(n) || 0)) + ' د.ع'
const dateAr = (s: string) => s ? new Date(s).toLocaleDateString('ar-IQ', { year: 'numeric', month: 'long', day: 'numeric' }) : ''
async function loadBills() {
  const r: any = await $fetch('/api/admin/billing', { cache: 'no-store' as any })
  bills.value = r.tenants
  for (const b of r.tenants) priceEdit[b.id] = b.price
}
const billTotal = computed(() => bills.value.reduce((s, b) => s + b.total, 0))
const savePrice = (b: BillRow) => run(async () => { await $fetch(`/api/admin/billing/${b.id}`, { method: 'POST', body: { action: 'price', price: priceEdit[b.id] } }); await loadBills(); notify('تم حفظ سعر المعاملة') })
const markPaid = (b: BillRow) => { if (!confirm(`تأكيد تسديد "${b.name}": ${b.count} معاملة = ${iqd(b.total)}؟\nيبدأ العدّ من الصفر بعد التأكيد.`)) return; return run(async () => { await $fetch(`/api/admin/billing/${b.id}`, { method: 'POST', body: { action: 'paid' } }); await loadBills(); notify('تم تسجيل التسديد وبدأ العدّ من الصفر') }) }
onMounted(() => run(load))
onMounted(() => run(loadBills))
const shown = computed(() => tenants.value.filter(t => !q.value || (t.name + ' ' + t.code).toLowerCase().includes(q.value.toLowerCase())))
const totals = computed(() => ({ tenants: tenants.value.length, managers: tenants.value.reduce((s, t) => s + t.managers.length, 0), employees: tenants.value.reduce((s, t) => s + t.employees, 0), tx: tenants.value.reduce((s, t) => s + t.transactions, 0) }))

const toggleMaintenance = () => run(async () => { const r: any = await $fetch('/api/platform/settings', { method: 'POST', body: { unifiedMaintenance: !settings.value.unifiedMaintenance } }); settings.value = r.settings; await refresh(); notify(r.settings.unifiedMaintenance ? 'صفحة الإجراء الموحد تحت الصيانة' : 'أُعيد تفعيل صفحة الإجراء الموحد') })
const saveTenant = (t: TenantRow) => run(async () => { await $fetch(`/api/admin/tenants/${t.id}`, { method: 'POST', body: { name: draft[t.id]!.name, code: draft[t.id]!.code } }); await load(); notify('تم حفظ شركة التخليص') })
const toggleTenant = (t: TenantRow) => { if (t.active && !confirm(`تعطيل "${t.name}" يمنع كل حساباتها من الدخول. متابعة؟`)) return; return run(async () => { await $fetch(`/api/admin/tenants/${t.id}`, { method: 'POST', body: { active: !t.active } }); await load() }) }
const saveManager = (t: TenantRow, m: Manager) => run(async () => {
  const e = mgrEdit[m.id]!
  await $fetch(`/api/admin/users/${m.id}`, { method: 'POST', body: { tenantId: t.id, displayName: e.displayName, username: e.username, ...(e.password ? { password: e.password } : {}) } })
  await load(); notify('تم حفظ الحساب')
})
const toggleManager = (t: TenantRow, m: Manager) => run(async () => { await $fetch(`/api/admin/users/${m.id}`, { method: 'POST', body: { tenantId: t.id, active: !m.active } }); await load() })
const addManager = (t: TenantRow) => run(async () => {
  const n = newMgr[t.id]!
  await $fetch('/api/admin/users', { method: 'POST', body: { tenantId: t.id, role: 'tenant_admin', displayName: n.displayName, username: n.username, password: n.password } })
  Object.assign(n, { displayName: '', username: '', password: '', open: false }); await load(); notify('أضيف مدير جديد')
})
const createTenant = () => run(async () => {
  const r: any = await $fetch('/api/admin/tenants', { method: 'POST', body: { name: newTenant.name, code: newTenant.code } })
  if (newTenant.username) await $fetch('/api/admin/users', { method: 'POST', body: { tenantId: r.tenant.id, role: 'tenant_admin', displayName: newTenant.displayName, username: newTenant.username, password: newTenant.password } })
  Object.assign(newTenant, { name: '', code: '', displayName: '', username: '', password: '' }); await load(); notify('أضيفت شركة التخليص ومديرها')
})
</script>

<template>
  <section class="ops-page">
    <header class="ops-header"><div><div class="eyebrow">مالك النظام</div><h1>لوحة الإدارة</h1><p>شركات التخليص، رموزها التعريفية، حسابات مدرائها، وإعدادات المنصة.</p></div>
      <div class="ops-header-actions"><div class="search-field"><span>⌕</span><input v-model="q" placeholder="بحث باسم الشركة أو الرمز"></div></div></header>
    <div v-if="error" class="notice danger notice-v2">{{ error }}</div>
    <div class="ops-chips"><span>شركات التخليص <b>{{ totals.tenants }}</b></span><span>المدراء <b>{{ totals.managers }}</b></span><span>الموظفون <b>{{ totals.employees }}</b></span><span>المعاملات <b>{{ totals.tx }}</b></span></div>

    <section v-if="!platformAccount" class="card card-v2">
      <div class="section-title section-title-v2"><div><span class="eyebrow">خطوة واحدة</span><h2>إنشاء حساب لوحة الإدارة المستقل</h2></div></div>
      <p class="arch-note">حساب خاص بلوحة الإدارة فقط، منفصل عن حساب شركتك. تدخل به بنفس صفحة الدخول: اسم المستخدم، كلمة المرور، والرمز التعريفي.</p>
      <form class="admin-grid" @submit.prevent="createAccount">
        <div class="field"><label>اسم المستخدم</label><input v-model="acct.username" class="input ltr-field" autocapitalize="off"></div>
        <div class="field"><label>الرمز التعريفي</label><input v-model="acct.code" class="input ltr-field code-input"></div>
        <div class="field"><label>الاسم الظاهر</label><input v-model="acct.displayName" class="input"></div>
        <div class="field"><label>كلمة المرور <span>8+</span></label><input v-model="acct.password" class="input ltr-field" type="password" autocomplete="new-password"></div>
        <div class="field"><label>تأكيد كلمة المرور</label><input v-model="acct.confirm" class="input ltr-field" type="password" autocomplete="new-password"></div>
        <label class="field plat-check"><span><input v-model="acct.demoteSelf" type="checkbox"> تحويل حسابي الحالي إلى مدير شركتي (لوحة الإدارة تبقى في الحساب الجديد فقط)</span></label>
        <div class="full"><button class="btn primary" :disabled="busy || acct.password.length < 8 || !acct.username || !acct.code">إنشاء الحساب</button></div>
      </form>
    </section>
    <section v-else-if="isPlatform" class="card card-v2 plat-settings">
      <div><b>حساب لوحة الإدارة</b><small>الرمز التعريفي للدخول</small></div>
      <div class="plat-actions"><input v-model="platformCode" class="input compact ltr-field code-input" style="width:140px"><button class="btn primary mini" :disabled="busy || platformCode === platformAccount.code" @click="savePlatformCode">حفظ</button></div>
    </section>

    <section class="card card-v2 plat-settings">
      <div><b>صفحة رقم الإجراء الموحد</b><small>{{ settings.unifiedMaintenance ? 'تحت الصيانة: مخفية عن الجميع ويظهر لمن يفتحها "تحت الصيانة"' : 'تعمل وتظهر لمن لديه صلاحيتها' }}</small></div>
      <button class="switch" :class="{ on: !settings.unifiedMaintenance }" :disabled="busy" @click="toggleMaintenance"><span></span></button>
    </section>

    <section class="card card-v2">
      <div class="section-title section-title-v2"><div><span class="eyebrow">المحاسبة</span><h2>حسابات المدراء</h2></div><div class="ops-chips"><span>المجموع غير المسدد <b>{{ iqd(billTotal) }}</b></span></div></div>
      <div class="bill-list">
        <article v-for="b in bills" :key="b.id" class="bill-row" :class="{ off: !b.active }">
          <div class="bill-who"><b>{{ b.name }}</b><small>{{ b.managers.join('، ') || 'بلا مدير' }} · {{ b.code }}</small><small>منذ {{ dateAr(b.startedAt) }}</small></div>
          <div class="bill-num"><small>المعاملات</small><b>{{ b.count }}</b></div>
          <div class="bill-num"><small>سعر المعاملة</small><span class="bill-price"><input v-model.number="priceEdit[b.id]" class="input compact ltr-field" type="number" min="0" step="250"><button v-if="priceEdit[b.id] !== b.price" class="btn primary mini" :disabled="busy" @click="savePrice(b)">حفظ</button></span></div>
          <div class="bill-num"><small>المجموع</small><b>{{ iqd(b.total) }}</b></div>
          <div class="bill-state"><span class="pill" :class="b.paid ? 'paid' : 'unpaid'">{{ b.paid ? 'مسدد' : 'غير مسدد' }}</span>
            <button class="btn primary mini" :disabled="busy || !b.count" @click="markPaid(b)">تم التسديد</button>
            <button v-if="b.history.length" class="btn ghost mini" @click="histOpen[b.id] = !histOpen[b.id]">السجل</button></div>
          <div v-if="histOpen[b.id]" class="bill-history">
            <div v-for="h in b.history" :key="h.paidAt"><span>{{ dateAr(h.from) }} ← {{ dateAr(h.to) }}</span><span>{{ h.count }} معاملة × {{ iqd(h.price) }}</span><b>{{ iqd(h.total) }}</b><small>سُدد {{ dateAr(h.paidAt) }}</small></div>
          </div>
        </article>
        <div v-if="!bills.length" class="file-missing">لا توجد شركات تخليص</div>
      </div>
    </section>

    <section class="card card-v2">
      <div class="section-title section-title-v2"><div><span class="eyebrow">جديد</span><h2>إضافة شركة تخليص ومديرها</h2></div></div>
      <form class="admin-grid" @submit.prevent="createTenant">
        <div class="field"><label>اسم شركة التخليص</label><input v-model="newTenant.name" class="input"></div>
        <div class="field"><label>الرمز التعريفي <span>يكتبه موظفوها عند الدخول</span></label><input v-model="newTenant.code" class="input ltr-field code-input" autocapitalize="characters"></div>
        <div class="field"><label>اسم المدير</label><input v-model="newTenant.displayName" class="input"></div>
        <div class="field"><label>اسم مستخدم المدير</label><input v-model="newTenant.username" class="input ltr-field" autocapitalize="off"></div>
        <div class="field"><label>كلمة مرور المدير <span>8+</span></label><input v-model="newTenant.password" class="input ltr-field" type="password" autocomplete="new-password"></div>
        <div class="field plat-submit"><button class="btn primary" :disabled="busy || !newTenant.name || !newTenant.code || (!!newTenant.username && newTenant.password.length < 8)">إضافة</button></div>
      </form>
    </section>

    <section class="plat-list">
      <article v-for="t in shown" :key="t.id" class="card card-v2 plat-tenant" :class="{ off: !t.active }">
        <div class="plat-head">
          <div class="field"><label>اسم الشركة</label><input v-model="draft[t.id]!.name" class="input"></div>
          <div class="field"><label>الرمز التعريفي</label><input v-model="draft[t.id]!.code" class="input ltr-field code-input" autocapitalize="characters"></div>
          <div class="plat-actions">
            <button class="btn primary mini" :disabled="busy || (draft[t.id]!.name === t.name && draft[t.id]!.code === t.code)" @click="saveTenant(t)">حفظ</button>
            <button v-if="t.id !== me?.tenantId" class="btn mini" :class="t.active ? 'danger' : 'ghost'" :disabled="busy" @click="toggleTenant(t)">{{ t.active ? 'تعطيل' : 'تفعيل' }}</button>
            <NuxtLink :to="`/users?tenant=${t.id}`" class="btn ghost mini">الموظفون</NuxtLink>
          </div>
        </div>
        <div class="ops-chips"><span>الموظفون <b>{{ t.employees }}</b></span><span>المعاملات <b>{{ t.transactions }}</b></span><span>أجهزة ASYCUDA <b>{{ t.devices }}</b></span><span v-if="!t.active" class="warn">معطلة</span></div>
        <div class="plat-managers">
          <div v-for="m in t.managers" :key="m.id" class="plat-mgr" :class="{ off: !m.active }">
            <span class="current-chip">{{ m.role === 'system_admin' ? 'مالك النظام' : 'المدير' }}</span>
            <input v-model="mgrEdit[m.id]!.displayName" class="input compact" placeholder="الاسم">
            <input v-model="mgrEdit[m.id]!.username" class="input compact ltr-field" placeholder="اسم المستخدم" :disabled="m.role === 'system_admin' && m.id !== me?.id">
            <input v-model="mgrEdit[m.id]!.password" class="input compact ltr-field" type="password" autocomplete="new-password" placeholder="كلمة مرور جديدة (اختياري)">
            <button class="btn primary mini" :disabled="busy" @click="saveManager(t, m)">حفظ</button>
            <button v-if="m.id !== me?.id && m.role !== 'system_admin'" class="btn mini" :class="m.active ? 'danger' : 'ghost'" :disabled="busy" @click="toggleManager(t, m)">{{ m.active ? 'تعطيل' : 'تفعيل' }}</button>
          </div>
          <div v-if="!t.managers.length" class="file-missing">لا يوجد مدير لهذه الشركة</div>
          <button v-if="!newMgr[t.id]?.open" class="btn ghost mini" @click="newMgr[t.id]!.open = true">+ إضافة مدير</button>
          <form v-else class="plat-mgr" @submit.prevent="addManager(t)">
            <input v-model="newMgr[t.id]!.displayName" class="input compact" placeholder="الاسم">
            <input v-model="newMgr[t.id]!.username" class="input compact ltr-field" placeholder="اسم المستخدم" autocapitalize="off">
            <input v-model="newMgr[t.id]!.password" class="input compact ltr-field" type="password" autocomplete="new-password" placeholder="كلمة المرور (8+)">
            <button class="btn primary mini" :disabled="busy || newMgr[t.id]!.password.length < 8">إضافة</button>
            <button type="button" class="btn ghost mini" @click="newMgr[t.id]!.open = false">إلغاء</button>
          </form>
        </div>
      </article>
    </section>
    <div v-if="toast" class="toast">{{ toast }}</div>
  </section>
</template>
