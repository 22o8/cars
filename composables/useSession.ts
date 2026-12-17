// حالة تسجيل الدخول الحقيقية من الخادم (cookie من نوع httpOnly).
// الواجهة لا تقرأ الـ token؛ الخادم وحده يتحقق منه.
import type { PageKey } from '~/utils/permissions'

export interface SessionUser { id: string; tenantId: string; username: string; displayName: string; role: 'system_admin' | 'employee'; pages: PageKey[]; active: boolean }
export interface SessionTenant { id: string; name: string; code: string }

export function useSession() {
  const user = useState<SessionUser | null>('session.user', () => null)
  const tenant = useState<SessionTenant | null>('session.tenant', () => null)
  const loaded = useState<boolean>('session.loaded', () => false)

  async function refresh() {
    try {
      const r: any = await $fetch('/api/auth/me', { cache: 'no-store' as any })
      user.value = r?.authenticated ? r.user : null
      tenant.value = r?.authenticated ? r.tenant : null
    } catch { user.value = null; tenant.value = null }
    loaded.value = true
    return user.value
  }

  async function login(username: string, password: string, tenantCode: string) {
    const r: any = await $fetch('/api/auth/login', { method: 'POST', body: { username, password, tenantCode } })
    user.value = r.user; tenant.value = r.tenant; loaded.value = true
    return r
  }

  async function logout() {
    try { await $fetch('/api/auth/logout', { method: 'POST' }) } catch {}
    user.value = null; tenant.value = null
  }

  const isAdmin = computed(() => user.value?.role === 'system_admin')
  const canSee = (page: PageKey) => !!user.value && (user.value.role === 'system_admin' || user.value.pages.includes(page))

  return { user, tenant, loaded, refresh, login, logout, isAdmin, canSee }
}
