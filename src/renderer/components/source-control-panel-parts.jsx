import React, { useMemo } from 'react'
import useAppStore from '../store/useAppStore.js'
import {
  describeSourceControlEntryForScope,
  getSourceControlEntryLineStats,
  loadSourceControlFileDiff,
} from '../store/useSourceControlStore.js'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { writeClipboardText } from '../utils/clipboard-write.mjs'
import Icon from './ui/Icon.jsx'
import ActionButton from './ui/ActionButton.jsx'
import { MenuRow, MenuSurface } from './ui/MenuSurface.jsx'
import { getFilterCount } from './source-control-panel-filters.mjs'
import { ChangesDiffView } from './chat/ChangesDiffBlock.jsx'
import { ChangeBadge, Counts, FileRowHead, FileRowLane, ICON_BUTTON, OPEN_CARD_SURFACE } from './chat/ChangesRowParts.jsx'
import { buildFileOpenItems, FILE_MENU_SEPARATOR, runSharedFileOpenAction } from './chat/file-open-actions.mjs'
import { ConflictCard } from './source-control-conflict-card.jsx'
import { BranchMenuButton } from './source-control-branch-menu.jsx'
import { describeGitHead } from './source-control-branches.mjs'
import { conflictHasMarkers, isConflictReady } from './source-control-conflicts.mjs'
import { resolveProjectDocumentCompanionTarget } from './chat/evidence-file-navigation.mjs'
import { buildPreviewRowsFromUnifiedDiff } from './chat/turn-file-changes.mjs'

function buildListFilters(t) {
  return Object.freeze([
    { id: 'all', label: t('core:sourceControl.filters.all', { defaultValue: 'All' }) },
    { id: 'staged', label: t('core:sourceControl.filters.staged', { defaultValue: 'Staged' }) },
    { id: 'unstaged', label: t('core:sourceControl.groups.changed', { defaultValue: 'Changed' }) },
    { id: 'conflicted', label: t('core:sourceControl.filters.conflicted', { defaultValue: 'Conflicts' }) },
    { id: 'untracked', label: t('core:sourceControl.filters.untracked', { defaultValue: 'Untracked' }) },
  ])
}

function entryPath(entry = {}) {
  return String(entry?.projectRelativePath || entry?.previousProjectRelativePath || '').trim()
}

const IS_MAC = /mac/i.test(globalThis.navigator?.platform || '')

// Opaque, so an open file's diff does not show through its picked header.
const PICKED_ROW = 'rounded-md [&_[data-ui=changes-file-row]]:!bg-transparent !bg-[color-mix(in_srgb,var(--color-accent)_14%,var(--color-surface))]'

function selectedActionLabel(t, stage) {
  return stage
    ? t('core:sourceControl.selection.stage', { defaultValue: 'Stage selected files' })
    : t('core:sourceControl.selection.unstage', { defaultValue: 'Unstage selected files' })
}

// Which side of the index a section's rows read and stage.
const DISCARDABLE_UNSTAGED_KINDS = new Set(['modified', 'deleted', 'type_changed'])

function sectionScope(section = 'unstaged') {
  return section === 'staged' ? 'staged' : 'unstaged'
}

/** New, Deleted, Renamed or Copied beside the name; untracked files have their own section instead. */
function GitBadge({ status, t }) {
  if (status === 'Added') return <ChangeBadge kind="created" t={t} />
  if (status === 'Deleted') return <ChangeBadge kind="deleted" t={t} />
  if (status === 'Renamed' || status === 'Copied') {
    return (
      <span className="changes-badge changes-badge-moved @max-sm/changes:hidden" data-ui="changes-badge">
        {t(`core:sourceControl.entry.status.${status.toLowerCase()}`, { defaultValue: status })}
      </span>
    )
  }
  return null
}

/**
 * One changed file, built from the Changes panel's row: chevron, the editor's icon, name and dimmed
 * folder, counts, then the shared lane (open · stage or unstage · the file menu). Opening it shows
 * its diff in a card under the row, as Changes does.
 */
