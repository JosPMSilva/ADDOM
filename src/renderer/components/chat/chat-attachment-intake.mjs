import { partitionAttachmentsByCapability } from './chat-panel-helpers.mjs'
import { MAX_ATTACHMENT_BYTES } from '../../../common/attachments/attachment-support-policy.mjs'
import {
  MAX_INLINE_TEXT_BYTES,
  decodeInlineTextBytes,
  isPlainTextAttachment,
  mayHoldInlineText,
} from '../../../common/attachments/plain-text-attachment-policy.mjs'
import {
  isDecodableImageAttachment,
  planImageDownscale,
  resolveImageDimensionLimit,
} from '../../../common/attachments/image-attachment-policy.mjs'

const MAX_INLINE_TEXT_KIB = MAX_INLINE_TEXT_BYTES / 1024
const MAX_ATTACHMENT_MB = MAX_ATTACHMENT_BYTES / (1024 * 1024)
const RESIZE_KEEPS_TYPE = new Set(['image/jpeg', 'image/webp'])

// Browser codec for selection-time checks: decodes an image to read its size and
// redraws it at a smaller size. Both return null when the browser cannot do it.
export const browserImageCodec = Object.freeze({
  async decode(file) {
    try {
      const bitmap = await createImageBitmap(file)
      const size = { width: bitmap.width, height: bitmap.height }
      bitmap.close?.()
      return size.width > 0 && size.height > 0 ? size : null
    } catch { return null }
  },
  async resize(file, { width, height, mediaType }) {
    try {
      const bitmap = await createImageBitmap(file, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' })
      const canvas = new OffscreenCanvas(width, height)
      canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height)
      bitmap.close?.()
      const blob = await canvas.convertToBlob({ type: RESIZE_KEEPS_TYPE.has(mediaType) ? mediaType : 'image/png', quality: 0.92 })
      return blob?.size > 0 ? new File([blob], file.name, { type: blob.type }) : null
    } catch { return null }
  },
})

/**
 * Applies ADDOM's hard attachment limits at selection time. Every refused file gets
 * a reason code; oversized images are scaled down to the provider limit when possible.
 */
export async function screenAttachmentCandidates(candidates = [], {
  fileAttachmentsEnabled = false,
  imageAttachmentsEnabled = false,
  acceptsFileAttachment = null,
  providerId = '',
  existingImageCount = 0,
  imageCodec = browserImageCodec,
} = {}) {
  const rejected = []
  const resized = []
  const sized = []
  const order = new Map(candidates.map((candidate, index) => [candidate, index]))
  const reject = (candidate, reason, details = {}) => rejected.push({ index: order.get(candidate), fileName: candidate.fileName, reason, ...details })
  for (const candidate of candidates) {
    if (!(Number(candidate.sizeBytes) > 0)) reject(candidate, 'empty_file')
    else if (candidate.sizeBytes > MAX_ATTACHMENT_BYTES) reject(candidate, 'attachment_too_large', { limit: MAX_ATTACHMENT_MB })
    else sized.push(candidate)
  }
  // A file no route takes natively can still go as text when its bytes are text.
  for (const candidate of sized) {
    const accepted = acceptsFileAttachment ? acceptsFileAttachment(candidate) : fileAttachmentsEnabled
    if (accepted || candidate.kind !== 'file' || candidate.sizeBytes > MAX_INLINE_TEXT_BYTES || !mayHoldInlineText(candidate)) continue
    try { candidate.inlineTextInvalid = decodeInlineTextBytes(await candidate.file.arrayBuffer()) === null }
    catch { candidate.inlineTextInvalid = true }
    candidate.inlineTextValid = candidate.inlineTextInvalid !== true
  }
  const partitioned = partitionAttachmentsByCapability(sized, { fileAttachmentsEnabled, imageAttachmentsEnabled, acceptsFileAttachment })
  for (const { attachment, reason } of partitioned.blocked) {
    if (reason === 'images_disabled') reject(attachment, 'images_disabled')
    else if (attachment.inlineTextInvalid !== true && isPlainTextAttachment(attachment) && attachment.sizeBytes > MAX_INLINE_TEXT_BYTES) {
      reject(attachment, 'text_too_large', { limit: MAX_INLINE_TEXT_KIB })
    } else reject(attachment, 'unsupported_format')
  }

  const decoded = []
  for (const candidate of partitioned.allowed) {
    if (candidate.kind !== 'image' || !isDecodableImageAttachment(candidate)) { decoded.push(candidate); continue }
    const size = await imageCodec.decode(candidate.file)
    if (!size) { reject(candidate, 'image_undecodable'); continue }
    decoded.push(Object.assign(candidate, { width: size.width, height: size.height }))
  }
  const imageCount = Math.max(0, Number(existingImageCount) || 0) + decoded.filter((row) => row.kind === 'image').length
  const maxSidePx = resolveImageDimensionLimit({ providerId, imageCount })
  const allowed = []
  for (const candidate of decoded) {
    const plan = candidate.width ? planImageDownscale({ width: candidate.width, height: candidate.height, maxSidePx }) : null
    if (!plan) { allowed.push(candidate); continue }
    const dimensions = { width: candidate.width, height: candidate.height, limit: maxSidePx }
    const file = await imageCodec.resize(candidate.file, { ...plan, mediaType: candidate.mediaType })
    if (!file) { reject(candidate, 'image_too_large', dimensions); continue }
    resized.push({ fileName: candidate.fileName, ...dimensions, toWidth: plan.width, toHeight: plan.height })
    allowed.push(Object.assign(candidate, { file, mediaType: file.type || candidate.mediaType, sizeBytes: file.size, ...plan }))
  }
  rejected.sort((a, b) => a.index - b.index)
  return { allowed, rejected, resized }
}

