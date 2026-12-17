<script setup lang="ts">
definePageMeta({ layout: 'auth' })
const { login } = useSession()
const form = reactive({ username: '', password: '', tenantCode: '' })
const busy = ref(false)
const error = ref('')
const needsSetup = ref(false)

onMounted(async () => {
  try { const s: any = await $fetch('/api/auth/bootstrap-status', { cache: 'no-store' as any }); needsSetup.value = !!s?.needed } catch {}
})

async function submit() {
  error.value = ''
  if (!form.username || !form.password || !form.tenantCode) { error.value = 'أكمل الحقول الثلاثة'; return }
  busy.value = true
  try {
    await login(form.username.trim(), form.password, form.tenantCode.trim())
    form.password = ''
    await navigateTo('/')
  } catch (e: any) {
    error.value = e?.data?.statusMessage || 'تعذر تسجيل الدخول'
  } finally { busy.value = false }
}
</script>

<template>
  <form class="card card-v2 auth-card" @submit.prevent="submit">
    <span class="eyebrow">دخول المخلّص</span>
    <h1>تسجيل الدخول</h1>
    <p>يبقى الدخول محفوظاً على هذا الجهاز 30 يوماً.</p>
    <div class="field"><label>اسم المستخدم</label><input v-model="form.username" class="input input-lg ltr-field" autocomplete="username" autocapitalize="off" spellcheck="false"></div>
    <div class="field"><label>كلمة المرور</label><input v-model="form.password" class="input input-lg ltr-field" type="password" autocomplete="current-password"></div>
    <div class="field"><label>الرمز التعريفي لشركة التخليص</label><input v-model="form.tenantCode" class="input input-lg ltr-field code-input" autocomplete="organization" autocapitalize="characters" spellcheck="false"></div>
    <div v-if="error" class="notice danger notice-v2">{{ error }}</div>
    <button class="btn primary large btn-wide" type="submit" :disabled="busy">{{ busy ? 'جاري الدخول…' : 'دخول' }}</button>
    <NuxtLink v-if="needsSetup" to="/setup" class="auth-setup-link">النظام غير مهيأ بعد: إنشاء أول مدير</NuxtLink>
  </form>
</template>
