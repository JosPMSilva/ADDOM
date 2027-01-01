import React from 'react'
import { useShallow } from 'zustand/react/shallow'
import useChatStore from '../../store/useChatStore.js'
import ChatNoticeText from './ChatNoticeText.jsx'
import LiveExecutionStreamBlock from './LiveExecutionStreamBlock.jsx'
import EmptyState from './EmptyState.jsx'
import ThreadLoadError from './ThreadLoadError.jsx'
import { MemoToolActivityLine } from './ToolActivityLine.jsx'
import TurnRunbook from './TurnRunbook.jsx'
import TurnChangesLink from './TurnChangesLink.jsx'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import { summarizeTurnFileChanges } from './turn-file-changes.mjs'
import { MemoTimelineMessageTurn, MemoTimelineRunbookStream } from './TimelineTurnBlocks.jsx'
import ThreadPromotionOriginNote from './ThreadPromotionOriginNote.jsx'
import UserActionMarker from './UserActionMarker.jsx'
import { buildTimelineRenderState } from './chat-panel-timeline-render-state.mjs'
import { hasVisibleMessageContent } from './message-content-visibility.mjs'
import useTimelineVirtualization from './use-timeline-virtualization.jsx'
import { resolveTimelineMessageBlocks } from './stable-timeline-message-blocks.mjs'
import { replyEndedUnfinished, resolveLatestTurnRetry, resolveMessageRetry } from './chat-message-actions.mjs'
import { LatestTurnIdContext, TurnOpeningReasonContext } from './latest-turn-context.mjs'
import { timelineActionStartedByAddom } from '../../../common/chat/timeline-user-action.mjs'
import { withRequestImageNoticeBlocks } from './request-image-notice-copy.mjs'
import ScrollTopFade from '../ui/ScrollTopFade.jsx'
import { getTimelineBlockTurnId, runbookTucksBelow } from './timeline-block-turn.mjs'

const ChatThreadModalsLazy = React.lazy(() => import('./ChatThreadModals.jsx'))

function isAssistantMessageBlock(block = null) {
  return block?.kind === 'entry'
    && block?.entry?.kind === 'message'
    && String(block?.entry?.message?.role || '').trim() === 'assistant'
}

function joinsTurnHeaderDock(runbookBlock = null, messageBlock = null) {
  // The assistant's TurnShell takes the runbook of its own turn, with or without file changes. A
  // thread that holds only activity and no execution turns shows TurnRunbook in its own lane.
  if (runbookBlock?.kind !== 'runbook' || !isAssistantMessageBlock(messageBlock)) return false
  const runbookTurnId = getTimelineBlockTurnId(runbookBlock)
  return !!runbookTurnId && runbookTurnId === getTimelineBlockTurnId(messageBlock)
}

const NO_TURNS = Object.freeze({})
const NO_ROWS = Object.freeze([])

function liveTurnShapeOf(turnsById = null) {
  const shape = {}
  for (const [turnId, turn] of Object.entries(turnsById || {})) {
    shape[turnId] = `${String(turn?.status || '')}\u0000${String(turn?.threadId || '')}`
  }
  return shape
}

function isActiveStreamingMessage(message = null) {
  return String(message?.status || '').trim().toLowerCase() === 'streaming'
}

function buildPendingStreamingTurn(streamingMessage = null, liveTurn = null) {
  if (liveTurn) return liveTurn
  if (!streamingMessage || typeof streamingMessage !== 'object') return null
  const messageId = String(streamingMessage?.id || '').trim()
  const turnId = String(streamingMessage?.streamMeta?.turnId || '').trim() || (messageId ? `pending:${messageId}` : '')
  if (!turnId) return null
  const createdAt = Number(
    streamingMessage?.streamMeta?.startedAt
    || streamingMessage?.streamMeta?.createdAt
    || streamingMessage?.createdAt
    || 0
  ) || Date.now()
  return {
    turnId,
    status: 'active',
    createdAt,
    updatedAt: createdAt,
    eventOrder: [],
    eventsById: {},
  }
}

