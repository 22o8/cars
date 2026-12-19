import type { H3Event } from 'h3'
import webpush from 'web-push'
import { redisCommand } from './redis'
import { assertTenantId } from './tenant'
import { hashToken } from './password'
import { listUsers, type AccountUser } from './accounts'

// إشعارات الهاتف (Web Push) تصل حتى لو كان الموقع مغلقاً.
// مفاتيح VAPID: من متغيرات البيئة إن وُجدت، وإلا تُنشأ مرة واحدة وتُحفظ في Redis.

const VAPID_KEY = 'tarabil:v2:vapid'
const subsKey = (tenantId: string) => `tarabil:t:${assertTenantId(tenantId)}:push`

export async function getVapid(event: H3Event) {
  const cfg = useRuntimeConfig(event) as any
  if (cfg.vapidPublicKey && cfg.vapidPrivateKey) return { publicKey: String(cfg.vapidPublicKey), privateKey: String(cfg.vapidPrivateKey) }
  const raw = await redisCommand(event, ['GET', VAPID_KEY])
  if (raw) return JSON.parse(String(raw)) as { publicKey: string; privateKey: string }
  const keys = webpush.generateVAPIDKeys()
  await redisCommand(event, ['SET', VAPID_KEY, JSON.stringify(keys), 'NX'])
  return JSON.parse(String(await redisCommand(event, ['GET', VAPID_KEY]))) as { publicKey: string; privateKey: string }
}

interface StoredSub { userId: string; subscription: { endpoint: string; keys: { p256dh: string; auth: string } }; createdAt: string }

export function validSubscription(s: any) {
  return s && typeof s.endpoint === 'string' && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1000
    && typeof s.keys?.p256dh === 'string' && typeof s.keys?.auth === 'string'
}

export async function saveSubscription(event: H3Event, tenantId: string, userId: string, sub: any) {
  const value: StoredSub = { userId, subscription: { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } }, createdAt: new Date().toISOString() }
  await redisCommand(event, ['HSET', subsKey(tenantId), hashToken(sub.endpoint), JSON.stringify(value)])
}

export async function removeSubscription(event: H3Event, tenantId: string, endpoint: string) {
  await redisCommand(event, ['HDEL', subsKey(tenantId), hashToken(endpoint)])
}

export interface PushMessage { title: string; body: string; url: string; tag?: string }

/** يرسل لكل مستخدمي الشركة المطابقين للشرط، عدا صاحب الفعل. لا يرمي أخطاء: الإشعار لا يوقف حفظ المعاملة. */
export async function notifyTenant(event: H3Event, tenantId: string, who: (u: AccountUser) => boolean, msg: PushMessage, exceptUserId = '') {
  try {
    const raw = await redisCommand(event, ['HGETALL', subsKey(tenantId)])
    const entries: [string, string][] = []
    if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) entries.push([String(raw[i]), String(raw[i + 1])])
    else for (const [k, v] of Object.entries(raw || {})) entries.push([k, String(v)])
    if (!entries.length) return 0
    const users = new Map((await listUsers(event, tenantId)).filter(u => u.active && who(u)).map(u => [u.id, u]))
    const vapid = await getVapid(event)
    const cfg = useRuntimeConfig(event) as any
    const options = { vapidDetails: { subject: String(cfg.vapidSubject || 'mailto:admin@example.com'), publicKey: vapid.publicKey, privateKey: vapid.privateKey }, TTL: 24 * 3600 }
    const payload = JSON.stringify(msg)
    let sent = 0
    await Promise.allSettled(entries.map(async ([field, value]) => {
      let s: StoredSub; try { s = JSON.parse(value) } catch { return }
      if (s.userId === exceptUserId || !users.has(s.userId)) return
      try { await webpush.sendNotification(s.subscription, payload, options); sent++ }
      catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) await redisCommand(event, ['HDEL', subsKey(tenantId), field]) }
    }))
    return sent
  } catch (e) { console.warn('[push] notify failed', e); return 0 }
}

export const canSeePage = (page: string) => (u: AccountUser) => u.role === 'system_admin' || u.role === 'tenant_admin' || (u.pages as string[]).includes(page)
