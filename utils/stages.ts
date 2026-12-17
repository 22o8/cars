import type { Role, StageEntry, TransactionDirection } from '~/types'

// v2: لكل اتجاه قائمة مراحله. الأسكودة أول مرحلة عمل دائماً.
// الإنجاز بلا ترتيب إجباري: المخلّص يختار أي مرحلة أنجزها.
// المفاتيح القديمة للاستيراد لم تتغير حتى تبقى بيانات المعاملات القائمة صحيحة.

export const importStageDefs = [
  ['created', 'إنشاء المعاملة'],
  ['asycuda', 'الأسكودة'],
  ['unified', 'رقم الإجراء الموحد'],
  ['inspection', 'الكشف والتواقيع'],
  ['customs', 'الأمور الكمركية'],
  ['checks', 'الفحص والتتبع'],
  ['audit', 'التدقيق'],
  ['cashier', 'الصندوق'],
  ['completion', 'الإنجاز'],
  ['computer', 'الحاسبة'],
  ['transport', 'النقل البري'],
  ['archive', 'التفريغ والأرشفة'],
  ['delivery', 'التسليم']
] as const

// ترتيب صاحب المشروع، مع نقل الأسكودة إلى البداية.
export const exportStageDefs = [
  ['created', 'إنشاء المعاملة'],
  ['asycuda', 'الأسكودة'],
  ['x_incoming', 'كتاب وارد'],
  ['x_manager', 'مدير'],
  ['x_supervisor', 'مشرف'],
  ['x_force_order', 'أمر قوة'],
  ['x_inspection', 'كشف'],
  ['x_affairs', 'أمور'],
  ['x_audit', 'تدقيق'],
  ['x_assessment', 'تخمين'],
  ['x_fee', 'رسم'],
  ['x_manifest_qty', 'تنزيل كمية من المنفيست'],
  ['x_unloading', 'تفريغ المعاملة'],
  ['x_driver_delivery', 'تسليمها للسواق']
] as const

/** للتوافق مع الصفحات القديمة. */
export const baseStageDefs = importStageDefs
export const workStageDefs = importStageDefs.filter(([key]) => key !== 'created')

export const extraStageDefs = [['veterinary', 'فحص البيطرة'], ['agriculture', 'فحص الزراعة']] as const

export function stageDefsFor(direction: TransactionDirection = 'import') {
  return direction === 'export' ? exportStageDefs : importStageDefs
}

/** مراحل العمل (بدون "إنشاء المعاملة") لاتجاه معين. */
export function workStagesFor(direction: TransactionDirection = 'import') {
  return stageDefsFor(direction).filter(([key]) => key !== 'created')
}

export function makeStages(directionOrVet: TransactionDirection | boolean = 'import', vetOrAgri = false, agriArg = false): StageEntry[] {
  // توافق مع الاستدعاء القديم makeStages(vet, agri)
  const direction: TransactionDirection = typeof directionOrVet === 'boolean' ? 'import' : directionOrVet
  const vet = typeof directionOrVet === 'boolean' ? directionOrVet : vetOrAgri
  const agri = typeof directionOrVet === 'boolean' ? vetOrAgri : agriArg
  const list = stageDefsFor(direction).map(([key, label], idx) => ({ key, label, status: idx === 0 ? 'done' : 'pending' } as StageEntry))
  if (direction === 'import') {
    const checksIndex = list.findIndex(s => s.key === 'checks')
    const extras: StageEntry[] = []
    if (vet) extras.push({ key: 'veterinary', label: 'فحص البيطرة', status: 'pending' })
    if (agri) extras.push({ key: 'agriculture', label: 'فحص الزراعة', status: 'pending' })
    list.splice(checksIndex + 1, 0, ...extras)
  }
  return list
}

export const stageRoleMap: Record<string, string[]> = new Proxy({}, { get: () => ['admin'] }) as Record<string, string[]>
export const roleStageMap: Partial<Record<Role, string>> = {}

export function stageLabel(key?: string) {
  if (!key) return 'غير محدد'
  const all = [...importStageDefs, ...exportStageDefs, ...extraStageDefs] as readonly (readonly [string, string])[]
  return all.find(([k]) => k === key)?.[1] || key
}

export function directionLabel(d?: string) { return d === 'export' ? 'تصدير' : 'استيراد' }
