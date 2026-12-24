import { MAX_INLINE_TEXT_BYTES } from '../attachments/plain-text-attachment-policy.mjs'

export const MAX_CANONICAL_PAYLOAD_JSON_CHARS = 2_000_000
// Leave room for timeline metadata, role targets and attachment references.
export const MAX_COMPOSER_DRAFT_JSON_CHARS = MAX_CANONICAL_PAYLOAD_JSON_CHARS - 32_768

export function assessComposerDraft(value = '', contextWindowTokens = 0) {
  const text = String(value)
  const jsonChars = text.length > MAX_COMPOSER_DRAFT_JSON_CHARS ? text.length + 2 : JSON.stringify(text).length
  const estimatedTokens = Math.ceil(text.length / 4)
  const windowTokens = Math.max(0, Number(contextWindowTokens) || 0)
  const reason = jsonChars > MAX_COMPOSER_DRAFT_JSON_CHARS ? 'storage_limit'
    : windowTokens && estimatedTokens > windowTokens ? 'context_limit' : ''
  return { reason, blocked: !!reason, jsonChars, estimatedTokens, windowTokens,
    canAttachText: text.length <= MAX_INLINE_TEXT_BYTES && !text.includes('\0') && new TextEncoder().encode(text).byteLength <= MAX_INLINE_TEXT_BYTES,
  }
}
