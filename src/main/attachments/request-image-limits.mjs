import { isDecodableImageAttachment, planImageDownscale, resolveImageDimensionLimit } from '../../common/attachments/image-attachment-policy.mjs'
import { createHash } from 'node:crypto'
import { MAX_ATTACHMENT_BYTES } from '../../common/attachments/attachment-support-policy.mjs'

// The 4,000,000-character tool result budget includes base64 expansion.
export const MAX_TOOL_IMAGE_BYTES = Math.min(MAX_ATTACHMENT_BYTES, 3_000_000)

export async function decodeImage(part, expectedFormat = '') {
  const { default: sharp } = await import('sharp')
  const input = part.image
  const bytes = Buffer.isBuffer(input) || input instanceof Uint8Array ? Buffer.from(input)
    : Buffer.from(String(input || '').replace(/^data:[^,]*,/, ''), 'base64')
  const image = sharp(bytes, { failOn: 'error' })
  const metadata = await image.metadata()
  if (expectedFormat && metadata.format !== expectedFormat) throw new Error('Image format mismatch')
  // metadata reads headers only; decode the pixels too so corrupt restored files
  // fail here, before spending a provider request.
  await image.stats()
  return { ...(metadata.autoOrient || metadata), image }
}

const requestImageCodec = {
  decode: decodeImage,
  async resize(decoded, size, mediaType) {
    const image = decoded.image.clone().autoOrient().resize(size.width, size.height, { fit: 'fill' })
    const jpeg = mediaType === 'image/jpeg' || mediaType === 'image/jpg'
    const bytes = await (jpeg ? image.jpeg({ quality: 92 }) : image.png()).toBuffer()
    return bytes.length ? { image: bytes.toString('base64'), mediaType: jpeg ? 'image/jpeg' : 'image/png' } : null
  },
}

// GenerateContent counts the entire encoded inline request, including system
// instructions and tools. Check the SDK body after history hydration/serialization.
const GEMINI_MAX_INLINE_REQUEST_BYTES = 20_000_000

export function createGeminiImageLimitFetch(fetchImpl = globalThis.fetch, {
  onNotice = () => {}, modelId = '', imageCodec = requestImageCodec,
} = {}) {
  const notify = typeof onNotice === 'function' ? onNotice : () => {}
  return async (url, init = {}) => {
    if (typeof init.body !== 'string' || Buffer.byteLength(init.body) <= GEMINI_MAX_INLINE_REQUEST_BYTES) return fetchImpl(url, init)
    const body = JSON.parse(init.body)
    const images = (body.contents || []).flatMap(row => (row.parts || []).filter(part =>
      part.inlineData?.mimeType?.startsWith('image/') && typeof part.inlineData.data === 'string'))
    const imageBytes = images.reduce((sum, part) => sum + Buffer.byteLength(part.inlineData.data), 0)
    const overhead = Buffer.byteLength(init.body) - imageBytes
    const available = GEMINI_MAX_INLINE_REQUEST_BYTES - overhead - images.length * 100
    const reject = () => {
      const rejected = [{ reason: 'request_byte_limit', limit: GEMINI_MAX_INLINE_REQUEST_BYTES }]
      notify({ type: 'warning', text: 'The request was not sent because it exceeds the image or request size limit.',
        meta: { noticeType: 'image_request_rejected', rejected, providerId: 'gemini', model: modelId } })
      throw Object.assign(new Error('Image or request size limit exceeded. Use smaller images or a shorter conversation.'),
        { code: 'attachment_request_too_large', rejected })
    }
    if (!images.length || available <= 0) reject()
    const resized = []
    const hash = createHash('sha256').update(modelId)
    for (const part of images) {
      init.signal?.throwIfAborted()
      const source = part.inlineData
      const budget = Math.floor(Buffer.byteLength(source.data) * available / imageBytes)
      let decoded, converted
      try {
        decoded = await imageCodec.decode({ image: source.data, mediaType: source.mimeType })
        let width = decoded?.width > 0 ? decoded.width : 0
        let height = decoded?.height > 0 ? decoded.height : 0
        // Resize only images the codec could measure; reject() below reports the rest once.
        for (let attempt = 0; width && height && attempt < 16; attempt += 1) {
          init.signal?.throwIfAborted()
          const scale = Math.min(0.8, Math.sqrt(budget / Buffer.byteLength(converted?.image || source.data)) * 0.9)
          width = Math.max(1, Math.floor(width * scale))
          height = Math.max(1, Math.floor(height * scale))
          converted = await imageCodec.resize(decoded, { width, height }, source.mimeType)
          if (typeof converted?.image === 'string' && Buffer.byteLength(converted.image) <= budget) break
          if (width === 1 && height === 1) break
        }
      } catch (error) {
        init.signal?.throwIfAborted()
        if (error?.name === 'AbortError') throw error
        reject()
      }
      if (!converted?.image || Buffer.byteLength(converted.image) > budget) reject()
      hash.update(source.data).update(converted.image)
      part.inlineData = { ...source, data: converted.image, mimeType: converted.mediaType }
      resized.push({ width: decoded.width, height: decoded.height, byteLimit: budget })
    }
    const payload = JSON.stringify(body)
    if (Buffer.byteLength(payload) > GEMINI_MAX_INLINE_REQUEST_BYTES) reject()
    notify({ type: 'info', text: 'Images were optimized for this request.',
      meta: { noticeType: 'image_request_resized', byteOptimized: true, resized, providerId: 'gemini', model: modelId, imageResizeKey: hash.digest('hex') } })
    init.signal?.throwIfAborted()
    return fetchImpl(url, { ...init, body: payload })
  }
}

