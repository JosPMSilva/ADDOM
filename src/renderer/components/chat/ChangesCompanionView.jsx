import React, { useEffect, useMemo, useRef, useState } from 'react'
import useAppStore from '../../store/useAppStore.js'
import useChatStore from '../../store/useChatStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import FileFilterField, { FILTER_FROM_FILES } from '../ui/FileFilterField.jsx'
import Icon from '../ui/Icon.jsx'
import ScrollTopFade from '../ui/ScrollTopFade.jsx'
import ChangesDiffBlock from './ChangesDiffBlock.jsx'
import { ChangeBadge, Chevron, Counts, FileRowHead, ICON_BUTTON, ROW_SLOT, RowActions, RowActionsSpacer, OPEN_CARD_SURFACE } from './ChangesRowParts.jsx'
import { CHANGES_SCOPE_ALL, CHANGES_SCOPE_TURN } from './chat-companion-state.mjs'
import { useChangesOpenAllStore } from './changes-diff-wrap.mjs'
import {
  createThreadChangeTurnsReader,
  formatTurnDay,
  formatTurnTime,
  groupChangeRowsByFile,
  resolveChangesTurn,
  splitChangePath,
  summarizeChangeRows,
  turnTimesNeedDay,
} from './changes-panel-model.mjs'
import { resolveTurnChangeType } from './turn-file-changes-card-helpers.mjs'
import { countPreviewChangedLines, readDisplayedLineTotals } from './turn-file-changes.mjs'
import { buildSharedDiffPreviewRows } from './turn-file-change-diff-preview.mjs'
import { useTurnFileChangePreview } from './use-turn-file-change-preview.mjs'
import { useFileChangesController } from './use-file-changes-controller.mjs'

const TOOL_BUTTON = 'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] outline-none transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-45'

