// v2: كل الصفحات تحتاج تسجيل دخول، وكل صفحة تحتاج صلاحيتها.
// هذا للواجهة فقط؛ الخادم يرفض أي طلب بلا جلسة أو بلا صلاحية.
export default defineNuxtRouteMiddleware(async (to) => {
  if (to.path === '/setup') return
  const { user, loaded, refresh } = useSession()
  if (!loaded.value) await refresh()
  if (to.path === '/login') return user.value ? navigateTo(useAuth().homePath()) : undefined
  if (!user.value) return navigateTo('/login')
  if (to.path === '/no-access' || to.path === '/maintenance') return
  // صفحة الإجراء الموحد تحت الصيانة مؤقتاً (يتحكم بها مالك النظام).
  if (to.path.startsWith('/unified-procedure') && useSession().platform.value.unifiedMaintenance) return navigateTo('/maintenance')
  const { canOpen, homePath } = useAuth()
  if (!canOpen(to.path)) return navigateTo(homePath())
})
