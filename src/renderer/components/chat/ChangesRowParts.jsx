import React, { useState } from 'react'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import { formatNumber } from '../../i18n/formatters.mjs'
import Icon from '../ui/Icon.jsx'
import PointerMenu from '../ui/PointerMenu.jsx'
import FileTypeIcon from '../editor/FileTypeIcon.jsx'
import { splitChangePath } from './changes-panel-model.mjs'
import { resolveProjectDocumentCompanionTarget } from './evidence-file-navigation.mjs'
import { buildFileOpenItems, runSharedFileOpenAction } from './file-open-actions.mjs'

export const ICON_BUTTON = 'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-text-tertiary outline-none transition-colors hover:bg-surface-panel hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-text-tertiary'
// Every row ends in the same three 24 px slots (open, undo or delete, more), shown on hover or focus.
// They keep their width when hidden, so counts form one column and nothing moves under the pointer.
const ROW_ACTIONS = [
  'flex w-[76px] shrink-0 items-center justify-end gap-0.5 opacity-0 transition-opacity duration-100',
  'group-hover/changes-row:opacity-100 group-focus-within/changes-row:opacity-100',
  // An open menu keeps its button in view.
  'has-[[aria-expanded=true]]:opacity-100',
].join(' ')
// The chevron and the file icon sit in fixed 16 px slots, as the editor tree places its icons.
// An open file's card: one step above the list. Light surfaces sit closer, so light takes two.
export const OPEN_CARD_SURFACE = 'bg-surface-panel dark:bg-surface-panel-alt'
export const ROW_SLOT = 'flex w-4 shrink-0 items-center justify-center'

// `omitZero` leaves out a side with no lines (a deleted file reads −54, a binary file shows none).
export function Counts({ added = 0, removed = 0, omitZero = false }) {
  // Grouped like the Git panel's counts (+11,028), in the app's formatting locale.
  const locale = useRendererFormattingLocale()
  const count = (value) => formatNumber(Math.max(0, Number(value || 0) || 0), { locale, fallback: '0' })
  return (
    <span className="inline-flex min-w-[5ch] shrink-0 items-center justify-end gap-1.5 font-mono text-[11.5px] tabular-nums">
      {added || !omitZero ? <span className="changes-count-add">+{count(added)}</span> : null}
      {removed ? <span className="changes-count-del">−{count(removed)}</span> : null}
    </span>
  )
}

