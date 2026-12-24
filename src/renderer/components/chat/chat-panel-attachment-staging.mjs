import {
  normalizeStagedAttachmentDescriptor,
  readFileAsDataUrl,
} from './chat-panel-composer-action-utils.mjs'
import {
  browserImageCodec,
  buildAttachmentRejectionNotice,
  buildAttachmentResizeNotice,
  screenAttachmentCandidates,
} from './chat-attachment-intake.mjs'
import { resolveRegistryModel } from '../../../common/api-clients/model-registry.mjs'
import { MAX_ATTACHMENT_STAGE_BATCH_SIZE } from '../../../common/attachments/attachment-support-policy.mjs'

export async function stageComposerAttachmentFiles({
  activeProjectId = '',
  activeThreadId = '',
  fileAttachmentsEnabled = false,
  imageAttachmentsEnabled = false,
  acceptsFileAttachment = null,
  files = [],
  pushNotice = () => {},
  selectedModel = '',
  selectedProvider = '',
  setAttachedImages = () => {},
  existingImageCount = 0,
  imageCodec = browserImageCodec,
  isCurrent = () => true,
  t,
} = {}) {
  const entries = Array.from(files || []).filter((file) => file && typeof file === 'object')
  if (entries.length === 0) return

  const projectId = String(activeProjectId || '').trim()
  const threadId = String(activeThreadId || '').trim()
  if (!projectId || !threadId) return

  const candidateEntries = entries.map((file) => {
    const mediaType = String(file?.type || '').trim().toLowerCase()
    const fileName = String(file?.name || '').trim()
    const imageByExtension = /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|avif)$/i.test(fileName)
    return {
      file,
      mediaType,
      fileName,
      sizeBytes: file.size,
      kind: mediaType.startsWith('image/') || imageByExtension ? 'image' : 'file',
    }
  })

  const screened = await screenAttachmentCandidates(candidateEntries, {
    fileAttachmentsEnabled,
    imageAttachmentsEnabled,
    acceptsFileAttachment,
    providerId: selectedProvider,
    existingImageCount,
    imageCodec,
  })
  if (!isCurrent()) return []
  const allowedEntries = screened.allowed
  if (screened.rejected.length > 0 || screened.resized.length > 0) {
    const route = resolveRegistryModel(selectedProvider, selectedModel)
    const modelLabel = route?.model?.label || selectedModel || route?.providerName || selectedProvider
    if (screened.rejected.length > 0) {
      pushNotice({ type: 'warning', text: buildAttachmentRejectionNotice({ rejected: screened.rejected, modelLabel, t }), threadId: activeThreadId })
    }
    if (screened.resized.length > 0) {
      pushNotice({ type: 'info', text: buildAttachmentResizeNotice({ resized: screened.resized, modelLabel, t }), threadId: activeThreadId })
    }
  }
  if (allowedEntries.length === 0) return

  const payloads = []
  for (const candidate of allowedEntries) {
    const file = candidate.file
    let dataUrl = ''
    try {
      dataUrl = await readFileAsDataUrl(file)
    } catch {
      dataUrl = ''
    }
    if (!dataUrl) continue
    const mediaType = String(candidate.mediaType || '').trim().toLowerCase()
    payloads.push({
      kind: String(candidate.kind || '').trim().toLowerCase() || (mediaType.startsWith('image/') ? 'image' : 'file'),
      mediaType,
      fileName: String(candidate.fileName || file?.name || '').trim(),
      dataUrl,
    })
  }
  if (payloads.length === 0) return
  if (!isCurrent()) return []

  const attachmentApi = window.addom.attachments
  // The send check needs to know which files were confirmed as text at selection.
  const confirmedTextNames = new Set(allowedEntries.filter((entry) => entry.inlineTextValid === true).map((entry) => entry.fileName))
  const rows = []
  const reportStagingFailure = () => pushNotice({ type: 'warning', text: t('core:composerReferences.attachError'), threadId: activeThreadId })
  try {
    for (let start = 0; start < payloads.length; start += MAX_ATTACHMENT_STAGE_BATCH_SIZE) {
      if (!isCurrent()) return []
      const staged = await attachmentApi.stage(projectId, threadId, payloads.slice(start, start + MAX_ATTACHMENT_STAGE_BATCH_SIZE))
      if (!isCurrent()) return []
      const batchRows = Array.isArray(staged?.attachments)
        ? staged.attachments.map(normalizeStagedAttachmentDescriptor).filter(entry => entry && entry.id)
          .map((entry) => (confirmedTextNames.has(entry.fileName) ? { ...entry, inlineTextValid: true } : entry)) : []
      rows.push(...batchRows)
      if (batchRows.length) setAttachedImages(prev => [...prev, ...batchRows])
      if (staged?.errors?.length || !batchRows.length) reportStagingFailure()
    }
    return rows
  } catch {
    if (isCurrent()) reportStagingFailure()
    return rows
  }
}
