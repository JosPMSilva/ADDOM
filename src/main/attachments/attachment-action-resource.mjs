import fs from 'node:fs/promises'
import { resolveCachedAttachmentFilePath } from './attachment-cache.mjs'

const MAX_ATTACHMENT_ACTION_BYTES = 20 * 1024 * 1024

function normalizeText(value = '') {
  return String(value || '').trim()
}

function normalizeMediaType(value = '') {
  return normalizeText(value).toLowerCase()
}

function normalizeAttachmentKind(value = '', mediaType = '') {
  const normalized = normalizeText(value).toLowerCase()
  if (normalized === 'image' || normalized === 'file') return normalized
  return normalizeMediaType(mediaType).startsWith('image/') ? 'image' : 'file'
}

export function normalizeAttachmentActionDescriptor(descriptor = {}) {
  const source = descriptor && typeof descriptor === 'object' ? descriptor : {}
  const mediaType = normalizeMediaType(source.mediaType || source.mimeType)
  return {
    attachmentId: normalizeText(source.attachmentId),
    fileName: normalizeText(source.fileName || source.filename),
    mediaType,
    kind: normalizeAttachmentKind(source.kind || source.type, mediaType),
  }
}

/** The stored file behind an attachment, with its bytes. */
export async function resolveAttachmentActionResource(descriptor = {}, scope = {}, deps = {}) {
  const input = normalizeAttachmentActionDescriptor(descriptor)
  const resolveCachedPath = deps.resolveCachedPath || resolveCachedAttachmentFilePath
  const readFile = deps.readFile || fs.readFile
  const cached = await resolveCachedPath(input.attachmentId, scope)
  if (!cached?.ok || !cached.absolutePath) return { ok: false, error: normalizeText(cached?.error) || 'attachment_not_found' }
  try {
    const bytes = await readFile(cached.absolutePath)
    if (bytes.length > MAX_ATTACHMENT_ACTION_BYTES) return { ok: false, error: 'attachment_too_large' }
    return {
      ok: true,
      path: cached.absolutePath,
      bytes,
      fileName: normalizeText(cached.fileName) || input.fileName,
      mediaType: normalizeMediaType(cached.mediaType) || input.mediaType,
      kind: normalizeAttachmentKind(cached.kind, cached.mediaType || input.mediaType),
    }
  } catch {
    return { ok: false, error: 'attachment_unreadable' }
  }
}