export function Chevron({ open }) {
  return (
    <span className={`${ROW_SLOT} text-text-tertiary`} aria-hidden="true">
      <Icon name="caret-right" size={12} className={`transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
    </span>
  )
}

/** The first way a file reads best, as its row's own button: the same item leads its menu. */
function primaryOpenItem(items) {
  return items.find((item) => item && typeof item === 'object') || null
}

/**
 * A row's three fixed slots and the shared file menu last. Changes rows put the way the file reads
 * best first, then their own action (`middle`). Git rows pass `outer` instead: the action that
 * changes with the file's state (stage, unstage, mark resolved) goes first and open stays beside
 * the menu, so a row without an action leaves the outer slot empty, not a hole in the middle.
 */
export function FileRowLane({ items, run, middle = null, outer, menuLabel, primary = primaryOpenItem(items) }) {
  const [menu, setMenu] = useState(null)
  const actionFirst = outer !== undefined
  // `primary` is null where the file cannot open (a deleted file); its slot stays.
  return (
    <span className={ROW_ACTIONS} data-ui="changes-row-actions">
      {actionFirst ? (outer || <span className="h-6 w-6 shrink-0" aria-hidden="true" />) : null}
      {primary ? (
        <button
          type="button"
          className={ICON_BUTTON}
          title={primary.label}
          aria-label={primary.label}
          data-ui="changes-row-open"
          onClick={(event) => {
            event.stopPropagation()
            run(primary.id)
          }}
        >
          <Icon name={primary.icon} size={14} />
        </button>
      ) : <span className="h-6 w-6 shrink-0" aria-hidden="true" />}
      {actionFirst ? null : (middle || <span className="h-6 w-6 shrink-0" aria-hidden="true" />)}
      <button
        type="button"
        className={ICON_BUTTON}
        title={menuLabel}
        aria-label={menuLabel}
        aria-haspopup="menu"
        aria-expanded={Boolean(menu)}
        data-ui="changes-row-more"
        onClick={(event) => {
          event.stopPropagation()
          if (menu) {
            setMenu(null)
            return
          }
          const box = event.currentTarget.getBoundingClientRect()
          setMenu({ point: { x: box.right, y: box.bottom + 4 }, alignEnd: true, trigger: event.currentTarget })
        }}
      >
        <Icon name="dots-three" size={14} />
      </button>
      {/* The menu mounts only while open, so a long list pays nothing for it. */}
      {menu ? (
        <PointerMenu
          menu={menu}
          items={items}
          label={menuLabel}
          dataUi="changes-row-menu"
          onClose={(restoreFocus) => {
            if (restoreFocus) menu?.trigger?.focus?.()
            setMenu(null)
          }}
          onSelect={(id) => {
            setMenu(null)
            run(id)
          }}
        />
      ) : null}
    </span>
  )
}

/** Open, undo or delete, and the shared file menu; three fixed slots at the row's end. */
export function RowActions({ row, controller, projectId, projectFolder, threadId, t, showRevert = true }) {
  const filePath = String(row?.fileChange?.filePath || '').trim()
  const action = controller.rowActionState(row)
  // An undone row, or a created file its undo removed, has nothing left to undo or delete.
  const revertable = showRevert && !['undone', 'deleted'].includes(action.status?.kind)
  const documentTarget = resolveProjectDocumentCompanionTarget({ projectId, filePath })
  const items = buildFileOpenItems({ filePath, t, document: Boolean(documentTarget), artifacts: true })
  const run = (id) => {
    if (id === 'document') void controller.openDocument(documentTarget)
    else if (id === 'editor') void controller.openInEditor(row)
    else if (id === 'copy') void controller.copyPath(filePath)
    else if (id === 'artifacts') controller.openArtifacts()
    else runSharedFileOpenAction(id, { projectFolder, filePath, threadId })
  }
  const revertLabel = action.kind === 'delete'
    ? (action.busy
        ? t('core:chat.fileChanges.actions.deleting', { defaultValue: 'Deleting...' })
        : t('core:chat.fileChanges.actions.deleteFile', { defaultValue: 'Delete file' }))
    : (action.busy
        ? t('core:chat.fileChanges.actions.undoing', { defaultValue: 'Undoing...' })
        : t('core:chat.fileChanges.actions.undoChange', { defaultValue: 'Undo change' }))
  const revertTitle = action.enabled || !action.reason ? revertLabel : `${revertLabel}: ${action.reason}`
  const menuLabel = t('core:chat.fileChanges.actions.menuTitle', { defaultValue: 'File actions' })
  return (
    <FileRowLane
      items={items}
      run={run}
      menuLabel={menuLabel}
      middle={revertable ? (
        <button
          type="button"
          className={ICON_BUTTON}
          title={revertTitle}
          aria-label={revertTitle}
          disabled={!action.enabled}
          data-ui={action.kind === 'delete' ? 'changes-row-delete' : 'changes-row-undo'}
          onClick={(event) => {
            event.stopPropagation()
            void controller.revertOne(row)
          }}
        >
          <Icon name={action.kind === 'delete' ? 'trash' : 'arrow-counter-clockwise'} size={14} />
        </button>
      ) : null}
    />
  )
}

/** Room for the actions on a row that has none (the combined diff), so its counts keep their column. */
export function RowActionsSpacer() {
  return <span className="w-[76px] shrink-0" aria-hidden="true" />
}

/** "New" or "Deleted" beside a file that this change created or removed. */
export function ChangeBadge({ kind, t }) {
  if (kind === 'created') {
    return <span className="changes-badge changes-badge-new @max-sm/changes:hidden" data-ui="changes-badge">{t('core:chat.changes.badgeNew', { defaultValue: 'New' })}</span>
  }
  if (kind === 'deleted') {
    return <span className="changes-badge changes-badge-deleted @max-sm/changes:hidden" data-ui="changes-badge">{t('core:chat.changes.badgeDeleted', { defaultValue: 'Deleted' })}</span>
  }
  return null
}

// One line per file: chevron, the editor's icon for its type, its name, then its folder dimmed.
// A narrow list drops folders, except where two files share a name and the folder tells them apart:
// that one is cut from its start, since its end is what usually differs.
export function FileRowHead({ filePath, open, onToggle, badge, flag, hint = '', counts, actions, t, keepFolder = false }) {
  const { name, folder } = splitChangePath(filePath)
  const toggleLabel = open
    ? t('core:chat.changes.collapseFile', { defaultValue: 'Hide changes in {{path}}', path: filePath })
    : t('core:chat.changes.expandFile', { defaultValue: 'Show changes in {{path}}', path: filePath })
  return (
    <div
      // An open file keeps its row lit and squares its lower corners, so the diff below reads as its body.
      className={`group/changes-row relative flex h-8 min-w-0 cursor-pointer items-center gap-2 px-2 transition-colors ${open ? `rounded-t-md ${OPEN_CARD_SURFACE}` : 'rounded-md hover:bg-surface-panel-alt'}`}
      onClick={onToggle}
      data-ui="changes-file-row"
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-left outline-none"
        aria-expanded={open}
        aria-label={toggleLabel}
        title={hint ? `${filePath}\n${hint}` : filePath}
        onClick={(event) => {
          event.stopPropagation()
          onToggle()
        }}
      >
        <Chevron open={open} />
        <span className={ROW_SLOT}><FileTypeIcon fileName={name} /></span>
        <span className="flex min-w-0 items-baseline gap-2 overflow-hidden whitespace-nowrap">
          <span className="max-w-full shrink-0 truncate text-[13px] text-text-primary" data-ui="changes-file-name">{name}</span>
          {folder ? <span className={`min-w-0 truncate text-[11.5px] text-text-tertiary ${keepFolder ? '[direction:rtl]' : '@max-sm/changes:hidden'}`} data-ui="changes-file-folder">{keepFolder ? <bdi>{folder}</bdi> : folder}</span> : null}
        </span>
        {badge}
      </button>
      {flag}
      {counts}
      {actions}
    </div>
  )
}