function ChatPanelTimelineArea({
  activeThreadId = '',
  scrollContainerRef,
  followingRef = null,
  notices,
  visibleTimelineLength,
  timelineLoadFailed = false, onRetryTimelineLoad = null,
  streamingMessage,
  configuredProvidersCount,
  providersLoaded = true,
  timelineBlocks,
  timelineBlockMeta = null,
  liveExecutionTurns = null,
  liveExecutionEnabled = true,
  onContinueInterruptedTurn,
  onCompactThread,
  onEditMessage, onRetryMessage,
  actionsDisabled = false,
  projectFolder,
  isStreaming,
  createThreadModalOpen,
  newThreadTitle,
  onNewThreadTitleChange,
  onCreateThreadSubmit,
  onCloseCreateThreadModal,
  renameThreadModalOpen,
  renameThreadTitle,
  onRenameThreadTitleChange,
  onRenameThreadSubmit,
  onCloseRenameThreadModal,
  bottomRef,
  writeConflictCards,
  threadOrigin,
  originInspectionBusy,
  originInspectionError,
  onInspectThreadOrigin,
}) {
  // A thread still loading shows nothing yet, not the new-thread greeting.
  const timelineLoading = useWorkspaceStore((s) => s.loadingTimeline)
  const resolvedTimelineBlocks = React.useMemo(
    () => withRequestImageNoticeBlocks(resolveTimelineMessageBlocks(timelineBlocks, streamingMessage), notices),
    [timelineBlocks, streamingMessage, notices],
  )
  // Which turns exist and their status: enough to lay out the timeline. Each execution block reads
  // its own turn, so a streamed event does not re-render every row. A caller that already holds the
  // turns (a rendered snapshot of a thread) passes them instead.
  const readsStore = liveExecutionEnabled !== false && !liveExecutionTurns
  const liveTurnShape = useChatStore(useShallow((s) => (readsStore ? liveTurnShapeOf(s.liveExecution?.turnsById) : NO_TURNS)))
  const resolvedLiveExecutionTurns = React.useMemo(() => {
    if (liveExecutionEnabled === false) return NO_TURNS
    if (liveExecutionTurns && typeof liveExecutionTurns === 'object') return liveExecutionTurns
    const turns = {}
    for (const [turnId, shape] of Object.entries(liveTurnShape)) {
      const [status, threadId] = shape.split('\u0000')
      turns[turnId] = { turnId, status, threadId }
    }
    return turns
  }, [liveExecutionEnabled, liveExecutionTurns, liveTurnShape])
  // Turns ADDOM started itself, by turn id: their stream opens with why they began.
  const turnOpeningReasons = React.useMemo(() => {
    let reasons = null
    for (const block of resolvedTimelineBlocks) {
      const message = block?.entry?.kind === 'message' ? block.entry.message : null
      // A message sent in this session is its own turn's id.
      const turnId = String(message?.streamMeta?.turnId || message?.id || '').trim()
      if (!turnId || !timelineActionStartedByAddom(message?.timelineAction)) continue
      reasons = { ...(reasons || {}), [turnId]: message.timelineAction }
    }
    return reasons
  }, [resolvedTimelineBlocks])
  const latestTurnId = React.useMemo(() => {
    for (let index = resolvedTimelineBlocks.length - 1; index >= 0; index -= 1) {
      const block = resolvedTimelineBlocks[index]
      const turnId = String(block?.turnId || block?.entry?.message?.streamMeta?.turnId || '').trim()
      if (turnId) return turnId
    }
    return ''
  }, [resolvedTimelineBlocks])
  const retryableReplyId = React.useMemo(() => {
    if (isStreaming) return ''
    const messages = resolvedTimelineBlocks.flatMap((block) => block.entry?.kind === 'message' ? [block.entry.message] : [])
    const replyId = messages.filter((row) => row?.role === 'user' || row?.role === 'assistant').at(-1)?.id
    return resolveMessageRetry(messages, replyId) ? replyId : ''
  }, [isStreaming, resolvedTimelineBlocks])
  // The newest turn's header offers Retry when it did not finish, saved reply or not.
  const retryableTurnId = React.useMemo(() => {
    if (isStreaming) return ''
    const messages = resolvedTimelineBlocks.flatMap((block) => block.entry?.kind === 'message' ? [block.entry.message] : [])
    const last = messages.filter((row) => row?.role === 'user' || row?.role === 'assistant').at(-1)
    const reply = last?.role === 'assistant' ? last : null
    const unfinished = replyEndedUnfinished(reply, resolvedLiveExecutionTurns[latestTurnId]?.status)
    return latestTurnId && unfinished && resolveLatestTurnRetry(messages, latestTurnId) ? latestTurnId : ''
  }, [isStreaming, resolvedTimelineBlocks, resolvedLiveExecutionTurns, latestTurnId])
  const retryLatestTurn = React.useCallback(() => onRetryMessage?.(null, { turnId: retryableTurnId }), [onRetryMessage, retryableTurnId])
  const turnRetryFor = (turnId) => (
    !isStreaming && !actionsDisabled && turnId && turnId === retryableTurnId ? retryLatestTurn : null
  )
  const timelineRenderState = React.useMemo(() => buildTimelineRenderState({
    timelineBlocks: resolvedTimelineBlocks,
    timelineBlockMeta: streamingMessage || notices.some(notice => notice.meta?.noticeType === 'image_request_resized') ? null : timelineBlockMeta,
    resolvedLiveExecutionTurns,
    streamingMessage,
  }), [resolvedLiveExecutionTurns, streamingMessage, timelineBlockMeta, resolvedTimelineBlocks, notices])
  const {
    assistantMessageTurnIdsWithLiveExecution,
    lastRunbookIndex,
    streamingLiveTurn: resolvedStreamingLiveTurn,
    streamingTurnId: resolvedStreamingTurnId,
  } = timelineRenderState
  const streamingMessageIsActive = isActiveStreamingMessage(streamingMessage)
  const streamingLiveTurn = React.useMemo(() => buildPendingStreamingTurn(
    streamingMessageIsActive ? streamingMessage : null,
    streamingMessageIsActive ? resolvedStreamingLiveTurn || null : null,
  ), [resolvedStreamingLiveTurn, streamingMessage, streamingMessageIsActive])
  const {
    blockLayout,
    renderedBlockEntries,
    virtualizationEnabled,
    virtualStartIndex,
    timelineBlocksContainerStyle,
    wrapTimelineBlock,
    scrollHandlers,
  } = useTimelineVirtualization({ timelineBlocks: resolvedTimelineBlocks, scrollContainerRef, threadId: activeThreadId, followingRef })

  return (
    <div
      ref={scrollContainerRef}
      onScroll={scrollHandlers.onScroll}
      onFocusCapture={scrollHandlers.onFocusCapture}
      onBlurCapture={scrollHandlers.onBlurCapture}
      // The 10px gutter on both edges plus 6px padding equals the composer's 16px, with or without a scrollbar.
      className="h-full overflow-y-auto [overflow-anchor:none] [scrollbar-gutter:stable_both-edges] px-1.5 pt-4 pb-3 flex flex-col items-center gap-2"
      data-ui="chat-timeline-scroll" data-scroll-fade-root=""
    >
      {/* Messages dim as they pass under the header, as in the side panels and the agent view.
          It cancels the gap after it and stretches past the centred column to the padding edges. */}
      <ScrollTopFade inset="-top-4 -mb-2 -mx-1.5 self-stretch" />
      <ThreadPromotionOriginNote
        origin={threadOrigin}
        busy={originInspectionBusy}
        error={originInspectionError}
        onInspectSource={onInspectThreadOrigin}
      />
      {visibleTimelineLength === 0 && !streamingMessage ? (
        <div className="w-full flex-1 flex flex-col" style={{ maxWidth: 'var(--app-chat-content-max-width)' }}>
          {timelineLoadFailed
            ? <ThreadLoadError onRetry={onRetryTimelineLoad} />
            : timelineLoading || !providersLoaded ? null : <EmptyState configuredCount={configuredProvidersCount} />}
        </div>
      ) : (
        <LatestTurnIdContext.Provider value={latestTurnId}>
        <TurnOpeningReasonContext.Provider value={turnOpeningReasons}>
        <div className="w-full space-y-2" style={{ ...timelineBlocksContainerStyle, maxWidth: 'var(--app-chat-content-max-width)' }}>
          {renderedBlockEntries.map(({ block, blockId }, idx) => {
            const blockIndex = virtualizationEnabled
              ? virtualStartIndex + idx
              : idx
            const blockKey = block.id || `timeline-block-${blockIndex}`
            const previousTimelineBlock = blockLayout.entries[blockIndex - 1]?.block || null
            const nextTimelineBlock = blockLayout.entries[blockIndex + 1]?.block || null
            if (block.kind === 'image_resize_notice') {
              return wrapTimelineBlock(blockKey, blockId, (
                <p role="status" data-ui="request-image-resize-notice" className="ml-3 text-xs leading-5 text-text-tertiary">
                  <ChatNoticeText notice={block.notice} />
                </p>
              ))
            }
            if (block.kind === 'runbook') {
              const runbookFiles = Array.isArray(block.fileChanges) ? block.fileChanges : NO_ROWS
              const runbookTurnId = String(block.turnId || '').trim()
              const liveTurn = resolvedLiveExecutionTurns[runbookTurnId] || null
              const isLiveRunbook = isStreaming && blockIndex === lastRunbookIndex
                && (!liveTurn || String(liveTurn.status || '').trim().toLowerCase() === 'active')
              const joinsStreamingMessage = isLiveRunbook
                && !!streamingMessage
                && !!resolvedStreamingTurnId
                && runbookTurnId === resolvedStreamingTurnId
              const movesToCompletedFooter = joinsTurnHeaderDock(block, previousTimelineBlock)
                || joinsTurnHeaderDock(block, nextTimelineBlock)
              const shouldRenderLiveStreamInRunbook = !!liveTurn
                && !joinsStreamingMessage
                && !assistantMessageTurnIdsWithLiveExecution.has(runbookTurnId)
              if (isLiveRunbook && runbookFiles.length <= 0) {
                return shouldRenderLiveStreamInRunbook ? (
                  wrapTimelineBlock(blockKey, blockId, (
                    <LiveExecutionStreamBlock
                      key={`live-execution-${block.turnId || blockIndex}`}
                      turn={liveTurn}
                      isLiveTurn
                      onContinueInterruptedTurn={onContinueInterruptedTurn}
                    />
                  ))
                ) : wrapTimelineBlock(blockKey, blockId, null)
              }
              const shouldRenderRunbook = !isLiveRunbook && !liveTurn
              const shouldRenderFilesHere = runbookFiles.length > 0
                && !joinsStreamingMessage
                && !movesToCompletedFooter
              if (!shouldRenderLiveStreamInRunbook && !shouldRenderRunbook && !shouldRenderFilesHere) {
                // Kept as an empty measured row: an unrendered row would hold the
                // estimated height in the layout and shift the rows below it.
                return wrapTimelineBlock(blockKey, blockId, null)
              }
              // The changed-files count rides in the execution header when there is one.
              const runbookHasFilesHint = shouldRenderFilesHere && shouldRenderLiveStreamInRunbook
                && summarizeTurnFileChanges(runbookFiles).fileCount > 0
              return wrapTimelineBlock(blockKey, blockId, (
                  <div className="space-y-1.5">
                    {shouldRenderLiveStreamInRunbook ? (
                      <MemoTimelineRunbookStream
                        turn={liveTurn}
                        turnId={runbookTurnId}
                        isLiveTurn={isLiveRunbook}
                        fileRows={runbookFiles}
                        showFilesHint={runbookHasFilesHint}
                        onContinueInterruptedTurn={onContinueInterruptedTurn}
                        onRetryTurn={isLiveRunbook ? null : turnRetryFor(runbookTurnId)}
                        tuckBelow={runbookTucksBelow({
                          turnId: runbookTurnId,
                          nextBlock: nextTimelineBlock,
                          rendersRunbook: shouldRenderRunbook,
                          rendersFilesLink: shouldRenderFilesHere && !runbookHasFilesHint,
                        })}
                      />
                    ) : null}
                    {shouldRenderRunbook && (
                      <TurnRunbook
                        turnId={block.turnId}
                        activities={block.activities}
                        fileChanges={runbookFiles}
                        projectFolder={projectFolder}
                      />
                    )}
                    {shouldRenderFilesHere && !runbookHasFilesHint ? (
                      <TurnChangesLink turnId={block.turnId} fileRows={runbookFiles} />
                    ) : null}
                  </div>
                ))
            }

            const entry = block.entry
            if (entry?.kind === 'message') {
              if (entry.message?.timelineAction) {
                // A turn ADDOM started itself has no row here: its reason opens the turn's stream.
                return wrapTimelineBlock(blockKey, blockId, timelineActionStartedByAddom(entry.message.timelineAction)
                  ? null
                  : <UserActionMarker action={entry.message.timelineAction} reviewNotes={entry.message.reviewNotes} />)
              }
              // A retry repeats a request already shown above: only its attempt is drawn, under the earlier one.
              if (entry.message?.retryOfTurnId) return wrapTimelineBlock(blockKey, blockId, null)
              const isAssistantMessage = entry?.message?.role === 'assistant'
              const messageTurnId = String(entry?.message?.streamMeta?.turnId || '').trim()
              const isStreamingMessageAnchor = streamingMessageIsActive
                && String(entry?.message?.id || '').trim() === String(streamingMessage?.id || '').trim()
              const messageLiveTurn = messageTurnId
                ? resolvedLiveExecutionTurns[messageTurnId] || (isStreamingMessageAnchor ? streamingLiveTurn : null)
                : (isStreamingMessageAnchor ? streamingLiveTurn : null)
              const shouldRenderExecutionStream = isAssistantMessage && !!messageLiveTurn
              const footerRunbookBlock = joinsTurnHeaderDock(nextTimelineBlock, block)
                ? nextTimelineBlock
                : joinsTurnHeaderDock(previousTimelineBlock, block)
                  ? previousTimelineBlock
                  : null
              // Retry is for replies that did not finish; a completed reply offers only copy and details.
              // Under an execution header it sits there, next to Continue in composer.
              const canRetry = !isStreaming && !shouldRenderExecutionStream && entry.message?.id === retryableReplyId
                && (!messageTurnId || !latestTurnId || messageTurnId === latestTurnId)
                && replyEndedUnfinished(entry.message, messageLiveTurn?.status)
              // Only stable values cross here (store rows, booleans, callbacks), so a settled turn's memo holds.
              return wrapTimelineBlock(blockKey, blockId, (
                  <MemoTimelineMessageTurn
                    message={entry.message}
                    turnId={messageTurnId}
                    activities={footerRunbookBlock?.activities || NO_ROWS}
                    fileRows={Array.isArray(footerRunbookBlock?.fileChanges) ? footerRunbookBlock.fileChanges : NO_ROWS}
                    projectFolder={projectFolder}
                    isLiveTurn={isStreamingMessageAnchor && isStreaming}
                    hideTurnActivities={isStreamingMessageAnchor && isStreaming}
                    showMessage={!isStreamingMessageAnchor || hasVisibleMessageContent(entry.message)}
                    executionTurn={shouldRenderExecutionStream ? messageLiveTurn : null}
                    canRetry={canRetry}
                    actionsDisabled={actionsDisabled}
                    onCompactThread={onCompactThread}
                    onEditMessage={onEditMessage}
                    onRetryMessage={onRetryMessage}
                    onContinueInterruptedTurn={onContinueInterruptedTurn}
                    onRetryTurn={shouldRenderExecutionStream ? turnRetryFor(messageTurnId) : null}
                  />
                ))
            }

            return wrapTimelineBlock(blockKey, blockId, (
                <div className="pl-2">
                  <MemoToolActivityLine activity={entry.activity} />
                </div>
              ))
          })}
        </div>
        </TurnOpeningReasonContext.Provider>
        </LatestTurnIdContext.Provider>
      )}


      <React.Suspense fallback={null}>
        <ChatThreadModalsLazy
          createThreadModalOpen={createThreadModalOpen}
          newThreadTitle={newThreadTitle}
          onNewThreadTitleChange={onNewThreadTitleChange}
          onCreateThreadSubmit={onCreateThreadSubmit}
          onCloseCreateThreadModal={onCloseCreateThreadModal}
          renameThreadModalOpen={renameThreadModalOpen}
          renameThreadTitle={renameThreadTitle}
          onRenameThreadTitleChange={onRenameThreadTitleChange}
          onRenameThreadSubmit={onRenameThreadSubmit}
          onCloseRenameThreadModal={onCloseRenameThreadModal}
        />
      </React.Suspense>

      {writeConflictCards && (
        <div className="w-full" style={{ maxWidth: 'var(--app-chat-content-max-width)' }}>
          {writeConflictCards}
        </div>
      )}

      {/* An empty marker: it cancels the column gap so it adds no space under the last row. */}
      <div ref={bottomRef} className="-mt-2" />
    </div>
  )
}

const MemoChatPanelTimelineArea = React.memo(ChatPanelTimelineArea)
MemoChatPanelTimelineArea.displayName = 'MemoChatPanelTimelineArea'

export { ChatPanelTimelineArea, MemoChatPanelTimelineArea }
