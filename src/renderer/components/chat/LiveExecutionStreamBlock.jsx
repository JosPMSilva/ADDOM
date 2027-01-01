import { hasOutputLimitTurn } from '../../../common/chat/output-limit-stop.mjs'
import { memo, useContext, useDeferredValue, useId, useMemo, useState } from 'react'
import { LatestTurnIdContext, TurnOpeningReasonContext } from './latest-turn-context.mjs'
import { collectDelegationCompletionFailures } from '../../../common/chat/delegation-completion.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import {
  hasActiveCompaction,
} from './live-execution-stream-view-model.mjs'
import LiveExecutionStreamHeader from './LiveExecutionStreamHeader.jsx'
import LiveTurnTail from './LiveTurnTail.jsx'
import { LiveTailContext } from './live-tail-context.mjs'
import CanonicalExecutionStream, { TurnUserMessageRow } from './CanonicalExecutionStream.jsx'
import CompactionNotice from './CompactionNotice.jsx'
import CompactionWaitNotice from './CompactionWaitNotice.jsx'
import { ExecutionRowCaret } from './ExecutionStatusMark.jsx'
import FinalAnswerDocument from './final-document/FinalAnswerDocument.jsx'
import { formatExecutionTime } from './execution-time-format.mjs'
import { findCompactionActivity, isManualCompactionActivity } from './compaction-notice-model.mjs'
import useAgentRunStore from '../../store/useAgentRunStore.js'
import useChatStore from '../../store/useChatStore.js'
import { isTurnQuestionPending } from './pending-turn-question.mjs'
import { threadHasFanoutDecision, threadHasPendingApproval } from './turn-waiting-on-user.mjs'
import useToolStore from '../../store/useToolStore.js'
import useFileWriteStore, { selectFileWrite } from '../../store/useFileWriteStore.js'
import { isDrawing, isOnlyDrawing, streamProgressKey, streamShowsActivity, useQuietMoment, useWritingFile, writingFileItem } from './turn-live-activity.mjs'
import {
  agentReferenceFingerprint,
  insertAgentReferenceGroups,
  TRAILING_AGENTS_ID,
  selectTurnAgentReferences,
  selectTurnSubagentCount,
  selectTurnCutOffCount,
} from '../../store/agents/agent-stream-references.mjs'
import { buildExecutionStreamItems } from './live-execution-stream-items.mjs'
import { summarizeExecutionHeader } from './execution-collapsed-summary.mjs'
import { canContinueExecutionTurn } from './interrupted-turn-action.mjs'
import { readAutomationStop } from '../../../common/automations/automation-record.mjs'
import { runLabel, runSummary } from '../automations/automation-text.mjs'
import { resolveExecutionCapabilityProfile, EXECUTION_CAPABILITY_PROFILES, resolveExecutionFamilyFromProviderId } from '../../../common/chat/execution-capabilities.mjs'

// The rows that say what the turn is doing, or just did.
const SPEAKING_KINDS = new Set(['tool', 'cluster', 'reasoning', 'agents'])

function resolveTurnExecutionProviderFamily(turn = {}) {
  const directProviderId = String(turn?.providerId || '').trim().toLowerCase()
  if (directProviderId) return resolveExecutionFamilyFromProviderId(directProviderId)
  for (const event of Object.values(turn?.eventsById || {})) {
    const providerId = String(
      event?.streamMeta?.providerId
      || event?.reasoningMeta?.providerId
      || event?.activity?.providerId
      || '',
    ).trim().toLowerCase()
    if (providerId) return resolveExecutionFamilyFromProviderId(providerId)
  }
  return ''
}

function formatExecutionStreamStatusLabel(t, status = '', isLiveTurn = false) {
  const normalized = String(status || '').trim().toLowerCase()
  if (isLiveTurn) return t('core:executionStream.status.working', { defaultValue: 'Working…' })
  if (normalized === 'error' || normalized === 'failed' || normalized === 'timeout') {
    return t('core:executionStream.status.failed', { defaultValue: 'Failed' })
  }
  if (normalized === 'interrupted') {
    return t('core:executionStream.status.interrupted', { defaultValue: 'Interrupted' })
  }
  if (normalized === 'cut_off') {
    return t('core:agentNavigator.status.cut_off', { defaultValue: 'Cut off' })
  }
  if (normalized === 'cancelled') {
    return t('core:executionStream.header.stoppedByYou', { defaultValue: 'Stopped by you' })
  }
  return t('core:executionStream.status.completed', { defaultValue: 'Completed' })
}

