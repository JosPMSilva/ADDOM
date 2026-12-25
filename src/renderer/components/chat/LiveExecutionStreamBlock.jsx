import { hasOutputLimitTurn } from '../../../common/chat/output-limit-stop.mjs'
import { memo, useContext, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { LatestTurnIdContext, TurnOpeningReasonContext } from './latest-turn-context.mjs'
import { collectDelegationCompletionFailures } from '../../../common/chat/delegation-completion.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import {
  hasActiveCompaction,
} from './live-execution-stream-view-model.mjs'
import StreamActivityRow from './live-execution-stream-activity.jsx'
import LiveExecutionStreamHeader from './LiveExecutionStreamHeader.jsx'
import CanonicalExecutionStream, { PendingAnswerRow } from './CanonicalExecutionStream.jsx'
import { PENDING_TEXT_LINGER_MS, streamShowsText } from './undecided-answer-text.mjs'
import CompactionNotice from './CompactionNotice.jsx'
import CompactionWaitNotice from './CompactionWaitNotice.jsx'
import { findCompactionActivity, isManualCompactionActivity } from './compaction-notice-model.mjs'
import useAgentRunStore from '../../store/useAgentRunStore.js'
import useChatStore from '../../store/useChatStore.js'
import { isTurnQuestionPending } from './pending-turn-question.mjs'
import { threadHasFanoutDecision, threadHasPendingApproval } from './turn-waiting-on-user.mjs'
import useToolStore from '../../store/useToolStore.js'
import useLocalModelStartStore from '../../store/useLocalModelStartStore.js'
import {
  agentReferenceFingerprint,
  insertAgentReferenceGroups,
  selectTurnAgentReferences,
  selectTurnSubagentCount,
  selectTurnCutOffCount,
} from '../../store/agents/agent-stream-references.mjs'
import { buildExecutionStreamItems } from './live-execution-stream-items.mjs'
import { summarizeExecutionHeader } from './execution-collapsed-summary.mjs'
import { canContinueExecutionTurn } from './interrupted-turn-action.mjs'
import { rememberDisclosure, rememberedDisclosure } from './timeline-disclosure-memory.mjs'
import { resolveExecutionCapabilityProfile, EXECUTION_CAPABILITY_PROFILES, resolveExecutionFamilyFromProviderId } from '../../../common/chat/execution-capabilities.mjs'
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