/** A small menu that opens below its button and closes on outside click or Escape. */
function Menu({ trigger, items = [], align = 'right', label, buttonClassName = ICON_BUTTON, dataUi = '' }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  const visible = items.filter(Boolean)
  if (visible.length === 0) return null
  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        type="button"
        className={buttonClassName}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-ui={dataUi || undefined}
        onClick={(event) => {
          event.stopPropagation()
          setOpen((value) => !value)
        }}
      >
        {trigger}
      </button>
      {open ? (
        <div
          role="menu"
          className={[
            'absolute top-[calc(100%+4px)] z-50 max-h-80 w-max min-w-[8rem] max-w-[min(20rem,calc(100vw-16px))] overflow-auto rounded-lg border border-surface-border bg-surface-panel p-1 shadow-[0_12px_24px_rgb(var(--theme-shadow-rgb)_/_0.28)]',
            align === 'left' ? 'left-0' : 'right-0',
          ].join(' ')}
        >
          {visible.map((item) => (
            <button
              key={item.id}
              type="button"
              role={item.checked == null ? 'menuitem' : 'menuitemradio'}
              aria-checked={item.checked == null ? undefined : item.checked}
              disabled={item.disabled === true}
              title={item.title || undefined}
              onClick={(event) => {
                event.stopPropagation()
                setOpen(false)
                item.onSelect?.()
              }}
              className={[
                'flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                item.checked ? 'bg-surface-panel-alt text-text-primary' : 'text-text-secondary hover:bg-surface-panel-alt hover:text-text-primary',
              ].join(' ')}
            >
              {item.content || <span className="min-w-0 truncate">{item.label}</span>}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function capitalize(value = '') {
  const text = String(value || '')
  return text ? text.charAt(0).toLocaleUpperCase() + text.slice(1) : ''
}

/** The words for a status, as the tooltip and screen readers get them. */
function describeStatus(status) {
  const label = capitalize(status?.label)
  return status?.title ? `${label}: ${status.title}` : label
}

// Shape and tone keep each status apart in the legend: a ring means ADDOM holds no current
// version of its own (never recorded, discarded) or that its change was undone; a filled dot means the
// file moved on.
// Undone is said in words: an empty ring read as "pending", and the undo arrow repeated the
// row's Undo button.
const RING_STATUS_KINDS = new Set(['undone', 'untracked', 'discarded'])
const WORD_STATUS_KINDS = new Set(['conflict', 'undone'])
const STATUS_WORD_TONES = { conflict: 'text-danger-soft', undone: 'text-text-muted' }

function StatusDot({ status }) {
  const kind = String(status?.kind || '')
  const tone = status?.toneClass || 'text-warning-soft'
  const shape = RING_STATUS_KINDS.has(kind) ? 'border border-current' : 'bg-current'
  return <span aria-hidden="true" className={`h-[6px] w-[6px] shrink-0 rounded-full ${shape} ${tone}`} data-status-dot={kind || undefined} />
}

/**
 * A row's status as a small dot, its words in the tooltip. A created file needs no mark: its counts
 * are all added. A conflict needs a look, so it keeps its word.
 */
function StatusMark({ row, controller }) {
  const status = controller.syncStatusOf(row)
  if (status.kind !== 'active' && status.label) {
    if (WORD_STATUS_KINDS.has(status.kind)) {
      return (
        <span className={`inline-flex shrink-0 items-center gap-1.5 text-[11.5px] ${STATUS_WORD_TONES[status.kind]}`} title={status.title || (status.kind === 'undone' ? status.label : undefined)} data-file-sync-status={status.kind}>
          {/* A narrow list keeps the dot and gives the word's room to the file's folder. */}
          {status.kind === 'undone' ? <span className="hidden @max-sm/changes:inline-flex"><StatusDot status={status} /></span> : <StatusDot status={status} />}
          <span className={status.kind === 'undone' ? '@max-sm/changes:sr-only' : ''}>{status.label}</span>
          {status.title ? <span className="sr-only">{`: ${status.title}`}</span> : null}
        </span>
      )
    }
    return (
      <span
        role="img"
        className={`inline-flex h-4 w-3 shrink-0 items-center justify-center`}
        title={describeStatus(status)}
        aria-label={describeStatus(status)}
        data-file-sync-status={status.kind}
      >
        <StatusDot status={status} />
      </span>
    )
  }
  return null
}

// Turn rows under a file share the file row's columns: their caret sits under the file icon, their
// counts and actions under the file's own.
const SUBROW = 'group/changes-row relative col-span-5 grid h-7 min-w-0 cursor-pointer grid-cols-subgrid items-center pl-[30px] pr-2 text-[12px] text-text-tertiary transition-colors hover:bg-surface-selected dark:hover:bg-surface-panel'
const SUBROW_OPEN = 'bg-surface-selected dark:bg-surface-panel'
// An open diff uses the list's full width.
const DIFF_SLOT = 'col-span-5 min-w-0'
// From this many files the list gets a filter.

/**
 * A file changed more than once counts its net change (what the combined diff shows), not the sum of
 * its changes, so the row and its combined diff agree. The sum stands in while the diff loads.
 */
function NetCounts({ file }) {
  const { diffRows, previewLoading } = useTurnFileChangePreview({ row: file.net, buildPreviewRows: buildSharedDiffPreviewRows })
  const net = !previewLoading && diffRows.length > 0 ? countPreviewChangedLines(diffRows) : null
  return net ? <Counts added={net.addedLines} removed={net.removedLines} /> : <Counts added={file.added} removed={file.removed} />
}

/** The first row under a file in all turns: every turn's change to it as one diff. */
function CombinedChangeRow({ file, open, onToggle, t }) {
  const [totals, setTotals] = useState(null)
  const label = t('core:chat.changes.combined', { defaultValue: 'All turns combined' })
  return (
    <div className="col-span-5 grid grid-cols-subgrid" data-ui="changes-file-combined" data-open={open ? 'true' : 'false'}>
      <div className={`${SUBROW} ${open ? SUBROW_OPEN : ''}`} onClick={onToggle}>
        <button
          type="button"
          // No time or status: the label takes their columns too.
          className="col-span-3 flex min-w-0 items-center gap-1.5 rounded-sm text-left outline-none"
          aria-expanded={open}
          onClick={(event) => {
            event.stopPropagation()
            onToggle()
          }}
        >
          <Chevron open={open} />
          <span className="min-w-0 truncate font-medium text-text-secondary">{label}</span>
        </button>
        {totals ? <Counts added={totals.addedLines} removed={totals.removedLines} /> : <span />}
        <RowActionsSpacer />
      </div>
      {open ? (
        <div className={DIFF_SLOT}>
          <ChangesDiffBlock row={file.net} onTotals={setTotals} />
        </div>
      ) : null}
    </div>
  )
}

/** "created" when these changes made the file, "deleted" when the last one removed it. */
function fileChangeKind(file) {
  const kinds = file.changes.map(({ row }) => resolveTurnChangeType(row))
  if (kinds[kinds.length - 1] === 'deleted') return 'deleted'
  return kinds[0] === 'created' ? 'created' : ''
}

export default function ChangesCompanionView({ view, shown = true }) {
  const formattingLocale = useRendererFormattingLocale()
  const { t } = useRendererTranslation(['core'])
  // Read again only when a tool entry or a request changes, not per streamed chunk.
  const changeTurnsReaderRef = useRef(null)
  if (!changeTurnsReaderRef.current) changeTurnsReaderRef.current = createThreadChangeTurnsReader()
  const threadChangeTurns = useChatStore((s) => changeTurnsReaderRef.current(s.timeline))
  const chatThreadId = useChatStore((s) => s.activeThreadId)
  const streaming = useChatStore((s) => Boolean(s.streamingId))
  const projectFolder = useAppStore((s) => s.projectFolder) || ''
  const projectId = useAppStore((s) => s.activeProjectId) || ''
  const openChatCompanionChanges = useAppStore((s) => s.openChatCompanionChanges)
  const threadId = String(view?.threadId || '')
  const scope = view?.scope === CHANGES_SCOPE_ALL ? CHANGES_SCOPE_ALL : CHANGES_SCOPE_TURN

  const turns = useMemo(
    () => (threadId && chatThreadId === threadId ? threadChangeTurns : []),
    [chatThreadId, threadId, threadChangeTurns],
  )
  const turn = resolveChangesTurn(turns, view?.turnId)
  const timeFormat = { withDay: turnTimesNeedDay(turns), locale: formattingLocale }
  const scopedRows = useMemo(
    () => (scope === CHANGES_SCOPE_ALL ? turns.flatMap((entry) => entry.rows) : (turn?.rows || [])),
    [scope, turn, turns],
  )
  const liveTurnId = streaming ? String(turns[turns.length - 1]?.turnId || '') : ''
  const controller = useFileChangesController({ rows: scopedRows, projectFolder, liveTurnId, t, enabled: shown })
  const files = useMemo(() => groupChangeRowsByFile(scope === CHANGES_SCOPE_ALL ? turns : (turn ? [turn] : [])), [scope, turn, turns])
  const totals = useMemo(() => summarizeChangeRows(scopedRows), [scopedRows])

  // Files start closed, so a change reads as a list; the reader opens the ones to look at.
  const [opened, setOpened] = useState(() => new Set())
  // In all turns, a file's per-turn changes stay folded until the reader opens one.
  const [openChanges, setOpenChanges] = useState(() => new Set())
  // The combined diff opens with its file; these are the files whose combined diff was folded.
  const [foldedNet, setFoldedNet] = useState(() => new Set())
  const [filter, setFilter] = useState('')
  const isOpen = (filePath) => opened.has(filePath)
  const toggleIn = (setter, key) => setter((prev) => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })
  const query = filter.trim().toLocaleLowerCase()
  const shownFiles = query ? files.filter((file) => file.filePath.toLocaleLowerCase().includes(query)) : files
  const sharedNames = useMemo(() => {
    const seen = new Map()
    for (const file of files) { const name = splitChangePath(file.filePath).name; seen.set(name, (seen.get(name) || 0) + 1) }
    return new Set([...seen].filter(([, count]) => count > 1).map(([name]) => name))
  }, [files])
  const allOpen = shownFiles.length > 0 && shownFiles.every((file) => opened.has(file.filePath))
  const reportOpenAll = useChangesOpenAllStore((s) => s.report)
  const openAllRequests = useChangesOpenAllStore((s) => s.requests)
  const answeredRequestsRef = useRef(openAllRequests)
  const canOpenAll = shown && files.length > 1
  useEffect(() => {
    reportOpenAll(canOpenAll, allOpen)
  }, [allOpen, canOpenAll, reportOpenAll])
  useEffect(() => () => reportOpenAll(false, false), [reportOpenAll])
  useEffect(() => {
    if (answeredRequestsRef.current === openAllRequests) return
    answeredRequestsRef.current = openAllRequests
    if (canOpenAll) setOpened(allOpen ? new Set() : new Set(shownFiles.map((file) => file.filePath)))
  }, [allOpen, canOpenAll, openAllRequests, shownFiles])

  const setScope = (nextScope) => openChatCompanionChanges({ turnId: turn?.turnId || '', scope: nextScope })
  const pickTurn = (turnId) => openChatCompanionChanges({ turnId, scope: CHANGES_SCOPE_TURN })
  const turnLabel = (entry) => entry?.label || t('core:chat.changes.turnFallback', {
    defaultValue: 'Turn {{index}}',
    index: Math.max(1, turns.indexOf(entry) + 1),
  })

  if (turns.length === 0) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-center text-[12px] text-text-tertiary" data-ui="changes-companion" data-state="empty">
        {t('core:chat.changes.empty', { defaultValue: 'No file changes in this thread yet.' })}
      </div>
    )
  }

  const fileCountText = t('core:chat.changes.fileCount', { defaultValue: '{count, plural, one {# file} other {# files}}', count: totals.fileCount })
  const bulkBusy = controller.bulkBusy
  const deleteCreatedLabel = bulkBusy === 'delete'
    ? t('core:chat.fileChanges.actions.deleting', { defaultValue: 'Deleting...' })
    : t('core:chat.changes.deleteCreatedTitle', { defaultValue: 'Delete the files this turn created' })
  const undoTurnLabel = bulkBusy === 'undo'
    ? t('core:chat.fileChanges.actions.undoing', { defaultValue: 'Undoing...' })
    : t('core:chat.changes.undoTurnTitle', { defaultValue: 'Undo this turn’s changes that are still current' })

  return (
    <div className="flex h-full min-h-0 flex-col" data-ui="changes-companion" data-scope={scope}>
      {/* One row: where the changes come from, their totals, then the bulk actions as icons named by
          their tooltips. Its side padding matches the rows', so its buttons line up with theirs. */}
      {/* The list always keeps its 10 px scrollbar lane (globals-runtime.css), so the header gives up the same
          10 px on its right: its actions, totals and filter end where the rows' do, scrolled or not. */}
      <div className="@container/changes-head grid gap-1 pb-1 pl-3 pr-[22px] pt-1">
        <div className="flex h-9 min-w-0 items-center gap-2 px-2" data-ui="changes-head">
          <div role="tablist" aria-label={t('core:chat.changes.scopeLabel', { defaultValue: 'Show changes from' })} className="flex shrink-0 items-center gap-0.5">
            {[
              [CHANGES_SCOPE_TURN, t('core:chat.changes.scope.turn', { defaultValue: 'This turn' })],
              [CHANGES_SCOPE_ALL, t('core:chat.changes.scope.all', { defaultValue: 'All turns' })],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={scope === value}
                data-ui={`changes-scope-${value}`}
                onClick={() => setScope(value)}
                className={`${TOOL_BUTTON} ${scope === value ? 'bg-surface-panel-alt font-medium text-text-primary' : 'text-text-tertiary hover:text-text-secondary'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex min-w-0 flex-1 items-center overflow-hidden text-[12px] text-text-tertiary" data-ui="changes-context">
            {scope === CHANGES_SCOPE_TURN && turn ? (
              <Menu
                align="left"
                label={t('core:chat.changes.pickTurn', { defaultValue: 'Choose a turn' })}
                dataUi="changes-turn-picker"
                buttonClassName="group/pick inline-flex min-w-0 max-w-full items-center gap-1 rounded-md px-1 py-0.5 outline-none hover:bg-surface-panel-alt"
                trigger={(
                  <>
                    <span className={`min-w-0 truncate text-text-secondary group-hover/pick:text-text-primary ${formatTurnTime(turn.createdAt, timeFormat) ? '@max-lg/changes-head:hidden' : ''}`}>{turnLabel(turn)}</span>
                    {formatTurnTime(turn.createdAt, timeFormat) ? <span className="shrink-0 @max-lg/changes-head:hidden" aria-hidden="true">·</span> : null}
                    {/* The time stays whole: a long name gives way first, then, in a narrow panel, the day. */}
                    {formatTurnTime(turn.createdAt, timeFormat) ? (
                      <span className={`flex shrink-0 gap-1 ${timeFormat.withDay ? '@max-lg/changes-head:min-w-0 @max-lg/changes-head:shrink' : ''}`} title={turnLabel(turn)} data-ui="changes-turn-when">
                        {timeFormat.withDay ? <span className="min-w-0 truncate">{formatTurnDay(turn.createdAt, timeFormat)}</span> : null}
                        <span className="shrink-0 whitespace-nowrap">{formatTurnTime(turn.createdAt, { ...timeFormat, withDay: false })}</span>
                      </span>
                    ) : null}
                    <Icon name="caret-down" size={12} className="shrink-0" />
                  </>
                )}
                items={turns.slice().reverse().map((entry) => ({
                  id: entry.turnId,
                  checked: entry.turnId === turn.turnId,
                  onSelect: () => pickTurn(entry.turnId),
                  content: (
                    <>
                      <span className="min-w-0 flex-1 truncate">{turnLabel(entry)}</span>
                      <span className="shrink-0 text-text-tertiary">{formatTurnTime(entry.createdAt, timeFormat)}</span>
                      <Counts added={entry.added} removed={entry.removed} />
                    </>
                  ),
                }))}
              />
            ) : null}
          </div>
          {/* One file's totals are its row's; the header repeats them only for a list. A narrow panel keeps
              the turn picker instead. */}
          {files.length > 1 ? (
            <span className={`inline-flex shrink-0 items-center whitespace-nowrap text-[12px] ${scope === CHANGES_SCOPE_TURN && turn ? '@max-sm/changes-head:hidden' : ''}`} title={fileCountText} data-ui="changes-totals">
              <Counts added={totals.added} removed={totals.removed} />
            </span>
          ) : null}
          {/* The same 76 px as a row's actions, ending where they end; a narrow panel gives the rest to the picker. */}
          <span className="@max-sm/changes-head:w-auto flex w-[76px] shrink-0 items-center justify-end gap-0.5" data-ui="changes-head-actions">
            {scope === CHANGES_SCOPE_TURN && controller.deletableCount > 0 ? (
              <button
                type="button"
                data-ui="changes-delete-created"
                disabled={Boolean(bulkBusy)}
                onClick={() => { void controller.revertAll('delete') }}
                title={deleteCreatedLabel}
                aria-label={deleteCreatedLabel}
                className={ICON_BUTTON}
              >
                <Icon name="trash" size={14} />
              </button>
            ) : null}
            {scope === CHANGES_SCOPE_TURN && controller.undoableCount > 0 ? (
              <button
                type="button"
                data-ui="changes-undo-turn"
                disabled={Boolean(bulkBusy)}
                onClick={() => { void controller.revertAll('undo') }}
                title={undoTurnLabel}
                aria-label={undoTurnLabel}
                className={ICON_BUTTON}
              >
                <Icon name="arrow-counter-clockwise" size={14} />
              </button>
            ) : null}
          </span>
        </div>
        {files.length >= FILTER_FROM_FILES ? (
          <FileFilterField className="mt-0.5" iconClassName={ROW_SLOT} value={filter} onChange={setFilter} dataUi="changes-filter" />
        ) : null}
      </div>
      {/* Only scrolls down: rows fit the panel width, and a diff scrolls sideways inside its own box. */}
      <div className="@container/changes min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-6 pt-1 [scrollbar-gutter:stable]" data-ui="changes-list" data-scroll-fade-root="">
        {/* Rows fade out under the summary once the list scrolls. Every file row is a sticky header,
            so the fade sits above closed ones and below an open one, which stays sharp while pinned. */}
        {/* A list that stops scrolling (another turn, files closed, a filter) leaves Chromium's scroll timeline
            holding its last fade; a new fade for each shape of the list starts from the real position. */}
        <ScrollTopFade inset="-top-1 -mx-3" layer="z-[3]" />
        {shownFiles.length === 0 ? (
          <p className="px-2 pt-3 text-[12px] text-text-tertiary" data-ui="changes-filter-empty">{t('core:chat.changes.noFilterMatch', { defaultValue: 'No file matches this filter.' })}</p>
        ) : null}
        {shownFiles.map((file) => {
          const open = isOpen(file.filePath)
          const single = file.changes.length === 1 ? file.changes[0].row : null
          const actionRow = single || file.changes[file.changes.length - 1].row
          return (
            // Clip, not hidden: the row inside stays sticky against the list. A gap above keeps a hovered
            // row from touching the card (not before the first file, so opening it does not shift the list).
            <div key={file.filePath} className={open ? `mb-2 overflow-clip rounded-md [[data-ui=changes-file]+&]:mt-2 ${OPEN_CARD_SURFACE}` : ''} data-ui="changes-file" data-open={open ? 'true' : 'false'}>
              {/* Stays at the top while its own diff scrolls past; the next file's row pushes it away. */}
              <div className={`sticky -top-1 bg-surface ${open ? 'z-[4]' : 'z-[2]'}`} data-ui="changes-file-head">
                <FileRowHead
                  t={t}
                  filePath={file.filePath}
                  keepFolder={sharedNames.has(splitChangePath(file.filePath).name)}
                  open={open}
                  onToggle={() => toggleIn(setOpened, file.filePath)}
                  badge={<ChangeBadge kind={fileChangeKind(file)} t={t} />}
                  flag={single ? <StatusMark row={single} controller={controller} /> : null}
                  hint={scope === CHANGES_SCOPE_ALL
                    ? t('core:chat.changes.turnCount', { defaultValue: '{count, plural, one {# turn} other {# turns}}', count: file.turnCount })
                    : ''}
                  counts={file.net ? <NetCounts file={file} /> : <Counts added={file.added} removed={file.removed} />}
                  actions={(
                    <RowActions
                      row={actionRow}
                      controller={controller}
                      projectId={projectId}
                      projectFolder={projectFolder}
                      threadId={threadId}
                      t={t}
                      showRevert={Boolean(single)}
                    />
                  )}
                />
              </div>
              {open ? (single ? <div className="min-w-0"><ChangesDiffBlock row={single} /></div> : (
                // Rows share columns, so times, dots, counts and actions line up down the list.
                <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] gap-x-2 pb-1" data-ui="changes-file-turns">
                  {file.net ? (
                    <CombinedChangeRow
                      file={file}
                      t={t}
                      open={!foldedNet.has(file.filePath)}
                      onToggle={() => toggleIn(setFoldedNet, file.filePath)}
                    />
                  ) : null}
                  {file.changes.map(({ turn: changeTurn, row }) => {
                    const lineTotals = readDisplayedLineTotals(row?.fileChange || {})
                    const changeKey = `${file.filePath}::${changeTurn.turnId}:${row.key}`
                    const changeOpen = openChanges.has(changeKey)
                    const label = turnLabel(changeTurn)
                    const time = formatTurnTime(changeTurn.createdAt, timeFormat)
                    const toggleChange = () => toggleIn(setOpenChanges, changeKey)
                    return (
                      <div key={changeKey} className="col-span-5 grid grid-cols-subgrid" data-ui="changes-file-turn" data-open={changeOpen ? 'true' : 'false'}>
                        <div className={`${SUBROW} ${changeOpen ? SUBROW_OPEN : ''}`} onClick={toggleChange}>
                          <button
                            type="button"
                            className="flex min-w-0 items-center gap-1.5 rounded-sm text-left outline-none"
                            aria-expanded={changeOpen}
                            title={label}
                            onClick={(event) => {
                              event.stopPropagation()
                              toggleChange()
                            }}
                          >
                            <Chevron open={changeOpen} />
                            <span className="min-w-0 truncate text-text-secondary">{label}</span>
                          </button>
                          {/* A narrow list drops the time, but its cell stays so the columns keep their places. */}
                          <span className="whitespace-nowrap text-right tabular-nums" data-ui="changes-turn-time"><span className="@max-sm/changes:hidden">{time}</span></span>
                          <span className="flex justify-center"><StatusMark row={row} controller={controller} /></span>
                          <Counts added={lineTotals.addedLines} removed={lineTotals.removedLines} />
                          <RowActions row={row} controller={controller} projectId={projectId} projectFolder={projectFolder} threadId={threadId} t={t} />
                        </div>
                        {changeOpen ? (
                          <div className={DIFF_SLOT}>
                            <ChangesDiffBlock row={row} />
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              )) : null}
            </div>
          )
        })}
        {controller.feedback ? (
          <p className="px-2 pt-2 text-[12px] text-text-secondary" role="status" aria-live="polite" data-ui="changes-feedback">{controller.feedback}</p>
        ) : null}
      </div>
    </div>
  )
}