function translate(t, key, defaultValue, options) {
  return typeof t === 'function' ? t(key, { ...options, defaultValue }) : defaultValue.replace(/\{\{(\w+)\}\}/g, (_, name) => String(options[name] ?? ''))
}

function describeRejection(row, model, t) {
  const options = { fileName: row.fileName || '?', model, limit: row.limit, width: row.width, height: row.height }
  switch (row.reason) {
    case 'empty_file': return translate(t, 'core:composerReferences.rejectedEmpty', '{{fileName}} was not attached because the file is empty.', options)
    case 'text_too_large': return translate(t, 'core:composerReferences.rejectedTextTooLarge', '{{fileName}} was not attached because it is larger than the {{limit}} KiB limit for text attachments.', options)
    case 'attachment_too_large': return translate(t, 'core:composerReferences.rejectedTooLarge', '{{fileName}} was not attached because it is larger than the {{limit}} MB attachment limit.', options)
    case 'images_disabled': return translate(t, 'core:composerReferences.rejectedImagesDisabled', '{{fileName}} was not attached because {{model}} does not accept images.', options)
    case 'image_undecodable': return translate(t, 'core:composerReferences.rejectedImageUndecodable', '{{fileName}} was not attached because it could not be read as an image.', options)
    case 'image_too_large': return translate(t, 'core:composerReferences.rejectedImageTooLarge', '{{fileName}} was not attached because it is {{width}}×{{height}} px; the maximum for {{model}} is {{limit}} px per side.', options)
    default: return translate(t, 'core:composerReferences.rejectedFormat', '{{fileName}} was not attached because {{model}} does not support its format.', options)
  }
}

export function buildAttachmentRejectionNotice({ rejected = [], modelLabel = '', t } = {}) {
  return rejected.map((row) => describeRejection(row, modelLabel, t)).join(' ')
}

export function buildAttachmentResizeNotice({ resized = [], modelLabel = '', t } = {}) {
  return resized.map((row) => translate(t, 'core:composerReferences.imageDownscaled',
    '{{fileName}} was resized from {{width}}×{{height}} to {{toWidth}}×{{toHeight}} px to fit the {{limit}} px limit of {{model}}.',
    { ...row, fileName: row.fileName || '?', model: modelLabel })).join(' ')
}