export const GitFileRow = React.memo(function GitFileRow({
  entry, section, open, keepFolder = false, indexActionPending = '', projectId = '', projectFolder = '', threadId = '',
  operation = null, busy = false, selected = false, onSelect, onSelectedAction, onToggle, onIndexAction, onOpenInEditor, onRestore, onDiscard, onMarkResolved, onAskAgent, onKeepSide,
}) {
  const { t } = useRendererTranslation(['core'])
  const openDocumentCompanion = useAppStore((state) => state.openDocumentCompanion)
  const scope = sectionScope(section)
  const filePath = entryPath(entry)
  const status = describeSourceControlEntryForScope(entry, scope)
  const statusWord = t(`core:sourceControl.entry.status.${status.toLowerCase()}`, { defaultValue: status })
  const previousPath = String(entry?.previousProjectRelativePath || '').trim()
  const renameNote = previousPath && previousPath !== filePath
    ? t('core:sourceControl.entry.renameFrom', { defaultValue: 'from {{path}}', path: previousPath })
    : ''
  const lineStats = getSourceControlEntryLineStats(entry, scope)
  const conflicted = section === 'conflicted'
  const ready = conflicted && isConflictReady(entry)
  // A file both sides deleted has nothing to open either.
  const deleted = status === 'Deleted' || (conflicted && entry?.conflictKind === 'both_deleted')
  const documentTarget = deleted ? null : resolveProjectDocumentCompanionTarget({ projectId, filePath })
  const allItems = buildFileOpenItems({ filePath, t, document: Boolean(documentTarget) })
  const resolveLabel = t('core:sourceControl.conflict.markResolved', { defaultValue: 'Mark resolved' })
  // A file whose text really holds marker-like lines can still be marked resolved, on purpose.
  const anyway = conflicted && conflictHasMarkers(entry) && entry?.conflictBinary !== true && !ready
    ? [FILE_MENU_SEPARATOR, { id: 'resolve-anyway', icon: 'check', label: t('core:sourceControl.conflict.markResolvedAnyway', { defaultValue: 'Mark resolved anyway' }) }]
    : []
  // An unstaged change to a tracked file can be dropped, back to the version the index holds.
  const discardable = section === 'unstaged' && DISCARDABLE_UNSTAGED_KINDS.has(String(entry?.unstagedKind || ''))
  const discard = discardable
    ? [FILE_MENU_SEPARATOR, { id: 'discard', icon: 'arrow-counter-clockwise', danger: true, label: t('core:sourceControl.actions.discardFile', { defaultValue: 'Discard changes' }) }]
    : []
  // A deleted file has nothing to open; it keeps the menu's copy.
  const items = [...(deleted ? allItems.filter((item) => item?.id === 'copy') : allItems), ...anyway, ...discard]
  const resolvePending = indexActionPending === `resolve:${String(entry?.key || filePath).trim()}`
  const run = (id) => {
    if (id === 'resolve-anyway') onMarkResolved?.(entry, { choice: 'keep', force: true })
    else if (id === 'discard') onDiscard?.(entry)
    else if (id === 'editor') onOpenInEditor?.(entry, scope)
    else if (id === 'document') { if (documentTarget) void openDocumentCompanion?.(documentTarget) }
    else if (id === 'copy') void writeClipboardText(filePath)
    else runSharedFileOpenAction(id, { projectFolder, filePath, threadId })
  }
  const shouldStage = scope === 'unstaged'
  const actionKey = `${shouldStage ? 'stage' : 'unstage'}:${String(entry?.key || filePath).trim()}`
  const actionPending = indexActionPending === actionKey
  const stageLabel = selected ? selectedActionLabel(t, shouldStage) : shouldStage
    ? t('core:sourceControl.actions.stageFile', { defaultValue: 'Stage file' })
    : t('core:sourceControl.actions.unstageFile', { defaultValue: 'Unstage file' })
  const resolveButton = ready ? (
    <button
      type="button"
      className={ICON_BUTTON}
      title={resolveLabel}
      aria-label={`${resolveLabel}: ${filePath}`}
      disabled={Boolean(indexActionPending)}
      data-ui="source-control-resolve-action"
      onClick={(event) => {
        event.stopPropagation()
        onMarkResolved?.(entry, { choice: 'keep' })
      }}
    >
      <Icon name={resolvePending ? 'arrows-clockwise' : 'check'} size={14} className={resolvePending ? 'animate-spin' : ''} />
    </button>
  ) : null
  const stageButton = conflicted ? resolveButton : (
    <button
      type="button"
      className={ICON_BUTTON}
      title={stageLabel}
      aria-label={selected ? stageLabel : `${stageLabel}: ${filePath}`}
      disabled={Boolean(indexActionPending)}
      data-ui="source-control-entry-action"
      onClick={(event) => {
        event.stopPropagation()
        if (selected) onSelectedAction?.()
        else onIndexAction?.(entry, shouldStage)
      }}
    >
      <Icon name={actionPending ? 'arrows-clockwise' : shouldStage ? 'plus' : 'minus'} size={14} className={actionPending ? 'animate-spin' : ''} />
    </button>
  )
  // The status the row shows no badge for (binary, submodule, untracked, modified) stays in its tooltip.
  const hint = [selected ? t('core:sourceControl.selection.selected', { defaultValue: 'Selected' }) : '', section === 'untracked' ? '' : statusWord, renameNote].filter(Boolean).join(' · ')
  return (
    <div
      // An open file is a card; a gap above keeps the row before it from touching it.
      className={open ? `mb-2 overflow-clip rounded-md [[data-ui=source-control-file]+&]:mt-2 ${OPEN_CARD_SURFACE}` : undefined}
      data-ui="source-control-file"
      data-status={status.toLowerCase()}
    >
      {/* An open file's name stays at the top while its diff scrolls past, as in Changes. */}
      <div
        className={`${open ? 'sticky -top-1 z-[4] bg-surface' : ''} ${selected ? PICKED_ROW : ''}`}
        data-ui="source-control-file-head"
        data-selected={selected ? '' : undefined}
        // Shift+click would select the text between the two files.
        onMouseDownCapture={(event) => { if (event.shiftKey) event.preventDefault() }}
        onClickCapture={(event) => {
          if (conflicted || !(event.ctrlKey || event.metaKey || event.shiftKey)) return
          // The row's own buttons keep their click; its name, which opens the file, picks it instead.
          const button = event.target.closest?.('button')
          if (button && !button.hasAttribute('aria-expanded')) return
          event.preventDefault()
          event.stopPropagation()
          onSelect?.(entry, section, event.shiftKey)
        }}
      >
        <FileRowHead
          filePath={filePath}
          open={open}
          onToggle={() => onToggle?.(entry, section)}
          badge={<GitBadge status={status} t={t} />}
          // The section already says these files conflict; a row only says when one is ready.
          flag={ready ? (
            <span
              className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] text-text-tertiary"
              title={t('core:sourceControl.conflict.readyHint', { defaultValue: 'No conflict markers left' })}
              data-ui="source-control-entry-ready"
            >
              <Icon name="check" size={12} aria-hidden="true" />
              <span className="@max-sm/changes:hidden">{t('core:sourceControl.conflict.readyLabel', { defaultValue: 'Ready' })}</span>
            </span>
          ) : null}
          hint={hint}
          counts={!conflicted && lineStats.changedLines > 0
            ? <Counts added={lineStats.addedLines} removed={lineStats.deletedLines} />
            : <span className="min-w-[5ch] shrink-0" aria-hidden="true" />}
          actions={(
            <FileRowLane
              items={items}
              run={run}
              primary={deleted ? null : undefined}
              outer={stageButton}
              menuLabel={t('core:chat.fileChanges.actions.menuTitle', { defaultValue: 'File actions' })}
            />
          )}
          keepFolder={keepFolder}
          t={t}
        />
      </div>
      {open ? (
        <GitFileBody
          entry={entry}
          scope={scope}
          projectFolder={projectFolder}
          indexActionPending={indexActionPending}
          operation={operation}
          busy={busy}
          onIndexAction={onIndexAction}
          onRestore={onRestore}
          onMarkResolved={onMarkResolved}
          onAskAgent={onAskAgent}
          onKeepSide={onKeepSide}
        />
      ) : null}
    </div>
  )
})