function LiveExecutionStreamBlock({
  turn: turnFromTimeline = null,
  isLiveTurn = false,
  finalAnswerStarted = false,
  onContinueInterruptedTurn,
  onRetryTurn = null,
  headerDockPosition = '',
  filesHint = null,
  usageActivities = null,
  // True when the next row is this turn's own (its runbook, files or answer): the block tucks it up close.
  tuckBelow = true,
  // Set where a compaction-only turn is automatic (a helper turn), so its row stays.
  keepCompactionRow = false,
  // A live step's undecided text, drawn as the stream's last row (undecided-answer-text.mjs).
  pendingAnswerText = '',
  // True once the turn's answer bubble is shown below this card, so undecided text clears at once.
  answerBubbleShown = false,
  // The turn's failure or warnings (turn-notices.mjs), shown in the status row.
  notices = NO_NOTICES,
  onCompact = null,
  actionsDisabled = false,
}) {
  const { t, locale } = useRendererTranslation(['core'])
  // The timeline passes which turn this is (its id and status); the block reads the turn itself, so
  // an event re-renders the block of its own turn, not the whole timeline. A turn the store does
  // not hold yet (a reply that just started) is the timeline's placeholder.
  const timelineTurnId = String(turnFromTimeline?.turnId || '').trim()
  const storedTurn = useChatStore((state) => (timelineTurnId ? state.liveExecution?.turnsById?.[timelineTurnId] : undefined))
  const turn = storedTurn || turnFromTimeline
  // A live turn changes with every event, and events come in bursts, each a store update React
  // renders at once. The stream is built from a deferred copy of the turn: React builds it again
  // only when it has time, and drops a build a newer event made stale, so a burst costs one build.
  const streamTurn = useDeferredValue(turn)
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
  const disclosureKey = turn?.turnId ? `execution-stream:${turn.turnId}` : ''
  const [expanded, setExpanded] = useState(() => rememberedDisclosure(disclosureKey) ?? isLiveTurn)
  const [userToggled, setUserToggled] = useState(() => rememberedDisclosure(disclosureKey) !== undefined)

  // A reply that has just started is the timeline's placeholder turn until the store holds it:
  // it has no item order yet, and shows the "Starting turn" row.
  const pendingTurn = !Array.isArray(streamTurn?.itemOrder)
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
  // A fingerprint keeps this turn off the agent event hot path: it re-renders only when one of its
  // own child references would look different.
  // An agent's own turn names its node instead (see selectTurnAgentReferences).
  const agentScope = turn?.agentScope || null
  const agentFingerprint = useAgentRunStore(
    (state) => agentReferenceFingerprint(state, turn?.turnId, agentScope),
  )
  const streamItems = useMemo(() => {
    if (!agentFingerprint) return canonicalItems
    const references = selectTurnAgentReferences(useAgentRunStore.getState(), turn?.turnId, agentScope)
    return insertAgentReferenceGroups(canonicalItems, references, { standIn: true })
  }, [agentFingerprint, agentScope, canonicalItems, turn?.turnId])
  const headerExpanded = expanded && streamItems.length > 0
  const normalizedTurnStatus = String(turn?.status || (isLiveTurn ? 'active' : 'done')).trim().toLowerCase()
  const completed = !isLiveTurn && normalizedTurnStatus === 'done'
  const { collapsedSummary, failureSummary } = useMemo(() => {
    // Expanded live streams can be large. Only settled turns keep a failure count when open.
    if (headerExpanded && !completed) return {}
    void locale
    const subagentCount = agentFingerprint ? selectTurnSubagentCount(useAgentRunStore.getState(), turn?.turnId, agentScope) : 0
    const agentCutOffCount = agentFingerprint ? selectTurnCutOffCount(useAgentRunStore.getState(), turn?.turnId, agentScope) : null
    // One row per helper conversation, so a helper given a second task is still one agent in the header.
    const turnAgentCount = agentFingerprint ? selectTurnAgentReferences(useAgentRunStore.getState(), turn?.turnId, agentScope).length : null
    const result = summarizeExecutionHeader({ items: canonicalItems, t, subagentCount, agentCutOffCount, turnAgentCount })
    return {
      collapsedSummary: completed ? result.actions : result.summary,
      failureSummary: completed ? result.failures : '',
    }
  }, [agentFingerprint, agentScope, canonicalItems, completed, headerExpanded, t, locale, turn?.turnId])
  useEffect(() => {
    const remembered = rememberedDisclosure(disclosureKey)
    if (remembered !== undefined) setExpanded(remembered)
    setUserToggled(remembered !== undefined)
  }, [disclosureKey])

  useEffect(() => {
    if (!userToggled) setExpanded(isLiveTurn)
  }, [isLiveTurn, userToggled, turn?.turnId])

  const turnPanelId = String(turn?.turnId || '').trim()
    ? `live-execution-turn-panel-${String(turn.turnId).trim()}`
    : undefined
  // Pending text that a tool call just cleared stays until this card's own rows hold it, so the move
  // into the stream draws no empty frame (undecided-answer-text.mjs).
  const lastPendingRef = useRef('')
  const [, setLingerExpired] = useState(0)
  if (pendingAnswerText) lastPendingRef.current = pendingAnswerText
  else if (!isLiveTurn || answerBubbleShown || streamShowsText(streamItems, lastPendingRef.current)) lastPendingRef.current = ''
  const lingeringText = pendingAnswerText ? '' : lastPendingRef.current
  useEffect(() => {
    if (!lingeringText) return undefined
    const timer = setTimeout(() => {
      lastPendingRef.current = ''
      setLingerExpired((count) => count + 1)
    }, PENDING_TEXT_LINGER_MS)
    return () => clearTimeout(timer)
  }, [lingeringText])
  const shownPendingText = pendingAnswerText || lingeringText
  const pendingRow = isLiveTurn && shownPendingText
    ? <PendingAnswerRow text={shownPendingText} turnId={String(turn?.turnId || '')} />
    : null
  const closedByApp = useMemo(() => (
    normalizedTurnStatus === 'interrupted'
      ? events.some((event) => /application_restart_recovery|application_quit/.test(String(event?.activity?.detail || '')))
      : false
  ), [events, normalizedTurnStatus])
  const recoveredAfterClose = normalizedTurnStatus === 'interrupted' && closedByApp
  const delegationFailures = useMemo(() => (
    !isLiveTurn && normalizedTurnStatus === 'done'
      ? collectDelegationCompletionFailures(events)
      : { failed: 0, allFailed: false }
  ), [events, isLiveTurn, normalizedTurnStatus])
  const questionPending = useChatStore((state) => isTurnQuestionPending(state, turn || {}))
  // Held on an approval or an agent launch: say so instead of "Working…", as the sidebar and agents panel do.
  const decisionPending = useToolStore((state) => isLiveTurn && threadHasPendingApproval(state.pendingByThreadId, turn?.threadId))
  const fanoutPending = useChatStore((state) => isLiveTurn && threadHasFanoutDecision(state, turn?.threadId))
  const localModelPhase = useLocalModelStartStore((state) => (isLiveTurn && state.phases[turn?.threadId]) || '')
  const compactionRunning = isLiveTurn && (
    hasActiveCompaction(events)
    || canonicalItems.some((item) => item.kind === 'compaction' && item.phase === 'running')
  )
  // Only pass live activities to CanonicalExecutionStream while a compaction wait notice needs them;
  // passing a fresh array on every render breaks CanonicalExecutionStream's React.memo boundary.
  const liveCompactionActivities = useMemo(() => (
    isLiveTurn && compactionRunning ? events.map((event) => event.activity).filter(Boolean) : undefined
  ), [compactionRunning, events, isLiveTurn])
  // Failures are judged on the same tool steps as the header; agent groups replace the delegation step in streamItems.
  const noActionsLabel = t('core:executionStream.status.noActions', { defaultValue: 'No actions were run' })
  const statusLabel = questionPending || decisionPending || fanoutPending
    ? t('core:executionStream.status.waitingForYou', { defaultValue: 'Waiting for you' })
    : compactionRunning
    ? t('core:executionStream.compaction.running', { defaultValue: 'Compacting context' })
    : localModelPhase
    ? t(`core:executionStream.status.${localModelPhase === 'loading' ? 'loadingModel' : 'readingConversation'}`)
    : !isLiveTurn && hasOutputLimitTurn(turn)
    ? t('core:executionStream.status.outputLimitReached')
    : recoveredAfterClose
    ? t('core:chatRecoveryInterrupted', { defaultValue: 'Interrupted — the app closed' })
    : !isLiveTurn && normalizedTurnStatus === 'done' && events.some((event) => event?.activity?.noActionsRan === true)
      ? noActionsLabel
    : completed && delegationFailures.failed > 0
      ? t('core:agentFailureNotice.completedWithErrors', { defaultValue: 'Completed with errors' })
      : formatExecutionStreamStatusLabel(t, normalizedTurnStatus, isLiveTurn)
  const delegationFailed = completed && delegationFailures.failed > 0
  const latestTurnId = useContext(LatestTurnIdContext)
  const isNewestTurn = !!turn?.turnId && turn.turnId === latestTurnId
  const headerNotices = useMemo(() => {
    void locale
    if (isLiveTurn) return NO_NOTICES
    const shown = statusLabel === noActionsLabel ? notices.map((notice) => (notice.reason ? { ...notice, text: notice.reason } : notice)) : notices
    if (!delegationFailed) return shown
    return [...shown, {
      id: 'delegation-failure-notice',
      tone: 'warning',
      text: delegationFailures.allFailed
        ? t('core:agentFailureNotice.allFailed', { defaultValue: 'The delegated agents failed. The parent continued with its own answer.' })
        : t('core:agentFailureNotice.partialFailed', { defaultValue: 'Some delegated agents failed. Review their errors in Agents.' }),
    }]
  }, [delegationFailed, delegationFailures.allFailed, isLiveTurn, locale, noActionsLabel, notices, statusLabel, t])
  const itemCount = streamItems.length
  // While a compaction runs the header says so; no "Starting turn" row under it.
  const shouldRenderPendingPlaceholder = itemCount === 0 && isLiveTurn && !compactionRunning && pendingTurn
  // Until the first row arrives the block is its header alone, with a waiting bar on its lower edge.
  const awaitingFirstRow = itemCount === 0 && isLiveTurn && !pendingTurn && !compactionRunning
  // A turn that has just been sent comes down out of the prompt; one opened mid-run does not move.
  const [enteringFromPrompt] = useState(() => isLiveTurn && itemCount === 0)
  const stoppedFromOutside = itemCount > 0 && isNewestTurn && headerNotices.some((notice) => notice.canContinue)
  const shouldRenderInterruptedAction = (canContinueExecutionTurn(turn, { latestTurnId }) || stoppedFromOutside)
    && typeof onContinueInterruptedTurn === 'function'

  // A live chat turn that is only a compaction (a /compact run): the header already reads
  // "Compacting context", so it shows no row repeating it; a pending retry still shows under the
  // header. A compaction among other steps, or in a helper turn, keeps its row in the stream.
  const compactionOnly = !keepCompactionRow && compactionRunning && itemCount > 0 && streamItems.every((item) => item.kind === 'compaction')
  const canExpand = (itemCount > 0 && !compactionOnly) || shouldRenderPendingPlaceholder
  // Every ended turn settles to a small line, so long chats stay calm; its box returns only while opened.
  // A question still waiting on the user has not ended.
  const settledLine = !isLiveTurn && !questionPending && !(expanded && canExpand)
  if (!turn) return null
  // A finished turn that only compacted (a /compact run) is the notice row alone, not a turn card.
  const compactionActivity = !isLiveTurn && !finalAnswerStarted && normalizedTurnStatus === 'done'
    ? findCompactionActivity(events.map((event) => event.activity))
    : null
  if (compactionActivity && (isManualCompactionActivity(compactionActivity) || itemCount === 0
    || streamItems.every((item) => item.kind === 'compaction'))) {
    return (
      <>
        <CompactionNotice activity={compactionActivity} className="px-1" />
      </>
    )
  }

  return (
    <>
    <section
      data-live-execution-stream-root="true"
      data-turn-header-dock={headerDockPosition || undefined}
      data-turn-header-dock-joined={headerDockPosition ? 'true' : undefined}
      className={[
        // Ending its turn (another turn or the composer below), the block keeps a turn's bottom space
        // (chat-turn-shell.css), collapsed or expanded; it tucks only its own turn's rows up close.
        settledLine ? (tuckBelow ? '-mb-1.5' : 'mb-5') : headerDockPosition ? '' : 'rounded-lg bg-surface-panel-alt',
        !settledLine && !headerDockPosition && !tuckBelow ? 'mb-5' : '',
        enteringFromPrompt ? 'addom-turn-enter' : '',
      ].filter(Boolean).join(' ')}
    >
      <div
        className={`relative px-1${settledLine ? '' : ' py-1'}`}
        data-ui="live-execution-header-shell"
        data-floating={headerDockPosition ? 'false' : 'true'}
      >
        {awaitingFirstRow && <span className="addom-wait-bar" data-ui="live-execution-wait-bar" aria-hidden="true" />}
        <LiveExecutionStreamHeader
          t={t}
          canExpand={canExpand}
          expanded={expanded && canExpand}
          onToggle={() => {
            rememberDisclosure(disclosureKey, !expanded)
            setUserToggled(true)
            setExpanded(!expanded)
          }}
          panelId={canExpand ? turnPanelId : undefined}
          isLiveTurn={isLiveTurn}
          statusLabel={statusLabel}
          collapsedSummary={collapsedSummary}
          failureSummary={failureSummary}
          quiet={settledLine}
          turn={turn}
          onContinue={shouldRenderInterruptedAction
            ? () => onContinueInterruptedTurn(turn)
            : null}
          onRetry={!isLiveTurn && typeof onRetryTurn === 'function' ? onRetryTurn : null}
          filesHint={filesHint}
          usageActivities={usageActivities}
          notices={headerNotices}
          canSwitchAccount={isNewestTurn && headerNotices.some((notice) => notice.canSwitchAccount)}
          onCompact={onCompact}
          actionsDisabled={actionsDisabled}
        />
        {compactionOnly && <CompactionWaitNotice activities={liveCompactionActivities} />}
      </div>

      {pendingRow && !(expanded && canExpand) ? <div className="px-1 pb-1">{pendingRow}</div> : null}
      <div
        id={turnPanelId}
        className={expanded && canExpand ? `px-1 pb-1 pt-1${isLiveTurn ? ' addom-stream-body-enter' : ''}` : 'hidden'}
        hidden={!expanded || !canExpand}
      >
        {/* A collapsed turn keeps only its empty panel: its rows mount when it is opened. */}
        {expanded && canExpand ? (
        <div className="space-y-2">
          {shouldRenderPendingPlaceholder ? (
            // The box of the stream's own rows, so the first of them takes its place without a shift.
            <div className="flex min-h-7 items-center px-2 py-0.5" data-ui="execution-starting-row">
              <StreamActivityRow
                row={{
                  id: `live-execution-placeholder:${String(turn?.turnId || 'active').trim() || 'active'}`,
                  label: t('core:executionStream.transport.startingTurn', { defaultValue: 'Starting turn' }),
                  toneClass: 'text-text-primary',
                  showDots: true,
                }}
              />
            </div>
          ) : (
            <CanonicalExecutionStream
              items={streamItems}
              collapseReasoning
              live={isLiveTurn}
              threadId={turn?.threadId}
              turnId={turn?.turnId}
              activities={liveCompactionActivities}
            />
          )}
          {/* The stream's rows sit 4px apart (space-y-1); this one joins them. */}
          {pendingRow ? <div className="-mt-1">{pendingRow}</div> : null}
        </div>
        ) : null}
      </div>
    </section>
    </>
  )
}

export default memo(LiveExecutionStreamBlock)
