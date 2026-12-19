import type { Transaction } from '~/types'

// صور محتويات المعاملة في مرحلة التفريغ (اختيارية). تُجمع في ملف "أرشيف التفريغ" اليومي.
export const UNLOADING_CATEGORY = 'unloading-photo'
export const UNLOADING_STAGE_KEYS = ['x_unloading', 'archive']

export function useUnloading() {
  const { saveFile } = useFileStore()
  const { update } = useTransactions()
  const { currentUser } = useAuth()
  const photos = (t: Transaction) => t.attachments.filter(a => a.category === UNLOADING_CATEGORY)
  const stageKey = (t: Transaction) => t.stages.find(s => UNLOADING_STAGE_KEYS.includes(s.key))?.key || 'x_unloading'
  async function upload(t: Transaction, files: File[]) {
    if (!files.length) return 0
    t.attachments = t.attachments.filter(a => a.category !== 'merged')
    for (const f of files) {
      const id = 'file_' + crypto.randomUUID()
      await saveFile(id, f)
      t.attachments.push({ id, name: f.name, mime: f.type, size: f.size, category: UNLOADING_CATEGORY, stageKey: stageKey(t), createdAt: new Date().toISOString(), uploadedBy: currentUser.value.name } as any)
    }
    update(t, `رفع صور التفريغ (${files.length})`)
    return files.length
  }
  function remove(t: Transaction, id: string) {
    t.attachments = t.attachments.filter(a => a.id !== id)
    update(t, 'حذف صورة تفريغ')
  }
  return { photos, upload, remove }
}
