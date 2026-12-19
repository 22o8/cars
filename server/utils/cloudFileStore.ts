import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { cloudFileChunkKey, cloudFileMetaKey, readFileChunk, readFileMeta } from './cloudFiles'

// قراءة وكتابة ملفات السحابة على الخادم بنفس صيغة المتصفح (أجزاء base64).
const CHUNK = 360_000

export async function readCloudFile(event: H3Event, tenantId: string, id: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const raw = await readFileMeta(event, tenantId, id)
  if (!raw) return null
  let meta: any; try { meta = JSON.parse(String(raw)) } catch { return null }
  const chunks = Number(meta?.chunks || 0)
  if (chunks < 0 || chunks > 400) return null
  const parts: Buffer[] = []
  for (let i = 0; i < chunks; i++) {
    const data = await readFileChunk(event, tenantId, id, i)
    if (data == null) return null
    parts.push(Buffer.from(String(data), 'base64'))
  }
  return { bytes: new Uint8Array(Buffer.concat(parts)), mime: String(meta?.mime || 'application/octet-stream') }
}

export async function writeCloudFile(event: H3Event, tenantId: string, id: string, bytes: Uint8Array, mime: string, ttlSeconds = 0) {
  const chunks = Math.ceil(bytes.length / CHUNK)
  const ex = ttlSeconds > 0 ? ['EX', ttlSeconds] : []
  for (let i = 0; i < chunks; i++) {
    const part = Buffer.from(bytes.subarray(i * CHUNK, Math.min(bytes.length, (i + 1) * CHUNK))).toString('base64')
    await redisCommand(event, ['SET', cloudFileChunkKey(tenantId, id, i), part, ...ex])
  }
  const meta = { id, mime, size: bytes.length, chunks, updatedAt: new Date().toISOString() }
  await redisCommand(event, ['SET', cloudFileMetaKey(tenantId, id), JSON.stringify(meta), ...ex])
  return meta
}

export async function deleteCloudFile(event: H3Event, tenantId: string, id: string) {
  const raw = await redisCommand(event, ['GET', cloudFileMetaKey(tenantId, id)])
  let chunks = 0; try { chunks = Number(JSON.parse(String(raw || '{}')).chunks || 0) } catch {}
  for (let i = 0; i < Math.min(chunks, 400); i++) await redisCommand(event, ['DEL', cloudFileChunkKey(tenantId, id, i)])
  await redisCommand(event, ['DEL', cloudFileMetaKey(tenantId, id)])
}
