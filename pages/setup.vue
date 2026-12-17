<script setup lang="ts">
// تهيئة لمرة واحدة: إنشاء شركة التخليص الافتراضية وأول مدير نظام ونقل البيانات الحالية إليها.
definePageMeta({ layout: 'auth' })
const { refresh } = useSession()
const form = reactive({ secret: '', tenantName: '', tenantCode: '', displayName: '', username: '', password: '', confirm: '' })
const busy = ref(false)
const error = ref('')
const state = ref<'loading' | 'needed' | 'done' | 'unconfigured'>('loading')
const report = ref<any>(null)

onMounted(async () => {
  try {
    const s: any = await $fetch('/api/auth/bootstrap-status', { cache: 'no-store' as any })
    state.value = !s?.needed ? 'done' : s?.configured ? 'needed' : 'unconfigured'
  } catch { state.value = 'unconfigured' }
})

async function submit() {
  error.value = ''
  if (form.password !== form.confirm) { error.value = 'كلمتا المرور غير متطابقتين'; return }
  busy.value = true
  try {
    const { confirm: _c, ...body } = form
    const r: any = await $fetch('/api/auth/bootstrap', { method: 'POST', body })
    report.value = r.migration
    form.secret = ''; form.password = ''; form.confirm = ''
    await refresh()
    state.value = 'done'
  } catch (e: any) {
    error.value = e?.data?.statusMessage || 'تعذرت التهيئة'
  } finally { busy.value = false }
}
</script>

<template>
  <div class="card card-v2 auth-card">
    <span class="eyebrow">تهيئة النظام</span>
    <h1>إنشاء أول مدير نظام</h1>
    <template v-if="state === 'loading'"><p>جاري الفحص…</p></template>
    <template v-else-if="state === 'unconfigured'"><div class="notice danger notice-v2">أضف المتغير TARABIL_BOOTSTRAP_SECRET في إعدادات Vercel ثم أعد النشر.</div></template>
    <template v-else-if="state === 'done'">
      <p>النظام مهيأ. هذه الصفحة لا تعمل مرة ثانية.</p>
      <div v-if="report" class="secure-note"><span>●</span><p>نُقلت {{ report.companiesCopied }} شركة عميل و{{ report.transactionsCopied }} معاملة إلى شركة التخليص الافتراضية، وعُلّمت كاستيراد.</p></div>
      <NuxtLink to="/" class="btn primary large btn-wide">الدخول إلى النظام</NuxtLink>
    </template>
    <form v-else class="auth-form" @submit.prevent="submit">
      <p>تُنقل الشركات والمعاملات الحالية إلى شركة التخليص التي تنشئها هنا.</p>
      <div class="field"><label>سر التهيئة (من Vercel)</label><input v-model="form.secret" class="input ltr-field" type="password" autocomplete="off"></div>
      <div class="field"><label>اسم شركة التخليص</label><input v-model="form.tenantName" class="input"></div>
      <div class="field"><label>الرمز التعريفي لشركة التخليص <span>3-32 حرفاً إنجليزياً أو رقماً</span></label><input v-model="form.tenantCode" class="input ltr-field code-input" autocapitalize="characters"></div>
      <div class="field"><label>اسم المدير الظاهر</label><input v-model="form.displayName" class="input"></div>
      <div class="field"><label>اسم المستخدم <span>حروف إنجليزية وأرقام</span></label><input v-model="form.username" class="input ltr-field" autocomplete="username" autocapitalize="off"></div>
      <div class="field"><label>كلمة المرور <span>8 أحرف على الأقل</span></label><input v-model="form.password" class="input ltr-field" type="password" autocomplete="new-password"></div>
      <div class="field"><label>تأكيد كلمة المرور</label><input v-model="form.confirm" class="input ltr-field" type="password" autocomplete="new-password"></div>
      <div v-if="error" class="notice danger notice-v2">{{ error }}</div>
      <button class="btn primary large btn-wide" type="submit" :disabled="busy">{{ busy ? 'جاري التهيئة…' : 'إنشاء المدير' }}</button>
    </form>
  </div>
</template>
