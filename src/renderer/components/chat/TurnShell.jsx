import React, { useMemo } from 'react'
import LiveExecutionStreamBlock from './LiveExecutionStreamBlock.jsx'
import { summarizeTurnFileChanges } from './turn-file-changes.mjs'
import { shouldRenderExecutionTurn } from './turn-shell-execution.mjs'
import TurnChangesLink from './TurnChangesLink.jsx'
import { useShowTurnChanges } from './use-show-turn-changes.mjs'
import useAppStore from '../../store/useAppStore.js'
import useChatStore from '../../store/useChatStore.js'
import { useTurnFilesUndone } from './use-turn-files-undone.mjs'

const NO_ROWS = []

function turnOwnsAnswerDocument(turn = null, { isLiveTurn = false } = {}) {
  const order = Array.isArray(turn?.itemOrder) ? turn.itemOrder : []
  const lastId = order.length > 0 ? order[order.length - 1] : ''
  if (!lastId.startsWith('reasoning:')) return false
  const entryId = lastId.slice('reasoning:'.length)
  const entry = turn?.reasoningById?.[entryId]
  if (!entry || String(entry.role || '').trim().toLowerCase() !== 'commentary') return false
  if (entry.isTerminalAnswer === true) return true
  if (!isLiveTurn) return false
  const phase = String(entry.phase || '').trim().toLowerCase()
  return phase !== 'commentary' && Boolean(String(entry.detail || '').trim())
}

/**
 * Provider-agnostic unified turn shell:
 *   chronological inline stream (prose via FinalAnswerDocument, thoughts, grouped tools, user notes)
 *   → final answer chrome (when hydrated or non-streaming) + changed-files link + turn actions.
 */
function TurnShell({
  turnId = '',
  fileRows = NO_ROWS,
  isLiveTurn = false,
  executionTurn = null,
  finalAnswerStarted = false,
  generatedArtifacts = undefined,
  onContinueInterruptedTurn,
  onRetryTurn = null,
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
  const normalizedTurnId = String(turnId || executionTurn?.turnId || '').trim()
  const storedTurnOwnsAnswer = useChatStore((s) => (
    normalizedTurnId ? turnOwnsAnswerDocument(s.liveExecution?.turnsById?.[normalizedTurnId], { isLiveTurn }) : false
  ))
  const answerInStream = storedTurnOwnsAnswer || turnOwnsAnswerDocument(executionTurn, { isLiveTurn })
  const filesSummary = useMemo(
    () => (hasFiles ? summarizeTurnFileChanges(fileRows) : null),
    [fileRows, hasFiles],
  )
  const showChanges = useShowTurnChanges(turnId)
  const projectFolder = useAppStore((s) => s.projectFolder) || ''
  // An undone turn says so where its counts are, so the transcript does not suggest the change is still there.
  const undone = useTurnFilesUndone(hasFiles ? fileRows : NO_ROWS, projectFolder)

  // A live turn's files are counted above the composer.
  // Standalone execution turns and failed turns keep the changed-files hint on their status row
  // (where failed turns also note that changed files are kept). Completed turns with an answer
  // show TurnChangesLink cleanly in the bottom footer area.
  const hasFailureNotice = Array.isArray(notices) && notices.some((notice) => notice?.id === 'turn-failure-notice')
  const filesInStatusRow = !isLiveTurn && hasFiles && hasExecution && (!hasAnswer || hasFailureNotice) && filesSummary?.fileCount > 0
  const filesHint = useMemo(() => (filesInStatusRow
    ? {
      fileCount: filesSummary.fileCount,
      totalAdded: filesSummary.totalAdded,
      totalRemoved: filesSummary.totalRemoved,
      undone,
      onReveal: showChanges,
    }
    : null), [filesInStatusRow, filesSummary, undone, showChanges])

  const changesLink = useMemo(() => (
    hasFiles && !isLiveTurn && !filesInStatusRow ? <TurnChangesLink turnId={turnId} fileRows={fileRows} undone={undone} /> : null
  ), [fileRows, filesInStatusRow, hasFiles, isLiveTurn, turnId, undone])

  if (!hasFiles && !hasExecution && !hasAnswer) return null

  // One settled message shows the changed files in its own footer; anything else has them below.
  const filesInMessage = Boolean(changesLink) && !isLiveTurn && React.isValidElement(children) && typeof children.type !== 'string'
  const renderedChildren = hasAnswer && React.isValidElement(children) && (answerInStream || filesInMessage)
    ? React.cloneElement(children, { ...(answerInStream ? { hideDocument: true } : {}), ...(filesInMessage ? { turnChanges: changesLink } : {}) })
    : children

  return (
    <div
      data-turn-shell="true"
      data-turn-shell-lane={userLane ? 'user' : undefined}
      data-text-selection-surface="turn"
      data-turn-boundary={(hasExecution || hasFiles) && hasAnswer ? 'spaced' : undefined}
    >
      {hasExecution ? (
        <div data-turn-shell-slot="execution" className="overflow-visible">
          <LiveExecutionStreamBlock
            turn={executionTurn}
            isLiveTurn={isLiveTurn}
            finalAnswerStarted={finalAnswerStarted || answerInStream}
            hasAnswer={hasAnswer}
            generatedArtifacts={generatedArtifacts}
            onContinueInterruptedTurn={onContinueInterruptedTurn}
            onRetryTurn={onRetryTurn}
            filesHint={filesHint}
            // A settled turn with no answer under its status row ends there, so it keeps a turn's space.
            tuckBelow={hasAnswer || isLiveTurn}
            notices={notices}
            onCompact={onCompact}
            actionsDisabled={actionsDisabled}
          />
        </div>
      ) : null}
      {hasAnswer ? (
        // An answer the stream already holds has its space there.
        <div data-turn-shell-slot="answer" className={hasExecution && !answerInStream ? 'pt-2' : undefined}>
          {renderedChildren}
        </div>
      ) : null}
      {filesInMessage ? null : changesLink}
    </div>
  )
}

// Memoized: it re-renders only when its props change (React memo, compared with Object.is).
export default React.memo(TurnShell)
