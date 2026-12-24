// Byte-level text checks shared by the Editor and agent file tools. A file counts as UTF-8 text only
// when every byte decodes (no replacement characters) and it has no NUL byte, so decoding and
// re-encoding it reproduces the same bytes. Anything else is binary or another encoding, and a text
// round trip through it would silently replace bytes.

export const NOT_TEXT_FILE_CODE = 'file_not_text'

/**
 * True for UTF-8 bytes (with or without a BOM) that contain no NUL byte. With `truncated`, the bytes
 * are a leading chunk of a larger file, so a multibyte sequence cut at the end is not an error.
 */
export function isUtf8TextBytes(bytes, { truncated = false } = {}) {
  const source = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || [])
  if (source.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(source, { stream: truncated })
    return true
  } catch {
    return false
  }
}

/** Tool error for a file whose bytes are not UTF-8 text. */
export function createNotTextFileError(displayPath, toolName) {
  const reading = ['read_file', 'file_outline', 'grep_file', 'search_code'].includes(toolName)
  const error = new Error(reading
    ? `${toolName} refused "${displayPath}": the file is binary or not valid UTF-8 text and is not shown as text.`
    : `${toolName ? `${toolName} refused` : 'Refused to change'} "${displayPath}": the file is binary or not valid UTF-8 text, and handling it as text `
    + 'would replace bytes it cannot represent. Nothing was changed. Leave the file as it is, or ask the user '
    + 'to convert it to UTF-8 if it needs a text change.',
  )
  error.code = NOT_TEXT_FILE_CODE
  return error
}

/** Throws the tool error unless `bytes` (null for a missing file) are UTF-8 text. */
export function assertUtf8TextBytes(bytes, displayPath, toolName, options) {
  if (bytes === null || bytes === undefined) return
  if (!isUtf8TextBytes(bytes, options)) throw createNotTextFileError(displayPath, toolName)
}
