import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import AgentConversationView from '../agents/AgentConversationView.jsx'
import useSelectedAgentConversation from '../agents/use-selected-agent-conversation.mjs'
import ChatPanelComposerArea from './ChatPanelComposerArea.jsx'
import ChatPanelHeaderBar from './ChatPanelHeaderBar.jsx'
import { MemoChatPanelTimelineArea as ChatPanelTimelineArea } from './ChatPanelTimelineArea.jsx'
import { JumpToLatestIcon } from './ChatComposerIcons.jsx'
import ChatTextSelectionMenu from './ChatTextSelectionMenu.jsx'
import ReplyQuoteLayer from './ReplyQuoteLayer.jsx'
import { offerNoteToComposer } from './page-note-exchange.mjs'

const STYLE_CONTAIN = Object.freeze({ contain: 'style' })

export default function ChatPanelView(props) {
  const { t } = useRendererTranslation(['core'])
  const {
    handleEditMessage, handleRetryMessage,
    composerCommandError, clearComposerCommandError, localCommandNotice, dismissLocalCommandNotice, turnMessageQueue, promptHistory, setAside,
    workspaceRailEnabled, workspaceRailOpen, onOpenWorkspaceRail, workspaceRailActivitySummary,
    activeThreadId, activeThreadTitle, timelineLength,
    permissionMode, permissionModeChangePending,
    handlePermissionModeChange, activeThreadIsEmpty, activeThreadContextFallbackMode,
    actionsDisabled, handleCreateThread, timelineScrollRef, timelineFollowingRef, notices, dismissNotice,
    suppressNoticeForSession, handleNoticeAction,
    visibleTimelineLength, timelineLoadFailed, handleRetryTimelineLoad, streamingMessage,
    configuredProvidersCount, timelineBlocks, timelineBlockMeta,
    liveExecutionStreamEnabled, handleContinueInterruptedTurn, handleCompactThread, projectFolder,
    isStreaming, createThreadModalOpen,
    newThreadTitle, setNewThreadTitle, handleCreateThreadSubmit,
    handleCloseCreateThreadModal, renameThreadModalOpen, renameThreadTitle,
    setRenameThreadTitle, handleRenameThreadSubmit, handleCloseRenameThreadModal,
    bottomRef,
    writeConflictCards, showJumpToLatest, handleJumpToLatest,
    handleComposerPaste, handleComposerDrop,
    attachmentsEnabled, fileAttachmentsEnabled, imageAttachmentsEnabled,
    selectedProvider, selectedModel, modelCatalogVisibility,
    inlineCompletionEnabled, selectedModelMissing, loaded,
    refreshing, setSelectedProvider, setSelectedModel,
    pushNotice, contextMeterUsage,
    threads,
    handleThreadSelect, handleRenameThread, providers,
    handleOpenBackgroundJobs, commandPaletteEvent,
    composerInputRef, composerBlocks, composerBlocksSyncVersion,
    composerDraftText, composerRoleTargets, composerDraftSyncVersion, handleComposerDraftTextChange,
    syncComposerBlocks, handleKeyDown, composerPlaceholder,
    canSend, composerAgentRoles, composerAgentRolesLoading,
    loadComposerAgentRoles, handleInsertDirectAgentTarget, focusComposerInput,
    pendingQuestionUser, handleSubmitQuestionUserAnswer, handleSend,
    handleStopCurrentTurn, attachedImages, handleComposerFilesSelected,
    setAttachedImages, openAIProviderConfigured, activeProjectId,
    openAIKnowledgeBaseStateByAttachmentId, openAIKnowledgeBaseBusyAttachmentIds, handleAddAttachmentToOpenAIKnowledgeBase,
    activeThreadOrigin, originInspectionBusy, originInspectionError, handleInspectThreadOrigin, handlePlanLifecycleAction,
  } = props

  // The thread stays mounted behind the opened agent so its scroll position and draft survive.
  // React 19 treats inert as a boolean and drops an empty string; true keeps focus out of the hidden thread.
  const agentConversation = useSelectedAgentConversation()
  const agentOpen = agentConversation.active
  const behind = agentOpen ? { inert: true, 'aria-hidden': true } : null

  // Back returns focus to the agent's row. When no row can take it (its turn is folded, or the
  // view was restored at launch), focus stays in the chat instead of falling to the page.
  const agentWasOpenRef = React.useRef(agentOpen)
  React.useEffect(() => {
    const closed = agentWasOpenRef.current && !agentOpen
    agentWasOpenRef.current = agentOpen
    if (!closed) return undefined
    const timer = window.setTimeout(() => {
      const active = document.activeElement
      if (!active || active === document.body) composerInputRef?.current?.focus()
    }, 150)
    return () => window.clearTimeout(timer)
  }, [agentOpen, composerInputRef])

  // The files the running turn changed so far, counted above the composer.
  const liveTurnId = isStreaming ? String(streamingMessage?.streamMeta?.turnId || '') : ''
  const liveFileRows = liveTurnId
    ? timelineBlocks?.findLast?.((block) => String(block?.turnId || '') === liveTurnId && block.fileChanges?.length > 0)?.fileChanges || null
    : null

  // A pick made in the provider and model menus is remembered, so a new thread starts on that route.
  const handleExplicitProviderChange = React.useCallback((providerId) => setSelectedProvider(providerId, { explicit: true }), [setSelectedProvider])
  const handleExplicitModelChange = React.useCallback((modelId) => setSelectedModel(modelId, { explicit: true }), [setSelectedModel])
  const handleRemoveAttachedImage = React.useCallback(
    (id) => setAttachedImages((prev) => prev.filter((img) => img.id !== id)),
    [setAttachedImages],
  )

  const timelineRegionRef = React.useRef(null)
  const handleQuote = React.useCallback((quote) => {
    offerNoteToComposer(activeThreadId, quote)
    composerInputRef?.current?.focus()
  }, [activeThreadId, composerInputRef])

  return (
    <ChatTextSelectionMenu threadId={activeThreadId} onRevealComposer={agentOpen ? agentConversation.close : undefined}>
      <ChatPanelHeaderBar
        workspaceRailEnabled={workspaceRailEnabled}
        workspaceRailOpen={workspaceRailOpen}
        workspaceRailActivitySummary={workspaceRailActivitySummary}
        onOpenWorkspaceRail={onOpenWorkspaceRail}
        activeThreadId={activeThreadId}
        activeThreadTitle={activeThreadTitle}
        permissionMode={permissionMode}
        permissionModeChangePending={permissionModeChangePending}
        onPermissionModeChange={handlePermissionModeChange}
      />

      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        data-ui="chat-panel-content-layer"
      >
        {agentOpen ? null : <ReplyQuoteLayer key={activeThreadId} rootRef={timelineRegionRef} onQuote={handleQuote} />}
        <div
          ref={timelineRegionRef}
          className="relative min-h-0 flex-1"
          style={STYLE_CONTAIN}
          data-ui="chat-timeline-region"
          {...behind}
        >
          <ChatPanelTimelineArea
          key={activeThreadId || 'no-thread'}
          activeThreadId={activeThreadId}
          scrollContainerRef={timelineScrollRef}
          followingRef={timelineFollowingRef}
          notices={notices}
          visibleTimelineLength={visibleTimelineLength}
          timelineLoadFailed={timelineLoadFailed} onRetryTimelineLoad={handleRetryTimelineLoad}
          streamingMessage={streamingMessage}
          configuredProvidersCount={configuredProvidersCount}
          providersLoaded={loaded}
          timelineBlocks={timelineBlocks}
          timelineBlockMeta={timelineBlockMeta}
          liveExecutionEnabled={liveExecutionStreamEnabled}
          onContinueInterruptedTurn={handleContinueInterruptedTurn}
          onCompactThread={handleCompactThread}
          onEditMessage={handleEditMessage} onRetryMessage={handleRetryMessage}
          actionsDisabled={actionsDisabled}
          projectFolder={projectFolder}
          isStreaming={isStreaming}
          createThreadModalOpen={createThreadModalOpen}
          newThreadTitle={newThreadTitle}
          onNewThreadTitleChange={setNewThreadTitle}
          onCreateThreadSubmit={handleCreateThreadSubmit}
          onCloseCreateThreadModal={handleCloseCreateThreadModal}
          renameThreadModalOpen={renameThreadModalOpen}
          renameThreadTitle={renameThreadTitle}
          onRenameThreadTitleChange={setRenameThreadTitle}
          onRenameThreadSubmit={handleRenameThreadSubmit}
          onCloseRenameThreadModal={handleCloseRenameThreadModal}
          bottomRef={bottomRef}
          writeConflictCards={writeConflictCards}
          threadOrigin={activeThreadOrigin}
          originInspectionBusy={originInspectionBusy}
          originInspectionError={originInspectionError}
          onInspectThreadOrigin={handleInspectThreadOrigin}
          />

          {/* Messages dim as they reach the composer. Painted over them rather than masked: a mask turns off
              the system's subpixel text smoothing for the whole conversation. Stops short of the 10px scrollbar. */}
          <div aria-hidden="true" className="pointer-events-none absolute bottom-0 left-0 right-2.5 h-8 bg-gradient-to-t from-surface to-transparent" data-ui="chat-timeline-bottom-fade" />

          {/* Under the composer region (z-20), so menus opened from the composer cover it.
              Centred on the composer column. */}
          {showJumpToLatest && (
            <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 px-4">
              <div className="mx-auto flex w-full justify-center" style={{ maxWidth: 'var(--app-chat-composer-max-width)' }}>
                <button
                  type="button"
                  onClick={handleJumpToLatest}
                  className="pointer-events-auto inline-flex h-8 w-8 items-center justify-center rounded-full border border-surface-border bg-surface-panel text-text-secondary shadow-[0_4px_12px_rgb(var(--theme-shadow-rgb)_/_0.18)] transition-colors hover:border-border-hover hover:text-text-primary"
                  aria-label={t('core:commandPalette.commands.chat.jumpToLatest.title')}
                  title={t('core:commandPalette.commands.chat.jumpToLatest.title')}
                  data-ui="chat-jump-to-latest"
                >
                  <JumpToLatestIcon />
                </button>
              </div>
            </div>
          )}
        </div>

        <div
          className="relative z-20 shrink-0"
          style={STYLE_CONTAIN}
          data-ui="chat-composer-region"
          {...behind}
        >
          <ChatPanelComposerArea
              notices={notices}
              onDismissNotice={dismissNotice}
              onSuppressNoticeForSession={suppressNoticeForSession}
              onNoticeAction={handleNoticeAction}
              onComposerPaste={handleComposerPaste}
              onComposerDrop={handleComposerDrop}
              attachmentsEnabled={attachmentsEnabled}
              fileAttachmentsEnabled={fileAttachmentsEnabled}
              imageAttachmentsEnabled={imageAttachmentsEnabled}
              selectedProvider={selectedProvider}
              selectedModel={selectedModel}
              modelCatalogVisibility={modelCatalogVisibility}
              projectFolder={projectFolder}
              inlineCompletionEnabled={inlineCompletionEnabled}
              configuredProvidersCount={configuredProvidersCount}
              activeThreadId={activeThreadId}
              activeThreadIsEmpty={activeThreadIsEmpty}
              activeThreadContextFallbackMode={activeThreadContextFallbackMode}
              selectedModelMissing={selectedModelMissing}
              providers={providers}
              loaded={loaded}
              refreshing={refreshing}
              onProviderChange={handleExplicitProviderChange}
              onModelChange={handleExplicitModelChange}
              onComplianceNotice={pushNotice}
              contextUsage={contextMeterUsage}
              threads={threads}
              onThreadSelect={handleThreadSelect}
              onCreateThread={handleCreateThread}
              onRenameThread={handleRenameThread}
              onOpenBackgroundJobs={handleOpenBackgroundJobs}
              commandPaletteEvent={commandPaletteEvent}
              hasConversation={timelineLength > 0}
              composerInputRef={composerInputRef}
              composerBlocks={composerBlocks}
              composerBlocksSyncVersion={composerBlocksSyncVersion}
              composerDraftText={composerDraftText}
              composerRoleTargets={composerRoleTargets}
              composerCommandError={composerCommandError}
              onClearComposerCommandError={clearComposerCommandError}
              localCommandNotice={localCommandNotice} onDismissLocalCommandNotice={dismissLocalCommandNotice}
              turnMessageQueue={turnMessageQueue} promptHistory={promptHistory} setAside={setAside}
              composerDraftSyncVersion={composerDraftSyncVersion}
              onComposerDraftTextChange={handleComposerDraftTextChange}
              onComposerBlocksChange={syncComposerBlocks}
              onComposerKeyDown={handleKeyDown}
              composerPlaceholder={composerPlaceholder}
              disabled={!activeThreadId}
              isStreaming={isStreaming}
              liveTurnId={liveTurnId} liveFileRows={liveFileRows}
              canSend={canSend}
              agentQuickActionsEnabled={Boolean(activeThreadId)}
              directAgentRoles={composerAgentRoles}
              directAgentRolesLoading={composerAgentRolesLoading}
              onRefreshDirectAgentRoles={loadComposerAgentRoles}
              onInsertDirectAgentTarget={handleInsertDirectAgentTarget}
              onFocusComposer={focusComposerInput}
              pendingQuestionUser={pendingQuestionUser}
              onSubmitQuestionUserAnswer={handleSubmitQuestionUserAnswer}
              onSend={handleSend}
              onStop={handleStopCurrentTurn}
              attachedImages={attachedImages}
              onImagesAttached={handleComposerFilesSelected}
              onImageRemove={handleRemoveAttachedImage}
              openAIKnowledgeBaseEnabled={openAIProviderConfigured && !!activeProjectId}
              openAIKnowledgeBaseStateByAttachmentId={openAIKnowledgeBaseStateByAttachmentId}
              openAIKnowledgeBaseBusyAttachmentIds={openAIKnowledgeBaseBusyAttachmentIds}
              onAddToOpenAIKnowledgeBase={handleAddAttachmentToOpenAIKnowledgeBase}
              onPlanLifecycleAction={handlePlanLifecycleAction}
          />
        </div>

        {agentOpen ? <AgentConversationView conversation={agentConversation} /> : null}
      </div>
    </ChatTextSelectionMenu>
  )
}
