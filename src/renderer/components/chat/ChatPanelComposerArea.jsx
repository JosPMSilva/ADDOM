import { latestTurnOutputLimitReason } from '../../../common/chat/output-limit-stop.mjs'
import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { MemoChatComposer as ChatComposer } from './ChatComposer.jsx'
import ComposerLocalCommandNotice from './ComposerLocalCommandNotice.jsx'
import { MemoChatComposerControlRail as ChatComposerControlRail } from './ChatComposerControlRail.jsx'
import ConversationComposerFoundation, {
  ConversationComposerInputSurface,
} from './ConversationComposerFoundation.jsx'
import QuestionUserCard from './QuestionUserCard.jsx'
import PlanDirectionCard from './PlanDirectionCard.jsx'
import { ToolApprovalInlineCard } from '../ToolApprovalOverlay.jsx'
import { resolveQuestionUserCardDisabled } from './chat-panel-helpers.mjs'
import useChatStore from '../../store/useChatStore.js'
import { selectThreadSessionField } from '../../store/chat/thread-session-store-utils.mjs'
import useAppStore from '../../store/useAppStore.js'
import { resolveModelToolWarning } from './provider-model-selector-view-model.mjs'
import { useHasObservedToolUse } from '../../store/chat/observed-tool-models.mjs'
import ChatTurnMessageQueue from './ChatTurnMessageQueue.jsx'
import ChatHelperWakeNotice from './ChatHelperWakeNotice.jsx'
import ComposerHistoryMenu from './ComposerHistoryMenu.jsx'
import ComposerSetAside from './ComposerSetAside.jsx'
import ComposerTaskDock from './ComposerTaskDock.jsx'
import useThreadWaitingOnUser from './useThreadWaitingOnUser.js'
import ChatComposerSendButton from './ChatComposerSendButton.jsx'
import ProjectFolderMissingNotice from './ProjectFolderMissingNotice.jsx'
import { useEscapeStop } from './use-escape-stop.mjs'
import ComposerStatusLine from './ComposerStatusLine.jsx'
import ChatNoticeStack from './ChatNoticeStack.jsx'
import { resolveComposerStatus } from './composer-status.mjs'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import { selectFolderMissing, selectThreadNotLoaded } from '../../store/workspace-turn-gates.mjs'
import { findManagedPlanCompanionView, isPlanInProgress } from './chat-companion-plan.mjs'
import { shareThreadRead } from './thread-read-share.mjs'
import { planActionErrorText } from './document-companion-errors.mjs'
import { planDirectionAnswerNotes } from './plan-direction-card-state.mjs'

/** The plan when the direction card has something to show for it, else null. */
function cardPlan(plan = null) {
  return plan?.direction && ['awaiting_decision', 'drafting', 'ready_for_review'].includes(plan.lifecycle) ? plan : null
}

