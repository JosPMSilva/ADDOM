export const MAX_INLINE_TEXT_BYTES = 64 * 1024
const TEXT_FILE_EXTENSION = /\.(?:txt|md|csv|tsv|json|jsonl|xml|html?|css|scss|js|jsx|mjs|cjs|ts|tsx|py|rb|rs|go|java|c|h|cpp|hpp|cs|sql|sh|ps1|yaml|yml|toml|ini|conf|log|env)$/i
const DOCUMENT_FILE_EXTENSION = /\.(?:pdf|docx?|pptx?|xlsx?|odt|ods|odp)$/i

export function isPlainTextAttachment({ mediaType = '', fileName = '', filename = '' } = {}) {
  return String(mediaType).toLowerCase().startsWith('text/') || TEXT_FILE_EXTENSION.test(fileName || filename)
    || ['application/json', 'application/xml', 'application/javascript'].includes(String(mediaType).toLowerCase())
}

// Any other file may still be text (a DXF, a config, a log with its own extension); its bytes decide.
export function mayHoldInlineText({ mediaType = '', fileName = '', filename = '' } = {}) {
  const media = String(mediaType).toLowerCase()
  if (media === 'application/pdf' || media === 'application/x-pdf' || media.startsWith('application/vnd.')) return false
  if (media.startsWith('image/') || media.startsWith('audio/') || media.startsWith('video/')) return false
  return !DOCUMENT_FILE_EXTENSION.test(fileName || filename)
}

export function canInlinePlainTextAttachment(attachment = {}) {
  return attachment.inlineTextInvalid !== true && (attachment.inlineTextValid === true || isPlainTextAttachment(attachment))
    && Number(attachment.sizeBytes ?? attachment.size ?? 0) <= MAX_INLINE_TEXT_BYTES
}

export function decodeInlineTextBytes(bytes) {
  if (bytes.byteLength > MAX_INLINE_TEXT_BYTES) return null
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return text.includes('\0') ? null : text
  } catch { return null }
}
