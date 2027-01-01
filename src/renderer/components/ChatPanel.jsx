import React, { useEffect, useRef, useCallback, useState, useMemo } from 'react'
import useChatStore from '../store/useChatStore.js'
import { useChatNoticeExpiry } from './chat/chat-notice-lifetime.mjs'
import useVaultStore from '../store/useVaultStore.js'
import useAppStore, { requestAppConfirm } from '../store/useAppStore.js'
import { CHAT_COMPANION_JOBS } from './chat/chat-companion-state.mjs'
import useWorkspaceStore from '../store/useWorkspaceStore.js'
import { selectFolderMissing, selectThreadLoadFailed } from '../store/workspace-turn-gates.mjs'
import { normalizePermissionMode } from '../../common/chat/permission-mode.mjs'
import { buildManagedPlanImplementationPrompt } from '../../common/chat/managed-plan-implementation-prompt.mjs'
import { terminatePlanAndAsk } from './chat/chat-plan-terminate.mjs'
import { countUsableProviders } from './chat/provider-model-selector-view-model.mjs'
import useThreadWaitingOnUser from './chat/useThreadWaitingOnUser.js'
import { savePermissionModeSelection } from './permission-mode-persistence.mjs'
import { confirmPermissionModeEscalation } from './permission-mode-escalation.mjs'
import WriteConflictCard from './chat/WriteConflictCard.jsx'
import { threadSessionHasLiveState } from '../store/chat/thread-session-store-utils.mjs'
import { useShallow } from 'zustand/react/shallow'
import {
  buildContextMeterUsage,
  buildTimelineBlocksWithMeta,
  createTimelineTurnIndexer,
  applyChatCommandPaletteEvent,
  resolveAttachmentCapabilityGates,
  submitQuestionUserAnswer,
} from './chat/chat-panel-helpers.mjs'
import { buildChatComposerPlaceholder } from './chat/chat-panel-composer-placeholder.mjs'
import { useChatPanelComposerActions } from './chat/use-chat-panel-composer-actions.mjs'
import { useChatPanelThreadActions } from './chat/use-chat-panel-thread-actions.mjs'
import { useChatPanelComposerDraftState } from './chat/use-chat-panel-composer-draft-state.mjs'
import { useChatPanelOpenAIKnowledgeBase } from './chat/use-chat-panel-openai-knowledge-base.mjs'
import { useChatPanelBottomAnchor } from './chat/use-chat-panel-bottom-anchor.mjs'
import { useChatPanelAgentRoles } from './chat/use-chat-panel-agent-roles.mjs'
import ChatPanelView from './chat/ChatPanelView.jsx'
import { useChatPanelAttachmentTextRuntime } from './chat/use-chat-panel-attachment-runtime.mjs'
import { useChatPanelAttachmentState } from './chat/use-chat-panel-attachment-state.mjs'
import { stopActiveChatTurn } from './chat/stop-active-chat-turn.js'
import { useChatPanelPerfDebug } from './chat/use-chat-panel-perf-debug.mjs'
import { useInterruptedTurnContinuation } from './chat/use-interrupted-turn-continuation.js'
import { useWorkspaceRailActivitySummary } from './workspace/use-workspace-rail-activity-summary.js'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { getWorkspaceThreadDisplayTitle } from './workspace/workspace-thread-display-title.mjs'
import { useThreadPromotionOrigin } from './chat/use-thread-promotion-origin.mjs'
import { useLocalProviderRefresh } from './chat/use-local-provider-refresh.mjs'
import useThreadPermissionMode from './chat/use-thread-permission-mode.mjs'

