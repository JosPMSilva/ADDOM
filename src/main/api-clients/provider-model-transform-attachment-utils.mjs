import {
  providerAcceptsNativeFileType,
  supportsNativeFileMediaTypeForProvider,
} from '../../common/attachments/attachment-support-policy.mjs'
import {
  normalizeMediaType,
  normalizePartType,
  toAttachmentLabel,
  toStringSafe,
} from './provider-model-transform-content-utils.mjs'

function buildUnsupportedAttachmentPlaceholder(part = {}, attachment = {}) {
  const type = normalizePartType(part.type)
  const label = toAttachmentLabel(part, type === 'image' ? 'image' : 'file')
  const suffix = type === 'image'
    ? 'this model does not support image input'
    : 'this provider cannot take it as a file. If it is listed under ADDOM thread attachments, read it from that path with your file tools before answering about its contents'

  if (type === 'image') {
    return {
      type: 'text',
      text: `[Image attachment omitted: ${label}; ${suffix}]`,
    }
  }

  const mediaType = normalizeMediaType(part.mediaType || part.mimeType || '')
  const supportsPdf = attachment?.supportsPdf === true
  const looksLikePdf = mediaType === 'application/pdf'
    || label.toLowerCase().endsWith('.pdf')
  const fileSuffix = looksLikePdf && !supportsPdf
    ? 'this model does not support PDF input'
    : suffix

  return {
    type: 'text',
    text: `[File attachment omitted: ${label}; ${fileSuffix}]`,
  }
}

function partIsSupportedByAttachment({
  providerId = '',
  part = {},
  attachment = {},
} = {}) {
  const type = normalizePartType(part?.type)
  // A model with unknown capabilities may try any media, but only a file type its route can send.
  if (String(attachment?.family || '').trim().toLowerCase() === 'unknown') {
    return type !== 'file' || providerAcceptsNativeFileType({
      providerId,
      mediaType: normalizeMediaType(part?.mediaType || part?.mimeType || ''),
      fileName: toStringSafe(part?.filename || part?.fileName || ''),
    })
  }
  if (type === 'image') {
    return attachment?.supportsVision === true
  }
  if (type !== 'file') return true
  return supportsNativeFileMediaTypeForProvider({
    providerId,
    modelAttachmentSupport: attachment,
    mediaType: normalizeMediaType(part?.mediaType || part?.mimeType || ''),
    fileName: toStringSafe(part?.filename || part?.fileName || ''),
  })
}

export function downgradeUnsupportedUserAttachments({
  providerId = '',
  message = {},
  attachment = {},
} = {}) {
  if (String(message?.role || '').trim().toLowerCase() !== 'user') return message
  if (!Array.isArray(message?.content)) return message

  let changed = false
  const nextContent = message.content.map((part) => {
    const type = normalizePartType(part?.type)
    if (type !== 'image' && type !== 'file') return part
    if (partIsSupportedByAttachment({ providerId, part, attachment })) return part
    changed = true
    return buildUnsupportedAttachmentPlaceholder(part, attachment)
  })

  return changed
    ? {
        ...message,
        content: nextContent,
      }
    : message
}
