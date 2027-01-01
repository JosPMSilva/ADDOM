import { classifyTextFileBuffer } from './file-text-codec.mjs'

/** Some lines of a text file, as a text attachment whose first line says where they are from. */
export function readFileLines(bytes, filePath, { startLine, endLine } = {}) {
  const file = classifyTextFileBuffer(bytes)
  if (!file.ok) return { ok: false, error: 'not_text' }
  const lines = file.content.replace(/\r\n?/g, '\n').split('\n')
  const start = Math.floor(Number(startLine))
  if (!(start >= 1 && start <= lines.length)) return { ok: false, error: 'lines_out_of_range' }
  const end = Math.min(lines.length, Math.max(start, Math.floor(Number(endLine)) || start))
  const text = `${filePath}, lines ${start}-${end} of ${lines.length}:\n\n${lines.slice(start - 1, end).join('\n')}\n`
  return { ok: true, base64: Buffer.from(text).toString('base64'), mediaType: 'text/plain' }
}
