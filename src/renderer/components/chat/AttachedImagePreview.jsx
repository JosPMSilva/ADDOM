import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import AttachmentFileName from './AttachmentFileName.jsx'
import AttachmentPreviewImage from './AttachmentPreviewImage.jsx'

function RemoveIcon() {
  return (
    <Icon name="x" size={12} />
  )
}

function isPdfAttachment(item) {
  const mediaType = String(item?.mediaType || '').trim().toLowerCase()
  if (mediaType === 'application/pdf' || mediaType === 'application/x-pdf') return true
  const fileName = String(item?.fileName || '').trim().toLowerCase()
  return fileName.endsWith('.pdf')
}

function isImageAttachment(item) {
  const kind = String(item?.kind || item?.type || '').trim().toLowerCase()
  if (kind === 'image') return true
  const mediaType = String(item?.mediaType || item?.mimeType || '').trim().toLowerCase()
  return mediaType.startsWith('image/')
}

function resolveAttachmentImageSrc(item = {}) {
  const previewUrl = String(item?.previewUrl || '').trim()
  const attachmentId = String(item?.attachmentId || '').trim()
  if (previewUrl) {
    if (attachmentId && /^file:/i.test(previewUrl)) {
      return `addom-attachment://attachment/${encodeURIComponent(attachmentId)}`
    }
    return previewUrl
  }
  return String(item?.dataUrl || '').trim()
}

function getKnowledgeBaseView(knowledgeBaseState = '', knowledgeBaseBusy = false) {
  if (knowledgeBaseBusy) {
    return {
      status: 'Adding',
      action: 'Adding',
      icon: 'circle-notch',
      tone: 'neutral',
      disabled: true,
    }
  }
  if (knowledgeBaseState === 'attached') {
    return {
      status: 'Added',
      action: 'Added',
      icon: 'check',
      tone: 'success',
      disabled: true,
    }
  }
  if (knowledgeBaseState === 'uploaded') {
    return {
      status: 'Uploaded',
      action: 'Attach',
      icon: 'paperclip',
      tone: 'accent',
      disabled: false,
    }
  }
  return {
    status: 'Local',
    action: 'Add',
    icon: 'database',
    tone: 'muted',
    disabled: false,
  }
}

function getKnowledgeBaseStatusClass(tone = 'muted') {
  if (tone === 'success') return 'border-success-border/50 text-success-soft'
  if (tone === 'accent') return 'border-accent/30 text-accent-soft'
  return 'border-surface-border/70 text-text-tertiary'
}

/**
 * Wrapping tray of attachment chips. It stops at three rows and scrolls, so the input stays in view.
 *
 * Props:
 *   images: Array<{ id: string, attachmentId?: string, kind?: 'image'|'file', previewUrl?: string, dataUrl?: string, mediaType: string, fileName: string }>
 *   onRemove: (id: string) => void
 */
