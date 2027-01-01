import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import AgentStreamReferenceGroup from '../agents/AgentStreamReferenceGroup.jsx'
import { MemoAssistantRichContent as AssistantRichContent } from './AssistantRichContent.jsx'
import FinalAnswerDocument from './final-document/FinalAnswerDocument.jsx'
import HistoryRevealControl from '../ui/HistoryRevealControl.jsx'
import { ChartStreamingContext } from './charts/chart-streaming-context.mjs'
import CompactionNotice, { CompactionFailedRow } from './CompactionNotice.jsx'
import ExecutionEvidenceDisclosure from './ExecutionEvidenceDisclosure.jsx'
import { ExecutionRowCaret } from './ExecutionStatusMark.jsx'
import { MemoMessageBubble } from './MessageBubble.jsx'
import { StepImageStrip } from './StepImage.jsx'
import ExecutionToolRowLabel from './ExecutionToolRowLabel.jsx'
import { ExecutionOpenRowsContext, useExecutionGroupOpen, useExecutionRowOpen } from './execution-open-rows.mjs'
import { toolClusterSummaryPieces } from './live-execution-stream-clusters.mjs'
import { recoveredExecutionFailures } from './execution-collapsed-summary.mjs'
import { thoughtDetailText, thoughtTitles } from './live-execution-stream-thoughts.mjs'
import { RowHeading } from './LiveTurnTail.jsx'
import { LiveTailContext } from './live-tail-context.mjs'
import { groupExecutionStreamItems } from './execution-stream-grouping.mjs'

const INITIAL_CANONICAL_ROW_LIMIT = 80
const CANONICAL_ROW_BATCH_SIZE = 80
const EMPTY_RECOVERED = new Set()

// A thought being written stays one row: its text opens with the row (and keeps streaming there), so
// long reasoning never fills the stream. The seconds show a long think is still moving.
// Why ADDOM started this turn itself: background work it was waiting on ended.
const TurnReasonRow = memo(function TurnReasonRow({ item = {} }) {
  const { t } = useTranslation('core')
  const label = item.reason === 'command_finished'
    ? t('chat.turnReasons.commandFinished', { defaultValue: 'Background command finished' })
    : t('chat.turnReasons.helpersReported', { defaultValue: 'Helpers reported' })
  return (
    <div data-ui="execution-turn-reason" className="chat-typo-exec-row-label -mx-2 py-0.5 pl-2 text-text-tertiary">{label}</div>
  )
})

// A message the user sent while the turn was running, at the point the model took it. It looks like
// any other message of theirs.
export const TurnUserMessageRow = memo(function TurnUserMessageRow({ item = {} }) {
  const text = String(item.label || '')
  const message = useMemo(() => ({
    id: item.id,
    role: 'user',
    content: item.attachments?.length > 0 ? [...(text ? [{ type: 'text', text }] : []), ...item.attachments] : text,
    ...(item.at ? { createdAt: item.at } : {}),
  }), [item.at, item.attachments, item.id, text])
  return (
    <div className="-mb-2 pt-3" data-ui="execution-user-message">
      <MemoMessageBubble message={message} />
    </div>
  )
})

// A compaction at its place in the turn. The turn's own line says one is running; one still unapplied
// here failed (a failed auto compaction ends the turn).
const CompactionStreamRow = memo(function CompactionStreamRow({ item = {}, threadId = '', turnId = '' }) {
  if (item.phase === 'applied') {
    return <div className="-mx-2"><CompactionNotice activity={{ compactionResult: item.result, threadId, turnId }} /></div>
  }
  return <div className="-mx-2"><CompactionFailedRow /></div>
})

