import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import AgentStreamReferenceGroup from '../agents/AgentStreamReferenceGroup.jsx'
import { MemoAssistantRichContent as AssistantRichContent } from './AssistantRichContent.jsx'
import HistoryRevealControl from '../ui/HistoryRevealControl.jsx'
import { ChartStreamingContext } from './charts/chart-streaming-context.mjs'
import CompactionNotice, { CompactionFailedRow } from './CompactionNotice.jsx'
import CompactionWaitNotice from './CompactionWaitNotice.jsx'
import ExecutionEvidenceDisclosure from './ExecutionEvidenceDisclosure.jsx'
import ExecutionStatusMark, { ExecutionRowCaret } from './ExecutionStatusMark.jsx'
import ExecutionToolRowLabel, { ExecutionRowMeta } from './ExecutionToolRowLabel.jsx'
import { ExecutionOpenRowsContext, useExecutionGroupOpen, useExecutionRowOpen } from './execution-open-rows.mjs'
import { toolClusterSummaryPieces } from './live-execution-stream-clusters.mjs'
import { recoveredExecutionFailures } from './execution-collapsed-summary.mjs'
import { thoughtDetailText, thoughtTitles } from './live-execution-stream-thoughts.mjs'
import { groupExecutionStreamItems } from './execution-stream-grouping.mjs'
import { formatExecutionTime } from './execution-time-format.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

const INITIAL_CANONICAL_ROW_LIMIT = 80
const CANONICAL_ROW_BATCH_SIZE = 80
const EMPTY_RECOVERED = new Set()

// A thought being written stays one row: its text opens with the row (and keeps streaming there), so
// long reasoning never fills the stream. The seconds show a long think is still moving.
function ThinkingElapsed({ startedAt = 0 }) {
  const { locale } = useRendererTranslation()
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  const start = Number(startedAt || 0) || 0
  const seconds = start > 0 ? Math.floor((Date.now() - start) / 1000) : 0
  if (seconds < 1) return null
  return (
    // A qualifier of the row like a read's line range: same face, size, colour and baseline.
    <ExecutionRowMeta data-ui="execution-thought-elapsed">
      {formatExecutionTime({ seconds, startedAt: start, locale })}
    </ExecutionRowMeta>
  )
}

// Why ADDOM started this turn itself: background work it was waiting on ended.
const TurnReasonRow = memo(function TurnReasonRow({ item = {} }) {
  const { t } = useTranslation('core')
  const label = item.reason === 'command_finished'
    ? t('chat.turnReasons.commandFinished', { defaultValue: 'Background command finished' })
    : t('chat.turnReasons.helpersReported', { defaultValue: 'Helpers reported' })
  return (
    <div data-ui="execution-turn-reason" className="chat-typo-exec-row-label py-0.5 pl-2 text-text-tertiary">{label}</div>
  )
})

// A message the user sent while the turn was running, at the point the model took it.
const TurnUserMessageRow = memo(function TurnUserMessageRow({ item = {} }) {
  const { t } = useTranslation('core')
  const attachments = Array.isArray(item.attachments) ? item.attachments : []
  const text = String(item.label || '')
  return (
    <div className="my-1 rounded-md border border-divider bg-surface-panel/40 px-2 py-1.5" data-ui="execution-user-message">
      <div className="chat-typo-exec-row-label text-text-tertiary">
        {t('chat.turnMessages.sentDuringTurn', { defaultValue: 'You, during this turn' })}
      </div>
      {/* Same size as the tool rows around it; the indent and primary colour set the message apart. */}
      {text ? (
        <div className="chat-typo-exec-row-label mt-0.5 cursor-text select-text whitespace-pre-wrap break-words pl-5 text-text-primary">{text}</div>
      ) : null}
      {attachments.length > 0 ? (
        <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-5" data-ui="execution-user-message-attachments">
          {attachments.map((part, idx) => {
            const isImage = part?.type === 'image' || part?.kind === 'image'
            const label = String(part?.filename || part?.fileName || (isImage ? 'Image' : 'File')).trim()
            return (
              <span
                key={part?.attachmentId || part?.id || idx}
                className="inline-flex max-w-[16rem] items-center gap-1.5 rounded border border-divider bg-surface px-1.5 py-0.5 text-[11px] text-text-secondary"
              >
                {isImage && part?.previewUrl ? (
                  <img src={part.previewUrl} alt={label} className="h-4 w-4 rounded-sm object-cover" />
                ) : null}
                <span className="truncate">{label}</span>
              </span>
            )
          })}
        </div>
      ) : null}
    </div>
  )
})

