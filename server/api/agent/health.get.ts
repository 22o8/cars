import { requireAgent } from '../../utils/devices'
import { redisCommand } from '../../utils/redis'
export default defineEventHandler(async event => {
 setHeader(event, 'Cache-Control', 'no-store')
 await requireAgent(event)
 await redisCommand(event, ['PING'])
 return { ok: true }
})
