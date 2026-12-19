<script setup lang="ts">
// إدارة الموظفين: مدير شركة التخليص يدير موظفي شركته فقط. مالك النظام يختار أي شركة ويدير أجهزتها.
// إنشاء شركات التخليص ومدرائها ورموزها من لوحة الإدارة (/platform).
import { PAGE_PERMISSIONS } from '~/utils/permissions'

interface Tenant { id: string; name: string; code: string; active: boolean; createdAt: string }
interface StaffUser { id: string; tenantId: string; username: string; displayName: string; role: string; pages: string[]; active: boolean }
interface Device { deviceId: string; tenantId: string; name: string; active: boolean; createdAt: string; lastSeen?: string; legacy?: boolean }

const { user: me, isOwner } = useSession()
const route = useRoute()
const tenants = ref<Tenant[]>([])
const selectedId = ref('')
const staff = ref<StaffUser[]>([])
const devices = ref<Device[]>([])
const busy = ref(false)
const toast = ref('')
const error = ref('')
const newTenant = reactive({ name: '', code: '' })
const newUser = reactive({ displayName: '', username: '', password: '', pages: [] as string[] })
const newDevice = reactive({ deviceId: '', name: '' })
const issuedToken = ref<{ deviceId: string; token: string } | null>(null)
const editing = ref<string>('')
const editPages = ref<string[]>([])
const passwordFor = ref<string>('')
const newPassword = ref('')

const selected = computed(() => tenants.value.find(t => t.id === selectedId.value))
const tenantDevices = computed(() => devices.value.filter(d => d.tenantId === selectedId.value))
const pageLabel = (k: string) => PAGE_PERMISSIONS.find(p => p.key === k)?.label || k

function notify(s: string) { toast.value = s; setTimeout(() => toast.value = '', 2600) }
function fail(e: any) { error.value = e?.data?.statusMessage || 'تعذر تنفيذ العملية'; setTimeout(() => error.value = '', 5000) }
async function run(fn: () => Promise<any>) { busy.value = true; error.value = ''; try { await fn() } catch (e) { fail(e) } finally { busy.value = false } }

async function loadTenants() {
  if (!isOwner.value) {
    const { tenant } = useSession()
    tenants.value = tenant.value ? [{ ...tenant.value, active: true, createdAt: '' }] : []
    selectedId.value = tenant.value?.id || ''
    return
  }
  const r: any = await $fetch('/api/admin/tenants', { cache: 'no-store' as any })
  tenants.value = r.tenants
  const wanted = String(route.query.tenant || '')
  if (wanted && tenants.value.some(t => t.id === wanted)) selectedId.value = wanted
  if (!tenants.value.some(t => t.id === selectedId.value)) selectedId.value = me.value?.tenantId || tenants.value[0]?.id || ''
}
async function loadTenantData() {
  if (!selectedId.value) return
  const [u, d]: any[] = await Promise.all([
    $fetch('/api/admin/users', { query: { tenantId: selectedId.value }, cache: 'no-store' as any }),
    isOwner.value ? $fetch('/api/admin/devices', { cache: 'no-store' as any }) : Promise.resolve({ devices: [] })
  ])
  staff.value = u.users; devices.value = d.devices
}
onMounted(() => run(async () => { await loadTenants(); await loadTenantData() }))
watch(selectedId, () => { issuedToken.value = null; editing.value = ''; passwordFor.value = ''; void run(loadTenantData) })

