import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto'

// scrypt من مكتبة Node القياسية؛ لا تعتمد على حزم خارجية.
const N = 16384, R = 8, P = 1, KEYLEN = 64

function scrypt(password: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number }) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCb(password, salt, keylen, { ...opts, maxmem: 64 * 1024 * 1024 }, (err, key) => err ? reject(err) : resolve(key))
  })
}

export function validatePasswordStrength(password: unknown) {
  const value = String(password || '')
  if (value.length < 8) return 'كلمة المرور يجب ألا تقل عن 8 أحرف'
  if (value.length > 200) return 'كلمة المرور طويلة جداً'
  return ''
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const key = await scrypt(password, salt, KEYLEN, { N, r: R, p: P })
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string) {
  const parts = String(stored || '').split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, n, r, p, saltB64, keyB64] = parts
  const expected = Buffer.from(keyB64, 'base64')
  if (!expected.length) return false
  const actual = await scrypt(String(password || ''), Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) })
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

/** مقارنة ثابتة الزمن لسرّين نصيين (مثل سر التهيئة أو token الجهاز). */
export function safeEqual(a: string, b: string) {
  const ha = createHash('sha256').update(String(a)).digest()
  const hb = createHash('sha256').update(String(b)).digest()
  return timingSafeEqual(ha, hb) && String(a).length === String(b).length
}

export function newToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url')
}

export function hashToken(token: string) {
  return createHash('sha256').update(String(token)).digest('hex')
}