/**
 * A section's header on the rows' grid: its title and file count, its totals over the rows' counts,
 * and its stage-all or unstage-all over the rows' stage buttons.
 */
export function GitSection({ title, entries, section, indexActionPending = '', selectedCount = 0, onAllAction, onSelectedAction, children }) {
  const { t } = useRendererTranslation(['core'])
  if (!Array.isArray(entries) || entries.length === 0) return null
  const scope = sectionScope(section)
  let added = 0
  let removed = 0
  // Conflicted rows show no counts, so their header sums none.
  for (const entry of section === 'conflicted' ? [] : entries) {
    const stats = getSourceControlEntryLineStats(entry, scope)
    added += stats.addedLines
    removed += stats.deletedLines
  }
  const shouldStage = scope === 'unstaged'
  const only = section === 'untracked' ? 'untracked' : 'tracked'
  const picking = selectedCount > 0
  const allLabel = picking ? selectedActionLabel(t, shouldStage) : shouldStage
    ? t('core:sourceControl.actions.stageAll', { defaultValue: 'Stage all' })
    : t('core:sourceControl.actions.unstageAll', { defaultValue: 'Unstage all' })
  const allPending = indexActionPending === (picking ? (shouldStage ? 'stage-selected' : 'unstage-selected') : shouldStage ? `stage-all:${only}` : 'unstage-all')
  return (
    <section data-ui="source-control-section" data-section={section}>
      <div className="flex h-8 items-center gap-2 px-2" data-ui="source-control-group-header">
        <h3 className="flex min-w-0 flex-1 items-baseline gap-2 text-[12px] font-medium text-text-secondary">
          <span className="truncate">{title}</span>
          <span className="text-[11.5px] font-normal tabular-nums text-text-tertiary">{entries.length}</span>
          <span role="status" className="truncate text-[11.5px] font-normal tabular-nums text-text-primary" data-ui="source-control-selected-count">
            {picking ? t('core:sourceControl.selection.count', { defaultValue: '{{count}} selected', count: selectedCount }) : ''}
          </span>
        </h3>
        {added || removed ? <Counts added={added} removed={removed} /> : <span className="min-w-[5ch] shrink-0" aria-hidden="true" />}
        {/* Over the rows' outer slot, where their stage and unstage buttons sit. */}
        <span className="flex w-[76px] shrink-0 items-center justify-start gap-0.5">
          {section === 'conflicted' ? null : (
            <>
              <button
                type="button"
                className={ICON_BUTTON}
                title={picking || entries.length < 2 ? allLabel : `${allLabel}\n${t('core:sourceControl.selection.hint', { defaultValue: '{{key}}+click or Shift+click files to pick several', key: IS_MAC ? '⌘' : 'Ctrl' })}`}
                aria-label={allLabel}
                disabled={Boolean(indexActionPending)}
                onClick={() => (picking ? onSelectedAction?.() : onAllAction?.(shouldStage, shouldStage ? only : ''))}
                data-ui="source-control-all-action"
              >
                <Icon name={allPending ? 'arrows-clockwise' : shouldStage ? 'plus' : 'minus'} size={14} className={allPending ? 'animate-spin' : ''} />
              </button>
            </>
          )}
        </span>
      </div>
      <div>{children}</div>
    </section>
  )
}