function toolContent(part) {
  return part?.type === 'tool-result' && part.output?.type === 'content' && Array.isArray(part.output.value)
    ? part.output.value : []
}

// Validate every image occurrence in the outgoing history, not only the newest attachment.
// Originals in the attachment cache and persisted conversation are never rewritten.
export async function prepareRequestImages(messages = [], {
  providerId = '', modelId = '', imageCodec = requestImageCodec, onNotice = () => {},
} = {}) {
  const images = []
  for (const message of messages) {
    for (const part of Array.isArray(message?.content) ? message.content : []) {
      if (part?.type === 'image') images.push(part)
      for (const item of toolContent(part)) {
        if (item?.type === 'media' && item.mediaType?.startsWith('image/')) images.push(item)
      }
    }
  }
  const limit = resolveImageDimensionLimit({ providerId, modelId, imageCount: images.length })
  if (!limit || !images.length) return messages
  const resized = []
  const replacements = new Map()
  const resizeHash = createHash('sha256').update(JSON.stringify([providerId, modelId, limit]))
  for (const part of images) {
    if (replacements.has(part) || !isDecodableImageAttachment(part)) continue
    let decoded = null
    const input = part.type === 'media' ? { ...part, image: part.data } : part
    try { decoded = await imageCodec.decode(input) } catch { /* rejected below */ }
    const fileName = String(part.filename || part.fileName || '?')
    const reject = (reason, details = {}) => {
      const rejected = [{ fileName, reason, ...details }]
      onNotice({ type: 'warning', text: 'An image could not be prepared for this request.',
        meta: { noticeType: 'image_request_rejected', rejected, model: modelId, providerId } })
      throw Object.assign(new Error('Remove or replace the image before sending again.'), { code: 'attachment_image_invalid', rejected })
    }
    if (!(decoded?.width > 0 && decoded?.height > 0)) reject('image_undecodable')
    const size = planImageDownscale({ width: decoded.width, height: decoded.height, maxSidePx: limit })
    if (!size) continue
    let converted = null
    try { converted = await imageCodec.resize(decoded, size, part.mediaType) } catch { /* rejected below */ }
    if (!converted?.image) reject('image_too_large', { width: decoded.width, height: decoded.height, limit })
    replacements.set(part, part.type === 'media'
      ? { ...part, data: converted.image, mediaType: converted.mediaType }
      : { ...part, ...converted })
    resizeHash.update(typeof input.image === 'string' ? input.image : Buffer.from(input.image))
      .update(JSON.stringify([decoded.width, decoded.height, size.width, size.height]))
    resized.push({ fileName, width: decoded.width, height: decoded.height, limit, toWidth: size.width, toHeight: size.height })
  }
  if (!replacements.size) return messages
  onNotice({ type: 'info', text: 'Images were resized for this request.',
    meta: { noticeType: 'image_request_resized', resized, model: modelId, providerId, imageResizeKey: resizeHash.digest('hex') } })
  const replace = part => replacements.get(part) || part
  return messages.map(message => Array.isArray(message?.content)
    ? { ...message, content: message.content.map(part => {
        const content = toolContent(part)
        return content.some(item => replacements.has(item))
          ? { ...part, output: { ...part.output, value: content.map(replace) } }
          : replace(part)
      }) } : message)
}
