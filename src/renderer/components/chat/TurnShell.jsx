import React, { useMemo } from 'react'
import LiveExecutionStreamBlock from './LiveExecutionStreamBlock.jsx'
import { summarizeTurnFileChanges } from './turn-file-changes.mjs'
import { shouldRenderExecutionTurn } from './turn-shell-execution.mjs'
import TurnUsageDetails from './TurnUsageDetails.jsx'
import TurnChangesLink from './TurnChangesLink.jsx'
import { useShowTurnChanges } from './use-show-turn-changes.mjs'
import useAppStore from '../../store/useAppStore.js'
import { useTurnFilesUndone } from './use-turn-files-undone.mjs'

const NO_ROWS = []

/**
 * Provider-agnostic turn chrome:
 *   execution header → final answer
 * The answer carries its own copy row with the turn details; a turn without an answer keeps
 * them in the header. Retry and the changed-files count sit in the header, and the count opens
 * the thread's Changes panel on this turn.
 *
 * Owned by the assistant message / streaming turn path so every provider shares one reading order.
 */
function TurnShell({
  turnId = '',
  activities = NO_ROWS,
  fileRows = NO_ROWS,
  isLiveTurn = false,
  executionTurn = null,
  finalAnswerStarted = false,
  onContinueInterruptedTurn,
  onRetryTurn = null,
  // A helper turn has no /compact command: a compaction there is automatic and keeps its row.
  keepCompactionRow = false,
  // A live step's undecided text, drawn in the execution stream (undecided-answer-text.mjs).
  pendingAnswerText = '',
  // The turn's failure or warnings for the status row (turn-notices.mjs).
  notices,
  onCompact = null,
  // The user's message, which the reply follows closely (chat-turn-shell.css).
  userLane = false,
  actionsDisabled = false,
  children = null,
}) {
  const hasFiles = Array.isArray(fileRows) && fileRows.length > 0
  const hasExecution = shouldRenderExecutionTurn(executionTurn, {
    isLiveTurn,
    canContinueInterrupted: typeof onContinueInterruptedTurn === 'function',
  })
  const hasAnswer = children != null && children !== false
  const filesSummary = useMemo(
    () => (hasFiles ? summarizeTurnFileChanges(fileRows) : null),
    [fileRows, hasFiles],
  )
  const showChanges = useShowTurnChanges(turnId)
  const projectFolder = useAppStore((s) => s.projectFolder) || ''
  // An undone turn says so where its counts are, so the transcript does not suggest the change is still there.
  const undone = useTurnFilesUndone(hasFiles ? fileRows : NO_ROWS, projectFolder)

  // One object per change, so the memoized execution header keeps its props on a settled turn.
  const filesHint = useMemo(() => (hasFiles && hasExecution && filesSummary?.fileCount > 0
    ? {
      fileCount: filesSummary.fileCount,
      totalAdded: filesSummary.totalAdded,
      totalRemoved: filesSummary.totalRemoved,
      undone,
      onReveal: showChanges,
    }
    : null), [filesSummary, hasExecution, hasFiles, showChanges, undone])

  if (!hasFiles && !hasExecution && !hasAnswer) return null

  return (
    <div
      data-turn-shell="true"
      data-turn-shell-lane={userLane ? 'user' : undefined}
      data-text-selection-surface="turn"
      data-turn-boundary={(hasExecution || hasFiles) && hasAnswer ? 'spaced' : undefined}
      data-turn-shell-indent={hasExecution ? 'true' : undefined}
    >
      {hasExecution ? (
        <div data-turn-shell-slot="execution" className="overflow-visible">
          <LiveExecutionStreamBlock
            turn={executionTurn}
            isLiveTurn={isLiveTurn}
            finalAnswerStarted={finalAnswerStarted}
            onContinueInterruptedTurn={onContinueInterruptedTurn}
            onRetryTurn={onRetryTurn}
            filesHint={filesHint}
            usageActivities={hasAnswer ? null : activities}
            keepCompactionRow={keepCompactionRow}
            pendingAnswerText={pendingAnswerText}
            answerBubbleShown={hasAnswer}
            // A settled turn with no answer under its status row ends there, so it keeps a turn's space.
            tuckBelow={hasAnswer || isLiveTurn}
            notices={notices}
            onCompact={onCompact}
            actionsDisabled={actionsDisabled}
          />
        </div>
      ) : null}
      {hasAnswer ? (
        <div data-turn-shell-slot="answer">
          {children}
        </div>
      ) : null}
      {/* Without an execution header, the changed-files count stands on its own line. */}
      {filesHint == null && hasFiles ? <TurnChangesLink turnId={turnId} fileRows={fileRows} undone={undone} /> : null}
      {!hasAnswer && !hasExecution && <TurnUsageDetails activities={activities} icon="info" />}
    </div>
  )
}

// Memoized: it re-renders only when its props change (React memo, compared with Object.is).
export default React.memo(TurnShell)
