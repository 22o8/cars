import type { Role, User } from '~/types'
import { PAGE_PERMISSIONS, pageKeyForPath } from '~/utils/permissions'

// v2: المستخدم الحالي يأتي من حساب حقيقي (useSession). لا يوجد تبديل مستخدمين.
// الصلاحيات تُفرض على الخادم؛ هنا فقط إخفاء ما لا يستطيع المستخدم فتحه.
// role يبقى 'admin' للتوافق مع الصفحات القديمة: أي مخلّص يستطيع إنجاز أي مرحلة.

const roleLabels: Record<Role, string> = {
  admin: 'مدير النظام', unified: 'موظف رقم الإجراء الموحد', asycuda: 'موظف الأسكودة', inspection: 'موظف الكشف', customs: 'الأمور الكمركية',
  checks: 'موظف الفحص والتتبع', audit: 'التدقيق', cashier: 'الصندوق', completion: 'الإنجاز', computer: 'الحاسبة',
  transport: 'النقل البري', archive: 'التفريغ والأرشفة', delivery: 'التسليم', viewer: 'مشاهدة فقط'
}

export function useAuth() {
  const { user, tenant, isAdmin, isOwner, isPlatform, canSee, platform } = useSession()
  const PLATFORM_PATHS = ['/platform', '/users', '/server-check']
  const currentUser = computed<User>(() => ({ id: user.value?.id || '', name: user.value?.displayName || '', role: 'admin', active: true }))
  const users = computed<User[]>(() => user.value ? [currentUser.value] : [])
  const can = (_roles: string[]) => !!user.value
  const roleTitle = computed(() => isPlatform.value ? 'لوحة إدارة النظام' : isOwner.value ? 'مالك النظام' : isAdmin.value ? `مدير ${tenant.value?.name || 'الشركة'}` : (tenant.value?.name || 'مخلّص'))

  function homePath() {
    if (!user.value) return '/login'
    if (isPlatform.value) return '/platform'
    const first = PAGE_PERMISSIONS.find(p => canSee(p.key) && canOpen(p.path))
    return first ? first.path : '/no-access'
  }

  function canOpen(path: string) {
    const key = pageKeyForPath(path)
    if (key === 'login') return true
    // حساب لوحة الإدارة يرى صفحات الإدارة وفحص السيرفر فقط.
    if (isPlatform.value) return PLATFORM_PATHS.some(p => path === p || path.startsWith(p + '/'))
    if (key === 'admin') return isAdmin.value
    if (key === 'owner') return isOwner.value
    if (key === 'unified' && platform.value.unifiedMaintenance && !path.startsWith('/maintenance')) return false
    if (!key) return !!user.value
    return canSee(key)
  }

  return { users, currentUser, can, roleLabels, roleTitle, homePath, canOpen }
}
