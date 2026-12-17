<script setup lang="ts">
const { logout } = useSession()
async function out() { await logout(); window.location.assign('/login') }
</script>
<template>
  <section class="card card-v2 page-empty empty-state">
    <b>لا توجد صفحات مسموحة لحسابك بعد</b>
    <span>اطلب من مدير النظام تحديد الصفحات التي تظهر لك.</span>
    <button class="btn ghost" @click="out">تسجيل الخروج</button>
  </section>
</template>
