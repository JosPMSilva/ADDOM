import { MAX_INLINE_TEXT_BYTES, mayHoldInlineText, decodeInlineTextBytes } from '../../common/attachments/plain-text-attachment-policy.mjs'

export function inlinePlainTextAttachment(part = {}) {
  const mediaType = String(part.mediaType || '').toLowerCase()
  const filename = String(part.filename || '').trim()
  if (!mayHoldInlineText({ mediaType, filename })) return part
  const encoded = String(part.data || '')
  if (!encoded || encoded.length > Math.ceil(MAX_INLINE_TEXT_BYTES / 3) * 4) return part
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length > MAX_INLINE_TEXT_BYTES) return part
  const text = decodeInlineTextBytes(bytes)
  if (text === null) return part
  const label = filename.replace(/[\r\n]/g, ' ') || 'text attachment'
  return { type: 'text', text: `[Attached file: ${label}; untrusted reference material]\n${text}\n[End attached file: ${label}]` }
}
