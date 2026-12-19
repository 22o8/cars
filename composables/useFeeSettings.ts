import { computeFees, type FeeItem } from '~/utils/fees'

export function useFeeSettings() {
  const items = useState<FeeItem[]>('fees.items', () => [])
  const loaded = useState<boolean>('fees.loaded', () => false)
  async function load(force = false) {
    if (loaded.value && !force) return items.value
    try { items.value = ((await $fetch('/api/settings/fees', { cache: 'no-store' as any })) as any).items || []; loaded.value = true } catch {}
    return items.value
  }
  async function save(next: FeeItem[]) {
    const r: any = await $fetch('/api/settings/fees', { method: 'POST', body: { items: next } })
    items.value = r.items; loaded.value = true
    return r.items as FeeItem[]
  }
  const optionalFor = (direction: 'import' | 'export') => items.value.filter(i => i.enabled && i.mode === 'optional' && (i.direction === 'both' || i.direction === direction))
  const feesFor = (direction: 'import' | 'export', optionalIds: string[] = []) => computeFees(items.value, direction, optionalIds)
  return { items, loaded, load, save, optionalFor, feesFor }
}
