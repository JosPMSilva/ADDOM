import React, { useMemo } from 'react'
import LiveExecutionStreamBlock from './LiveExecutionStreamBlock.jsx'
import { MemoMessageBubble } from './MessageBubble.jsx'
import TurnShell from './TurnShell.jsx'
import { turnNotices } from './turn-notices.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { summarizeTurnFileChanges } from './turn-file-changes.mjs'
import { hasVisibleMessageContent } from './message-content-visibility.mjs'
import { useShowTurnChanges } from './use-show-turn-changes.mjs'
import { shouldRenderExecutionTurn } from './turn-shell-execution.mjs'

const NO_ROWS = Object.freeze([])

/**
 * One assistant or user message in the timeline, inside its unified turn shell. Memoized with
 * stable props so a settled turn skips rendering while another turn streams.
 */
function TimelineMessageTurn({
  message,
  turnId = '',
  activities = NO_ROWS,
  fileRows = NO_ROWS,
  projectFolder = '',
  isLiveTurn = false,
  hideTurnActivities = false,
  showMessage = true,
  executionTurn = null,
  canRetry = false,
  actionsDisabled = false,
  onCompactThread,
  onEditMessage,
  onRetryMessage,
  onContinueInterruptedTurn,
  onRetryTurn = null,
}) {
  const isAssistantMessage = message?.role === 'assistant'
  const cardShown = shouldRenderExecutionTurn(executionTurn, { isLiveTurn })
  const { t, locale } = useRendererTranslation(['core'])
  const noticesInHeader = cardShown && !isLiveTurn
  const notices = useMemo(() => (noticesInHeader ? turnNotices(message, { t, locale }) : undefined), [noticesInHeader, message, t, locale])
  const onlyNotice = noticesInHeader && message?.status === 'error' && !message.partialAssistantText
  // A finished reply with nothing in it leaves its turn's steps alone, as after a reload.
  const emptyReply = noticesInHeader && isAssistantMessage && message.status === 'done' && !hasVisibleMessageContent(message)
    && !message.questionUser && !(message.generatedArtifacts?.length > 0)
  return (
    <TurnShell
      turnId={turnId}
      userLane={message?.role === 'user'}
      notices={notices}
      onCompact={onCompactThread}
      actionsDisabled={actionsDisabled}
      fileRows={fileRows}
      projectFolder={projectFolder}
      isLiveTurn={isLiveTurn}
      executionTurn={executionTurn}
      finalAnswerStarted={hasVisibleMessageContent(message)}
      generatedArtifacts={isAssistantMessage ? message?.generatedArtifacts : undefined}
      onContinueInterruptedTurn={onContinueInterruptedTurn}
      onRetryTurn={onRetryTurn}
      dockSource="timeline"
    >
      {showMessage && !onlyNotice && !emptyReply ? (
        <MemoMessageBubble
          message={message}
          onCompact={onCompactThread}
          onEdit={onEditMessage} onRetry={onRetryMessage}
          canRetry={canRetry}
          actionsDisabled={actionsDisabled}
          noticesInHeader={noticesInHeader}
          turnActivities={isAssistantMessage && !hideTurnActivities && activities.length > 0 ? activities : undefined}
        />
      ) : null}
    </TurnShell>
  )
}

export const MemoTimelineMessageTurn = React.memo(TimelineMessageTurn)

/** A runbook row's execution stream; its changed-files count is built once per change. */
function TimelineRunbookStream({
  turn,
  turnId = '',
  isLiveTurn = false,
  fileRows = NO_ROWS,
  showFilesHint = false,
  onContinueInterruptedTurn,
  onRetryTurn = null,
  tuckBelow = true,
}) {
  const showChanges = useShowTurnChanges(turnId)
  const filesHint = useMemo(() => {
    // A live turn's files are counted above the composer.
    const summary = showFilesHint && !isLiveTurn ? summarizeTurnFileChanges(fileRows) : null
    return summary?.fileCount > 0
      ? {
          fileCount: summary.fileCount,
          totalAdded: summary.totalAdded,
          totalRemoved: summary.totalRemoved,
          onReveal: showChanges,
        }
      : null
  }, [fileRows, isLiveTurn, showFilesHint, showChanges])
  return (
    <LiveExecutionStreamBlock
      turn={turn}
      isLiveTurn={isLiveTurn}
      onContinueInterruptedTurn={onContinueInterruptedTurn}
      onRetryTurn={onRetryTurn}
      filesHint={filesHint}
      tuckBelow={tuckBelow}
    />
  )
}

export const MemoTimelineRunbookStream = React.memo(TimelineRunbookStream)
