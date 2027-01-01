import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { assessComposerDraft } from '../../../common/chat/composer-draft-limits.mjs'
import { resolveRegistryModel } from '../../../common/api-clients/model-registry.mjs'
import { composerDraftLimitMessage } from './composer-draft-limit-message.mjs'
import { validateComposerCommand, isAutoCompactCommandText, runAutoCompactCommandLocally, autoCompactMaxTokens } from './composer-local-commands.mjs'
import useChatMessageActions from './use-chat-message-actions.mjs'
import { useComposerPromptHistory } from './use-composer-prompt-history.mjs'
import { useComposerSetAside } from './use-composer-set-aside.mjs'
import { matchesShortcut } from '../../utils/keyboard-shortcut-input.mjs'
import useAppStore, { requestAppConfirm } from '../../store/useAppStore.js'
import useChatStore from '../../store/useChatStore.js'
import useSettingsStore from '../../store/useSettingsStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import {
  normalizeComposerBlocks,
  serializeComposerBlocksAndDraft,
} from './composer-segments.mjs'
import { filterEligibleEditorPreludeEntries } from './composer-hidden-prelude.mjs'
import { parseCompactionCommand } from './compaction-command-parser.mjs'
import { isDirectAgentCommandText, parseDirectAgentCommand } from './direct-agent-command-parser.mjs'
import { buildComposerRoleDelegation, normalizeComposerRoleTargets } from '../../../common/chat/composer-role-targets.mjs'
import { parsePipelineCommand } from './pipeline-command-parser.mjs'
import { parseCouncilCommand } from './council-command-parser.mjs'
import { parseReviewCommand } from './review-command-parser.mjs'
import { stageComposerAttachmentFiles } from './chat-panel-attachment-staging.mjs'
import { isTurnMessageCandidate, useTurnMessageComposer } from './use-turn-message-composer.mjs'
import {
  buildAttachmentCapabilityNoticeMessage,
  buildRecentUserMessageFingerprint,
  countSimilarRecentUserMessages,
  logComplianceEvent,
} from './chat-panel-composer-action-utils.mjs'
import {
  buildHiddenPreludeHistoryMessage,
  executeSendMessage,
  confirmComposerTurnReplacement,
  executeCompactionCommand,
  executeOrchestratedAgentCommand,
  partitionAttachmentsByCapability,
} from './chat-panel-helpers.mjs'
import {
  COMPLIANCE_MODE_STRICT,
  COMPLIANCE_MODE_WARN_ONLY,
  normalizeComplianceMode,
} from '../../../common/compliance/compliance-settings.mjs'
import { takeFilesOfferedToComposer } from './composer-file-offers.mjs'

