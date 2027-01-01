import { nativeImage } from 'electron'

/** Reads a response body up to `max` bytes; a longer one gives null. */
export async function readCapped(response, max) {
  if (Number(response.headers.get('content-length') || 0) > max) return null
  const reader = response.body?.getReader?.()
  if (!reader) return null
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}

/** Whether an icon is mostly dark ink, which a dark tab would swallow. Reads PNG and JPEG (Electron
 * nativeImage); other formats count as not dark. */
export function isDarkIcon(dataUrl) {
  const image = nativeImage.createFromDataURL(dataUrl)
  if (image.isEmpty()) return false
  const bitmap = image.toBitmap()
  let ink = 0
  let light = 0
  for (let at = 0; at + 3 < bitmap.length; at += 4) {
    if (bitmap[at + 3] < 128) continue
    ink += 1
    // BGRA; relative luminance from the sRGB weights.
    light += (0.0722 * bitmap[at] + 0.7152 * bitmap[at + 1] + 0.2126 * bitmap[at + 2]) / 255
  }
  return ink > 0 && light / ink < 0.3
}