// A compaction at its place in the turn: a moving "Compacting context" line while the summary is
// written, then the checkpoint notice in the same place.
// A compaction still unapplied when its turn has settled failed (a failed auto compaction ends the turn).
const CompactionStreamRow = memo(function CompactionStreamRow({ item = {}, threadId = '', turnId = '', live = false, activities = [] }) {
  const { t } = useTranslation('core')
  if (item.phase === 'applied') {
    return <CompactionNotice activity={{ compactionResult: item.result, threadId, turnId }} />
  }
  if (item.phase === 'failed' || !live) return <CompactionFailedRow />
  return (
    <div data-ui="execution-compaction-running">
      <div role="status" className="flex min-h-7 items-center px-2 py-0.5">
        <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
          <span className="chat-typo-exec-row-label addom-shimmer-text">
            {t('executionStream.compaction.running', { defaultValue: 'Compacting context' })}
          </span>
          <ExecutionStatusMark mark="…" aria-hidden="true" />
        </span>
      </div>
      <CompactionWaitNotice activities={activities} />
    </div>
  )
})

const CanonicalCommentaryRow = memo(function CanonicalCommentaryRow({ item = {}, collapseReasoning = false, streaming = false }) {
  const { t } = useTranslation('core')
  const [expanded, setExpanded] = useExecutionRowOpen(item?.id)
  // Labels arrive normalized from buildExecutionStreamItems; the row draws them as they are.
  const label = String(item?.label || '')
  if (!label.trim()) return null
  const isStage = item.kind === 'stage'
  const isReasoning = item.kind === 'reasoning'
  const panelId = item?.id
    ? `execution-thought-${String(item.id).replace(/[^a-z0-9_-]/gi, '-')}`
    : undefined

  if (!collapseReasoning || isStage || !isReasoning) {
    return (
      <div
        className={`min-h-7 px-2 py-1 text-text-secondary ${isStage ? 'italic text-text-tertiary' : ''}`}
        data-ui={`execution-${item.kind}`}
      >
        <ChartStreamingContext.Provider value={streaming}>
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
          : <ExecutionToolRowLabel verb={thoughtVerb} />}
      {streaming ? <ThinkingElapsed startedAt={item.startedAt} /> : null}
    </span>
  )

  return (
    <div
      data-ui="execution-reasoning"
      data-execution-item-id={item?.id || undefined}
      data-thought-collapsed={canOpen && expanded ? 'false' : 'true'}
    >
      {canOpen ? (
        <button
          type="button"
          className="group flex min-h-7 w-full items-center rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35"
          aria-expanded={expanded}
          aria-controls={panelId}
          aria-label={title ? `${toggleLabel}: ${title}` : toggleLabel}
          onClick={() => setExpanded((value) => !value)}
        >
          <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
            {rowText}
            <ExecutionRowCaret open={expanded} className="text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
          </span>
        </button>
      ) : (
        // A single title says all the thought holds, so the row is text, with nothing to open.
        <div className="flex min-h-7 w-full items-center px-2 py-0.5" data-ui="execution-thought-row">{rowText}</div>
      )}
      {canOpen && expanded ? (
        <div id={panelId} className="ml-5 pb-2 pt-1 text-text-secondary" data-ui="execution-thought-detail">
          <ChartStreamingContext.Provider value={streaming}>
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

const ExecutionGroupRow = memo(function ExecutionGroupRow({ group, renderItem, recovered = new Set() }) {
  const { t } = useTranslation('core')
  const [expanded, setExpanded] = useExecutionGroupOpen(group.items)
  // A failure a later step corrected stays in the expanded steps but is not the group's outcome.
  const outcomeTools = group.tools.filter((item) => !recovered.has(item))
  const tools = outcomeTools.length > 0 ? outcomeTools : group.tools
  const failed = tools.find((item) => FAILED_STATES.has(String(item?.state || '').toLowerCase()))
  const statusMark = (failed || tools[tools.length - 1])?.statusMark || ''
  const panelId = `execution-group-${String(group.id).replace(/[^a-z0-9_-]/gi, '-')}`
  // Open, the rows below name each step; the label keeps only the counts.
  const { done, outcome } = toolClusterSummaryPieces(tools, { identities: !expanded })
  return (
    <div data-ui="execution-group" data-group-collapsed={expanded ? 'false' : 'true'}>
      <button
        type="button"
        className="group flex min-h-7 w-full items-center rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
          <span className="flex min-w-0">
            <ExecutionToolRowLabel verb={done} />
            {outcome ? <ExecutionToolRowLabel verb={outcome} className="max-w-[60%] shrink-0 whitespace-pre" /> : null}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <ExecutionRowCaret open={expanded} className="text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
            <ExecutionStatusMark
              mark={statusMark}
              {...(failed ? { role: 'img', 'aria-label': t('executionStream.status.failed') } : { 'aria-hidden': 'true' })}
            />
          </span>
        </span>
      </button>
      {expanded ? (
        <div id={panelId} className="ml-3 space-y-1 border-l border-divider pl-1" data-ui="execution-group-detail">
          {group.items.map((item) => renderItem(item))}
        </div>
      ) : null}
    </div>
  )
})

// A live step's undecided text, drawn as the commentary row it most likely becomes: when a tool call
// follows, the commentary lands in this place with this look.
export const PendingAnswerRow = memo(function PendingAnswerRow({ text = '', turnId = '' }) {
  const item = useMemo(() => ({ id: `pending-answer:${turnId}`, kind: 'commentary', label: text }), [text, turnId])
  return (
    <div data-ui="execution-pending-answer">
      <CanonicalCommentaryRow item={item} streaming />
    </div>
  )
})

function CanonicalExecutionStream({
  items = NO_ACTIVITIES,
  collapseReasoning = false,
  live = false,
  threadId = '',
  turnId = '',
  activities = NO_ACTIVITIES,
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
  const streamingItem = live && (lastItem?.kind === 'reasoning' || lastItem?.kind === 'commentary') ? lastItem : null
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
    () => groupExecutionStreamItems(flatItems, { collapseReasoning, streamingItem, live }),
    [collapseReasoning, flatItems, live, streamingItem],
  )
  const hiddenRowCount = Math.max(0, groupedItems.length - visibleRowCount)
  const visibleGroupedItems = useMemo(
    () => (hiddenRowCount > 0 ? groupedItems.slice(-visibleRowCount) : groupedItems),
    [groupedItems, hiddenRowCount, visibleRowCount],
  )
  // Folded group rows never contain streamingItem; keeping this callback free of streamingItem lets
  // memo(ExecutionGroupRow) skip re-renders on every live reasoning chunk.
  const renderSettledItem = useCallback((item) => {
    if (item.kind === 'agents') return <AgentStreamReferenceGroup key={item.id} item={item} />
    if (item.kind === 'tool') return <ExecutionEvidenceDisclosure key={item.id} item={item} />
    if (item.kind === 'user_message') return <TurnUserMessageRow key={item.id} item={item} />
    if (item.kind === 'turn_reason') return <TurnReasonRow key={item.id} item={item} />
    if (item.kind === 'compaction') return <CompactionStreamRow key={item.id} item={item} threadId={threadId} turnId={turnId} live={live} activities={activities} />
    return (
      <CanonicalCommentaryRow
        key={item.id}
        item={item}
        collapseReasoning={collapseReasoning}
        streaming={false}
      />
    )
  }, [activities, collapseReasoning, live, threadId, turnId])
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
        {visibleGroupedItems.map((item) => (
          item.kind === 'group'
            ? <ExecutionGroupRow key={item.id} group={item} renderItem={renderSettledItem} recovered={recovered} />
            : item === streamingItem
              ? (
                <CanonicalCommentaryRow
                  key={item.id}
                  item={item}
                  collapseReasoning={collapseReasoning}
                  streaming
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