const CanonicalCommentaryRow = memo(function CanonicalCommentaryRow({
  item = {},
  collapseReasoning = false,
  streaming = false,
  threadId = '',
  generatedArtifacts = undefined,
}) {
  const { t } = useTranslation('core')
  const [expanded, setExpanded] = useExecutionRowOpen(item?.id)
  // Labels arrive normalized from buildExecutionStreamItems; assistant prose passes verbatim.
  const label = String(item?.label || '')
  const isTerminalAnswer = item?.isTerminalAnswer === true
  const hasArtifacts = isTerminalAnswer && Array.isArray(generatedArtifacts) && generatedArtifacts.length > 0
  if (!label.trim() && !hasArtifacts) return null
  const isStage = item.kind === 'stage'
  const isReasoning = item.kind === 'reasoning'
  const panelId = item?.id
    ? `execution-thought-${String(item.id).replace(/[^a-z0-9_-]/gi, '-')}`
    : undefined

  // All assistant prose (mid-turn and final) renders in place with FinalAnswerDocument.
  if (item.kind === 'commentary') {
    return (
      <div
        className="prose-chat chat-typo-content-prose w-full min-w-0 max-w-none select-text break-words py-1 pr-2 text-chat-text"
        data-ui="execution-commentary"
        data-execution-item-id={item?.id || undefined}
        data-terminal-answer={isTerminalAnswer ? 'true' : undefined}
      >
        <FinalAnswerDocument
          text={label}
          messageId={String(item?.id || 'commentary')}
          threadId={threadId}
          isStreaming={streaming}
          generatedArtifacts={isTerminalAnswer ? generatedArtifacts : undefined}
        />
      </div>
    )
  }

  if (!collapseReasoning || isStage || !isReasoning) {
    return (
      <div
        className={`-mx-2 min-h-7 px-2 py-1 text-text-secondary ${isStage ? 'italic text-text-tertiary' : ''}`.trim()}
        data-ui={`execution-${item.kind}`}
      >
        <ChartStreamingContext.Provider value={streaming ? label : ''}>
          <AssistantRichContent
            text={label}
            isStreaming={streaming}
            keyPrefix={`canonical:${item.id || item.kind}`}
            mode="execution-stream"
            typographyRole="exec-reasoning"
            className="max-w-none"
          />
        </ChartStreamingContext.Provider>
      </div>
    )
  }

  const thoughtVerb = streaming ? t('executionStream.thought.thinking', { defaultValue: 'Thinking…' })
    : t('executionStream.thought.verb', { defaultValue: 'Reasoned' })
  // A titled thought's row names its newest title, live or settled. A thought that is only titles has
  // nothing more to stream below the row; its parts open with the row, unless it is that one title.
  const title = thoughtTitles(item).at(-1) || ''
  const body = thoughtDetailText(item, title)
  const canOpen = Boolean(body.trim())
  const toggleLabel = expanded
    ? t('executionStream.thought.hide', { defaultValue: 'Hide reasoning' })
    : t('executionStream.thought.show', { defaultValue: 'Show reasoning' })
  const rowText = (
    // Baseline, not centre: the smaller seconds sit on the title's baseline as a line range does.
    <span className="flex min-w-0 items-baseline">
      {title && streaming
        // The shimmer sets its own colours, as the running compaction row does.
        ? <span className="chat-typo-exec-row-label addom-shimmer-text min-w-0 truncate" data-ui="execution-thought-title">{title}</span>
        : title
          ? <ExecutionToolRowLabel label={title} />
          : <ExecutionToolRowLabel verb={thoughtVerb} running={streaming} />}
    </span>
  )

  return (
    <div
      className="-mx-2"
      data-ui="execution-reasoning"
      data-execution-item-id={item?.id || undefined}
      data-thought-collapsed={canOpen && expanded ? 'false' : 'true'}
    >
      <RowHeading>{canOpen ? (
        <button
          type="button"
          className="group flex min-h-7 w-full items-center rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35"
          aria-expanded={expanded}
          aria-controls={panelId}
          aria-label={title ? `${toggleLabel}: ${title}` : toggleLabel}
          onClick={() => setExpanded((value) => !value)}
        >
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            {rowText}
            <ExecutionRowCaret open={expanded} />
          </span>
        </button>
      ) : (
        // A single title says all the thought holds, so the row is text, with nothing to open.
        <div className="flex min-h-7 w-full items-center px-2 py-0.5" data-ui="execution-thought-row">{rowText}</div>
      )}</RowHeading>
      {canOpen && expanded ? (
        <div id={panelId} className="ml-5 pb-2 pt-1 text-text-secondary" data-ui="execution-thought-detail">
          <ChartStreamingContext.Provider value={streaming ? body : ''}>
            <AssistantRichContent
              text={body}
              isStreaming={streaming}
              keyPrefix={`canonical-thought:${item.id || item.kind}`}
              mode="execution-stream"
              typographyRole="exec-reasoning"
              className="max-w-none"
            />
          </ChartStreamingContext.Provider>
        </div>
      ) : null}
    </div>
  )
})