export function useChatPanelComposerActions({
  fileAttachmentsEnabled = false,
  imageAttachmentsEnabled = false,
  acceptsFileAttachment = null,
  isStreaming = false,
  canSend = false,
  turnsBlocked = false,
  selectedProvider = '',
  selectedModel = '',
  selectedProviderManifest = null,
  projectFolder = '',
  activeProjectId = '',
  activeThreadId = '',
  attachedImagesRef,
  setAttachedImages = () => {},
  pushNotice = () => {},
  consumePendingContextPrefix = () => null,
  addUserMessage = () => '',
  addAssistantPlaceholder = () => {},
  markError = () => {},
  getChatState = () => ({ messages: [] }),
  autoTitleThread = null,
  pendingEditorDraftPreludes = [],
  setPendingEditorDraftPreludes = () => {},
  composerBlocksRef,
  composerDraftTextRef,
  composerRoleTargetsRef,
  setComposerRoleTargets = () => {},
  setComposerDraftText = () => {},
  setComposerBlocks = () => {},
  setComposerFromMarkdownText = () => {},
  composerInputRef,
  devPerfEnabled = false,
  keydownStartRef,
} = {}) {
  const { t } = useRendererTranslation(['core'])
  const [commandError, setCommandError] = useState(null)
  const [localCommandNotice, setLocalCommandNotice] = useState(null)
  const clearComposerCommandError = useCallback(() => setCommandError(null), [])
  const dismissLocalCommandNotice = useCallback(() => setLocalCommandNotice(null), [])
  const noticeThreadRef = useRef(activeThreadId)
  noticeThreadRef.current = activeThreadId
  useEffect(() => { setLocalCommandNotice(null) }, [activeThreadId])
  useEffect(() => {
    if (!localCommandNotice) return undefined
    const timer = setTimeout(dismissLocalCommandNotice, 20_000)
    return () => clearTimeout(timer)
  }, [localCommandNotice, dismissLocalCommandNotice])
  const replacementConfirmationPendingRef = useRef(false)
  const repetitiveNoticeSeenRef = useRef(new Set())
  const repetitiveStrictConfirmedRef = useRef(new Set())
  const attachmentsEnabled = !!selectedProvider || fileAttachmentsEnabled || imageAttachmentsEnabled
  const coreSettings = useSettingsStore((s) => s.coreSettings)
  const complianceMode = normalizeComplianceMode(coreSettings?.complianceMode, COMPLIANCE_MODE_WARN_ONLY)
  const moaRoles = useMemo(
    () => (Array.isArray(coreSettings?.moaRoles) ? coreSettings.moaRoles : []),
    [coreSettings?.moaRoles],
  )

  const stageAttachmentFilesFromList = useCallback(async (fileList) => {
    return stageComposerAttachmentFiles({
      activeProjectId,
      activeThreadId,
      isCurrent: () => useAppStore.getState().activeThreadId === activeThreadId,
      fileAttachmentsEnabled,
      imageAttachmentsEnabled,
      acceptsFileAttachment,
      files: fileList,
      existingImageCount: (attachedImagesRef?.current || []).filter((row) => row?.kind === 'image').length,
      pushNotice,
      selectedModel,
      selectedProvider,
      t,
      setAttachedImages,
    })
  }, [
    activeProjectId,
    activeThreadId,
    attachedImagesRef,
    fileAttachmentsEnabled,
    imageAttachmentsEnabled,
    acceptsFileAttachment,
    pushNotice,
    selectedModel,
    selectedProvider,
    setAttachedImages,
    t,
  ])

  useEffect(() => (attachmentsEnabled ? takeFilesOfferedToComposer(activeThreadId, (files) => {
    stageAttachmentFilesFromList(files)
    // The next thing to do with an offered file is to write about it.
    composerInputRef?.current?.focus()
  }) : undefined), [activeThreadId, attachmentsEnabled, composerInputRef, stageAttachmentFilesFromList])

  const handleComposerPaste = useCallback((e) => {
    if (!attachmentsEnabled) return
    const items = Array.from(e.clipboardData?.items || [])
    const fileItems = items.filter((item) => item.kind === 'file')
    if (!fileItems.length) return
    e.preventDefault()
    const files = fileItems.map((item) => item.getAsFile()).filter(Boolean)
    void stageAttachmentFilesFromList(files)
  }, [attachmentsEnabled, stageAttachmentFilesFromList])

  const handleComposerDrop = useCallback((e) => {
    if (!attachmentsEnabled) return
    const files = Array.from(e.dataTransfer?.files || []).filter(Boolean)
    if (!files.length) return
    e.preventDefault()
    e.stopPropagation()
    void stageAttachmentFilesFromList(files)
  }, [attachmentsEnabled, stageAttachmentFilesFromList])

  const handleComposerFilesSelected = useCallback((fileList) => {
    if (!attachmentsEnabled) return
    return stageAttachmentFilesFromList(fileList)
  }, [attachmentsEnabled, stageAttachmentFilesFromList])

  const sendMessage = useCallback((rawContent, modeOverride, options = {}) => {
    // Every turn starter (send, retry, plan actions) passes here: none without the folder or the loaded history.
    if (turnsBlocked) return false
    const { chatMode, processingMode } = useChatStore.getState()
    return executeSendMessage({
      rawContent,
      modeOverride,
      options,
      isStreaming,
      selectedProvider,
      selectedModel,
      activeThreadId,
      projectFolder,
      chatMode,
      processingMode,
      activeProjectId,
      attachedImagesRef,
      consumePendingContextPrefix,
      addUserMessage,
      setAttachedImages,
      addAssistantPlaceholder,
      getChatState,
      chatStream: (...args) => window.addom.chat.stream(...args),
      autoTitleThread,
    })
  }, [
    turnsBlocked,
    isStreaming,
    selectedProvider,
    selectedModel,
    activeThreadId,
    projectFolder,
    activeProjectId,
    attachedImagesRef,
    consumePendingContextPrefix,
    addUserMessage,
    addAssistantPlaceholder,
    setAttachedImages,
    getChatState,
    autoTitleThread,
  ])

  const { sendDuringTurn, supportsTurnMessages, turnMessageQueue } = useTurnMessageComposer({ activeThreadId, isStreaming,
    selectedProviderManifest, sendMessage, pushNotice, setComposerFromMarkdownText, setAttachedImages, attachedImagesRef, composerDraftTextRef, composerBlocksRef, t })

  const sendOrchestratedAgentCommand = useCallback((rawContent, roleTargets) => executeOrchestratedAgentCommand({
    rawContent,
    roleTargets,
    t,
    isStreaming,
    activeThreadId,
    projectFolder,
    addUserMessage,
    addAssistantPlaceholder,
    markError,
    isDirectAgentCommandTextFn: isDirectAgentCommandText,
    parseDirectAgentCommandFn: parseDirectAgentCommand,
    moaRoles,
    sendMessage,
  }), [
    t,
    isStreaming,
    activeThreadId,
    projectFolder,
    addUserMessage,
    addAssistantPlaceholder,
    markError,
    moaRoles,
    sendMessage,
  ])

  const sendCompactionCommand = useCallback((rawContent, modeOverride, options = {}) => executeCompactionCommand({
    rawContent,
    modeOverride,
    options,
    providerId: selectedProvider,
    isStreaming,
    activeThreadId,
    addUserMessage,
    addAssistantPlaceholder,
    markError,
    parseCompactionCommandFn: parseCompactionCommand,
    sendMessage,
  }), [
    selectedProvider,
    isStreaming,
    activeThreadId,
    addUserMessage,
    addAssistantPlaceholder,
    markError,
    sendMessage,
  ])

  const send = useCallback(async (sendOptions = {}) => {
    if (!canSend) return
    dismissLocalCommandNotice()
    // Each chip is its own paste: kept apart, they serialize with a blank line between them.
    const rawComposerBlocks = normalizeComposerBlocks(composerBlocksRef?.current, {
      ensureTextSegment: false, ensureTrailingTextSegment: false, mergeAdjacentText: false,
    })
    const rawComposerDraftText = String(composerDraftTextRef?.current || '')
    const rawComposerContent = serializeComposerBlocksAndDraft({ blocks: rawComposerBlocks, draftText: rawComposerDraftText, trimOuterWhitespace: false })
    const content = rawComposerContent.trim()
    const draftSize = assessComposerDraft(rawComposerContent, resolveRegistryModel(selectedProvider, selectedModel)?.model?.contextWindowTokens)
    if (draftSize.blocked) {
      setCommandError({ text: composerDraftLimitMessage(draftSize, t, document.documentElement.lang || 'en'), threadId: activeThreadId, draft: composerDraftTextRef?.current, blocks: composerBlocksRef?.current })
      return
    }
    const roleTargets = normalizeComposerRoleTargets(composerRoleTargetsRef?.current)
    const selectedDelegation = buildComposerRoleDelegation(content, roleTargets, moaRoles, t)
    // "/pipeline" alone or "/pipeline list" opens the workflows in the slash menu.
    if (!roleTargets.length && /^\/pipeline(?:\s+list)?$/i.test(content)) {
      setCommandError(null)
      setComposerFromMarkdownText('/pipeline ', { focusComposer: true })
      return
    }
    // "/shortcuts" opens the keyboard shortcuts dialog and keeps nothing in the thread.
    if (!roleTargets.length && /^\/shortcuts$/i.test(content)) {
      setCommandError(null)
      setComposerDraftText('')
      setComposerBlocks([])
      useAppStore.getState().setShortcutsDialogOpen(true)
      return
    }
    const autoCompact = isAutoCompactCommandText(content)
    const localList = !roleTargets.length && autoCompact
    const error = (selectedDelegation ? (selectedDelegation.ok ? '' : selectedDelegation.message) : validateComposerCommand(content, { providerId: selectedProvider, modelId: selectedModel, settings: coreSettings, roles: moaRoles, t }))
      || (localList && isStreaming ? t('core:slashCommands.localCommandBusy') : '')
    if (error) { setCommandError({ text: error, threadId: activeThreadId, draft: composerDraftTextRef?.current, blocks: composerBlocksRef?.current }); return }
    setCommandError(null)
    if (localList) {
      setComposerDraftText('')
      setComposerBlocks([])
      const notice = await runAutoCompactCommandLocally({ text: content, providerId: selectedProvider, providerName: selectedProviderManifest?.name, modelId: selectedModel, settings: coreSettings, t,
          locale: document.documentElement.lang, save: (id, patch) => window.addom.settings.setProviderRuntimeSettings(id, patch),
          maxTokens: autoCompactMaxTokens({ providerId: selectedProvider, modelId: selectedModel,
            manifest: selectedProviderManifest, contextUsage: useChatStore.getState().contextUsage }) })
      if (noticeThreadRef.current === activeThreadId) setLocalCommandNotice({ ...notice, threadId: activeThreadId })
      return
    }
    const pendingAttachmentsSnapshot = Array.isArray(attachedImagesRef?.current)
      ? attachedImagesRef.current
      : []
    const gatedSnapshot = partitionAttachmentsByCapability(pendingAttachmentsSnapshot, {
      fileAttachmentsEnabled,
      imageAttachmentsEnabled,
      acceptsFileAttachment,
    })
    if (gatedSnapshot.blocked.length > 0) {
      const threadOptions = activeThreadId ? { threadId: activeThreadId } : undefined
      const providerLabel = String(selectedProvider || 'selected provider')
      const modelLabel = String(selectedModel || 'selected model')
      const noticeText = buildAttachmentCapabilityNoticeMessage({
        blocked: gatedSnapshot.blocked,
        providerLabel,
        modelLabel,
      })
      setAttachedImages(gatedSnapshot.allowed)
      if (isStreaming) {
        pushNotice({ type: 'warning', text: noticeText, threadId: activeThreadId })
      } else {
        const assistantId = addAssistantPlaceholder(threadOptions)
        markError(assistantId, noticeText, threadOptions)
      }
      return
    }
    // Plain text and staged attachments join the running turn, or wait for it to end (queue: true, or a runtime that takes no input mid-turn).
    if (isStreaming && !roleTargets.length && isTurnMessageCandidate(content, { attachmentCount: gatedSnapshot.allowed.length })) {
      if (sendDuringTurn(content, { queue: sendOptions?.queue === true, attachments: gatedSnapshot.allowed })) {
        setComposerDraftText('')
        setComposerBlocks([])
        if (gatedSnapshot.allowed.length > 0) setAttachedImages([])
      }
      return
    }
    if (isStreaming) {
      if (replacementConfirmationPendingRef.current) return
      replacementConfirmationPendingRef.current = true
      let confirmed = false
      try {
        confirmed = await confirmComposerTurnReplacement({ isStreaming, activeThreadId, t, requestConfirm: requestAppConfirm,
          getActiveThreadId: () => useChatStore.getState().activeThreadId,
        })
      } finally {
        replacementConfirmationPendingRef.current = false
      }
      if (!confirmed) return
    }

    if (complianceMode !== 'off' && content.length >= 24 && activeThreadId) {
      const state = getChatState() || { messages: [] }
      const messages = Array.isArray(state.messages) ? state.messages : []
      const fingerprint = buildRecentUserMessageFingerprint(content)
      const repeatedCount = countSimilarRecentUserMessages(messages, fingerprint)
      if (fingerprint && repeatedCount >= 2) {
        const noticeKey = `${activeThreadId}:${fingerprint}`
        const warningText = 'Compliance reminder: this looks like a repeated dispatch pattern. Avoid benchmark/distillation-style harvesting unless your provider terms explicitly allow it.'

        if (complianceMode === COMPLIANCE_MODE_STRICT) {
          if (!repetitiveStrictConfirmedRef.current.has(noticeKey)) {
            logComplianceEvent({
              noticeAction: 'shown',
              noticeType: 'repetitive_dispatch_pattern',
              threadId: String(activeThreadId || ''),
              providerId: String(selectedProvider || ''),
              model: String(selectedModel || ''),
              summary: 'Strict compliance confirmation required before repeated dispatch.',
              source: 'composer_strict_confirm',
              sessionSuppressKey: 'compliance:repetitive-dispatch',
              repeatedCount: Number(repeatedCount + 1),
            })
            const ok = await requestAppConfirm({
              title: 'Confirm Repeated Dispatch',
              message: `${warningText}\n\nStrict compliance mode requires explicit confirmation once per session for repeated dispatch patterns.`,
              confirmLabel: 'Send Anyway',
              cancelLabel: 'Cancel Send',
              tone: 'warning',
            })
            if (!ok) {
              logComplianceEvent({
                noticeAction: 'skipped',
                noticeType: 'repetitive_dispatch_pattern',
                threadId: String(activeThreadId || ''),
                providerId: String(selectedProvider || ''),
                model: String(selectedModel || ''),
                summary: 'Repeated dispatch send cancelled by strict compliance confirmation.',
                source: 'composer_strict_confirm',
                sessionSuppressKey: 'compliance:repetitive-dispatch',
                repeatedCount: Number(repeatedCount + 1),
              })
              return
            }
            repetitiveStrictConfirmedRef.current.add(noticeKey)
            logComplianceEvent({
              noticeAction: 'acknowledged',
              noticeType: 'repetitive_dispatch_pattern',
              threadId: String(activeThreadId || ''),
              providerId: String(selectedProvider || ''),
              model: String(selectedModel || ''),
              summary: 'Repeated dispatch strict compliance confirmation acknowledged.',
              source: 'composer_strict_confirm',
              sessionSuppressKey: 'compliance:repetitive-dispatch',
              repeatedCount: Number(repeatedCount + 1),
            })
          }
        } else if (!repetitiveNoticeSeenRef.current.has(noticeKey)) {
          repetitiveNoticeSeenRef.current.add(noticeKey)
          pushNotice({
            type: 'warning',
            text: warningText,
            meta: {
              complianceNotice: true,
              sessionSuppressKey: 'compliance:repetitive-dispatch',
              noticeType: 'repetitive_dispatch_pattern',
              threadId: String(activeThreadId || ''),
              repeatedCount: Number(repeatedCount + 1),
            },
          })
        }
      }
    }

    setComposerDraftText('')
    setComposerBlocks(normalizeComposerBlocks([], {
      ensureTextSegment: false,
      ensureTrailingTextSegment: false,
    }))

    const handledAgentSelection = await sendOrchestratedAgentCommand(content, roleTargets)
    if (handledAgentSelection) {
      setPendingEditorDraftPreludes([])
      return
    }

    // /pipeline, /review and /council run in the turn before the model answers (required-command.mjs):
    // a normal turn, with the thread's instructions and tools, so it keeps the cached prefix.
    const pipelineCmd = parsePipelineCommand(content)
    const reviewCmd = pipelineCmd ? null : parseReviewCommand(content)
    const councilCmd = pipelineCmd || reviewCmd ? null : parseCouncilCommand(content)
    const requiredCommand = pipelineCmd?.action === 'execute'
      ? { kind: 'pipeline', pipelineId: pipelineCmd.pipelineId, context: pipelineCmd.context }
      : reviewCmd ? { kind: 'pipeline', pipelineId: 'comprehensive-code-review', context: reviewCmd.focus || '' }
        : councilCmd ? { kind: 'council', instruction: councilCmd.instruction } : null
    if (requiredCommand) {
      setPendingEditorDraftPreludes([])
      sendMessage(content, 'execute', { turnOptions: { requiredCommand } })
      return
    }

    const matchingEditorPreludeMessages = filterEligibleEditorPreludeEntries(
      pendingEditorDraftPreludes,
      rawComposerBlocks,
      rawComposerContent,
    )
      .map((entry) => buildHiddenPreludeHistoryMessage(entry.hiddenPrefix))
      .filter(Boolean)

    setPendingEditorDraftPreludes([])

    const handledCompactionCommand = await sendCompactionCommand(content, undefined, {
      hiddenPreludeMessages: matchingEditorPreludeMessages,
    })
    if (handledCompactionCommand) {
      return
    }

    sendMessage(content, undefined, { hiddenPreludeMessages: matchingEditorPreludeMessages })
  }, [
    activeThreadId,
    canSend,
    isStreaming,
    t,
    composerBlocksRef,
    composerDraftTextRef,
    composerRoleTargetsRef,
    attachedImagesRef,
    selectedProvider,
    selectedModel,
    selectedProviderManifest,
    fileAttachmentsEnabled,
    imageAttachmentsEnabled,
    acceptsFileAttachment,
    addAssistantPlaceholder, getChatState, markError, pushNotice, coreSettings, setAttachedImages,
    setComposerDraftText, setComposerBlocks, sendCompactionCommand, sendOrchestratedAgentCommand,
    dismissLocalCommandNotice, pendingEditorDraftPreludes, setPendingEditorDraftPreludes,
    sendMessage, sendDuringTurn, complianceMode, moaRoles, setComposerFromMarkdownText,
  ])

  const handleInsertDirectAgentTarget = useCallback(({ roles }) => {
    setComposerRoleTargets(normalizeComposerRoleTargets([...(composerRoleTargetsRef?.current || []), ...(roles || [])]))
    requestAnimationFrame(() => composerInputRef?.current?.focus?.())
  }, [setComposerRoleTargets, composerRoleTargetsRef, composerInputRef])

  const { handleEditMessage, handleRetryMessage } = useChatMessageActions({ activeThreadId, isStreaming, getChatState, sendMessage, t,
    composerBlocksRef, composerDraftTextRef, attachedImagesRef, setAttachedImages, setComposerFromMarkdownText,
    fileAttachmentsEnabled, imageAttachmentsEnabled, acceptsFileAttachment, selectedProvider, selectedModel, pushNotice,
  })
  const setAside = useComposerSetAside({ activeThreadId, composerDraftTextRef, composerBlocksRef, composerRoleTargetsRef, attachedImagesRef,
    pendingEditorDraftPreludes, setPendingEditorDraftPreludes, setComposerDraftText, setComposerBlocks, setAttachedImages })
  const focusInput = useCallback(() => { requestAnimationFrame(() => composerInputRef?.current?.focus?.()) }, [composerInputRef])
  const { handleArrowKey: handleHistoryKey, menu: promptHistory } = useComposerPromptHistory({ activeThreadId, getChatState,
    composerDraftTextRef, composerBlocksRef, composerRoleTargetsRef, attachedImagesRef, setComposerFromMarkdownText, setAttachedImages, setAside: setAside.setAside, focusInput })
  const handleKeyDown = useCallback((e, meta = {}) => {
    if (devPerfEnabled && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (keydownStartRef) keydownStartRef.current = performance.now()
    }

    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      void send()
      return
    }
    if (meta?.editorKind !== 'draft') return
    // A follow-up of only pasted chips or attachments queues too.
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && isStreaming
      && (String(composerDraftTextRef?.current || '').trim() || composerBlocksRef?.current?.length || attachedImagesRef?.current?.length)) {
      e.preventDefault()
      void send({ queue: true })
      return
    }
    if (handleHistoryKey(e)) return
    if (matchesShortcut('composer.history', e)) {
      e.preventDefault()
      promptHistory.open()
      return
    }
    // With nothing to put away or back, the key keeps its meaning elsewhere, as saving a file. Held down
    // it acts once, or the draft would come and go.
    if (matchesShortcut('composer.setAside', e) && (e.repeat || setAside.setAside() || setAside.putBack())) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send()
    }
  }, [devPerfEnabled, keydownStartRef, send, composerDraftTextRef, composerBlocksRef, attachedImagesRef, isStreaming, handleHistoryKey, promptHistory, setAside])

  const focusComposerInput = useCallback((event) => {
    const target = event?.target
    if (!(target instanceof HTMLElement)) return
    if (target.closest('button') || target.closest('textarea') || target.closest('input')) return
    event.preventDefault()
    composerInputRef?.current?.focus()
  }, [composerInputRef])

  return {
    clearComposerCommandError, dismissLocalCommandNotice,
    localCommandNotice: localCommandNotice?.threadId === activeThreadId ? localCommandNotice : null,
    composerCommandError: commandError?.threadId === activeThreadId && commandError?.draft === composerDraftTextRef?.current && commandError?.blocks === composerBlocksRef?.current ? commandError?.text || '' : '',
    handleComposerPaste,
    handleComposerDrop,
    handleComposerFilesSelected,
    sendMessage,
    sendCompactionCommand,
    send,
    sendDuringTurn, supportsTurnMessages, turnMessageQueue,
    handleEditMessage, handleRetryMessage,
    handleInsertDirectAgentTarget,
    handleKeyDown,
    promptHistory, setAside,
    focusComposerInput,
  }
}
