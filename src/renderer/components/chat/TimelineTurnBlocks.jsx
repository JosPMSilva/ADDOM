import React, { useMemo } from 'react'
import LiveExecutionStreamBlock from './LiveExecutionStreamBlock.jsx'
import { MemoMessageBubble } from './MessageBubble.jsx'
import TurnShell from './TurnShell.jsx'
import { turnNotices } from './turn-notices.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { summarizeTurnFileChanges } from './turn-file-changes.mjs'
import { hasVisibleMessageContent } from './message-content-visibility.mjs'
import { useShowTurnChanges } from './use-show-turn-changes.mjs'
import { placeUndecidedText, useUndecidedTextVisible } from './undecided-answer-text.mjs'
import { shouldRenderExecutionTurn } from './turn-shell-execution.mjs'

const NO_ROWS = Object.freeze([])

/**
 * One assistant or user message in the timeline, inside its turn chrome. Memoized with stable
 * props (the message, the turn's activity and file arrays, booleans, callbacks), so a settled turn
 * skips rendering while another turn streams. The turn index keeps an unchanged turn's arrays when
 * the timeline grows, while the runbook block around them is rebuilt; so the arrays cross, not the
 * block. The answer element is made here, not in the timeline's loop.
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
  // A live step's text is the answer only if the step ends without a tool call; a provider that
  // labels its final answer settles it at once. Undecided text waits a moment, then streams as the
  // execution card's last row and becomes the answer when the turn ends.
  const hasText = hasVisibleMessageContent(message)
  const undecided = isLiveTurn && isAssistantMessage && message?.streamMeta?.finalAnswerPhase !== true
  const undecidedVisible = useUndecidedTextVisible(undecided, hasText)
  const cardShown = shouldRenderExecutionTurn(executionTurn, { isLiveTurn })
  const { showBubble, pendingAnswerText } = placeUndecidedText({
    isLiveTurn, isAssistant: isAssistantMessage, finalAnswerPhase: message?.streamMeta?.finalAnswerPhase === true,
    hasText, cardShown, visible: undecidedVisible, text: message?.content,
  })
  const { t, locale } = useRendererTranslation(['core'])
  // A turn with a status row says there why it failed; without one its message says it.
  const noticesInHeader = cardShown && !isLiveTurn
  const notices = useMemo(() => (noticesInHeader ? turnNotices(message, { t, locale }) : undefined), [noticesInHeader, message, t, locale])
  const onlyNotice = noticesInHeader && message?.status === 'error' && !message.partialAssistantText
  return (
    <TurnShell
      turnId={turnId}
      userLane={message?.role === 'user'}
      notices={notices}
      onCompact={onCompactThread}
      actionsDisabled={actionsDisabled}
      activities={activities}
      fileRows={fileRows}
      projectFolder={projectFolder}
      isLiveTurn={isLiveTurn}
      executionTurn={executionTurn}
      finalAnswerStarted={hasVisibleMessageContent(message)}
      onContinueInterruptedTurn={onContinueInterruptedTurn}
      onRetryTurn={onRetryTurn}
      pendingAnswerText={pendingAnswerText}
      dockSource="timeline"
    >
      {showMessage && showBubble && !onlyNotice ? (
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

/** A runbook row's execution header; its changed-files count is built once per change. */
function TimelineRunbookStream({
  turn,
  turnId = '',
  isLiveTurn = false,
  fileRows = NO_ROWS,
  showFilesHint = false,
  usageActivities = null,
  onContinueInterruptedTurn,
  onRetryTurn = null,
  tuckBelow = true,
}) {
  const showChanges = useShowTurnChanges(turnId)
  const filesHint = useMemo(() => {
    const summary = showFilesHint ? summarizeTurnFileChanges(fileRows) : null
    return summary?.fileCount > 0
      ? {
          fileCount: summary.fileCount,
          totalAdded: summary.totalAdded,
          totalRemoved: summary.totalRemoved,
          onReveal: showChanges,
        }
      : null
  }, [fileRows, showFilesHint, showChanges])
  return (
    <LiveExecutionStreamBlock
      turn={turn}
      isLiveTurn={isLiveTurn}
      onContinueInterruptedTurn={onContinueInterruptedTurn}
      onRetryTurn={onRetryTurn}
      filesHint={filesHint}
      usageActivities={usageActivities}
      tuckBelow={tuckBelow}
    />
  )
}

export const MemoTimelineRunbookStream = React.memo(TimelineRunbookStream)
