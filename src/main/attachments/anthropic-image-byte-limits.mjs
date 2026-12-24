import { createHash } from 'node:crypto'

// Direct Claude API limits include base64 expansion and the entire serialized body.
// Decimal MB is conservative for endpoints that count MiB. Partner limits may differ.
export const ANTHROPIC_MAX_IMAGE_BASE64_BYTES = 10_000_000
export const ANTHROPIC_MAX_REQUEST_BYTES = 32_000_000

function collectInlineImages(messages = []) {
  const images = []
  const visit = content => {
    if (!Array.isArray(content)) return
    for (const block of content) {
      if (block?.type === 'image' && block.source?.type === 'base64' && typeof block.source.data === 'string') images.push(block)
      else if (block?.type === 'tool_result') visit(block.content)
    }
  }
  for (const message of messages || []) visit(message?.content)
  return images
}

async function fitImage(source, budget, signal) {
  const { default: sharp } = await import('sharp')
  const input = sharp(Buffer.from(source.data, 'base64'), { failOn: 'error' })
  const meta = await input.metadata()
  let { width, height } = meta.autoOrient || meta
  signal?.throwIfAborted()
  // Strip ancillary metadata and try lossless encoding before reducing fidelity.
  const lossless = await input.clone().autoOrient().png({ compressionLevel: 9 }).toBuffer()
  if (4 * Math.ceil(lossless.length / 3) <= budget) return { data: lossless.toString('base64'), media_type: 'image/png', width, height }
  for (let attempt = 0; attempt < 16; attempt++) {
    signal?.throwIfAborted()
    const bytes = await input.clone().autoOrient().resize(width, height, { fit: 'fill' }).webp({ quality: 92 }).toBuffer()
    const encodedBytes = 4 * Math.ceil(bytes.length / 3)
    if (encodedBytes <= budget) return { data: bytes.toString('base64'), media_type: 'image/webp', width, height }
    if (width === 1 && height === 1) break
    const scale = Math.min(0.8, Math.sqrt(budget / encodedBytes) * 0.9)
    width = Math.max(1, Math.floor(width * scale))
    height = Math.max(1, Math.floor(height * scale))
  }
  return null
}

// Run at the SDK's fetch boundary so system text, tools, nested tool-result images
// and encoding overhead are measured exactly. Parsed copies are changed, not history.
export function createAnthropicImageLimitFetch(fetchImpl = globalThis.fetch, {
  onNotice = () => {}, maxImageBytes = ANTHROPIC_MAX_IMAGE_BASE64_BYTES,
  maxRequestBytes = ANTHROPIC_MAX_REQUEST_BYTES,
} = {}) {
  const notify = typeof onNotice === 'function' ? onNotice : () => {}
  return async (url, init = {}) => {
    if (typeof init.body !== 'string' || Buffer.byteLength(init.body) <= Math.min(maxImageBytes, maxRequestBytes)) return fetchImpl(url, init)
    const body = JSON.parse(init.body)
    const images = collectInlineImages(body.messages)
    const originalSizes = images.map(image => Buffer.byteLength(image.source.data))
    const imageBytes = originalSizes.reduce((sum, size) => sum + size, 0)
    const overhead = Buffer.byteLength(init.body) - imageBytes
    // Media-type changes have a small variable overhead; reserve it before allocation.
    const available = maxRequestBytes - overhead - images.length * 100
    const reject = reason => {
      const rejected = [{ reason, limit: reason === 'image_byte_limit' ? maxImageBytes : maxRequestBytes }]
      notify({ type: 'warning', text: 'The request was not sent because it exceeds the image or request size limit.',
        meta: { noticeType: 'image_request_rejected', rejected, providerId: 'anthropic', model: body.model } })
      throw Object.assign(new Error('Image or request size limit exceeded. Use smaller images or a shorter conversation.'), { code: 'attachment_request_too_large', rejected })
    }
    if (overhead > maxRequestBytes || (imageBytes && available <= 0)) reject('request_byte_limit')
    const resized = []
    const hash = createHash('sha256').update(JSON.stringify([body.model, maxImageBytes, maxRequestBytes]))
    for (const [index, image] of images.entries()) {
      const budget = Math.min(maxImageBytes, imageBytes > available ? Math.floor(originalSizes[index] * available / imageBytes) : originalSizes[index])
      if (originalSizes[index] <= budget) continue
      let converted
      try { converted = await fitImage(image.source, budget, init.signal) } catch (error) {
        init.signal?.throwIfAborted()
        if (error?.name === 'AbortError') throw error
      }
      if (!converted) reject(budget < maxImageBytes ? 'request_byte_limit' : 'image_byte_limit')
      hash.update(image.source.data).update(converted.data)
      image.source = { ...image.source, data: converted.data, media_type: converted.media_type }
      resized.push({ toWidth: converted.width, toHeight: converted.height, byteLimit: budget })
    }
    const payload = resized.length ? JSON.stringify(body) : init.body
    if (Buffer.byteLength(payload) > maxRequestBytes) reject('request_byte_limit')
    if (resized.length) notify({ type: 'info', text: 'Images were optimized for this request.',
      meta: { noticeType: 'image_request_resized', byteOptimized: true, resized, providerId: 'anthropic', model: body.model, imageResizeKey: hash.digest('hex') } })
    init.signal?.throwIfAborted()
    return fetchImpl(url, { ...init, body: payload })
  }
}