function createTenant() {
  return run(async () => {
    const r: any = await $fetch('/api/admin/tenants', { method: 'POST', body: { ...newTenant } })
    newTenant.name = ''; newTenant.code = ''
    await loadTenants(); selectedId.value = r.tenant.id; notify('تمت إضافة شركة التخليص')
  })
}
function toggleTenant(t: Tenant) {
  if (t.active && !confirm(`تعطيل "${t.name}" يمنع كل موظفيها من الدخول. متابعة؟`)) return
  return run(async () => { await $fetch(`/api/admin/tenants/${t.id}`, { method: 'POST', body: { active: !t.active } }); await loadTenants() })
}
function createUser() {
  return run(async () => {
    await $fetch('/api/admin/users', { method: 'POST', body: { ...newUser, tenantId: selectedId.value } })
    newUser.displayName = ''; newUser.username = ''; newUser.password = ''; newUser.pages = []
    await loadTenantData(); notify('تمت إضافة الموظف')
  })
}
function startEdit(u: StaffUser) { editing.value = u.id; editPages.value = [...u.pages] }
function savePages(u: StaffUser) {
  return run(async () => {
    await $fetch(`/api/admin/users/${u.id}`, { method: 'POST', body: { tenantId: u.tenantId, pages: editPages.value } })
    editing.value = ''; await loadTenantData(); notify('تم حفظ الصفحات')
  })
}
function toggleUser(u: StaffUser) {
  return run(async () => { await $fetch(`/api/admin/users/${u.id}`, { method: 'POST', body: { tenantId: u.tenantId, active: !u.active } }); await loadTenantData() })
}
function savePassword(u: StaffUser) {
  return run(async () => {
    await $fetch(`/api/admin/users/${u.id}`, { method: 'POST', body: { tenantId: u.tenantId, password: newPassword.value } })
    newPassword.value = ''; passwordFor.value = ''; notify('تم تغيير كلمة المرور')
  })
}
function registerDevice() {
  return run(async () => {
    const r: any = await $fetch('/api/admin/devices', { method: 'POST', body: { tenantId: selectedId.value, deviceId: newDevice.deviceId || undefined, name: newDevice.name } })
    issuedToken.value = { deviceId: r.device.deviceId, token: r.token }
    newDevice.deviceId = ''; newDevice.name = ''
    await loadTenantData()
  })
}
function toggleDevice(d: Device) {
  return run(async () => { await $fetch(`/api/admin/devices/${d.deviceId}/active`, { method: 'POST', body: { active: !d.active } }); await loadTenantData() })
}
async function copy(text: string) { try { await navigator.clipboard.writeText(text); notify('تم النسخ') } catch { notify('تعذر النسخ') } }
function seen(iso?: string) { if (!iso) return 'لم يتصل بعد'; const s = Math.round((Date.now() - Date.parse(iso)) / 1000); return s < 60 ? 'متصل الآن' : `آخر اتصال ${new Date(iso).toLocaleString('ar-IQ')}` }
</script>

