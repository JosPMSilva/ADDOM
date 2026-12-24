import { useCallback } from 'react'
import { requestAppConfirm } from '../../store/useAppStore.js'
import useChatStore from '../../store/useChatStore.js'
import { getMessageSourceText, restoreMessageAttachments, resolveLatestTurnRetry, resolveMessageRetry } from './chat-message-actions.mjs'
import { partitionAttachmentsByCapability } from './chat-panel-attachment-utils.mjs'
import { buildAttachmentCapabilityNoticeMessage } from './chat-panel-composer-action-utils.mjs'

export default function useChatMessageActions({
  activeThreadId,
  isStreaming,
  getChatState,
  sendMessage,
  t,
  composerBlocksRef,
  composerDraftTextRef,
  attachedImagesRef,
  setAttachedImages,
  setComposerFromMarkdownText,
  fileAttachmentsEnabled,
  imageAttachmentsEnabled,
  acceptsFileAttachment = null,
  selectedProvider,
  selectedModel,
  pushNotice,
}) {
  const handleEditMessage = useCallback(
    async (message, { recall = false } = {}) => {
      if (isStreaming || message?.role !== 'user') return false
      const pending =
        String(composerDraftTextRef?.current || '').length > 0 ||
        composerBlocksRef?.current?.length > 0 ||
        attachedImagesRef?.current?.length > 0
      if (pending && !recall) {
        const confirmed = await requestAppConfirm({
          title: t('core:messageActions.replaceTitle'),
          message: t('core:messageActions.replaceDescription'),
          confirmLabel: t('core:messageActions.replace'),
          cancelLabel: t('core:common.cancel'),
        })
        if (!confirmed || useChatStore.getState().activeThreadId !== activeThreadId) return false
      }
      if (!recall || !attachedImagesRef?.current?.length) setAttachedImages(restoreMessageAttachments(message))
      setComposerFromMarkdownText(getMessageSourceText(message), { focusComposer: true, roleTargets: message.composerRoleTargets || [] })
      return true
    },
    [
      activeThreadId,
      isStreaming,
      composerBlocksRef,
      composerDraftTextRef,
      attachedImagesRef,
      setAttachedImages,
      setComposerFromMarkdownText,
      t,
    ],
  )

  const handleRetryMessage = useCallback(
    (message, { turnId = '' } = {}) => {
      if (isStreaming) return false
      // No message means the newest turn's header asked, which may have no saved reply.
      const messages = getChatState()?.messages
      const retry = message?.id ? resolveMessageRetry(messages, message.id) : resolveLatestTurnRetry(messages, turnId)
      if (!retry) return false
      const { blocked } = partitionAttachmentsByCapability(restoreMessageAttachments(retry.prompt), {
        fileAttachmentsEnabled,
        imageAttachmentsEnabled,
        acceptsFileAttachment,
      })
      if (blocked.length) {
        pushNotice({
          type: 'warning',
          text: buildAttachmentCapabilityNoticeMessage({
            blocked,
            providerLabel: selectedProvider,
            modelLabel: selectedModel,
          }),
        })
        return false
      }
      return sendMessage(getMessageSourceText(retry.prompt), undefined, {
        preserveComposerContext: true,
        historyContentOverride: retry.prompt.content,
        displayContentOverride: retry.prompt.content,
        currentUserMessage: getMessageSourceText(retry.prompt),
        turnOptions: { retryOfTurnId: String(retry.prompt.streamMeta?.turnId || retry.prompt.id || '') },
      })
    },
    [
      isStreaming,
      getChatState,
      sendMessage,
      fileAttachmentsEnabled,
      imageAttachmentsEnabled,
      acceptsFileAttachment,
      selectedProvider,
      selectedModel,
      pushNotice,
    ],
  )
  return { handleEditMessage, handleRetryMessage }
}