// One quiet row under the panel's own header, the same whether Git is alone or shares the dock
// with other tabs: branch and folder on the left, the list tools on the right. While searching, the
// search field takes the row (`tools` is the ListToolbar, which owns that field).
export function BranchSummary({ branch, detached = false, repoRoot, loading, searching = false, tools = null, projectFolder = '', operation = null, onClose, onRefresh }) {
  const { t } = useRendererTranslation(['core'])
  // Counts live in the filter menu and the group headers; the path stays one hover away.
  const title = describeGitHead({ branch, detached }, t) || (loading ? '' : t('core:sourceControl.summary.title', { defaultValue: 'Changes' }))
  const folder = String(repoRoot || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop()
  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-2 pl-4 pr-3" data-ui="source-control-toolbar">
      {searching ? null : projectFolder && repoRoot ? (
        // A menu or name field left open belongs to the project it was opened in.
        <BranchMenuButton key={projectFolder} projectFolder={projectFolder} branch={branch} detached={detached} title={title} folder={folder} repoRoot={repoRoot} operation={operation} />
      ) : (
        <div className="flex min-w-0 items-center gap-2 text-xs" title={repoRoot || undefined} data-ui="source-control-branch">
          <Icon name="git-branch" size={15} className="shrink-0 text-text-tertiary" />
          {/* The branch keeps its name; the folder gives way first. */}
          <span className="max-w-[70%] shrink-0 truncate font-medium text-text-primary">{title}</span>
          {folder ? <span className="min-w-0 truncate text-text-tertiary">{folder}</span> : null}
        </div>
      )}
      <div className={`flex items-center gap-0.5 ${searching ? 'min-w-0 flex-1' : 'shrink-0'}`}>
        {tools}
        {searching ? null : (
          <button
            type="button"
            aria-label={t('core:sourceControl.refresh', { defaultValue: 'Refresh' })}
            title={t('core:sourceControl.refresh', { defaultValue: 'Refresh' })}
            disabled={loading}
            onClick={() => onRefresh?.()}
            className={TOOL_ICON_BUTTON}
          >
            <Icon name="arrows-clockwise" className={loading ? 'animate-spin text-[14px]' : 'text-[14px]'} />
          </button>
        )}
        {typeof onClose === 'function' ? (
          <button
            type="button"
            aria-label={t('core:chat.controlRail.gitCloseDetails', { defaultValue: 'Close Git details' })}
            title={t('core:chat.controlRail.gitCloseDetails', { defaultValue: 'Close Git details' })}
            onClick={() => onClose?.()}
            className={TOOL_ICON_BUTTON}
          >
            <Icon name="x" className="text-[14px]" />
          </button>
        ) : null}
      </div>
    </header>
  )
}

const TOOL_ICON_BUTTON = 'flex size-7 shrink-0 items-center justify-center rounded-md text-text-tertiary transition-colors duration-100 hover:bg-surface-panel hover:text-text-primary disabled:opacity-50'

