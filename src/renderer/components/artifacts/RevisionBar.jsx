import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../ui/Icon.jsx'
import { MenuSurface } from '../ui/MenuSurface.jsx'
import { POPUP_TREE, usePopupKeyboard } from '../ui/popup-keyboard.mjs'
import { formatRelativeCalendarDate, formatTime } from '../../i18n/formatters.mjs'
import { revisionGroupTitle, revisionProvenanceLabel } from './artifact-panel-labels.mjs'
import {
  EMPTY_REVISION_ID,
  comparisonFor,
  countLineChanges,
  defaultBaseFor,
  describeComparison,
  groupRevisions,
  revisionMoment,
  sameLocalDay,
  sameMinute,
} from './artifact-revision-timeline.mjs'

const TIMELINE_WIDTH = 420
const VIEWPORT_MARGIN = 8
// Line counts read each revision's text; a long history counts its newest rows only.
const MAX_COUNTED_ROWS = 200

const STEP_BUTTON = 'flex size-7 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-border/35 hover:text-text-primary disabled:pointer-events-none disabled:opacity-35'

export function LineCounts({ counts, t, className = '' }) {
  if (!counts) return null
  return (
    <span
      className={`shrink-0 whitespace-nowrap tabular-nums ${className}`}
      aria-label={t('artifacts.bar.lineCounts', { defaultValue: '{{added}} lines added, {{removed}} removed', added: counts.added, removed: counts.removed })}
    >
      {counts.added > 0 || counts.removed === 0 ? <span className="text-success">+{counts.added}</span> : null}
      {counts.added > 0 && counts.removed > 0 ? ' ' : null}
      {counts.removed > 0 ? <span className="text-danger">−{counts.removed}</span> : null}
    </span>
  )
}

/**
 * File history's bar: the change shown, stepped to the older or newer one, what it is compared
 * with, and its line counts. The label opens the history.
 */
