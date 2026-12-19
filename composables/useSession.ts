// حالة تسجيل الدخول الحقيقية من الخادم (cookie من نوع httpOnly).
// الواجهة لا تقرأ الـ token؛ الخادم وحده يتحقق منه.
import type { PageKey } from '~/utils/permissions'

export interface SessionUser { id: string; tenantId: string; username: string; displayName: string; role: 'system_admin' | 'tenant_admin' | 'employee'; pages: PageKey[]; active: boolean }
export interface SessionTenant { id: string; name: string; code: string }

export function useSession() {
  const user = useState<SessionUser | null>('session.user', () => null)
  const tenant = useState<SessionTenant | null>('session.tenant', () => null)
  const loaded = useState<boolean>('session.loaded', () => false)
  const platform = useState<{ unifiedMaintenance: boolean }>('session.platform', () => ({ unifiedMaintenance: true }))

  async function refresh() {
    try {
      const r: any = await $fetch('/api/auth/me', { cache: 'no-store' as any })
      user.value = r?.authenticated ? r.user : null
      tenant.value = r?.authenticated ? r.tenant : null
      if (r?.platform) platform.value = r.platform
    } catch { user.value = null; tenant.value = null }
    loaded.value = true
    return user.value
  }

  async function login(username: string, password: string, tenantCode: string) {
    const r: any = await $fetch('/api/auth/login', { method: 'POST', body: { username, password, tenantCode } })
    user.value = r.user; tenant.value = r.tenant; loaded.value = true
    await refresh()
    return r
  }

  async function logout() {
    try { await $fetch('/api/auth/logout', { method: 'POST' }) } catch {}
    user.value = null; tenant.value = null
  }

  // مالك النظام: لوحة الإدارة وكل الشركات. المدير (مالك أو مدير شركة): كل صفحات شركته وإدارة موظفيها.
  const isOwner = computed(() => user.value?.role === 'system_admin')
  const isManager = computed(() => user.value?.role === 'system_admin' || user.value?.role === 'tenant_admin')
  const isAdmin = isManager
  /** داخل حساب لوحة الإدارة المستقل (لا معاملات فيه). */
  const isPlatform = computed(() => tenant.value?.id === 'platform')
  const canSee = (page: PageKey) => !!user.value && (isManager.value || user.value.pages.includes(page))

  return { user, tenant, loaded, refresh, login, logout, isAdmin, isOwner, isManager, isPlatform, canSee, platform }
}