function AttachedImagePreview({
  images,
  onRemove,
  openAIKnowledgeBaseEnabled = false,
  openAIKnowledgeBaseStateByAttachmentId = {},
  openAIKnowledgeBaseBusyAttachmentIds = [],
  onAddToOpenAIKnowledgeBase = null,
}) {
  const { t } = useRendererTranslation(['core'])
  if (!Array.isArray(images) || images.length === 0) return null
  const knowledgeBaseStateLookup = openAIKnowledgeBaseStateByAttachmentId && typeof openAIKnowledgeBaseStateByAttachmentId === 'object'
    ? openAIKnowledgeBaseStateByAttachmentId
    : {}
  const busyAttachmentIds = new Set(
    Array.isArray(openAIKnowledgeBaseBusyAttachmentIds)
      ? openAIKnowledgeBaseBusyAttachmentIds.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
  )

  return (
    <div
      className="flex max-h-[108px] flex-wrap gap-1.5 overflow-y-auto py-1.5"
      data-ui="attached-image-preview"
    >
      {images.map((img, index) => {
        const imageAttachment = isImageAttachment(img)
        const pdfAttachment = isPdfAttachment(img)
        const imageSrc = resolveAttachmentImageSrc(img)
        const displayName = String(img.fileName || img.filename || '').trim()
        const attachmentId = String(img.attachmentId || img.id || '').trim()
        const knowledgeBaseState = String(knowledgeBaseStateLookup[attachmentId] || '').trim().toLowerCase()
        const knowledgeBaseBusy = busyAttachmentIds.has(attachmentId)
        const knowledgeBaseStateAttribute = knowledgeBaseBusy ? 'adding' : (knowledgeBaseState || 'local')
        const knowledgeBaseView = getKnowledgeBaseView(knowledgeBaseState, knowledgeBaseBusy)
        const knowledgeBaseTitle = knowledgeBaseBusy
          ? 'Adding this attachment to the OpenAI knowledge base'
          : knowledgeBaseState === 'attached'
            ? 'Already added to OpenAI knowledge base'
            : 'Add this attachment to the OpenAI knowledge base'
        const canAddToKnowledgeBase = (
          !imageAttachment
          && openAIKnowledgeBaseEnabled
          && !!attachmentId
          && typeof onAddToOpenAIKnowledgeBase === 'function'
        )
        const removeLabel = t('core:liveUi.removeAttachmentNamed', { name: displayName || t('core:liveUi.attachment') })
        return (
          <div
            key={img.id || img.attachmentId || `attachment-${index}`}
            className="min-w-0 max-w-full"
            title={displayName || img.mediaType || (pdfAttachment ? 'PDF attachment' : (imageAttachment ? 'Image' : 'File attachment'))}
            data-ui="attached-preview-item"
            data-attachment-id={attachmentId || undefined}
            data-attachment-kind={imageAttachment ? 'image' : 'file'}
            data-knowledge-state={canAddToKnowledgeBase ? knowledgeBaseStateAttribute : undefined}
          >
            <div
                className={`flex h-7 max-w-full items-center gap-1.5 rounded-md border border-surface-border bg-surface-panel pr-0.5 text-[11px] text-text-primary ${imageAttachment && imageSrc ? 'pl-1' : 'pl-2'} ${canAddToKnowledgeBase ? 'sm:max-w-[26rem]' : 'sm:max-w-60'}`}
                data-ui={imageAttachment ? 'attached-image-chip' : (pdfAttachment ? 'attached-pdf-preview' : 'attached-file-preview')}
              >
                {imageAttachment && imageSrc ? (
                  <AttachmentPreviewImage
                    src={imageSrc}
                    alt={displayName || t('core:liveUi.attachment')}
                    className="size-5 shrink-0 rounded-sm object-cover"
                    draggable={false}
                    compact
                  />
                ) : (
                  <Icon name="file-text" size={13} className="shrink-0 text-text-tertiary" aria-hidden="true" />
                )}
                <AttachmentFileName name={displayName || (pdfAttachment ? 'Attachment.pdf' : t('core:liveUi.attachment'))} />
                {canAddToKnowledgeBase && (
                  <div className="flex shrink-0 items-center gap-1">
                    <span
                      className={[
                        'inline-flex h-5 items-center rounded border bg-transparent px-1.5 text-[9px] leading-none',
                        getKnowledgeBaseStatusClass(knowledgeBaseView.tone),
                      ].join(' ')}
                      data-ui="attached-knowledge-state"
                    >
                      {knowledgeBaseView.status}
                    </span>
                    <button
                      type="button"
                      disabled={knowledgeBaseView.disabled}
                      onClick={() => onAddToOpenAIKnowledgeBase?.(img)}
                      className="inline-flex h-5 items-center gap-1 rounded border border-surface-border bg-surface px-1.5 text-[9px] leading-none text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45"
                      title={knowledgeBaseTitle}
                      aria-label={`${knowledgeBaseView.action} ${displayName || 'attachment'} to OpenAI knowledge base`}
                      data-ui="attached-knowledge-action"
                    >
                      <Icon
                        name={knowledgeBaseView.icon}
                        size={10}
                        className={knowledgeBaseBusy ? 'animate-spin' : ''}
                      />
                      {knowledgeBaseView.action}
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onRemove?.(img.id || img.attachmentId)}
                  className="flex size-6 shrink-0 items-center justify-center rounded text-text-muted outline-none transition-colors hover:bg-surface-border/40 hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent"
                  title={t('core:liveUi.removeAttachment')}
                  aria-label={removeLabel}
                >
                  <RemoveIcon />
                </button>
              </div>
          </div>
        )
      })}
    </div>
  )
}

export default AttachedImagePreview