const EMPTY_LIVE_EXECUTION_TURNS = Object.freeze({})
export default function ChatPanel({
  workspaceRailEnabled = false,
  workspaceRailOpen = true,
  onOpenWorkspaceRail,
}) {
  const { t } = useRendererTranslation(['core'])
  const {
    messages,
    timeline,
    streamingId,
    selectedProvider,
    selectedModel,
    contextUsage,
    notices,
    addUserMessage,
    addAssistantPlaceholder,
    finalizeMessage,
    markError,
    clearToolActivity,
    setPendingContextPrefix,
    consumePendingContextPrefix,
    clearPendingQuestionUser,
    resolveWriteConflict,
    dismissWriteConflict,
    setConflictMergeProposal,
    dismissNotice,
    suppressNoticeForSession,
    setSelectedProvider,
    setSelectedModel,
  } = useChatStore(useShallow((s) => ({
    messages: s.messages,
    timeline: s.timeline,
    streamingId: s.streamingId,
    selectedProvider: s.selectedProvider,
    selectedModel: s.selectedModel,
    contextUsage: s.contextUsage,
    notices: s.notices,
    setChatMode: s.setChatMode,
    addUserMessage: s.addUserMessage,
    addAssistantPlaceholder: s.addAssistantPlaceholder,
    finalizeMessage: s.finalizeMessage,
    markError: s.markError,
    clearToolActivity: s.clearToolActivity,
    setPendingContextPrefix: s.setPendingContextPrefix,
    consumePendingContextPrefix: s.consumePendingContextPrefix,
    setPendingQuestionUser: s.setPendingQuestionUser,
    clearPendingQuestionUser: s.clearPendingQuestionUser,
    resolveWriteConflict: s.resolveWriteConflict,
    dismissWriteConflict: s.dismissWriteConflict,
    setConflictMergeProposal: s.setConflictMergeProposal,
    dismissNotice: s.dismissNotice,
    suppressNoticeForSession: s.suppressNoticeForSession,
    setSelectedProvider: s.setSelectedProvider,
    setSelectedModel: s.setSelectedModel,
  })))
  const pushNotice = useChatStore((s) => s.pushNotice)
  const pendingQuestionUser = useChatStore((s) => s.pendingQuestionUser)
  const writeConflicts = useChatStore((s) => s.writeConflicts)
  const { providers, loaded, refreshing } = useVaultStore(useShallow((s) => ({
    providers: s.providers,
    loaded: s.loaded,
    refreshing: s.refreshing,
  })))
  useLocalProviderRefresh(selectedProvider, selectedModel)
  const {
    projectFolder,
    activeProjectId,
    activeThreadId,
    pendingChatDraftInjection,
    pendingManagedPlanTurnRequest,
    queueChatDraftInjection,
    commandPaletteEvent,
    clearPendingChatDraftInjection,
    clearPendingManagedPlanTurnRequest,
    permissionMode: defaultPermissionMode,
    setPermissionMode,
    inlineCompletionEnabled,
    liveExecutionStreamEnabled,
    modelCatalogVisibility,
    attachmentTextExtractionEnabled,
  } = useAppStore(useShallow((s) => ({
    projectFolder: s.projectFolder,
    activeProjectId: s.activeProjectId,
    activeThreadId: s.activeThreadId,
    pendingChatDraftInjection: s.pendingChatDraftInjection,
    pendingManagedPlanTurnRequest: s.pendingManagedPlanTurnRequest,
    queueChatDraftInjection: s.queueChatDraftInjection,
    commandPaletteEvent: s.commandPaletteEvent,
    clearPendingChatDraftInjection: s.clearPendingChatDraftInjection,
    clearPendingManagedPlanTurnRequest: s.clearPendingManagedPlanTurnRequest,
    permissionMode: s.permissionMode,
    setPermissionMode: s.setPermissionMode,
    inlineCompletionEnabled: s.inlineCompletionEnabled,

    liveExecutionStreamEnabled: s.liveExecutionStreamEnabled,
    modelCatalogVisibility: s.modelCatalogVisibility,
    attachmentTextExtractionEnabled: s.attachmentTextExtractionEnabled,
  })))
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const workspaceRailActivitySummary = useWorkspaceRailActivitySummary(workspaceRailEnabled)

  const {
    threads,
    setActiveThread,
    createThread,
    autoTitleThread,
    renameCurrentThread,
    deleteCurrentThread,
  } = useWorkspaceStore(useShallow((s) => ({
    threads: s.threads,
    setActiveThread: s.setActiveThread,
    createThread: s.createThread,
    autoTitleThread: s.autoTitleThread,
    renameCurrentThread: s.renameCurrentThread,
    deleteCurrentThread: s.deleteCurrentThread,
  })))
  // A project whose folder is gone takes no new turns: no send, retry, edit or continue.
  const folderMissing = useWorkspaceStore(selectFolderMissing)
  const timelineLoading = useWorkspaceStore((s) => s.loadingTimeline)
  const timelineLoadFailed = useWorkspaceStore(selectThreadLoadFailed)
  const turnsBlocked = folderMissing || timelineLoading || timelineLoadFailed

  const { attachedImages, attachedImagesRef, setAttachedImages } = useChatPanelAttachmentState({ activeProjectId, activeThreadId })
  const [attachmentTextExtractionRuntimeReady, setAttachmentTextExtractionRuntimeReady] = useState(false)
  const [permissionModeChangePending, setPermissionModeChangePending] = useState(false)
  const { permissionMode, saveThreadPermissionMode } = useThreadPermissionMode({ threadId: activeThreadId, defaultMode: defaultPermissionMode })
  const [indexTimelineTurns] = useState(createTimelineTurnIndexer)
  const [createThreadModalOpen, setCreateThreadModalOpen] = useState(false)
  const [newThreadTitle, setNewThreadTitle] = useState('')
  const [renameThreadModalOpen, setRenameThreadModalOpen] = useState(false)
  const [renameThreadTitle, setRenameThreadTitle] = useState('')

  const bottomRef = useRef(null)
  const composerInputRef = useRef(null)
  const timelineScrollRef = useRef(null)
  const handledCommandPaletteEventIdRef = useRef('')

  const {
    composerDraftText,
    composerRoleTargets, composerRoleTargetsRef, setComposerRoleTargets,
    composerDraftSyncVersion,
    composerBlocksSyncVersion,
    setComposerDraftText,
    composerBlocks,
    setComposerBlocks,
    pendingEditorDraftPreludes,
    setPendingEditorDraftPreludes,
    composerDraftTextRef,
    composerBlocksRef,
    focusComposerDraftInput,
    syncComposerBlocks,
    setComposerFromMarkdownText,
    handleComposerDraftTextChange,
    autoSendRequest,
    setAutoSendRequest,
    hasComposerContent,
    isDirectAgentDraft,
  } = useChatPanelComposerDraftState({
    activeThreadId,
    pendingChatDraftInjection,
    clearPendingChatDraftInjection,
    setPendingContextPrefix,
    composerInputRef,
  })

  const {
    openAIProviderConfigured,
    openAIKnowledgeBaseBusyAttachmentIds,
    openAIKnowledgeBaseStateByAttachmentId,
    handleAddAttachmentToOpenAIKnowledgeBase,
  } = useChatPanelOpenAIKnowledgeBase({
    providers,
    activeProjectId,
    activeThreadId,
    pushNotice,
  })

  const streamingMessage = useMemo(
    () => messages.find((m) => m.id === streamingId && m.role === 'assistant') || null,
    [messages, streamingId],
  )
  const {
    activeThread,
    activeThreadOrigin,
    originInspectionBusy,
    originInspectionError,
    handleInspectThreadOrigin,
  } = useThreadPromotionOrigin({ threads, activeThreadId, setActiveThread, t })
  const activeThreadIsEmpty = !!activeThreadId && timeline.length === 0
  const activeThreadHasConversationMessages = useMemo(
    () => messages.some((message) => {
      const role = String(message?.role || '').trim()
      return role === 'user' || role === 'assistant'
    }),
    [messages],
  )
  const activeThreadHasCompletedAssistantTurn = useMemo(
    () => messages.some((message) => {
      const role = String(message?.role || '').trim()
      if (role !== 'assistant') return false
      return String(message?.status || '').trim() !== 'streaming'
    }),
    [messages],
  )
  const activeThreadContextFallbackMode = useMemo(() => {
    if (!activeThreadId) return 'none'
    if (activeThreadIsEmpty) return 'empty_thread'
    if (!activeThreadHasCompletedAssistantTurn) return 'initial_turn'
    return 'none'
  }, [activeThreadHasCompletedAssistantTurn, activeThreadId, activeThreadIsEmpty])
  const activeThreadIsContextEmpty = !!activeThreadId && !activeThreadHasConversationMessages
  const unresolvedConflicts = useMemo(
    () => (Array.isArray(writeConflicts) ? writeConflicts : []).filter((c) => !c.resolved),
    [writeConflicts],
  )
  const visibleTimeline = useMemo(() => timeline, [timeline])
  const visibleTimelineLength = visibleTimeline.length
  const timelineTurnIndex = useMemo(() => indexTimelineTurns(visibleTimeline), [indexTimelineTurns, visibleTimeline])
  const { timelineBlocks, timelineBlockMeta } = useMemo(() => {
    const { blocks, meta } = buildTimelineBlocksWithMeta(visibleTimeline, { turnIndex: timelineTurnIndex })
    return {
      timelineBlocks: blocks,
      timelineBlockMeta: meta,
    }
  }, [visibleTimeline, timelineTurnIndex])

  const timelineFollowingRef = useRef(true)
  const { showJumpToLatest, handleJumpToLatest } = useChatPanelBottomAnchor({
    activeThreadId,
    timeline,
    messages,
    streamingId,
    timelineScrollRef,
    followingRef: timelineFollowingRef,
  })

  useChatNoticeExpiry(notices, dismissNotice)

  const {
    composerAgentRoles,
    composerAgentRolesLoading,
    loadComposerAgentRoles,
  } = useChatPanelAgentRoles()

  const { devPerfEnabled, keydownStartRef } = useChatPanelPerfDebug({ composerDraftText })

  const {
    handleThreadSelect,
    handleCreateThread,
    handleCreateThreadSubmit,
    handleRenameThread,
    handleRenameThreadSubmit,
    openDeleteThreadModal,
  } = useChatPanelThreadActions({
    activeThreadId,
    activeThread,
    setActiveThread,
    createThread,
    renameCurrentThread,
    deleteCurrentThread,
    clearToolActivity,
    setCreateThreadModalOpen,
    setNewThreadTitle,
    newThreadTitle,
    setRenameThreadModalOpen,
    setRenameThreadTitle,
    renameThreadTitle,
  })

  const getComposerRevision = useCallback(
    () => JSON.stringify([composerBlocksRef.current, composerDraftTextRef.current, composerRoleTargetsRef.current]),
    [composerBlocksRef, composerDraftTextRef, composerRoleTargetsRef],
  )
  const handleContinueInterruptedTurn = useInterruptedTurnContinuation({
    activeThreadId,
    activeProjectId,
    clearPendingChatDraftInjection,
    getComposerRevision,
    continuationText: t('core:executionStream.actions.continueDraft', {
      defaultValue: 'Continue from the saved context.',
    }),
    queueChatDraftInjection,
    setActiveThread,
  })

  const configuredProvidersCount = useMemo(
    () => countUsableProviders(providers),
    [providers],
  )
  // A boolean, so a streamed event that leaves it unchanged does not re-render the panel.
  const isStreaming = useChatStore((s) => threadSessionHasLiveState({
    streamingId: s.streamingId,
    messages: s.messages,
    liveExecution: { turnsById: s.liveExecution?.turnsById || EMPTY_LIVE_EXECUTION_TURNS },
  }))
  const canSend = !!activeThreadId
    && !turnsBlocked
    && (hasComposerContent || attachedImages.length > 0)
    && (
      !!selectedProvider
      || isDirectAgentDraft
    )
  const activeProviderManifest = useMemo(
    () => providers.find((p) => p.id === selectedProvider) || null,
    [providers, selectedProvider],
  )
  const activeModelManifest = useMemo(
    () => activeProviderManifest?.models?.find((m) => m.id === selectedModel) || null,
    [activeProviderManifest, selectedModel],
  )
  const selectedModelMissing = !!selectedProvider && !!selectedModel && !!activeProviderManifest && !activeModelManifest
  const selectedProviderAuthMethod = String(activeProviderManifest?.authMethod || '').trim().toLowerCase()
  const contextMeterUsage = useMemo(
    () => buildContextMeterUsage(contextUsage, activeModelManifest, {
      selectedProviderId: selectedProvider,
      selectedModelId: selectedModel,
      selectedAuthMethod: selectedProviderAuthMethod,
      threadIsEmpty: activeThreadIsContextEmpty,
    }),
    [
      activeThreadIsContextEmpty,
      activeModelManifest,
      contextUsage,
      selectedProvider,
      selectedModel,
      selectedProviderAuthMethod,
    ],
  )
  const writeConflictCards = useMemo(() => (
    unresolvedConflicts.length > 0 ? (
      <div className="space-y-3">
        {unresolvedConflicts.map((conflict) => (
          <WriteConflictCard
            key={conflict.id}
            conflict={conflict}
            projectFolder={projectFolder}
            providerId={selectedProvider}
            model={selectedModel}
            onResolve={resolveWriteConflict}
            onDismiss={dismissWriteConflict}
            onSetMergeProposal={setConflictMergeProposal}
          />
        ))}
      </div>
    ) : null
  ), [
    dismissWriteConflict,
    projectFolder,
    resolveWriteConflict,
    selectedModel,
    selectedProvider,
    setConflictMergeProposal,
    unresolvedConflicts,
  ])

  const attachmentCapability = useMemo(() => resolveAttachmentCapabilityGates({
    providerId: selectedProvider,
    modelManifest: activeModelManifest,
    attachmentTextExtractionEnabled,
    attachmentTextExtractionRuntimeReady,
  }), [
    selectedProvider,
    activeModelManifest,
    attachmentTextExtractionEnabled,
    attachmentTextExtractionRuntimeReady,
  ])
  const {
    nativeFileAttachmentsEnabled,
    fileAttachmentsEnabled,
    imageAttachmentsEnabled,
    attachmentsEnabled,
    acceptsFileAttachment,
  } = attachmentCapability

  useChatPanelAttachmentTextRuntime({
    attachmentTextExtractionEnabled, selectedProvider, selectedModel,
    nativeFileAttachmentsEnabled, setAttachmentTextExtractionRuntimeReady,
  })

  const getActiveThreadChatState = useCallback(
    () => useChatStore.getState().getThreadState(activeThreadId),
    [activeThreadId],
  )

  const {
    handleComposerPaste,
    handleComposerDrop,
    handleComposerFilesSelected,
    sendMessage,
    sendCompactionCommand,
    send, turnMessageQueue,
    handleEditMessage, handleRetryMessage,
    composerCommandError, clearComposerCommandError, localCommandNotice, dismissLocalCommandNotice,
    handleInsertDirectAgentTarget,
    handleKeyDown, promptHistory, setAside,
    focusComposerInput,
  } = useChatPanelComposerActions({
    fileAttachmentsEnabled,
    imageAttachmentsEnabled,
    acceptsFileAttachment,
    isStreaming,
    canSend,
    turnsBlocked,
    selectedProvider,
    selectedModel,
    selectedProviderManifest: activeProviderManifest,
    projectFolder,
    activeProjectId,
    activeThreadId,
    attachedImagesRef,
    setAttachedImages,
    consumePendingContextPrefix,
    addUserMessage,
    addAssistantPlaceholder,
    finalizeMessage,
    markError,
    getChatState: getActiveThreadChatState,
    autoTitleThread,
    pendingEditorDraftPreludes,
    setPendingEditorDraftPreludes,
    pushNotice,
    composerBlocksRef,
    composerDraftTextRef,
    setComposerDraftText,
    composerRoleTargetsRef, setComposerRoleTargets,
    setComposerBlocks,
    setComposerFromMarkdownText,
    composerInputRef,
    devPerfEnabled,
    keydownStartRef,
  })

  const handleNoticeAction = useCallback((notice) => {
    const action = notice?.meta?.action && typeof notice.meta.action === 'object'
      ? notice.meta.action
      : null
    const actionType = String(action?.type || '').trim().toLowerCase()
    if (actionType === 'open_settings_target') {
      const payload = action?.payload && typeof action.payload === 'object' ? action.payload : {}
      openSettingsTarget(payload)
      if (notice?.id) dismissNotice(notice.id)
    }
  }, [dismissNotice, openSettingsTarget])

  const handlePermissionModeChange = useCallback(async (nextMode, { reason = '' } = {}) => {
    if (permissionModeChangePending) return
    const normalizedMode = normalizePermissionMode(nextMode)
    if (normalizedMode === permissionMode) return

    setPermissionModeChangePending(true)
    try {
      const allowed = await confirmPermissionModeEscalation({
        nextMode: normalizedMode,
        currentMode: permissionMode,
        confirm: requestAppConfirm,
        t,
        reason,
      })
      if (!allowed) return
      // The picker sets the open thread's mode; with no thread open it sets the default.
      const result = activeThreadId
        ? await saveThreadPermissionMode(normalizedMode).then(
          (saved) => ({ status: saved ? 'saved' : 'failed' }),
          () => ({ status: 'failed' }),
        )
        : await savePermissionModeSelection({
          nextMode: normalizedMode,
          currentPermissionMode: permissionMode,
          settingsApi: window?.addom?.settings ?? null,
        })
      if (!activeThreadId) setPermissionMode(result.permissionMode)
      if (result.status === 'failed') {
        pushNotice({
          type: 'warning',
          text: 'Could not save permission mode. Restored the last saved value.',
          threadId: activeThreadId,
        })
      }
    } finally {
      setPermissionModeChangePending(false)
    }
  }, [activeThreadId, permissionMode, permissionModeChangePending, pushNotice, saveThreadPermissionMode, setPermissionMode, t])

  const handleOpenBackgroundJobs = useCallback(() => {
    useAppStore.getState().setActiveChatCompanion(CHAT_COMPANION_JOBS)
  }, [])

  const handleSubmitQuestionUserAnswer = useCallback(async (answer) => {
    await submitQuestionUserAnswer({
      request: pendingQuestionUser,
      answer,
      activeThreadId,
      sendMessage,
      clearPendingQuestionUser,
    })
  }, [
    activeThreadId,
    clearPendingQuestionUser,
    pendingQuestionUser,
    sendMessage,
  ])

  const handleCloseCreateThreadModal = useCallback(() => {
    setCreateThreadModalOpen(false)
  }, [])

  const handleCloseRenameThreadModal = useCallback(() => {
    setRenameThreadModalOpen(false)
  }, [])

  const handleStopCurrentTurn = useCallback(() => stopActiveChatTurn(), [])

  const handleSend = useCallback(() => {
    void send()
  }, [send])

  // A task started from the home page sends once its text is in this thread's composer.
  // If anything stands in the way, the text simply stays in the composer.
  useEffect(() => {
    const request = autoSendRequest
    if (!request) return
    if (request.threadId !== activeThreadId || isStreaming || folderMissing) {
      setAutoSendRequest(null)
      return
    }
    if (!canSend || String(composerDraftText || '').trim() !== request.text) return
    setAutoSendRequest(null)
    handleSend()
  }, [activeThreadId, autoSendRequest, canSend, composerDraftText, folderMissing, handleSend, isStreaming, setAutoSendRequest])

  const handlePlanLifecycleAction = useCallback((planAction) => sendMessage(
    'Internal Plan lifecycle action',
    'plan',
    {
      echoUser: false,
      omitTurnHistoryMessage: true,
      currentUserMessage: '',
      turnOptions: { planAction, timelineAction: planAction.kind },
    },
  ), [sendMessage])

  // Terminate plan stops the running turn first; the request waits until the turn has settled.
  const terminateStopRequestRef = useRef('')
  useEffect(() => {
    const request = pendingManagedPlanTurnRequest
    if (!request || request.threadId !== activeThreadId) return
    if (isStreaming) {
      if (request.kind === 'terminate_plan' && terminateStopRequestRef.current !== request.id) {
        terminateStopRequestRef.current = request.id
        handleStopCurrentTurn()
      }
      return
    }
    // A project whose folder is gone takes no turn: the request is dropped, and the mode stays.
    if (folderMissing) {
      clearPendingManagedPlanTurnRequest(request.id)
      return
    }
    // A thread still loading (or that failed to) takes no turn yet: the request waits, and so does the mode.
    if (timelineLoading || timelineLoadFailed) return
    let started = false
    if (request.kind === 'terminate_plan') {
      clearPendingManagedPlanTurnRequest(request.id)
      void terminatePlanAndAsk(request, { sendMessage, useAppStore, useChatStore })
      return
    }
    if (request.kind === 'revise_plan' && request.planAction) {
      useChatStore.getState().setChatMode('plan')
      started = handlePlanLifecycleAction(request.planAction)
    } else if (request.kind === 'implement_plan' && request.handoff && request.content) {
      useChatStore.getState().setChatMode('execute')
      started = sendMessage(buildManagedPlanImplementationPrompt(request), 'execute', {
        echoUser: false,
        currentUserMessage: '',
        turnOptions: { timelineAction: 'implement_plan' },
      })
    }
    if (started) clearPendingManagedPlanTurnRequest(request.id)
  }, [
    activeThreadId,
    clearPendingManagedPlanTurnRequest,
    folderMissing,
    handlePlanLifecycleAction,
    handleStopCurrentTurn,
    isStreaming,
    pendingManagedPlanTurnRequest,
    sendMessage,
    timelineLoadFailed,
    timelineLoading,
  ])

  useEffect(() => {
    applyChatCommandPaletteEvent({
      event: commandPaletteEvent,
      handledEventIdRef: handledCommandPaletteEventIdRef,
      focusComposerDraftInput,
      handleJumpToLatest,
      handleCreateThread,
      handleRenameThread,
      openDeleteThreadModal,
    })
  }, [
    commandPaletteEvent,
    focusComposerDraftInput,
    handleJumpToLatest,
    handleCreateThread,
    handleRenameThread,
    openDeleteThreadModal,
  ])

  const actionsDisabled = isStreaming || turnsBlocked
  const handleRetryTimelineLoad = useCallback(() => useWorkspaceStore.getState().loadTimeline(activeThreadId), [activeThreadId])
  const handleCompactThread = useCallback(() => {
    if (actionsDisabled) return false
    return sendCompactionCommand('/compact', undefined, { preserveComposerContext: true })
  }, [actionsDisabled, sendCompactionCommand])
  const turnWaitingOnUser = useThreadWaitingOnUser(activeThreadId)
  const composerPlaceholder = buildChatComposerPlaceholder({
    selectedProvider,
    activeThreadId,
    isStreaming, takesTurnMessages: turnMessageQueue?.supportsTurnMessages !== false, waitingOnUser: turnWaitingOnUser,
  })

  const viewProps = {
    composerCommandError, clearComposerCommandError, localCommandNotice, dismissLocalCommandNotice,
    handleEditMessage, handleRetryMessage,
    workspaceRailEnabled, workspaceRailOpen, onOpenWorkspaceRail, workspaceRailActivitySummary,
    activeThreadTitle: activeThread ? getWorkspaceThreadDisplayTitle(activeThread, t) : '', timelineLength: timeline.length,
    activeThreadOrigin, originInspectionBusy, originInspectionError, handleInspectThreadOrigin,
    activeThreadId, permissionMode, permissionModeChangePending, handlePermissionModeChange, activeThreadIsEmpty, activeThreadContextFallbackMode, actionsDisabled,
    handleCreateThread, timelineScrollRef, timelineFollowingRef, notices, dismissNotice, suppressNoticeForSession, handleNoticeAction,
    visibleTimelineLength, timelineLoadFailed, handleRetryTimelineLoad, streamingMessage, configuredProvidersCount, timelineBlocks, timelineBlockMeta, liveExecutionStreamEnabled, handleContinueInterruptedTurn: turnsBlocked ? null : handleContinueInterruptedTurn, handleCompactThread, projectFolder,
    isStreaming, createThreadModalOpen, newThreadTitle,
    setNewThreadTitle, handleCreateThreadSubmit, handleCloseCreateThreadModal, renameThreadModalOpen, renameThreadTitle, setRenameThreadTitle, handleRenameThreadSubmit, handleCloseRenameThreadModal,
    bottomRef, writeConflictCards, showJumpToLatest, handleJumpToLatest, handleComposerPaste, handleComposerDrop,
    attachmentsEnabled, fileAttachmentsEnabled, imageAttachmentsEnabled, selectedProvider, selectedModel, modelCatalogVisibility, inlineCompletionEnabled, selectedModelMissing, loaded, refreshing,
    setSelectedProvider, setSelectedModel, pushNotice, contextMeterUsage, threads, handleThreadSelect, handleRenameThread, providers,
    handleOpenBackgroundJobs, commandPaletteEvent, composerInputRef, composerBlocks, composerBlocksSyncVersion, composerDraftText, composerRoleTargets, composerDraftSyncVersion, handleComposerDraftTextChange,
    syncComposerBlocks, handleKeyDown, composerPlaceholder, canSend, composerAgentRoles, composerAgentRolesLoading, loadComposerAgentRoles, handleInsertDirectAgentTarget, focusComposerInput, pendingQuestionUser,
    handleSubmitQuestionUserAnswer, handleSend, handleStopCurrentTurn, attachedImages, handleComposerFilesSelected, setAttachedImages, openAIProviderConfigured, activeProjectId, openAIKnowledgeBaseStateByAttachmentId, openAIKnowledgeBaseBusyAttachmentIds,
    handleAddAttachmentToOpenAIKnowledgeBase, handlePlanLifecycleAction, turnMessageQueue, promptHistory, setAside,
  }

  return <ChatPanelView {...viewProps} />
}