// Git sends English copy with a stable key; show it in the interface language.
function resolveDetailCopy(detail, t) {
  const kind = detail?.messageKey
  const title = kind && detail?.title
    ? t(`core:sourceControl.detail.kinds.${kind}.title`, { defaultValue: detail.title })
    : detail?.title
  const summary = kind && detail?.summary
    ? t(`core:sourceControl.detail.kinds.${kind}.summary`, { defaultValue: detail.summary })
    : detail?.summary
  return { title, summary }
}

function FilterMenu({ filters, activeFilter, groupedEntries, onFilterChange }) {
  const { t } = useRendererTranslation(['core'])
  const [open, setOpen] = React.useState(false)
  const rootRef = React.useRef(null)
  const buttonRef = React.useRef(null)
  const active = filters.find((filter) => filter.id === activeFilter) || filters[0]
  const filtered = active.id !== 'all'
  const menuLabel = t('core:sourceControl.filters.menuLabel', { defaultValue: 'Filter changes' })
  const triggerLabel = filtered ? `${menuLabel}: ${active.label}` : menuLabel

  React.useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    rootRef.current?.querySelector('[role="menuitemradio"][aria-checked="true"]')?.focus()
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [open])

  const handleMenuKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      buttonRef.current?.focus()
      return
    }
    if (event.key === 'Tab') {
      // Continue the normal tab order from the trigger after removing the menu.
      buttonRef.current?.focus()
      setOpen(false)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const items = [...(rootRef.current?.querySelectorAll('[role="menuitemradio"]') || [])]
    if (items.length === 0) return
    event.preventDefault()
    const index = items.indexOf(document.activeElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    items[(index + step + items.length) % items.length]?.focus()
  }

  return (
    <div ref={rootRef} className="relative shrink-0" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={triggerLabel}
        title={triggerLabel}
        data-ui="source-control-filter-trigger"
        onClick={() => setOpen((value) => !value)}
        className={[
          'relative flex size-7 items-center justify-center rounded-md transition-colors duration-100',
          filtered || open
            ? 'bg-surface-panel text-text-primary'
            : 'text-text-tertiary hover:bg-surface-panel hover:text-text-secondary',
        ].join(' ')}
      >
        <Icon name="funnel-simple" className="text-[14px]" />
        {/* A dot marks an active filter; its name is in the tooltip and the list's group header. */}
        {filtered ? <span aria-hidden="true" data-ui="source-control-filter-active" className="absolute right-1 top-1 size-1.5 rounded-full bg-accent" /> : null}
      </button>
      {open ? (
        <MenuSurface
          role="menu"
          onKeyDown={handleMenuKeyDown}
          aria-label={menuLabel}
          data-ui="source-control-filter-menu"
          className="absolute right-0 top-full z-40 mt-1 w-max min-w-[8rem] max-w-[min(20rem,calc(100vw-16px))]"
        >
          {filters.map((filter) => {
            const checked = filter.id === active.id
            return (
              <MenuRow
                key={filter.id}
                role="menuitemradio"
                tabIndex={-1}
                aria-checked={checked}
                active={checked}
                onClick={() => {
                  onFilterChange?.(filter.id)
                  setOpen(false)
                  buttonRef.current?.focus()
                }}
                className="justify-between text-[11px]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon name="check" className={checked ? 'text-[12px] text-accent' : 'text-[12px] opacity-0'} />
                  <span className="truncate">{filter.label}</span>
                </span>
                <span className="font-mono text-text-tertiary">{getFilterCount(groupedEntries, filter.id)}</span>
              </MenuRow>
            )
          })}
        </MenuSurface>
      ) : null}
    </div>
  )
}