const FAILED_STATES = new Set(['failed', 'error'])
const NO_ACTIVITIES = Object.freeze([])

const ExecutionGroupRow = memo(function ExecutionGroupRow({ group, precedingTool, renderItem, recovered = new Set() }) {
  const { t } = useTranslation('core')
  const [expanded, setExpanded] = useExecutionGroupOpen(group.items)
  const rolls = Boolean(useContext(LiveTailContext)?.props.rolls)
  // A failure a later step corrected stays in the expanded steps but is not the group's outcome.
  const outcomeTools = group.tools.filter((item) => !recovered.has(item))
  const tools = outcomeTools.length > 0 ? outcomeTools : group.tools
  const failed = tools.find((item) => FAILED_STATES.has(String(item?.state || '').toLowerCase()))
  const running = tools[tools.length - 1]?.statusMark === '…'
  const panelId = `execution-group-${String(group.id).replace(/[^a-z0-9_-]/gi, '-')}`
  // Open, the rows below name each step; the label keeps only the counts.
  const { done, outcome, active, newest = '' } = toolClusterSummaryPieces(tools, { identities: !expanded, precedingTool })
  return (
    <div className="-mx-2" data-ui="execution-group" data-group-collapsed={expanded ? 'false' : 'true'}>
      <RowHeading><button
        type="button"
        className="group flex min-h-7 w-full items-center rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="flex min-w-0 items-baseline">
            {done ? <ExecutionToolRowLabel verb={done} newest={rolls ? newest || (outcome || active ? '' : done) : ''} /> : null}
            {outcome ? <ExecutionToolRowLabel verb={outcome} newest={!rolls || newest || active ? '' : outcome.slice(2)} className={`shrink-0 whitespace-pre${done ? ' max-w-[60%]' : ''}`} /> : null}
            {/* Open, the running step's own row moves; the group's line stays still. */}
            {active ? <ExecutionToolRowLabel verb={active} newest={rolls ? active.replace(/^, /, '') : ''} running={running && !expanded} className="whitespace-pre" /> : null}
          </span>
          <ExecutionRowCaret open={expanded} />
          {failed ? <span className="sr-only">{t('executionStream.status.failed')}</span> : null}
        </span>
      </button></RowHeading>
      {expanded ? (
        <div id={panelId} className="ml-3 space-y-1 border-l border-divider pl-3 pr-2" data-ui="execution-group-detail">
          {/* The group's own line has the turn's time. */}
          <LiveTailContext.Provider value={null}>{group.items.map((item) => renderItem(item))}</LiveTailContext.Provider>
        </div>
      ) : <StepImageStrip items={group.tools} />}
    </div>
  )
})

// The rows that can carry the live turn's time.
const TAIL_KINDS = new Set(['group', 'tool', 'reasoning', 'agents'])

