import { redisCommand } from '../../utils/redis'
import { ACCOUNT_KEYS } from '../../utils/tenant'
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const done = await redisCommand(event, ['GET', ACCOUNT_KEYS.bootstrapDone])
  const cfg = useRuntimeConfig(event) as any
  return { ok: true, needed: !done, configured: !!cfg.bootstrapSecret }
})