// Search and filter for a long list. Closed, search is an icon beside the filter; open, its field
// fills the branch row. Esc or the clear button empties it and gives the row back to the branch.
export function ListToolbar({
  groupedEntries,
  activeFilter,
  searchValue,
  searching = false,
  onSearchingChange,
  onFilterChange,
  onSearchChange,
}) {
  const { t } = useRendererTranslation(['core'])
  const filters = React.useMemo(() => buildListFilters(t), [t])
  const searchLabel = t('core:sourceControl.search.label', { defaultValue: 'Search changed files' })
  const closeLabel = t('core:sourceControl.search.close', { defaultValue: 'Close search' })
  const openButtonRef = React.useRef(null)
  const closeSearch = () => {
    onSearchChange?.('')
    onSearchingChange?.(false)
    // The field leaves the row; focus returns to the button that opened it.
    requestAnimationFrame(() => openButtonRef.current?.focus())
  }
  return (
    <>
      {searching ? (
        <label className="relative flex min-w-0 flex-1 items-center" data-ui="source-control-search">
          <Icon name="magnifying-glass" className="pointer-events-none absolute left-2.5 text-[12px] text-text-tertiary" />
          <span className="sr-only">{searchLabel}</span>
          <input
            autoFocus
            value={searchValue}
            onChange={(event) => onSearchChange?.(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.preventDefault()
              event.stopPropagation()
              closeSearch()
            }}
            onBlur={(event) => { if (!event.target.value) onSearchingChange?.(false) }}
            data-ui="source-control-search-input"
            placeholder={t('core:sourceControl.search.placeholder', { defaultValue: 'Search changed files' })}
            className="h-7 w-full rounded-md bg-surface-panel-alt pl-8 pr-8 text-[11px] text-text-primary outline-none transition-colors placeholder:text-text-tertiary focus:ring-1 focus:ring-accent-muted"
          />
          <button
            type="button"
            aria-label={closeLabel}
            title={closeLabel}
            onMouseDown={(event) => event.preventDefault()}
            onClick={closeSearch}
            className="absolute right-0.5 flex size-6 items-center justify-center rounded-md text-text-tertiary transition-colors hover:text-text-primary"
          >
            <Icon name="x" className="text-[12px]" />
          </button>
        </label>
      ) : (
        <button
          ref={openButtonRef}
          type="button"
          aria-label={searchLabel}
          title={searchLabel}
          data-ui="source-control-search-trigger"
          onClick={() => onSearchingChange?.(true)}
          className={TOOL_ICON_BUTTON}
        >
          <Icon name="magnifying-glass" className="text-[14px]" />
        </button>
      )}
      <FilterMenu
        filters={filters}
        activeFilter={activeFilter}
        groupedEntries={groupedEntries}
        onFilterChange={onFilterChange}
      />
    </>
  )
}