const NO_NOTICES = Object.freeze([])
const NOT_THE_MODELS = new Set(['turn_reason', 'compaction', 'user_message'])

function LiveExecutionStreamBlock({
  turn: turnFromTimeline = null,
  isLiveTurn = false,
  finalAnswerStarted = false,
  hasAnswer = false,
  generatedArtifacts = undefined,
  onContinueInterruptedTurn,
  onRetryTurn = null,
  filesHint = null,
  // True when the next row is this turn's own (its runbook, files or answer): the block tucks it up close.
  tuckBelow = true,
  // The turn's failure or warnings (turn-notices.mjs), shown in the status row.
  notices = NO_NOTICES,
  onCompact = null,
  actionsDisabled = false,
}) {
  const { t, locale } = useRendererTranslation(['core'])
  // The timeline passes which turn this is (its id and status); the block reads the turn itself, so
  // an event re-renders the block of its own turn, not the whole timeline.
  const timelineTurnId = String(turnFromTimeline?.turnId || '').trim()
  const storedTurn = useChatStore((state) => (timelineTurnId ? state.liveExecution?.turnsById?.[timelineTurnId] : undefined))
  const turn = storedTurn || turnFromTimeline
  // Defer rapid bursts of live stream updates so React batches intermediate builds cleanly,
  // but read the finalized turn synchronously on settle so FinalAnswerDocument never lags or flashes.
  const deferredTurn = useDeferredValue(turn)
  const streamTurn = isLiveTurn ? deferredTurn : turn
  const eventOrder = useMemo(
    () => (Array.isArray(streamTurn?.eventOrder) ? streamTurn.eventOrder : []),
    [streamTurn?.eventOrder],
  )
  const eventsById = useMemo(
    () => (streamTurn?.eventsById && typeof streamTurn.eventsById === 'object' ? streamTurn.eventsById : {}),
    [streamTurn?.eventsById],
  )
  const events = useMemo(() => (
    eventOrder
      .map((eventId) => eventsById[eventId])
      .filter(Boolean)
  ), [eventOrder, eventsById])

  const providerFamily = useMemo(() => resolveTurnExecutionProviderFamily(streamTurn), [streamTurn])
  const capabilityProfile = useMemo(() => (providerFamily
    ? resolveExecutionCapabilityProfile({ family: providerFamily })
    : EXECUTION_CAPABILITY_PROFILES.reasoning_and_tools), [providerFamily])
  const openingReason = useContext(TurnOpeningReasonContext)?.[String(turn?.turnId || '').trim()] || ''
  const canonicalItems = useMemo(() => {
    void locale
    const items = buildExecutionStreamItems(streamTurn, capabilityProfile)
    // A turn ADDOM started itself opens with why it began.
    return openingReason
      ? [{ id: `turn-reason:${String(turn?.turnId || '')}`, kind: 'turn_reason', reason: openingReason, statusMark: '', accessibleStatus: '', expandable: false }, ...items]
      : items
  }, [capabilityProfile, streamTurn, locale, openingReason, turn?.turnId])
  const agentScope = turn?.agentScope || null
  const agentFingerprint = useAgentRunStore(
    (state) => agentReferenceFingerprint(state, turn?.turnId, agentScope),
  )
  const writtenFile = useFileWriteStore((state) => (isLiveTurn
    ? selectFileWrite(state, agentScope ? { runId: agentScope.runId, nodeId: agentScope.nodeId } : { turnId: turn?.turnId }) : null))
  // Counted before grouping: a quick edit can join the group above and leave the number of rows as it was.
  const stepCount = Object.keys(streamTurn?.sessionsById || {}).length
  const writingFile = useWritingFile(writtenFile, stepCount)
  const settledStreamItems = useMemo(() => {
    if (!agentFingerprint) return canonicalItems
    const references = selectTurnAgentReferences(useAgentRunStore.getState(), turn?.turnId, agentScope)
    return insertAgentReferenceGroups(canonicalItems, references, { standIn: true })
  }, [agentFingerprint, agentScope, canonicalItems, turn?.turnId])
  const streamItems = useMemo(() => {
    void locale
    return isLiveTurn && writingFile ? [...settledStreamItems, writingFileItem(writingFile)] : settledStreamItems
  }, [isLiveTurn, locale, settledStreamItems, writingFile])
  const normalizedTurnStatus = String(turn?.status || (isLiveTurn ? 'active' : 'done')).trim().toLowerCase()
  const completed = !isLiveTurn && normalizedTurnStatus === 'done'
  const { actionSummary, failureSummary, problemSummary } = useMemo(() => {
    if (!completed) return { actionSummary: '', failureSummary: '', problemSummary: '' }
    void locale
    const subagentCount = agentFingerprint ? selectTurnSubagentCount(useAgentRunStore.getState(), turn?.turnId, agentScope) : 0
    const agentCutOffCount = agentFingerprint ? selectTurnCutOffCount(useAgentRunStore.getState(), turn?.turnId, agentScope) : null
    const turnAgentCount = agentFingerprint ? selectTurnAgentReferences(useAgentRunStore.getState(), turn?.turnId, agentScope).length : null
    const result = summarizeExecutionHeader({ items: canonicalItems, t, subagentCount, agentCutOffCount, turnAgentCount })
    return {
      actionSummary: result.actions,
      failureSummary: result.failures,
      problemSummary: result.problems,
    }
  }, [agentFingerprint, agentScope, canonicalItems, completed, t, locale, turn?.turnId])

  const closedByApp = useMemo(() => (
    normalizedTurnStatus === 'interrupted'
      ? events.some((event) => /application_restart_recovery|application_quit/.test(String(event?.activity?.detail || '')))
      : false
  ), [events, normalizedTurnStatus])
  const automationStop = !isLiveTurn && normalizedTurnStatus === 'cancelled'
    ? events.map((event) => readAutomationStop(event?.activity?.reason)).find(Boolean)
    : null
  const recoveredAfterClose = normalizedTurnStatus === 'interrupted' && closedByApp
  const delegationFailures = useMemo(() => (
    !isLiveTurn && normalizedTurnStatus === 'done'
      ? collectDelegationCompletionFailures(events)
      : { failed: 0, allFailed: false }
  ), [events, isLiveTurn, normalizedTurnStatus])
  const questionPending = useChatStore((state) => isTurnQuestionPending(state, turn || {}))
  const decisionPending = useToolStore((state) => isLiveTurn && threadHasPendingApproval(state.pendingByThreadId, turn?.threadId))
  const fanoutPending = useChatStore((state) => isLiveTurn && threadHasFanoutDecision(state, turn?.threadId))
  const compactionRunning = isLiveTurn && (
    hasActiveCompaction(events)
    || canonicalItems.some((item) => item.kind === 'compaction' && item.phase === 'running')
  )
  const liveCompactionActivities = useMemo(() => (
    isLiveTurn && compactionRunning ? events.map((event) => event.activity).filter(Boolean) : undefined
  ), [compactionRunning, events, isLiveTurn])
  const awaitingModel = isLiveTurn && !finalAnswerStarted && streamItems.every((item) => NOT_THE_MODELS.has(item.kind))
  const waitingForUser = questionPending || decisionPending || fanoutPending
  // One row says what is happening, with the turn's time: the newest step, or the line below
  // when the turn has no step yet or has something of its own to say.
  const plainWork = isLiveTurn && !waitingForUser && !awaitingModel && !compactionRunning
  const quiet = useQuietMoment(plainWork && !streamShowsActivity(streamItems), streamProgressKey(streamItems))
  const statusStill = plainWork && !quiet
  const statusLabel = waitingForUser
    ? t('core:executionStream.status.waitingForYou', { defaultValue: 'Waiting for you' })
    : compactionRunning
    ? t('core:executionStream.compaction.running', { defaultValue: 'Compacting context' })
    : awaitingModel
    ? t('core:executionStream.status.starting')
    : !isLiveTurn && hasOutputLimitTurn(turn)
    ? t('core:executionStream.status.outputLimitReached')
    : recoveredAfterClose
    ? t('core:chatRecoveryInterrupted', { defaultValue: 'Interrupted — the app closed' })
    : completed && delegationFailures.failed > 0
      ? t('core:agentFailureNotice.completedWithErrors', { defaultValue: 'Completed with errors' })
      : automationStop ? runLabel(automationStop, t).text
      : formatExecutionStreamStatusLabel(t, normalizedTurnStatus, isLiveTurn)
  const stopReason = automationStop ? runSummary(automationStop, t, locale) : ''
  const delegationFailed = completed && delegationFailures.failed > 0
  const latestTurnId = useContext(LatestTurnIdContext)
  const isNewestTurn = !!turn?.turnId && turn.turnId === latestTurnId
  const headerNotices = useMemo(() => {
    void locale
    if (isLiveTurn) return NO_NOTICES
    if (stopReason) return [...notices, { id: 'automation-stop-reason', tone: 'quiet', text: stopReason }]
    if (!delegationFailed) return notices
    return [...notices, {
      id: 'delegation-failure-notice',
      tone: 'warning',
      text: delegationFailures.allFailed
        ? t('core:agentFailureNotice.allFailed', { defaultValue: 'The delegated agents failed. The parent continued with its own answer.' })
        : t('core:agentFailureNotice.partialFailed', { defaultValue: 'Some delegated agents failed. Review their errors in Agents.' }),
    }]
  }, [delegationFailed, delegationFailures.allFailed, isLiveTurn, locale, notices, stopReason, t])
  const itemCount = streamItems.length
  const [enteringFromPrompt] = useState(() => isLiveTurn && itemCount === 0)
  const workPanelId = useId()
  const currentTurnKey = String(turn?.turnId || '__turn__')
  const [expandedTurnKey, setExpandedTurnKey] = useState('')
  const workExpanded = expandedTurnKey === currentTurnKey
  const toggleWorkExpanded = () => setExpandedTurnKey((current) => (
    current === currentTurnKey ? '' : currentTurnKey
  ))
  const stoppedFromOutside = itemCount > 0 && isNewestTurn && headerNotices.some((notice) => notice.canContinue)
  const shouldRenderInterruptedAction = (canContinueExecutionTurn(turn, { latestTurnId }) || stoppedFromOutside)
    && typeof onContinueInterruptedTurn === 'function'

  if (!turn) return null

  // A finished turn that only compacted (a /compact run) is the notice row alone, not a turn card.
  const compactionActivity = !isLiveTurn && !finalAnswerStarted && normalizedTurnStatus === 'done'
    ? findCompactionActivity(events.map((event) => event.activity))
    : null
  if (compactionActivity && (isManualCompactionActivity(compactionActivity) || itemCount === 0
    || streamItems.every((item) => item.kind === 'compaction'))) {
    return (
      <div className="-mx-2">
        <CompactionNotice activity={compactionActivity} />
      </div>
    )
  }

  // Keep wake-turn opening reasons visible at the top; separate pre-answer work from the terminal
  // answer so finished turns can fold work into one quiet line without remounting FinalAnswerDocument.
  const openingReasonItem = streamItems[0]?.kind === 'turn_reason' ? streamItems[0] : null
  // A running compaction is said by the line below; its notice takes its place in the turn once applied.
  const bodyItems = (openingReasonItem ? streamItems.slice(1) : streamItems)
    .filter((item) => !(isLiveTurn && item.kind === 'compaction' && item.phase === 'running'))
  // Agents no step accounts for are listed last, after an answer that may already be there.
  const lastBodyIndex = bodyItems.findLastIndex((item) => item.id !== TRAILING_AGENTS_ID)
  const lastBodyItem = bodyItems[lastBodyIndex] || null
  const trailingIsTerminalAnswer = lastBodyItem?.kind === 'commentary' && (
    lastBodyItem.isTerminalAnswer === true
    || lastBodyItem.phase === 'final_answer'
    // Whether live words are the answer is known only when the turn ends. They are written in the answer's
    // place from the start, so the answer is not drawn again then: a chart or a mockup in it would flash.
    || isLiveTurn
    // A turn that ended well with no separate answer closes with its last words.
    || (completed && !hasAnswer && !questionPending)
  )
  const terminalAnswerItem = trailingIsTerminalAnswer ? lastBodyItem : null
  const workItems = terminalAnswerItem ? bodyItems.toSpliced(lastBodyIndex, 1) : bodyItems
  const userMessageItems = workItems.filter((item) => item.kind === 'user_message')
  const drawing = plainWork && Boolean(terminalAnswerItem) && isDrawing(terminalAnswerItem.label)
  // The newest step keeps the time, finished or not, until another step takes it. It moves unless
  // the answer below it does.
  const rowSpeaks = plainWork && !drawing && workItems.some((item) => SPEAKING_KINDS.has(item.kind))
  const tail = drawing || rowSpeaks
    ? <LiveTurnTail startedAt={Number(turn?.createdAt || 0) || 0} locale={locale} rolls={!terminalAnswerItem || quiet} />
    : null
  const hasStreamBody = (Boolean(openingReasonItem) || workItems.length > 0 || Boolean(terminalAnswerItem))
  const hasAbnormalStatus = !isLiveTurn && !questionPending && (
    !completed
    || delegationFailed
    || Boolean(automationStop)
    || recoveredAfterClose
    || hasOutputLimitTurn(turn)
    || headerNotices.length > 0
    || shouldRenderInterruptedAction
    || Boolean(onRetryTurn)
  )
  // Settled turns with an answer fold their pre-answer work behind one quiet line and drop the
  // status chrome; live turns, waiting turns, abnormal endings, and answerless turns stay open. A step
  // that failed on the way does not keep an answered turn open: the line says so. The messages the
  // user sent meanwhile stay in view.
  const hasAnyAnswer = hasAnswer || Boolean(terminalAnswerItem)
  const canFoldSettledWork = !isLiveTurn && completed && !hasAbnormalStatus && hasAnyAnswer && workItems.length > userMessageItems.length
  const showStatusRow = isLiveTurn || questionPending || hasAbnormalStatus || !hasAnyAnswer

  if (!hasStreamBody && !showStatusRow) return null

  const turnStartedAt = Number(turn?.createdAt || 0) || 0
  const turnCompletedAt = Number(turn?.completedAt || turn?.updatedAt || 0) || 0
  // Without both times there is no duration to give.
  const workedFor = turnStartedAt > 0 && turnCompletedAt > 0
    ? t('core:executionStream.workedFor', {
      time: formatExecutionTime({ seconds: Math.max(0, (turnCompletedAt - turnStartedAt) / 1000), locale }),
      defaultValue: 'Worked for {{time}}',
    })
    : ''
  const foldedWorkLabel = [
    workedFor || t('core:executionStream.status.completed', { defaultValue: 'Completed' }),
    problemSummary,
  ].filter(Boolean).join(' · ')

  // Steps, or a message the user sent meanwhile, stand apart from the answer. Work folded to one line
  // belongs to it, so the answer follows closely.
  const foldedLineOnly = canFoldSettledWork && !workExpanded && userMessageItems.length === 0
  // Live, it keeps the distance prose has between steps, as it moves up among them if another step follows.
  // While all there is of it is the line that says something is being drawn, that line stands like one more step.
  const drawingLineOnly = drawing && isOnlyDrawing(terminalAnswerItem.label)
  const answerSpacing = workItems.length === 0 ? 'py-1' : foldedLineOnly || drawingLineOnly ? 'pb-1' : isLiveTurn ? 'pb-1 pt-2' : 'pb-1 pt-3'

  // A turn that ended well without an answer reads like one with an answer.
  const plainlyDone = !isLiveTurn && completed && !questionPending && !delegationFailed && !hasOutputLimitTurn(turn) && Boolean(workedFor)
  const statusRow = !tail && showStatusRow ? (
    // The turn's own status stands apart from its steps, which sit closer to each other.
    <div
      className={`-mx-2${hasStreamBody && !isLiveTurn ? ' pt-3' : ''}`}
      data-ui="live-execution-header-shell"
    >
      <LiveExecutionStreamHeader
        t={t}
        canExpand={false}
        expanded={false}
        isLiveTurn={isLiveTurn}
        waitingForUser={waitingForUser}
        statusLabel={plainlyDone ? workedFor : statusLabel}
        // The folded work above already gives the time.
        showElapsed={!plainlyDone && !canFoldSettledWork}
        statusStill={statusStill}
        collapsedSummary=""
        failureSummary={failureSummary}
        quiet
        turn={turn}
        onContinue={shouldRenderInterruptedAction
          ? () => onContinueInterruptedTurn(turn)
          : null}
        onRetry={!isLiveTurn && typeof onRetryTurn === 'function' ? onRetryTurn : null}
        filesHint={filesHint}
        notices={headerNotices}
        canSwitchAccount={isNewestTurn && headerNotices.some((notice) => notice.canSwitchAccount)}
        onCompact={onCompact}
        actionsDisabled={actionsDisabled}
      />
      {compactionRunning && <CompactionWaitNotice activities={liveCompactionActivities} />}
    </div>
  ) : null

  return (
    <section
      data-live-execution-stream-root="true"
      data-execution-turn-id={String(turn?.turnId || '').trim() || undefined}
      className={[
        'space-y-1',
        !tuckBelow ? 'mb-5' : (!hasStreamBody && showStatusRow ? '-mb-1.5' : ''),
        // The answer below in its own slot: take back that slot's spacing.
        foldedLineOnly && hasAnswer && !terminalAnswerItem && !showStatusRow ? '-mb-3' : '',
        enteringFromPrompt ? 'addom-turn-enter' : '',
      ].filter(Boolean).join(' ')}
    >
      {openingReasonItem ? (
        <CanonicalExecutionStream
          items={[openingReasonItem]}
          collapseReasoning
          live={false}
          threadId={turn?.threadId}
          turnId={turn?.turnId}
        />
      ) : null}
      {workItems.length > 0 ? (
        canFoldSettledWork ? (
          <div
            data-ui="settled-work-disclosure"
            data-work-expanded={workExpanded ? 'true' : 'false'}
          >
            <button
              type="button"
              data-ui="settled-work-toggle"
              aria-expanded={workExpanded}
              aria-controls={workPanelId}
              title={actionSummary || undefined}
              onClick={toggleWorkExpanded}
              className="group -mx-2 flex min-h-7 max-w-[calc(100%+1rem)] items-center gap-1.5 rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35"
            >
              <span className="chat-typo-exec-row-label min-w-0 truncate tabular-nums text-text-tertiary transition-colors group-hover:text-text-secondary">
                {foldedWorkLabel}
              </span>
              <ExecutionRowCaret open={workExpanded} />
            </button>
            {workExpanded ? (
              <div id={workPanelId} data-ui="settled-work-panel" className="relative mt-2 before:pointer-events-none before:absolute before:inset-y-0 before:-left-3.5 before:border-l-2 before:border-divider">
                <CanonicalExecutionStream
                  items={workItems}
                  collapseReasoning
                  live={false}
                  threadId={turn?.threadId}
                  turnId={turn?.turnId}
                />
              </div>
            ) : userMessageItems.map((item) => <TurnUserMessageRow key={item.id} item={item} />)}
          </div>
        ) : (
          <div>
            <CanonicalExecutionStream
              items={workItems}
              collapseReasoning
              live={isLiveTurn}
              answerFollows={Boolean(terminalAnswerItem)}
              tail={rowSpeaks ? tail : null}
              threadId={turn?.threadId}
              turnId={turn?.turnId}
            />
          </div>
        )
      ) : null}
      {terminalAnswerItem ? (
        <div
          className={[
            'w-full max-w-none pr-2 text-chat-text prose-chat chat-typo-content-prose min-w-0 break-words select-text',
            answerSpacing,
            isLiveTurn ? 'addom-live-answer-enter' : '',
          ].filter(Boolean).join(' ')}
          data-ui="execution-commentary"
          data-execution-item-id={terminalAnswerItem.id || undefined}
          data-terminal-answer="true"
        >
          <LiveTailContext.Provider value={drawing ? tail : null}>
            <FinalAnswerDocument
              text={String(terminalAnswerItem.label || '')}
              messageId={String(terminalAnswerItem.id || 'commentary')}
              threadId={turn?.threadId || ''}
              isStreaming={isLiveTurn}
              generatedArtifacts={generatedArtifacts}
            />
          </LiveTailContext.Provider>
        </div>
      ) : null}
      {statusRow}
    </section>
  )
}

export default memo(LiveExecutionStreamBlock)