export default function RevisionBar({
  t,
  locale,
  revisions = [],
  headRevId = null,
  baseRevId = null,
  counts = null,
  changedOnDisk = false,
  loadContent,
  onView,
  onCompareFrom,
}) {
  const triggerRef = useRef(null)
  const listId = useId()
  // Line counts by revision and base, kept while this file is shown so reopening the timeline reuses them.
  const countCacheRef = useRef(new Map())
  const [open, setOpen] = useState(false)
  const head = revisions.find((revision) => revision.id === headRevId) || null
  const base = revisions.find((revision) => revision.id === baseRevId) || null
  const { view, group, older, newer } = describeComparison(revisions, headRevId, baseRevId)
  const closeTimeline = useCallback((returnFocus) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus?.()
  }, [])

  if (!head) return null
  const moment = revisionMoment(head.created_at, locale)
  const label = view === 'line' && !newer
    ? changedOnDisk
      ? t('artifacts.timeline.latestRecorded', { defaultValue: 'Latest recorded' })
      : t('artifacts.timeline.latest', { defaultValue: 'Latest' })
    : t('artifacts.bar.rev', { defaultValue: 'Rev {{rev}}', rev: head.rev })
  const shownLabel = group.kind === 'original'
    ? t('artifacts.timeline.original', { defaultValue: 'Original file' })
    : baseRevId === EMPTY_REVISION_ID
      ? t('artifacts.bar.created', { defaultValue: 'File created' })
      : view === 'line' && group.kind === 'request'
        ? t('artifacts.bar.requestChanged', { defaultValue: 'What this request changed' })
        : t('artifacts.bar.editChanged', { defaultValue: 'What this edit changed' })

  return (
    <div className="flex min-w-0 items-center gap-0.5" data-ui="file-history-revision-bar">
      <button
        type="button"
        className={STEP_BUTTON}
        disabled={!older}
        onClick={() => older && onView({ headId: older.id, baseId: older.baseId })}
        aria-label={t('artifacts.bar.older', { defaultValue: 'Older revision' })}
        title={t('artifacts.bar.older', { defaultValue: 'Older revision' })}
        data-ui="file-history-older"
      >
        <Icon name="caret-left" size={13} />
      </button>
      <button
        type="button"
        className={STEP_BUTTON}
        disabled={!newer}
        onClick={() => newer && onView({ headId: newer.id, baseId: newer.baseId })}
        aria-label={t('artifacts.bar.newer', { defaultValue: 'Newer revision' })}
        title={t('artifacts.bar.newer', { defaultValue: 'Newer revision' })}
        data-ui="file-history-newer"
      >
        <Icon name="caret-right" size={13} />
      </button>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="tree"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        data-ui="file-history-revision-trigger"
        className={`ml-0.5 flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs transition-colors hover:bg-surface-border/35 ${open ? 'bg-surface-border/35 text-text-primary' : 'text-text-secondary'}`}
      >
        <span className="shrink-0 font-semibold text-text-primary">{label}</span>
        <span aria-hidden="true" className="text-text-tertiary">·</span>
        <span className="whitespace-nowrap">{moment}</span>
        <Icon name={open ? 'caret-up' : 'caret-down'} size={11} className="shrink-0 text-text-tertiary" />
      </button>
      {view === 'compare' ? (
        <span data-ui="file-history-compare-chip" className="ml-1.5 flex h-6 min-w-0 items-center gap-1 rounded-full border border-surface-border pl-2.5 pr-0.5 text-[11px] text-text-secondary">
          <span className="min-w-0 truncate">
            {base
              ? t('artifacts.bar.comparingFrom', { defaultValue: 'Comparing from rev {{rev}} · {{moment}}', rev: base.rev, moment: revisionMoment(base.created_at, locale) })
              : t('artifacts.bar.comparingFromEmpty', { defaultValue: 'Comparing from an empty file' })}
          </span>
          <button
            type="button"
            onClick={() => onView(comparisonFor(revisions, headRevId))}
            aria-label={t('artifacts.bar.clearCompare', { defaultValue: 'Stop comparing' })}
            title={t('artifacts.bar.clearCompare', { defaultValue: 'Stop comparing' })}
            className="flex size-5 shrink-0 items-center justify-center rounded-full text-text-tertiary transition-colors hover:bg-surface-border/45 hover:text-text-primary"
          >
            <Icon name="x" size={10} />
          </button>
        </span>
      ) : (
        <span className="ml-1.5 min-w-0 truncate text-[11px] text-text-tertiary" data-ui="file-history-since">
          {shownLabel}
        </span>
      )}
      <LineCounts counts={counts} t={t} className="ml-2 text-[11px]" />
      {changedOnDisk && view === 'line' && !newer ? (
        <span
          role="status"
          data-ui="file-history-changed-on-disk"
          className="ml-2 flex min-w-0 shrink items-center gap-1 text-[11px] text-warning"
          title={t('artifacts.bar.changedOnDiskHint', { defaultValue: 'The file was changed after this version, by a command or another program. Open it in the editor to see it as it is now.' })}
        >
          <Icon name="warning" size={12} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{t('artifacts.bar.changedOnDisk', { defaultValue: 'File changed since' })}</span>
        </span>
      ) : null}
      {open ? (
        <RevisionTimeline
          t={t}
          locale={locale}
          anchor={triggerRef.current}
          revisions={revisions}
          headRevId={headRevId}
          baseRevId={baseRevId}
          loadContent={loadContent}
          countCache={countCacheRef.current}
          listId={listId}
          onClose={closeTimeline}
          onView={(comparison) => { closeTimeline(true); onView(comparison) }}
          onCompareFrom={(id) => { closeTimeline(true); onCompareFrom(id) }}
          triggerRef={triggerRef}
        />
      ) : null}
    </div>
  )
}

// Counts reach the timeline in batches, so a long history renders a few times rather than once a row.
const COUNT_BATCH = 12

function comparisonKey({ headId, baseId }) {
  return `${headId}..${baseId}`
}

function useComparisonLineCounts(comparisons, loadContent, cache) {
  const [counts, setCounts] = useState(() => new Map(cache))
  useEffect(() => {
    let cancelled = false
    const texts = new Map([[EMPTY_REVISION_ID, '']])
    const textOf = async (id) => {
      if (!texts.has(id)) texts.set(id, String(await loadContent(id) ?? ''))
      return texts.get(id)
    }
    const run = async () => {
      let pending = 0
      const flush = () => {
        if (!pending || cancelled) return
        pending = 0
        setCounts(new Map(cache))
      }
      for (const comparison of comparisons.slice(0, MAX_COUNTED_ROWS)) {
        if (cancelled) return
        const key = comparisonKey(comparison)
        if (cache.has(key) || !comparison.baseId) continue
        try {
          const before = await textOf(comparison.baseId)
          cache.set(key, countLineChanges(before, await textOf(comparison.headId)))
          pending += 1
        } catch {
          // A revision that cannot be read shows no count; it is tried again the next time.
        }
        if (pending >= COUNT_BATCH) flush()
      }
      flush()
    }
    void run()
    return () => { cancelled = true }
  }, [cache, comparisons, loadContent])
  return counts
}