export function CommitComposer({
  groupedEntries,
  commitMessage,
  commitIdentity,
  commitPending,
  commitError,
  lastCommitSummary,
  loading = false,
  operation = null,
  finishPending = false,
  busy = false,
  onCommitMessageChange,
  onCommit,
  onFinish,
}) {
  const { t } = useRendererTranslation(['core'])
  const scopeNote = t('core:gitCommitDetails.localScope', { defaultValue: 'Local staging, commits and branches. Pull and push are managed outside this panel.' })
  const stagedCount = groupedEntries.staged.length
  const hasStagedEntries = stagedCount > 0
  const trimmedMessage = String(commitMessage || '').trim()
  const kind = String(operation?.kind || 'none')
  const conflictsLeft = (groupedEntries.conflicted || []).length > 0
  // A rebase goes on with Git's own next step, which keeps each commit's message.
  const rebasing = kind === 'rebase'
  const picking = kind === 'cherry_pick' || kind === 'revert'
  const paused = picking && operation?.paused === true
  // A merge commits once resolved, even when every file kept our side. Git refuses an empty
  // cherry-pick or revert instead, and skips it (git-cherry-pick, --skip).
  const finishing = kind === 'merge'
  const skipping = picking && !paused && !conflictsLeft && !hasStagedEntries
  const step = rebasing || paused ? 'continue' : skipping ? 'skip' : ''
  const disabled = step
    ? loading || finishPending || conflictsLeft || busy
    // A commit that lets Git apply the next one waits for the agent too.
    : loading || commitPending || (busy && operation?.remaining > 0 && !operation.paused) || conflictsLeft || (!hasStagedEntries && !finishing) || !trimmedMessage
  const placeholder = conflictsLeft
    ? t('core:sourceControl.commit.resolveFirst', { defaultValue: 'Resolve the conflicts first' })
    : skipping
    ? t('core:sourceControl.commit.nothingToCommit', { defaultValue: 'Nothing is staged for this commit' })
    : step
    ? t('core:sourceControl.commit.rebaseMessage', { defaultValue: 'Git keeps each commit’s message' })
    : hasStagedEntries || finishing
    ? t('core:sourceControl.commit.placeholder', { defaultValue: 'Commit message' })
    : t('core:sourceControl.commit.disabledPlaceholder', { defaultValue: 'Stage files to commit them' })

  const author = commitIdentity?.author ? t('core:gitCommitDetails.authorIdentity', {
    defaultValue: 'Author: {{name}} <{{email}}>', ...commitIdentity.author,
  }) : t('core:gitCommitDetails.missingIdentity', { defaultValue: 'Git identity unavailable. Configure a Git name and email before committing.' })
  const committer = commitIdentity?.committer && (commitIdentity.committer.name !== commitIdentity?.author?.name
    || commitIdentity.committer.email !== commitIdentity?.author?.email)
    ? t('core:gitCommitDetails.committerIdentity', { defaultValue: 'Committer: {{name}} <{{email}}>', ...commitIdentity.committer })
    : ''

  // First in the panel: the message with Commit inside it, then who commits what once something is
  // staged. A filled field without an outline, like the chat composer.
  return (
    <section data-ui="source-control-commit" className="space-y-1.5 px-3 pb-3">
      <div className="flex items-end gap-2 rounded-lg bg-surface-panel-alt py-1 pl-3 pr-1 transition-shadow focus-within:ring-1 focus-within:ring-accent-muted">
        <label className="block min-w-0 flex-1">
          <span className="sr-only">{t('core:sourceControl.commit.placeholder', { defaultValue: 'Commit message' })}</span>
          <textarea
            value={step ? '' : commitMessage}
            onChange={(event) => onCommitMessageChange?.(event.target.value)}
            placeholder={placeholder}
            disabled={commitPending || Boolean(step)}
            // One line that grows with the message, then scrolls.
            rows={1}
            data-ui="source-control-commit-message"
            className="block max-h-40 w-full resize-none bg-transparent py-1 text-xs [field-sizing:content] leading-5 text-text-primary outline-none placeholder:text-text-tertiary disabled:opacity-60"
          />
        </label>
        <ActionButton
          size="xs"
          variant={disabled ? 'quiet' : 'primary'}
          disabled={disabled}
          title={step ? undefined : scopeNote}
          onClick={() => (step ? onFinish?.(step) : onCommit?.())}
          data-ui="source-control-commit-action"
          data-action={step || 'commit'}
          className="mb-0.5"
        >
          {rebasing
            ? t('core:sourceControl.commit.continueRebase', { defaultValue: 'Continue rebase' })
            : paused
            ? (kind === 'revert'
              ? t('core:sourceControl.commit.continueRevert', { defaultValue: 'Continue revert' })
              : t('core:sourceControl.commit.continueCherryPick', { defaultValue: 'Continue cherry-pick' }))
            : skipping
            ? t('core:sourceControl.commit.skip', { defaultValue: 'Skip this commit' })
            : commitPending
            ? t('core:sourceControl.commit.pending', { defaultValue: 'Committing...' })
            : picking && operation?.remaining > 0
            ? t('core:sourceControl.commit.commitAndContinue', { defaultValue: 'Commit and continue' })
            : t('core:sourceControl.commit.action', { defaultValue: 'Commit' })}
        </ActionButton>
      </div>
      {/* What is staged and who will author it matter once something is staged; before that they are noise. */}
      {hasStagedEntries && !loading ? (
        // One line each, cut with an ellipsis in a narrow panel; the full text is on hover. The
        // missing-identity warning wraps instead, since it must be read whole.
        <div className="px-1 text-[11px] text-text-tertiary" data-ui="source-control-staged-count">
          <IdentityLine
            text={[t('core:sourceControl.commit.stagedCount', {
              defaultValue: '{count, plural, =0 {Nothing staged} one {# file staged} other {# files staged}}', count: stagedCount,
            }), author].join(' · ')}
            wrap={!commitIdentity?.author}
          />
          {committer ? <IdentityLine text={committer} /> : null}
        </div>
      ) : null}
      {commitError ? <div className="px-1 text-xs text-danger-soft" role="alert">{commitError}</div> : null}
      {!commitError && lastCommitSummary ? <div className="px-1"><LastCommitNote summary={lastCommitSummary} /></div> : null}
    </section>
  )
}

function IdentityLine({ text = '', wrap = false }) {
  return wrap ? <p className="break-words">{text}</p> : <p className="truncate" title={text}>{text}</p>
}

export function LastCommitNote({ summary = '' }) {
  const { t } = useRendererTranslation(['core'])
  return (
    <p data-ui="source-control-last-commit" className="flex min-w-0 items-center gap-1.5 text-[11px] text-text-tertiary" title={summary}>
      <Icon name="check-circle" size={12} className="shrink-0 text-success-soft" aria-hidden="true" />
      <span className="shrink-0">{t('core:sourceControl.commit.committed', { defaultValue: 'Committed:' })}</span>
      <span className="min-w-0 truncate text-text-secondary">{summary}</span>
    </p>
  )
}

/**
 * An open file's card body: its diff for the section's side of the index, loaded when the card
 * opens and again whenever the list reloads this file. Files Git shows no text diff for (deleted,
 * renamed, binary, submodule, conflicted) show what Git knows about them instead.
 */
