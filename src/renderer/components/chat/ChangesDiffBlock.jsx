import React, { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useHighlightTheme } from './highlight-theme-loader.mjs'
import {
  getBlockRenderMetrics,
  TURN_FILE_DIFF_MAX_HIGHLIGHT_CHARS,
  TURN_FILE_DIFF_MAX_HIGHLIGHT_LINES,
} from './code-block-rendering.mjs'
import { highlightCode, inferCodeLanguageFromPath } from './turn-file-changes-card-helpers.mjs'
import { useHighlightLanguagesVersion } from './composer-highlight.mjs'
import { buildSharedDiffPreviewRows } from './turn-file-change-diff-preview.mjs'
import { countPreviewChangedLines } from './turn-file-changes.mjs'
import { useTurnFileChangePreview } from './use-turn-file-change-preview.mjs'
import Icon from '../ui/Icon.jsx'
import { useChangesWrapStore } from './changes-diff-wrap.mjs'
import { buildChangesDiffDisplayRows } from './changes-diff-display-rows.mjs'

// Past this many characters a line folds (minified code), so one line cannot flood the view.
export const CHANGES_LINE_FOLD_CHARS = 500
// Below this width a diff keeps one line-number column.
export const CHANGES_NARROW_WIDTH_PX = 384

function lineNo(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? String(Math.trunc(n)) : ''
}

/** One file change as a calm diff: two line-number columns, tinted changed lines, no +/− signs. */
export default function ChangesDiffBlock({ row, onTotals = null }) {
  const filePath = String(row?.fileChange?.filePath || '').trim()
  const { diffRows, previewError, previewLoading, previewNotice } = useTurnFileChangePreview({
    row,
    buildPreviewRows: buildSharedDiffPreviewRows,
  })
  // Report the line counts once the diff is in (the combined view has no stored totals).
  useEffect(() => {
    if (previewLoading || typeof onTotals !== 'function') return
    onTotals(diffRows.length > 0 ? countPreviewChangedLines(diffRows) : null)
  }, [diffRows, onTotals, previewLoading])
  // Another turn's change to the same file is a new diff: it scrolls to its first change once too.
  // An update to the same turn's diff keeps the reader's place.
  return (
    <ChangesDiffView
      diffRows={diffRows}
      filePath={filePath}
      identity={`${String(row?.turnId || '')}\u0000${filePath}`}
      loading={previewLoading}
      error={previewError}
      notice={previewNotice}
    />
  )
}

/** The diff rows themselves, shared by the Changes and Git panels' open file cards. */
// A new identity is a new diff: unfolded lines, opened gaps and the scroll to the first change start over.
export function ChangesDiffView(props) {
  return <DiffView key={props.identity || ''} {...props} />
}