function ChatPanelComposerArea({
  liveTurnId = '',
  liveFileRows = null,
  onComposerPaste,
  onComposerDrop,
  notices = [],
  onDismissNotice,
  onSuppressNoticeForSession,
  onNoticeAction,
  attachmentsEnabled,
  fileAttachmentsEnabled,
  imageAttachmentsEnabled,
  selectedProvider,
  selectedModel,
  modelCatalogVisibility = null,
  projectFolder,
  inlineCompletionEnabled,
  configuredProvidersCount,
  activeThreadId,
  activeThreadIsEmpty = false,
  activeThreadContextFallbackMode = 'none',
  selectedModelMissing,
  providers,
  loaded,
  refreshing,
  onProviderChange,
  onModelChange,
  onComplianceNotice,
  contextUsage,
  threads,
  onThreadSelect,
  onCreateThread,
  onRenameThread,
  onOpenBackgroundJobs,
  commandPaletteEvent = null,
  timelineLength = 0,
  hasConversation: explicitHasConversation = undefined,
  composerInputRef,
  composerBlocks,
  composerBlocksSyncVersion,
  composerDraftText,
  composerRoleTargets,
  composerCommandError = '',
  onClearComposerCommandError,
  localCommandNotice = null,
  onDismissLocalCommandNotice,
  turnMessageQueue = null,
  promptHistory = null,
  setAside = null,
  composerDraftSyncVersion,
  onComposerDraftTextChange,
  onComposerBlocksChange,
  onComposerKeyDown,
  composerPlaceholder,
  disabled,
  isStreaming,
  canSend,
  agentQuickActionsEnabled,
  directAgentRoles,
  directAgentRolesLoading,
  onRefreshDirectAgentRoles,
  onInsertDirectAgentTarget,
  onFocusComposer,
  pendingQuestionUser = null,
  onSubmitQuestionUserAnswer = () => {},
  onSend,
  onStop,
  attachedImages,
  onImagesAttached,
  onImageRemove,
  openAIKnowledgeBaseEnabled = false,
  openAIKnowledgeBaseStateByAttachmentId = {},
  openAIKnowledgeBaseBusyAttachmentIds = [],
  onAddToOpenAIKnowledgeBase = () => { },
  onPlanLifecycleAction = () => {},
}) {
  const { t } = useRendererTranslation(['core'])
  const hasConversation = explicitHasConversation ?? (timelineLength > 0)
  const [agentMenuOpen, setAgentMenuOpen] = React.useState(false)
  const streamingSendTakesTurnMessages = turnMessageQueue?.supportsTurnMessages !== false
  const sendDisabled = disabled || !canSend
  // Escape in the composer stops a running turn on its second press: while the composer has text
  // the one button there is Send. An open picker or composer menu takes the Escape instead.
  const { armed: stopArmed, handleKeyDown: handleEscapeStop } = useEscapeStop({ active: Boolean(isStreaming), scopeKey: activeThreadId, onStop })
  const stopHint = stopArmed ? t('core:chat.turnMessages.escapeAgain', { defaultValue: 'Press Esc again to stop' }) : ''
  // The box keeps its own text while you type, so what it holds is read at the key press.
  const [stopPressedOverDraft, setStopPressedOverDraft] = React.useState(false)
  const handleComposerKeyDown = React.useCallback((event, meta) => {
    const blocked = Boolean(event.target?.closest?.('[data-ui="chat-composer-shell"]')?.querySelector?.('[aria-expanded="true"]'))
    if (handleEscapeStop(event, { blocked })) setStopPressedOverDraft(Boolean(String(event.target?.value || '').trim()))
    else onComposerKeyDown?.(event, meta)
  }, [handleEscapeStop, onComposerKeyDown])
  const trailingControls = React.useMemo(() => (
    <ChatComposerSendButton
      isStreaming={isStreaming}
      sendDisabled={sendDisabled}
      onSend={onSend}
      onStop={onStop}
      streamingSendTakesTurnMessages={streamingSendTakesTurnMessages}
      t={t}
    />
  ), [isStreaming, onSend, onStop, sendDisabled, streamingSendTakesTurnMessages, t])
  const [planDirectionError, setPlanDirectionError] = React.useState('')
  const turnWaitingOnUser = useThreadWaitingOnUser(activeThreadId)
  const pendingPlanDirection = useChatStore((state) => state.pendingPlanDirection)
  const [directionFeedbackOpen, setDirectionFeedbackOpen] = React.useState(false)
  // A string from one field of the thread, not the whole thread snapshot on every store update.
  const draftStopReason = useChatStore((state) => latestTurnOutputLimitReason(selectThreadSessionField(state, activeThreadId, 'liveExecution')))
  const setPendingPlanDirection = useChatStore((state) => state.setPendingPlanDirection)
  const chatMode = useChatStore((state) => state.chatMode)
  const toolUseObserved = useHasObservedToolUse(selectedProvider, selectedModel)
  // A thread still loading, or that failed to, takes no answer yet: answers start turns, as a send does.
  const threadNotLoaded = useWorkspaceStore(selectThreadNotLoaded)
  // The open plan reads its state again, so its actions, such as Implement, match the saved plan.
  const refreshOpenPlan = React.useCallback((planId) => {
    const app = useAppStore.getState()
    if (!findManagedPlanCompanionView(app.chatCompanionViews, activeThreadId, planId)) return
    void app.openDocumentCompanion?.({
      sourceKind: 'managed_plan', projectRoot: projectFolder, threadId: activeThreadId, planId, background: true,
    })
  }, [activeThreadId, projectFolder])
  // As in the plan view: when an action fails because the plan moved on, the card shows the saved plan and says so.
  const reportPlanDirectionError = React.useCallback(async (error, fallback) => {
    const fresh = await Promise.resolve(window?.addom?.documents?.readPlanState?.({ projectRoot: projectFolder, threadId: activeThreadId })).catch(() => null)
    const shown = selectThreadSessionField(useChatStore.getState(), activeThreadId, 'pendingPlanDirection')
    const moved = Boolean(fresh?.plan) && (fresh.plan.planId !== shown?.planId || fresh.plan.revision !== shown?.revision)
    if (moved) {
      setPendingPlanDirection(cardPlan(fresh.plan), { threadId: activeThreadId })
      if (fresh.plan.document) refreshOpenPlan(fresh.plan.planId)
    }
    setPlanDirectionError(moved ? t('core:companionDock.document.planChanged') : planActionErrorText(error, fallback))
  }, [activeThreadId, projectFolder, refreshOpenPlan, setPendingPlanDirection, t])
  const answerPlanDirection = React.useCallback(async (questionId, answer) => {
    const plan = pendingPlanDirection
    if (!plan?.planId || !projectFolder || !activeThreadId) return
    setPlanDirectionError('')
    try {
      const result = await window?.addom?.documents?.answerPlanDirection?.({
        projectRoot: projectFolder, threadId: activeThreadId, planId: plan.planId, questionId, answer,
        expectedRevision: plan.revision, expectedDirectionRevision: plan.direction?.revision,
      })
      if (!result?.plan) throw new Error(t('core:chat.planDirection.errors.answerSave'))
      setPendingPlanDirection(result.plan, { threadId: activeThreadId })
      if (result.action) {
        const started = onPlanLifecycleAction({
          ...result.action,
          kind: 'synthesize_direction',
          planId: result.plan.planId,
          expectedRevision: result.plan.revision,
          reviewNotes: planDirectionAnswerNotes(plan.direction, result.plan.direction),
        })
        if (!started) throw new Error(t('core:chat.planDirection.errors.answerSave'))
      }
    } catch (error) {
      await reportPlanDirectionError(error, t('core:chat.planDirection.errors.answerSave'))
    }
  }, [activeThreadId, onPlanLifecycleAction, pendingPlanDirection, projectFolder, reportPlanDirectionError, setPendingPlanDirection, t])
  const changePlanDirection = React.useCallback(async (feedback) => {
    const plan = pendingPlanDirection
    if (!plan?.planId || !projectFolder || !activeThreadId) return false
    setPlanDirectionError('')
    try {
      const result = await window?.addom?.documents?.changePlanDirection?.({
        projectRoot: projectFolder, threadId: activeThreadId, planId: plan.planId, feedback,
        expectedRevision: plan.revision, expectedDirectionRevision: plan.direction?.revision,
      })
      if (!result?.plan || !result?.action) throw new Error(t('core:chat.planDirection.errors.changeFailed'))
      setPendingPlanDirection(result.plan, { threadId: activeThreadId })
      refreshOpenPlan(result.plan.planId)
      const started = onPlanLifecycleAction({
        ...result.action,
        kind: 'synthesize_direction',
        planId: result.plan.planId,
        expectedRevision: result.plan.revision,
        // The thread keeps what was asked, as the user's own words.
        reviewNotes: [{ instruction: feedback }],
      })
      if (!started) throw new Error(t('core:chat.planDirection.errors.changeFailed'))
      return true
    } catch (error) {
      await reportPlanDirectionError(error, t('core:chat.planDirection.errors.changeFailed'))
      return false
    }
  }, [activeThreadId, onPlanLifecycleAction, pendingPlanDirection, projectFolder, refreshOpenPlan, reportPlanDirectionError, setPendingPlanDirection, t])
  const retryPlanDirection = React.useCallback(async () => {
    const plan = pendingPlanDirection
    if (!plan?.planId || !projectFolder || !activeThreadId) return
    setPlanDirectionError('')
    try {
      const result = await window?.addom?.documents?.retryPlanDirection?.({
        projectRoot: projectFolder, threadId: activeThreadId, planId: plan.planId,
        expectedRevision: plan.revision, expectedDirectionRevision: plan.direction?.revision,
      })
      if (!result?.plan || !result?.action) throw new Error(t('core:chat.planDirection.errors.retryFailed'))
      setPendingPlanDirection(result.plan, { threadId: activeThreadId })
      const started = onPlanLifecycleAction({
        ...result.action,
        kind: 'synthesize_direction',
        planId: result.plan.planId,
        expectedRevision: result.plan.revision,
      })
      if (!started) throw new Error(t('core:chat.planDirection.errors.retryFailed'))
    } catch (error) {
      await reportPlanDirectionError(error, t('core:chat.planDirection.errors.retryFailed'))
    }
  }, [activeThreadId, onPlanLifecycleAction, pendingPlanDirection, projectFolder, reportPlanDirectionError, setPendingPlanDirection, t])
  const keepCurrentPlan = React.useCallback(async () => {
    const plan = pendingPlanDirection
    if (!plan?.planId || !projectFolder || !activeThreadId) return
    setPlanDirectionError('')
    try {
      const result = await window?.addom?.documents?.keepCurrentPlan?.({
        projectRoot: projectFolder, threadId: activeThreadId, planId: plan.planId,
        expectedRevision: plan.revision, expectedDirectionRevision: plan.direction?.revision,
      })
      if (!result?.plan) throw new Error(t('core:chat.planDirection.errors.keepFailed'))
      setPendingPlanDirection(result.plan, { threadId: activeThreadId })
      refreshOpenPlan(plan.planId)
    } catch (error) {
      await reportPlanDirectionError(error, t('core:chat.planDirection.errors.keepFailed'))
    }
  }, [activeThreadId, pendingPlanDirection, projectFolder, refreshOpenPlan, reportPlanDirectionError, setPendingPlanDirection, t])
  const retryPlanDraft = React.useCallback(() => {
    const plan = pendingPlanDirection
    if (!plan?.planId || !plan?.direction?.revision) return
    setPlanDirectionError('')
    const started = onPlanLifecycleAction({
      kind: 'draft_plan',
      planId: plan.planId,
      expectedRevision: plan.revision,
      expectedDirectionRevision: plan.direction.revision,
    })
    if (!started) setPlanDirectionError(t('core:chat.planDirection.errors.profileUnavailable'))
  }, [onPlanLifecycleAction, pendingPlanDirection, t])
  const selectPlanProfile = React.useCallback(async (selectedProfile) => {
    const plan = pendingPlanDirection
    if (!plan?.planId || !projectFolder || !activeThreadId) return
    setPlanDirectionError('')
    try {
      const result = await window?.addom?.documents?.selectPlanAuthoringProfile?.({
        projectRoot: projectFolder, threadId: activeThreadId, planId: plan.planId, selectedProfile,
        expectedRevision: plan.revision, expectedDirectionRevision: plan.direction?.revision,
      })
      if (!result?.plan) throw new Error(t('core:chat.planDirection.errors.profileUnavailable'))
      setPendingPlanDirection(result.plan, { threadId: activeThreadId })
      const started = onPlanLifecycleAction({
        kind: 'draft_plan',
        planId: result.plan.planId,
        expectedRevision: result.plan.revision,
        expectedDirectionRevision: result.plan.direction?.revision,
      })
      if (!started) throw new Error(t('core:chat.planDirection.errors.profileUnavailable'))
    } catch (error) {
      await reportPlanDirectionError(error, t('core:chat.planDirection.errors.profileUnavailable'))
    }
  }, [activeThreadId, onPlanLifecycleAction, pendingPlanDirection, projectFolder, reportPlanDirectionError, setPendingPlanDirection, t])
  // The saved plan is read after the thread's history: that history can hold an older revision.
  React.useEffect(() => {
    if (!activeThreadId || !projectFolder || threadNotLoaded) return undefined
    let active = true
    void (async () => {
      try {
        const documentsApi = window?.addom?.documents
        const result = typeof documentsApi?.readPlanState === 'function'
          ? await shareThreadRead('plan-state', `${projectFolder}\n${activeThreadId}`, () => documentsApi.readPlanState({
            projectRoot: projectFolder,
            threadId: activeThreadId,
          }))
          : null
        const plan = result?.plan
        if (!active) return
        // A plan this folder no longer has, as after Locate moved the project, leaves no card behind.
        if (!plan?.planId) {
          setPendingPlanDirection(null, { threadId: activeThreadId })
          return
        }
        setPendingPlanDirection(cardPlan(plan), { threadId: activeThreadId })
        // The live plan-ready event opens a new plan itself; opening the thread shows it only while
        // it is under review or under way, never from the thread's replayed history.
        if (isPlanInProgress(plan)) {
          const app = useAppStore.getState()
          if (!findManagedPlanCompanionView(app.chatCompanionViews, plan.threadId, plan.planId)) {
            void app.openDocumentCompanion?.({
              sourceKind: 'managed_plan', projectRoot: projectFolder, threadId: plan.threadId, planId: plan.planId, background: true,
            })
          }
        }
      } catch {
        // A missing bridge or inactive stored plan must not interrupt the composer.
      }
    })()
    return () => { active = false }
  }, [activeThreadId, projectFolder, setPendingPlanDirection, threadNotLoaded])
  const attachButtonTitle = (
    fileAttachmentsEnabled && !imageAttachmentsEnabled
      ? t('core:chat.controlRail.attach.filesImagesDisabled', {
        defaultValue: 'Attach files (images disabled for this model)',
      })
      : (!fileAttachmentsEnabled && imageAttachmentsEnabled
        ? t('core:chat.controlRail.attach.images', { defaultValue: 'Attach images' })
        : t('core:chat.controlRail.attach.files', { defaultValue: 'Attach files' }))
  )
  const activeProjectId = useWorkspaceStore((state) => state.activeProjectId)
  const folderMissing = useWorkspaceStore(selectFolderMissing)
  const answersBlocked = folderMissing || threadNotLoaded
  const attachDisabled = !attachmentsEnabled || disabled
  const selectedProviderRow = providers.find((provider) => provider?.id === selectedProvider) || null
  const modelToolWarning = loaded ? resolveModelToolWarning(selectedProviderRow, selectedModel, chatMode, { toolUseObserved }) : ''
  const composerStatus = resolveComposerStatus({
    folderMissing,
    providersLoaded: loaded,
    configuredProvidersCount,
    hasConversation,
    selectedProvider,
    activeThreadId,
    selectedModelMissing,
    modelToolWarning,
    imagesDisabled: fileAttachmentsEnabled && !imageAttachmentsEnabled,
  })
  return (
    <ConversationComposerFoundation variant="root">
      <div
        className="shrink-0 px-4 pb-2 bg-transparent pointer-events-none"
        onPaste={onComposerPaste}
        onDrop={onComposerDrop}
        onDragOver={(e) => { if (attachmentsEnabled) e.preventDefault() }}
      >
        <div className="mx-auto w-full" style={{ maxWidth: 'var(--app-chat-composer-max-width)' }}>
      <div className="pointer-events-auto">
        <ChatNoticeStack notices={notices} onDismissNotice={onDismissNotice} onNoticeAction={onNoticeAction} onSuppressNoticeForSession={onSuppressNoticeForSession} />
      </div>
      <ComposerStatusLine status={composerStatus} />

      <div className="w-full pointer-events-auto">
        <ComposerLocalCommandNotice notice={localCommandNotice} onDismiss={onDismissLocalCommandNotice} />
        <ChatTurnMessageQueue queue={turnMessageQueue} waitingOnUser={turnWaitingOnUser} />
        <ChatHelperWakeNotice threadId={activeThreadId} isStreaming={isStreaming} />
        <ToolApprovalInlineCard threadId={activeThreadId} />
        {pendingQuestionUser && (
          <QuestionUserCard
            request={pendingQuestionUser}
            disabled={resolveQuestionUserCardDisabled({
              disabled: disabled || answersBlocked,
              isStreaming,
            })}
            onSubmitAnswer={onSubmitQuestionUserAnswer}
          />
        )}
        {pendingPlanDirection ? <PlanDirectionCard
          key={`${activeThreadId}:${pendingPlanDirection.planId}`}
          plan={pendingPlanDirection}
          draftStopReason={draftStopReason}
          disabled={disabled || isStreaming || answersBlocked}
          error={planDirectionError}
          onAnswer={answerPlanDirection}
          onCreatePlan={selectPlanProfile}
          onChangeDirection={changePlanDirection}
          onRetry={retryPlanDirection}
          onKeepPlan={keepCurrentPlan}
          onRetryDraft={retryPlanDraft}
          onOpenPlan={() => void useAppStore.getState().openDocumentCompanion?.({
            sourceKind: 'managed_plan', projectRoot: projectFolder, threadId: activeThreadId, planId: pendingPlanDirection.planId,
          })}
          onFeedbackOpenChange={setDirectionFeedbackOpen}
        /> : null}
        {/* The thread's task list and notes count, in the composer's column. */}
        <ComposerTaskDock threadId={activeThreadId || ''} projectFolder={projectFolder || ''} refreshKey={isStreaming ? 'running' : 'idle'} running={Boolean(isStreaming)} liveTurnId={liveTurnId} liveFileRows={liveFileRows} />
        {/* Composer card — fully rounded, glassmorphic background */}
        {/* While Change direction is open its box stands in for the composer (kept mounted, so the draft stays). */}
        {folderMissing ? <ProjectFolderMissingNotice projectId={activeProjectId} /> : null}
        <div className={folderMissing || (pendingPlanDirection && directionFeedbackOpen) ? 'hidden' : 'contents'}>
        <ComposerSetAside setAside={setAside} />
        <ConversationComposerInputSurface data-ui="chat-composer-stack-shell">
          <div className="relative"><ComposerHistoryMenu menu={promptHistory} /></div>
          {composerCommandError && <p id="chat-composer-command-error" role="alert" className="px-3 pt-2 text-xs text-danger" data-ui="composer-command-error">{composerCommandError}</p>}
          <ChatComposer
            composerCommandError={composerCommandError}
            onClearComposerCommandError={onClearComposerCommandError}
            composerInputRef={composerInputRef}
            composerBlocks={composerBlocks}
            composerBlocksSyncVersion={composerBlocksSyncVersion}
            composerDraftText={composerDraftText}
            composerRoleTargets={composerRoleTargets}
            composerDraftSyncVersion={composerDraftSyncVersion}
            onDraftTextChange={onComposerDraftTextChange}
            onBlocksChange={onComposerBlocksChange}
            onKeyDown={handleComposerKeyDown}
            placeholder={stopHint || composerPlaceholder}
            disabled={disabled}
            isStreaming={isStreaming}
            agentQuickActionsEnabled={agentQuickActionsEnabled}
            agentMenuOpen={agentMenuOpen}
            onAgentMenuOpenChange={setAgentMenuOpen}
            directAgentRoles={directAgentRoles}
            directAgentRolesLoading={directAgentRolesLoading}
            onRefreshDirectAgentRoles={onRefreshDirectAgentRoles}
            onInsertDirectAgentTarget={onInsertDirectAgentTarget}
            onFocusComposer={onFocusComposer}
            attachedImages={attachedImages}
            onImageRemove={onImageRemove}
            openAIKnowledgeBaseEnabled={openAIKnowledgeBaseEnabled}
            openAIKnowledgeBaseStateByAttachmentId={openAIKnowledgeBaseStateByAttachmentId}
            openAIKnowledgeBaseBusyAttachmentIds={openAIKnowledgeBaseBusyAttachmentIds}
            onAddToOpenAIKnowledgeBase={onAddToOpenAIKnowledgeBase}
            attachButtonTitle={attachButtonTitle}
            attachDisabled={attachDisabled}
            onAttachFiles={onImagesAttached}
            selectedProvider={selectedProvider}
            selectedModel={selectedModel}
            projectFolder={projectFolder}
            referenceScopeKey={activeThreadId}
            inlineCompletionEnabled={inlineCompletionEnabled}
            trailingControls={trailingControls}
          />
        </ConversationComposerInputSurface>
        </div>

        {/* Mode, model and effort, then agents, more actions and the context meter. */}
        <div className={folderMissing ? 'hidden' : 'contents'}>
        <ChatComposerControlRail
          providers={providers}
          loaded={loaded}
          refreshing={refreshing}
          selectedProvider={selectedProvider}
          selectedModel={selectedModel}
          modelCatalogVisibility={modelCatalogVisibility}
          hideModelsWithoutTools={chatMode === 'execute'}
          activeThreadId={activeThreadId}
          activeThreadIsEmpty={activeThreadIsEmpty}
          activeThreadContextFallbackMode={activeThreadContextFallbackMode}
          hasConversation={hasConversation}
          onComplianceNotice={onComplianceNotice}
          onProviderChange={onProviderChange}
          onModelChange={onModelChange}
          contextUsage={contextUsage}
          isStreaming={isStreaming}
          stopHint={stopHint}
          stopHintVisible={stopPressedOverDraft}
          agentQuickActionsEnabled={agentQuickActionsEnabled}
          agentMenuOpen={agentMenuOpen}
          onAgentMenuOpenChange={setAgentMenuOpen}
          threads={threads}
          onThreadSelect={onThreadSelect}
          onCreateThread={onCreateThread}
          onRenameThread={onRenameThread}
          onOpenBackgroundJobs={onOpenBackgroundJobs}
          commandPaletteEvent={commandPaletteEvent}
        />
        </div>
      </div>
      </div>
    </div>
    </ConversationComposerFoundation>
  )
}

// Memoized: it re-renders only when its props change (React memo, compared with Object.is).
export default React.memo(ChatPanelComposerArea)