function GitFileBody({ entry, scope, projectFolder, indexActionPending = '', operation = null, busy = false, onIndexAction, onRestore, onMarkResolved, onAskAgent, onKeepSide }) {
  const [detailState, setDetailState] = React.useState(null)
  React.useEffect(() => {
    let live = true
    void loadSourceControlFileDiff(projectFolder, entry, scope).then((next) => {
      if (live) setDetailState(next)
    })
    return () => { live = false }
  }, [projectFolder, entry, scope])
  return (
    <GitFileDetail
      detailState={detailState}
      entry={entry}
      scope={scope}
      indexActionPending={indexActionPending}
      operation={operation}
      busy={busy}
      onIndexAction={onIndexAction}
      onRestore={onRestore}
      onMarkResolved={onMarkResolved}
      onAskAgent={onAskAgent}
      onKeepSide={onKeepSide}
    />
  )
}

/** What an open card shows for one loaded result; `null` while it loads. */
export function GitFileDetail({
  detailState, entry, scope = 'unstaged', indexActionPending = '', operation = null, busy = false,
  onIndexAction, onRestore, onMarkResolved, onAskAgent, onKeepSide,
}) {
  const { t } = useRendererTranslation(['core'])
  const filePath = entryPath(entry)
  const diffText = detailState?.detailKind === 'text_diff' ? String(detailState.detail?.previewContent || '') : ''
  // The same rows while the text is the same, so resizing the panel does not redraw the diff.
  const diffRows = useMemo(() => buildPreviewRowsFromUnifiedDiff(diffText.replace(/(?:\r?\n\s*)+$/, '')), [diffText])
  if (!detailState) return <ChangesDiffView loading filePath={filePath} identity={`${scope}:${filePath}`} />
  const detail = detailState.detail
  if (detailState.detailKind === 'text_diff') {
    return <ChangesDiffView diffRows={diffRows} filePath={filePath} identity={`${scope}:${filePath}`} />
  }
  if (detailState.detailKind === 'merge_conflict') {
    return (
      <ConflictCard
        entry={entry}
        detail={detail}
        operation={operation}
        pending={Boolean(indexActionPending)}
        busy={busy}
        onMarkResolved={onMarkResolved}
        onAskAgent={onAskAgent}
        onKeepSide={onKeepSide}
      />
    )
  }
  const { summary } = resolveDetailCopy(detail, t)
  const facts = [
    detail?.previousProjectRelativePath ? [t('core:sourceControl.detail.previousPath', { defaultValue: 'Previous path:' }), detail.previousProjectRelativePath] : null,
    detail?.indexOid ? [t('core:sourceControl.detail.indexCommit', { defaultValue: 'Index commit:' }), detail.indexOid] : null,
    detail?.worktreeOid ? [t('core:sourceControl.detail.worktreeCommit', { defaultValue: 'Worktree commit:' }), detail.worktreeOid] : null,
  ].filter(Boolean)
  const preview = String(detail?.previewContent || '').replace(/(?:\r?\n\s*)+$/, '')
  const kind = String(detailState.detailKind || '')
  const pending = Boolean(indexActionPending)
  const canRestore = detail?.canRestore === true
  const canUnstage = detail?.canUnstage === true && (kind === 'deleted_file' || (kind === 'rename' && Boolean(detail?.previousProjectRelativePath)))
  const unstageLabel = kind === 'deleted_file'
    ? t('core:sourceControl.detail.actions.unstageDeletion', { defaultValue: 'Unstage deletion' })
    : t('core:sourceControl.detail.actions.unstageRename', { defaultValue: 'Unstage rename' })
  return (
    <div className="flex flex-col gap-2 px-3 pb-3 pt-1 text-[12px]" data-ui="source-control-file-detail">
      {summary ? <p className="select-text text-text-secondary">{summary}</p> : null}
      {facts.length > 0 ? (
        <div className="select-text space-y-0.5 font-mono text-[11px] text-text-tertiary">
          {facts.map(([label, value]) => <div key={label}>{label} <span className="text-text-secondary">{value}</span></div>)}
        </div>
      ) : null}
      {preview ? (
        <pre className="max-h-[360px] select-text overflow-auto rounded-md bg-surface-panel-alt px-3 py-2 font-mono text-[11px] leading-[18px] text-text-secondary">{preview}</pre>
      ) : null}
      {canRestore || canUnstage ? (
        <div className="flex flex-wrap gap-2">
          {canRestore ? (
            <ActionButton size="xs" disabled={pending} onClick={() => onRestore?.(entry)}>
              {t('core:sourceControl.detail.actions.restoreFile', { defaultValue: 'Restore file' })}
            </ActionButton>
          ) : null}
          {canUnstage ? (
            <ActionButton size="xs" disabled={pending} onClick={() => onIndexAction?.(entry, false)}>{unstageLabel}</ActionButton>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
