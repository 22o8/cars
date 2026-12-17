import type { H3Event } from 'h3'
import { redisCommand } from './redis'
import { DEFAULT_TENANT_ID, LEGACY_KEYS, tenantKeys } from './tenant'

// ملفات المعاملات لكل شركة تخليص. الملفات القديمة (قبل v2) لا تُنسخ؛
// تُقرأ للشركة الافتراضية فقط من المفاتيح القديمة إن لم توجد في مفاتيحها.

const FILE_ID_RE = /^[a-zA-Z0-9_-]{3,120}$/
export function assertFileId(id: string) {
  if (!FILE_ID_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'معرّف الملف غير صالح' })
  return id
}

export const cloudFileMetaKey = (tenantId: string, id: string) => tenantKeys(tenantId).fileMeta(id)
export const cloudFileChunkKey = (tenantId: string, id: string, index: number) => tenantKeys(tenantId).fileChunk(id, index)

async function readWithLegacy(event: H3Event, tenantId: string, key: string, legacyKey: string) {
  const value = await redisCommand(event, ['GET', key])
  if (value != null || tenantId !== DEFAULT_TENANT_ID) return value
  return redisCommand(event, ['GET', legacyKey])
}

export function readFileMeta(event: H3Event, tenantId: string, id: string) {
  return readWithLegacy(event, tenantId, cloudFileMetaKey(tenantId, id), LEGACY_KEYS.fileMeta(id))
}

export function readFileChunk(event: H3Event, tenantId: string, id: string, index: number) {
  return readWithLegacy(event, tenantId, cloudFileChunkKey(tenantId, id, index), LEGACY_KEYS.fileChunk(id, index))
}
