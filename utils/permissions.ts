// قائمة الصفحات التي يمكن منحها للموظف. تُستخدم في الواجهة والخادم معاً.
// المفتاح ثابت ولا يُترجم؛ العنوان للعرض فقط.
export const PAGE_PERMISSIONS = [
  { key: 'home', label: 'الرئيسية', path: '/' },
  { key: 'transactions', label: 'ساحة العمل والمعاملات', path: '/transactions' },
  { key: 'transactions_new', label: 'إضافة معاملات', path: '/transactions/new' },
  { key: 'unified', label: 'رقم الإجراء الموحد', path: '/unified-procedure' },
  { key: 'asycuda', label: 'الأسكودة', path: '/asycuda' },
  { key: 'archive', label: 'الأرشفة', path: '/archive' },
  { key: 'companies', label: 'شركات العملاء', path: '/settings/companies' },
  { key: 'server_check', label: 'فحص سيرفر الأسيكودا', path: '/server-check' }
] as const

export type PageKey = typeof PAGE_PERMISSIONS[number]['key']
export const PAGE_KEYS = PAGE_PERMISSIONS.map(p => p.key) as PageKey[]

export function sanitizePages(input: unknown): PageKey[] {
  if (!Array.isArray(input)) return []
  const allowed = new Set<string>(PAGE_KEYS)
  return [...new Set(input.map(String).filter(k => allowed.has(k)))] as PageKey[]
}

/** صفحات لمدير شركة التخليص (ومالك النظام) ولا تُمنح للموظفين. */
export const ADMIN_ONLY_PATHS = ['/users', '/settings/fees']
/** لوحة إدارة مالك النظام. */
export const OWNER_ONLY_PATHS = ['/platform']

/** يحدد مفتاح الصلاحية المطلوب لمسار صفحة في الواجهة. */
export function pageKeyForPath(path: string): PageKey | 'login' | 'admin' | 'owner' | null {
  if (path === '/login') return 'login'
  if (OWNER_ONLY_PATHS.some(p => path === p || path.startsWith(p + '/'))) return 'owner'
  if (ADMIN_ONLY_PATHS.some(p => path === p || path.startsWith(p + '/'))) return 'admin'
  if (path === '/transactions/new') return 'transactions_new'
  const match = [...PAGE_PERMISSIONS].filter(p => p.path !== '/').sort((a, b) => b.path.length - a.path.length)
    .find(p => path === p.path || path.startsWith(p.path + '/'))
  if (match) return match.key
  return path === '/' ? 'home' : null
}