<template>
  <section class="work-hero">
    <div><span class="eyebrow">{{ selected?.name || 'الموظفون' }}</span><h1>الموظفون</h1><p>أضف موظفي شركة التخليص وحدد الصفحات التي تظهر لكل موظف.</p></div>
    <NuxtLink v-if="isOwner" to="/platform" class="btn ghost">لوحة الإدارة</NuxtLink>
  </section>
  <div v-if="error" class="notice danger notice-v2">{{ error }}</div>

  <section class="admin-layout" :class="{ single: !isOwner }">
    <aside v-if="isOwner" class="card card-v2 admin-tenants">
      <div class="section-title section-title-v2"><div><span class="eyebrow">شركات التخليص</span><h2>اختر شركة</h2></div></div>
      <div class="tenant-list">
        <button v-for="t in tenants" :key="t.id" type="button" class="tenant-item" :class="{ active: t.id === selectedId, off: !t.active }" @click="selectedId = t.id">
          <b>{{ t.name }}</b><small class="ltr-field">{{ t.code }}</small><span v-if="!t.active" class="tenant-off">معطلة</span>
        </button>
      </div>
      <p class="arch-note">إضافة شركات التخليص ورموزها ومدرائها من لوحة الإدارة.</p>
    </aside>

    <div v-if="selected" class="admin-main">
      <article class="card card-v2">
        <div class="section-title section-title-v2">
          <div><span class="eyebrow">{{ selected.code }}</span><h2>{{ selected.name }}</h2></div>
          <button v-if="isOwner && selected.id !== me?.tenantId" class="btn mini" :class="selected.active ? 'danger' : 'ghost'" :disabled="busy" @click="toggleTenant(selected)">{{ selected.active ? 'تعطيل الشركة' : 'تفعيل الشركة' }}</button>
        </div>

        <div class="staff-list">
          <div v-for="u in staff" :key="u.id" class="staff-row" :class="{ off: !u.active }">
            <div class="user-avatar-lg">{{ u.displayName.slice(0, 1) }}</div>
            <div class="staff-main">
              <b>{{ u.displayName }} <span v-if="u.role === 'system_admin'" class="current-chip">مالك النظام</span><span v-if="u.role === 'tenant_admin'" class="current-chip">مدير الشركة</span><span v-if="!u.active" class="tenant-off">معطل</span></b>
              <small class="ltr-field">{{ u.username }}</small>
              <div v-if="editing !== u.id" class="pill-row">
                <span v-if="u.role !== 'employee'" class="pill">كل الصفحات</span>
                <span v-for="p in u.pages" :key="p" class="pill">{{ pageLabel(p) }}</span>
                <span v-if="u.role === 'employee' && !u.pages.length" class="pill warn-pill">لا توجد صفحات</span>
              </div>
              <div v-else class="page-checks">
                <label v-for="p in PAGE_PERMISSIONS" :key="p.key"><input v-model="editPages" type="checkbox" :value="p.key"> {{ p.label }}</label>
                <div class="row-actions"><button class="btn primary mini" :disabled="busy" @click="savePages(u)">حفظ</button><button class="btn ghost mini" @click="editing = ''">إلغاء</button></div>
              </div>
              <div v-if="passwordFor === u.id" class="row-actions">
                <input v-model="newPassword" class="input compact ltr-field" type="password" autocomplete="new-password" placeholder="كلمة مرور جديدة (8+)">
                <button class="btn primary mini" :disabled="busy || newPassword.length < 8" @click="savePassword(u)">حفظ</button><button class="btn ghost mini" @click="passwordFor = ''">إلغاء</button>
              </div>
            </div>
            <div class="staff-actions">
              <button v-if="u.role === 'employee' && editing !== u.id" class="btn ghost mini" @click="startEdit(u)">الصفحات</button>
              <button v-if="u.role === 'employee' || u.id === me?.id || (isOwner && u.role !== 'system_admin')" class="btn ghost mini" @click="passwordFor = u.id; newPassword = ''">كلمة المرور</button>
              <button v-if="u.id !== me?.id && (u.role === 'employee' || (isOwner && u.role !== 'system_admin'))" class="btn mini" :class="u.active ? 'danger' : 'ghost'" :disabled="busy" @click="toggleUser(u)">{{ u.active ? 'تعطيل' : 'تفعيل' }}</button>
            </div>
          </div>
          <div v-if="!staff.length" class="empty-state compact"><b>لا يوجد موظفون بعد</b><span>أضف أول موظف من النموذج أدناه.</span></div>
        </div>
      </article>

      <article class="card card-v2">
        <div class="section-title section-title-v2"><div><span class="eyebrow">موظف جديد</span><h2>إضافة موظف إلى {{ selected.name }}</h2></div></div>
        <form class="admin-grid" @submit.prevent="createUser">
          <div class="field"><label>الاسم الظاهر</label><input v-model="newUser.displayName" class="input"></div>
          <div class="field"><label>اسم المستخدم <span>حروف إنجليزية وأرقام</span></label><input v-model="newUser.username" class="input ltr-field" autocapitalize="off" autocomplete="off"></div>
          <div class="field"><label>كلمة المرور <span>8 أحرف على الأقل</span></label><input v-model="newUser.password" class="input ltr-field" type="password" autocomplete="new-password"></div>
          <div class="field full"><label>الصفحات التي تظهر له</label>
            <div class="page-checks"><label v-for="p in PAGE_PERMISSIONS" :key="p.key"><input v-model="newUser.pages" type="checkbox" :value="p.key"> {{ p.label }}</label></div>
          </div>
          <div class="full"><button class="btn primary" :disabled="busy || !newUser.username || newUser.password.length < 8">إضافة الموظف</button></div>
        </form>
      </article>

      <article v-if="isOwner" class="card card-v2">
        <div class="section-title section-title-v2"><div><span class="eyebrow">أجهزة ASYCUDA</span><h2>الأجهزة المرتبطة</h2></div></div>
        <div class="staff-list">
          <div v-for="d in tenantDevices" :key="d.deviceId" class="staff-row" :class="{ off: !d.active }">
            <div class="user-avatar-lg">A</div>
            <div class="staff-main"><b>{{ d.name }}</b><small class="ltr-field">{{ d.deviceId }}</small><small>{{ seen(d.lastSeen) }}</small></div>
            <div class="staff-actions"><button v-if="!d.legacy" class="btn mini" :class="d.active ? 'danger' : 'ghost'" :disabled="busy" @click="toggleDevice(d)">{{ d.active ? 'تعطيل' : 'تفعيل' }}</button></div>
          </div>
          <div v-if="!tenantDevices.length" class="empty-state compact"><b>لا يوجد جهاز لهذه الشركة</b><span>طلبات الإجراء الموحد لا تُرسل حتى يُربط جهاز.</span></div>
        </div>
        <div v-if="issuedToken" class="token-box">
          <b>رمز الجهاز {{ issuedToken.deviceId }} — يظهر مرة واحدة فقط</b>
          <p>على جهاز ASYCUDA الخاص بهذه الشركة شغّل setup_credentials.py، وأدخل رابط الموقع ومعرّف الجهاز أعلاه، ثم الصق هذا الرمز عندما يطلب TARABIL_AGENT_DEVICE_TOKEN. لا ترسله في محادثة أو بريد.</p>
          <div class="row-actions"><code class="ltr-field">{{ issuedToken.token }}</code><button class="btn mini" @click="copy(issuedToken.token)">نسخ</button><button class="btn ghost mini" @click="issuedToken = null">إخفاء</button></div>
        </div>
        <form class="admin-grid" @submit.prevent="registerDevice">
          <div class="field"><label>اسم الجهاز</label><input v-model="newDevice.name" class="input" placeholder="حاسبة المكتب"></div>
          <div class="field"><label>معرّف الجهاز <span>اختياري</span></label><input v-model="newDevice.deviceId" class="input ltr-field" placeholder="asycuda-office-2"></div>
          <div class="full"><button class="btn primary" :disabled="busy">ربط جهاز جديد</button></div>
        </form>
      </article>
    </div>
  </section>
  <div v-if="toast" class="toast">{{ toast }}</div>
</template>
