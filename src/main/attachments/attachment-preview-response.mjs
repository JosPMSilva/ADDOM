import { readFile } from 'node:fs/promises'

// Only resolved cache entries reach this function; never accept a URL-provided path.
export async function createAttachmentPreviewResponse(resolved, request = {}) {
  if (resolved?.ok && resolved.absolutePath) {
    try {
      const bytes = await readFile(resolved.absolutePath)
      const headers = {
        'Content-Type': resolved.mediaType || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(bytes.length),
      }
      const range = String(request.headers?.get?.('range') || request.headers?.range || '')
      let start = 0
      let end = bytes.length - 1
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range)
        const first = match?.[1] ? Number(match[1]) : null
        const last = match?.[2] ? Number(match[2]) : null
        start = first === null && last !== null ? Math.max(0, bytes.length - last) : first
        end = first === null ? bytes.length - 1 : Math.min(last ?? bytes.length - 1, bytes.length - 1)
        if (!match || start === null || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
          || start < 0 || start >= bytes.length || end < start || (first === null && !(last > 0))) {
          return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${bytes.length}` } })
        }
        headers['Content-Range'] = `bytes ${start}-${end}/${bytes.length}`
        headers['Content-Length'] = String(end - start + 1)
      }
      return new Response(request.method === 'HEAD' ? null : bytes.subarray(start, end + 1), { status: range ? 206 : 200, headers })
    } catch { /* Cache entries can be removed while a preview is loading. */ }
  }
  return new Response('Attachment not found.', { status: 404 })
}