// Every line is highlighted on render, so a panel that redraws while it is resized must not redraw these.
const DiffView = memo(function DiffView({ diffRows = [], filePath = '', loading = false, error = '', notice = '' }) {
  const { t } = useRendererTranslation(['core'])
  const wrap = useChangesWrapStore((s) => s.value)
  const [openLines, setOpenLines] = useState(() => new Set())
  const language = inferCodeLanguageFromPath(filePath)
  // Re-renders once a grammar outside the common set loads, so these rows highlight.
  useHighlightLanguagesVersion()
  const previewLoading = loading
  const [openGaps, setOpenGaps] = useState(() => new Set())
  const displayRows = useMemo(() => buildChangesDiffDisplayRows(diffRows, openGaps), [diffRows, openGaps])
  const { highlightEnabled } = useMemo(() => getBlockRenderMetrics(
    displayRows.map((entry) => entry.text).join('\n'),
    { maxChars: TURN_FILE_DIFF_MAX_HIGHLIGHT_CHARS, maxLines: TURN_FILE_DIFF_MAX_HIGHLIGHT_LINES },
  ), [displayRows])
  useHighlightTheme(highlightEnabled)
  const { digits, hasOldLines } = useMemo(() => {
    let largest = 0
    let old = false
    for (const entry of displayRows) {
      largest = Math.max(largest, Number(entry.oldLine) || 0, Number(entry.newLine) || 0)
      if (Number(entry.oldLine) > 0) old = true
    }
    return { digits: Math.max(2, String(largest).length), hasOldLines: old }
  }, [displayRows])
  // Every line of a new file is an addition: the bar at its edge says so, without a tint on all of it.
  const newFile = displayRows.length > 0 && Number(displayRows[0].newLine) === 1 && displayRows.every((entry) => entry.kind === 'add')
  // Open on the first change rather than the top of a long file.
  const scrollRef = useRef(null)
  // A narrow diff has too little room for two number columns: it shows one number per line.
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const node = scrollRef.current
    if (!node || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < CHANGES_NARROW_WIDTH_PX))
    observer.observe(node)
    return () => observer.disconnect()
  }, [previewLoading, displayRows.length])
  // A new file has no old line numbers; its empty column would only push the code right.
  const twoColumns = hasOldLines && !narrow
  const oldColumn = twoColumns ? `calc(${digits}ch + 10px)` : '0px'
  const newColumn = `calc(${digits}ch + 10px)`
  const gridTemplateColumns = `${oldColumn} ${newColumn} minmax(0, 1fr)`
  const firstChangeRef = useRef(null)
  const scrolledRef = useRef(false)
  const firstChangeKey = displayRows.find((entry) => entry.kind === 'add' || entry.kind === 'delete')?.key || ''
  useEffect(() => {
    if (previewLoading || !firstChangeKey || scrolledRef.current) return
    const node = firstChangeRef.current
    const box = scrollRef.current
    const list = box?.closest('[data-ui="changes-list"]') || box?.closest('[data-ui="source-control-list"]')
    if (!node || !box || !list) return
    scrolledRef.current = true
    // The list moves only when the first change would open out of view, and then leaves room above it
    // for the file's name and some context.
    const listBox = list.getBoundingClientRect()
    const change = node.getBoundingClientRect()
    if (change.bottom > listBox.bottom - 40) list.scrollTop += change.top - listBox.top - Math.floor(list.clientHeight * 0.25)
  }, [firstChangeKey, previewLoading])

  const message = (text, tone = 'text-text-tertiary') => (
    <p className={`mx-2 mb-3 mt-0.5 rounded-xl bg-surface-panel-alt px-3 py-2 text-[12px] ${tone}`} data-ui="changes-diff-message">{text}</p>
  )
  if (previewLoading) return message(t('core:chat.fileChanges.preview.loading', { defaultValue: 'Loading changes...' }))
  if (displayRows.length === 0) {
    if (error) return message(error, 'text-danger-soft')
    if (notice) return message(notice, 'text-warning-soft')
    return message(t('core:chat.fileChanges.preview.noChangedLines', { defaultValue: 'No changed lines to preview.' }))
  }

  const toggleIn = (setter, key) => setter((prev) => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })
  const toggleGap = (index) => toggleIn(setOpenGaps, index)
  const lineNumberClass = [
    'changes-diff-gutter select-none pr-1 text-right',
    // Without wrapping, the numbers stay put while the code scrolls sideways.
    wrap ? '' : 'sticky z-[1]',
  ].join(' ')

  return (
    <div
      ref={scrollRef}
      // As tall as its lines: the list is the only thing that scrolls down. An unwrapped line scrolls sideways here.
      className="overflow-x-auto overflow-y-hidden bg-surface-panel-alt font-mono text-[11px] leading-[18px]"
      data-ui="changes-diff"
      data-wrap={wrap ? 'true' : 'false'}
      data-narrow={narrow ? 'true' : 'false'}
      data-new-file={newFile ? 'true' : undefined}
    >
      <div className={wrap ? 'min-w-0' : 'w-max min-w-full'}>
        {displayRows.map((entry) => {
          if (entry.kind === 'gap') {
            const unchangedCount = entry.hiddenCount || entry.omittedCount
            const label = unchangedCount > 0
              ? t('core:chat.changes.unchangedLines', { defaultValue: '{count, plural, one {# unchanged line} other {# unchanged lines}}', count: unchangedCount })
              : entry.text
            return entry.hiddenCount > 0 ? (
              // Hidden lines unfold from the gutter, as code review tools mark them; the whole row lights as the control.
              // The icon sits over the last digit of the new line numbers (right-aligned, pr-1 like them), in
              // the gutter's font and size so the ch-based widths match.
              <button
                key={entry.key}
                type="button"
                onClick={() => toggleGap(entry.gapIndex)}
                className="group/gap flex h-7 w-full items-center font-sans text-[11.5px] text-text-tertiary transition-colors hover:bg-surface-selected hover:text-text-secondary dark:hover:bg-surface-panel"
                data-ui="changes-diff-gap"
              >
                <span aria-hidden="true" className="sticky left-0 flex shrink-0 items-center justify-end pr-1 font-mono text-[11px] group-hover/gap:text-text-primary" style={{ width: `calc(${oldColumn} + ${newColumn})` }} data-ui="changes-diff-gap-icon">
                  <span className="flex w-[1ch] justify-center overflow-visible"><Icon name="lucide:unfold-vertical" size={13} /></span>
                </span>
                <span className="pl-2">{label}</span>
              </button>
            ) : (
              <div key={entry.key} className="flex h-7 items-center font-sans text-[11.5px] text-text-tertiary" style={{ paddingLeft: `calc(${oldColumn} + ${newColumn} + 8px)` }}>
                {label}
              </div>
            )
          }
          const long = entry.text.length > CHANGES_LINE_FOLD_CHARS
          const folded = long && !openLines.has(entry.key)
          const shownText = folded ? entry.text.slice(0, CHANGES_LINE_FOLD_CHARS) : entry.text
          const html = highlightEnabled && shownText.trim() ? highlightCode(shownText, language) : ''
          const changeLabel = entry.kind === 'add'
            ? t('core:chat.diff.addedLine', { defaultValue: 'Added line' })
            : entry.kind === 'delete' ? t('core:chat.diff.removedLine', { defaultValue: 'Removed line' }) : ''
          return (
            <div
              key={entry.key}
              ref={entry.key === firstChangeKey ? firstChangeRef : undefined}
              className={`changes-diff-line grid pr-3 ${wrap ? 'whitespace-pre-wrap' : 'whitespace-pre'}`}
              style={{ gridTemplateColumns }}
              data-kind={entry.kind}
            >
              <span aria-hidden="true" className={lineNumberClass} style={wrap ? undefined : { left: 0 }}>{twoColumns ? lineNo(entry.oldLine) : ''}</span>
              {/* With one column, numbers follow the new file; a removed line has none, its tint marks it. */}
              <span aria-hidden="true" className={lineNumberClass} style={wrap ? undefined : { left: oldColumn }}>{lineNo(entry.newLine)}</span>
              {/* Wrapped rows continue under the code, never under the line numbers. */}
              {/* The code copies; its line numbers and spoken change labels stay out of the copy. */}
              <span className={`changes-diff-code min-w-0 select-text pl-2 ${wrap ? '[overflow-wrap:anywhere]' : ''} ${entry.kind === 'context' ? 'text-text-secondary' : 'text-text-primary'}`}>
                {changeLabel ? <span className="sr-only select-none">{changeLabel}: </span> : null}
                {html
                  ? <span className="hljs" style={{ background: 'transparent', padding: 0 }} dangerouslySetInnerHTML={{ __html: html }} />
                  : (shownText || ' ')}
                {long ? (
                  <button
                    type="button"
                    data-ui="changes-diff-fold"
                    onClick={() => toggleIn(setOpenLines, entry.key)}
                    className="ml-2 whitespace-nowrap rounded-sm font-sans text-[11px] text-text-tertiary underline decoration-dotted underline-offset-2 outline-none transition-colors hover:text-text-primary"
                  >
                    {folded
                      ? t('core:chat.changes.showFullLine', { defaultValue: '{count, plural, one {… show full line (# character)} other {… show full line (# characters)}}', count: entry.text.length })
                      : t('core:chat.changes.foldLine', { defaultValue: 'fold line' })}
                  </button>
                ) : null}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
})
