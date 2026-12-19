import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { assertTenantId } from './tenant'
import { DEFAULT_FEE_ITEMS, sanitizeFeeItems, type FeeItem } from '../../utils/fees'

const key = (tenantId: string) => `tarabil:t:${assertTenantId(tenantId)}:settings:fees`

export async function getFeeItems(event: H3Event, tenantId: string): Promise<FeeItem[]> {
  const raw = await redisCommand(event, ['GET', key(tenantId)])
  if (!raw) return DEFAULT_FEE_ITEMS.map(i => ({ ...i }))
  try { return sanitizeFeeItems(JSON.parse(String(raw))) } catch { return DEFAULT_FEE_ITEMS.map(i => ({ ...i })) }
}

export async function saveFeeItems(event: H3Event, tenantId: string, items: unknown) {
  const clean = sanitizeFeeItems(items)
  await redisCommand(event, ['SET', key(tenantId), JSON.stringify(clean)])
  return clean
}