function CanonicalExecutionStream({
  items = NO_ACTIVITIES,
  collapseReasoning = false,
  live = false,
  // The turn's words are being written below, so no step here is the newest one any more.
  answerFollows = false,
  // The live turn's time, shown beside the newest row.
  tail = null,
  threadId = '',
  turnId = '',
  generatedArtifacts = undefined,
} = {}) {
  const { t } = useTranslation('core')
  const openRowsRef = useRef(null)
  if (!openRowsRef.current) openRowsRef.current = new Set()
  const [visibleRowCount, setVisibleRowCount] = useState(INITIAL_CANONICAL_ROW_LIMIT)
  useEffect(() => {
    setVisibleRowCount(INITIAL_CANONICAL_ROW_LIMIT)
  }, [turnId])
  const flatItems = useMemo(() => items.flatMap((item) => item.kind === 'cluster' ? (item.items || []) : [item]), [items])
  // Only the newest entry of a live turn can still be streaming; earlier thoughts stay folded.
  // Commentary counts too: answer text can arrive there, with a code fence that is still open.
  const lastItem = flatItems[flatItems.length - 1]
  const streamingItem = live && !answerFollows && (lastItem?.kind === 'reasoning' || lastItem?.kind === 'commentary') ? lastItem : null
  // An agent group stands in for the delegation that started its agents, so a refused request
  // before it reads as corrected, as it does in the header.
  // Reuse the previous Set when its members match so memoized group rows skip re-renders while reasoning streams.
  const recoveredRef = useRef(EMPTY_RECOVERED)
  const recovered = useMemo(() => {
    const next = recoveredExecutionFailures(flatItems.flatMap((item) => (
      item.kind === 'tool' ? [item] : item.kind === 'agents' ? [{ toolKind: 'agent', state: 'succeeded' }] : []
    )))
    const prev = recoveredRef.current
    if (prev.size === next.size) {
      let same = true
      for (const entry of next) {
        if (!prev.has(entry)) {
          same = false
          break
        }
      }
      if (same) return prev
    }
    recoveredRef.current = next
    return next
  }, [flatItems])
  const groupedItems = useMemo(
    () => groupExecutionStreamItems(flatItems, { collapseReasoning, streamingItem, live, answerFollows }),
    [answerFollows, collapseReasoning, flatItems, live, streamingItem],
  )
  const hiddenRowCount = Math.max(0, groupedItems.length - visibleRowCount)
  const visibleGroupedItems = useMemo(
    () => (hiddenRowCount > 0 ? groupedItems.slice(-visibleRowCount) : groupedItems),
    [groupedItems, hiddenRowCount, visibleRowCount],
  )
  // Folded group rows never contain streamingItem; keeping this callback free of streamingItem lets
  // memo(ExecutionGroupRow) skip re-renders on every live reasoning chunk.
  const renderSettledItem = useCallback((item) => {
    if (item.kind === 'agents') {
      return <div key={item.id} className="-mx-2"><AgentStreamReferenceGroup item={item} /></div>
    }
    if (item.kind === 'tool') {
      return <div key={item.id} className="-mx-2"><ExecutionEvidenceDisclosure item={item} /></div>
    }
    if (item.kind === 'user_message') return <TurnUserMessageRow key={item.id} item={item} />
    if (item.kind === 'turn_reason') return <TurnReasonRow key={item.id} item={item} />
    if (item.kind === 'compaction') return <CompactionStreamRow key={item.id} item={item} threadId={threadId} turnId={turnId} />
    return (
      <CanonicalCommentaryRow
        key={item.id}
        item={item}
        collapseReasoning={collapseReasoning}
        streaming={false}
        threadId={threadId}
        generatedArtifacts={generatedArtifacts}
      />
    )
  }, [collapseReasoning, generatedArtifacts, threadId, turnId])
  const tailIndex = tail ? visibleGroupedItems.findLastIndex((item) => TAIL_KINDS.has(item.kind)) : -1
  // Every row of a live turn has a provider, so a row stays the same one when the tail moves on.
  const withTail = (item, rowTail, row) => (live ? <LiveTailContext.Provider key={item.id} value={rowTail}>{row}</LiveTailContext.Provider> : row)
  const handleRevealEarlier = useCallback(() => {
    setVisibleRowCount((current) => current + CANONICAL_ROW_BATCH_SIZE)
  }, [])
  return (
    <ExecutionOpenRowsContext.Provider value={openRowsRef.current}>
      <div className="space-y-1" data-ui="canonical-execution-stream" data-live={live ? 'true' : undefined} data-text-selection-surface="execution">
        {hiddenRowCount > 0 ? (
          <HistoryRevealControl
            className="mb-1"
            label={t('executionStream.showEarlier', {
              defaultValue: 'Show earlier events ({{total}})',
              total: Math.min(hiddenRowCount, CANONICAL_ROW_BATCH_SIZE),
            })}
            onClick={handleRevealEarlier}
            dataUi="live-execution-show-earlier"
          />
        ) : null}
        {visibleGroupedItems.map((item, index) => withTail(
          item,
          index === tailIndex ? tail : null,
          item.kind === 'group'
            ? <ExecutionGroupRow key={item.id} group={item} precedingTool={live ? visibleGroupedItems[index - 1] : null} renderItem={renderSettledItem} recovered={recovered} />
            : item === streamingItem
              ? (
                <CanonicalCommentaryRow
                  key={item.id}
                  item={item}
                  collapseReasoning={collapseReasoning}
                  streaming
                  threadId={threadId}
                  generatedArtifacts={generatedArtifacts}
                />
              )
              : renderSettledItem(item)
        ))}
      </div>
    </ExecutionOpenRowsContext.Provider>
  )
}

// Memoized: it re-renders only when its props change (React memo, compared with Object.is).
export default memo(CanonicalExecutionStream)