function RevisionTimeline({ t, locale, anchor, revisions, headRevId, baseRevId, loadContent, countCache, listId, onClose, onView, onCompareFrom, triggerRef }) {
  const rootRef = useRef(null)
  const groups = useMemo(() => groupRevisions(revisions), [revisions])
  const shown = useMemo(() => describeComparison(revisions, headRevId, baseRevId), [baseRevId, headRevId, revisions])
  // An edit shown on its own is listed under its line, so that line starts open.
  const editShown = shown.view === 'edit' || (shown.group && shown.group.id !== headRevId)
  const [expanded, setExpanded] = useState(() => new Set(editShown ? [shown.group.id] : []))
  const [placement, setPlacement] = useState(null)
  const rows = useMemo(() => groups.flatMap((group) => [
    { key: group.id, level: 1, group, revision: group.revisions[0], headId: group.id, baseId: group.baseId },
    ...(expanded.has(group.id) ? group.revisions.map((revision, index) => ({
      key: `edit:${revision.id}`,
      level: 2,
      group,
      revision,
      // The line above already names the newest edit's time.
      showTime: index === 0 ? false : !sameMinute(group.revisions[index - 1].created_at, revision.created_at),
      headId: revision.id,
      baseId: defaultBaseFor(revisions, revision.id),
    })) : []),
  ]), [expanded, groups, revisions])
  const counts = useComparisonLineCounts(rows, loadContent, countCache)
  const keyboard = usePopupKeyboard({ open: true, kind: POPUP_TREE, popupRef: rootRef, triggerRef, onClose })

  useLayoutEffect(() => {
    if (!anchor) return undefined
    const place = () => {
      const rect = anchor.getBoundingClientRect()
      const width = Math.min(TIMELINE_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2)
      const left = Math.max(VIEWPORT_MARGIN, Math.min(rect.left, window.innerWidth - width - VIEWPORT_MARGIN))
      const top = rect.bottom + 4
      setPlacement({ left, top, width, maxHeight: Math.max(200, window.innerHeight - top - VIEWPORT_MARGIN) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor])

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (rootRef.current?.contains(event.target) || anchor?.contains?.(event.target)) return
      onClose(false)
    }
    window.addEventListener('mousedown', handlePointerDown, true)
    return () => window.removeEventListener('mousedown', handlePointerDown, true)
  }, [anchor, onClose])

  if (typeof document === 'undefined') return null

  const focusLine = (group) => rootRef.current?.querySelector(`[data-revision-group="${CSS.escape(group.id)}"]`)?.focus?.()
  const setOpen = (group, open) => setExpanded((current) => {
    const next = new Set(current)
    if (open) next.add(group.id)
    else next.delete(group.id)
    return next
  })
  const choose = (event, row) => {
    if (event.shiftKey) onCompareFrom(row.headId)
    else onView({ headId: row.headId, baseId: row.baseId })
  }
  const handleRowKey = (event, row, expandable, isOpen) => {
    if (event.key === 'Enter' || event.key === ' ') choose(event, row)
    else if (event.key === 'ArrowRight' && expandable && !isOpen) setOpen(row.group, true)
    else if (event.key === 'ArrowLeft' && expandable && isOpen) setOpen(row.group, false)
    else if (event.key === 'ArrowLeft' && row.level === 2) focusLine(row.group)
    else return
    event.preventDefault()
  }
  const now = Date.now()
  const severalDays = !sameLocalDay(revisions[0].created_at, revisions[revisions.length - 1].created_at)

  return createPortal(
    <MenuSurface
      ref={rootRef}
      data-ui="file-history-timeline"
      className="fixed z-[120] isolate flex flex-col bg-surface-panel"
      style={placement
        ? { left: placement.left, top: placement.top, width: placement.width, maxHeight: Math.min(560, placement.maxHeight) }
        : { visibility: 'hidden' }}
      {...keyboard}
    >
      <div id={listId} role="tree" aria-label={t('artifacts.timeline.label', { defaultValue: 'Revision history' })} className="min-h-0 flex-1 overflow-y-auto">
        {rows.map((row, index) => {
          const { group, revision } = row
          const line = row.level === 1
          const expandable = line && group.revisions.length > 1
          const isOpen = expanded.has(group.id)
          const selected = row.headId === headRevId && (line ? !editShown : Boolean(editShown))
          const title = line
            ? revisionGroupTitle(t, group, locale)
            : t('artifacts.bar.rev', { defaultValue: 'Rev {{rev}}', rev: revision.rev })
          const above = rows[index - 1]
          const newDay = severalDays && line && (!above || !sameLocalDay(above.revision.created_at, revision.created_at))
          const tooltip = [
            line ? title : '',
            line ? revisionProvenanceLabel(t, revision, locale) : '',
            row.headId === headRevId ? '' : t('artifacts.timeline.compareTitle', { defaultValue: 'Compare with the revision shown (Shift+click)' }),
          ].filter((text, at, all) => text && all.indexOf(text) === at).join('\n')
          return (
            <React.Fragment key={row.key}>
              {newDay ? (
                <p role="presentation" className="px-2 pb-1 pt-2 text-[11px] text-text-tertiary">
                  {formatRelativeCalendarDate(revision.created_at, { locale, now, maxRelativeDays: 1, relativeStyle: 'long', month: 'short', day: 'numeric', year: 'numeric' })}
                </p>
              ) : null}
              <div
                role="treeitem"
                aria-level={row.level}
                aria-selected={selected}
                aria-expanded={expandable ? isOpen : undefined}
                aria-keyshortcuts={row.headId === headRevId ? undefined : 'Shift+Enter'}
                tabIndex={-1}
                title={tooltip || undefined}
                data-revision-group={line ? group.id : undefined}
                data-revision-id={revision.id}
                data-typeahead={title}
                onClick={(event) => choose(event, row)}
                onKeyDown={(event) => handleRowKey(event, row, expandable, isOpen)}
                className={`flex cursor-default items-center gap-1.5 rounded-md pl-1 pr-2 outline-none focus-visible:bg-surface-panel-alt ${line ? 'h-7 text-xs' : 'h-6 text-[11px]'} ${selected ? 'bg-surface-selected text-text-primary' : `${line && group.kind !== 'original' ? 'text-text-primary' : 'text-text-secondary'} hover:bg-surface-panel-alt hover:text-text-primary`}`}
              >
                {/* For the pointer; the keyboard opens a line with Right and closes it with Left. */}
                <span
                  aria-hidden="true"
                  data-ui={expandable ? 'file-history-expand' : undefined}
                  title={expandable ? t('artifacts.timeline.edits', { defaultValue: '{count, plural, one {# edit} other {# edits}}', count: group.revisions.length }) : undefined}
                  onClick={expandable ? (event) => { event.stopPropagation(); setOpen(group, !isOpen) } : undefined}
                  className={`flex h-full w-5 shrink-0 items-center justify-center text-text-tertiary ${expandable ? 'hover:text-text-primary' : ''}`}
                >
                  {expandable ? <Icon name={isOpen ? 'caret-down' : 'caret-right'} size={10} /> : null}
                </span>
                <span className="min-w-0 flex-1 truncate">{title}</span>
                {group.kind === 'suggestion' ? (
                  <span className="shrink-0 rounded border border-warning-border px-1 text-[10px] leading-4 text-warning">{t('artifacts.timeline.notOnDisk', { defaultValue: 'Not on disk' })}</span>
                ) : null}
                <span className={line || row.showTime ? 'ml-1.5 shrink-0 text-[11px] tabular-nums text-text-tertiary' : 'sr-only'}>{formatTime(revision.created_at, { locale })}</span>
                <span className="min-w-14 shrink-0 text-right text-[11px]">
                  {group.kind === 'original' ? null : <LineCounts counts={counts.get(comparisonKey(row))} t={t} />}
                </span>
              </div>
            </React.Fragment>
          )
        })}
      </div>
    </MenuSurface>,
    document.body,
  )
}
