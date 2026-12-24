import React from 'react'
import Icon from '../ui/Icon.jsx'
import FileTypeIcon from '../editor/FileTypeIcon.jsx'

export function FileRow({ file, onDelete, onOpenInEditor, onSelect, selected, t }) {
  const [hover, setHover] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [menuPosition, setMenuPosition] = React.useState({ left: 8, top: 30 })
  const rootRef = React.useRef(null)
  const rowButtonRef = React.useRef(null)
  const menuItemRef = React.useRef(null)
  const keyboardMenuRef = React.useRef(false)
  const revisionCount = Number(file.total_revisions || 0)
  const revisionLabel = t('artifacts.revisionCount', {
    defaultValue: '{count, plural, one {# revision} other {# revisions}}',
    count: revisionCount,
  })
  const pathParts = String(file.file_path || '').split(/[\\/]/)
  const fileName = pathParts.pop() || file.file_path
  const folder = pathParts.join('/')
  const deleted = file.missing_on_disk === true
  const deletedLabel = t('artifacts.deletedBadge', { defaultValue: 'deleted' })

  React.useEffect(() => {
    if (!menuOpen || typeof window === 'undefined') return undefined
    const onPointerDown = (event) => {
      const root = rootRef.current
      if (!root || root.contains(event.target)) return
      setMenuOpen(false)
    }
    const onEscape = (event) => {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      rowButtonRef.current?.focus?.()
    }
    window.addEventListener('mousedown', onPointerDown, true)
    window.addEventListener('keydown', onEscape)
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true)
      window.removeEventListener('keydown', onEscape)
    }
  }, [menuOpen])

  React.useEffect(() => {
    if (!menuOpen || !keyboardMenuRef.current) return
    keyboardMenuRef.current = false
    menuItemRef.current?.focus?.()
  }, [menuOpen])

  const openContextMenu = React.useCallback((event) => {
    event.preventDefault()
    event.stopPropagation()
    const rowRect = rootRef.current?.getBoundingClientRect?.()
    if (rowRect && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
      const menuWidth = 164
      const menuHeight = 44
      const nextLeft = Math.max(8, Math.min(
        Math.round(event.clientX - rowRect.left),
        Math.max(8, Math.round(rowRect.width - menuWidth - 8)),
      ))
      const nextTop = Math.max(6, Math.min(
        Math.round(event.clientY - rowRect.top),
        Math.max(6, Math.round(rowRect.height - menuHeight - 6)),
      ))
      setMenuPosition({ left: nextLeft, top: nextTop })
    } else {
      setMenuPosition({ left: 8, top: 30 })
    }
    setMenuOpen(true)
  }, [])

  const onRowKeyDown = React.useCallback((event) => {
    if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
    event.preventDefault()
    event.stopPropagation()
    keyboardMenuRef.current = true
    setMenuPosition({ left: 8, top: 30 })
    setMenuOpen(true)
  }, [])

  return (
    // Styled like a file in the editor's tree: type icon, name, then the folder dimmed.
    <div
      ref={rootRef}
      className={[
        'group relative flex min-w-0 items-center gap-1 pl-3 pr-1.5 text-xs transition-colors cursor-pointer',
        selected ? 'bg-surface-selected text-text-primary' : 'text-text-secondary hover:bg-surface-border/35 hover:text-text-primary',
      ].join(' ')}
      onClick={onSelect}
      onContextMenu={openContextMenu}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <button
        ref={rowButtonRef}
        type="button"
        aria-current={selected ? 'true' : undefined}
        aria-haspopup="menu"
        aria-label={`${file.file_path}, ${deleted ? `${deletedLabel}, ` : ''}${revisionLabel}`}
        title={file.file_path}
        onKeyDown={onRowKeyDown}
        className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left focus-inset"
      >
        <FileTypeIcon fileName={fileName} />
        <span className={`min-w-0 shrink truncate ${deleted ? 'text-text-tertiary' : ''}`}>{fileName}</span>
        {folder ? <span className="min-w-0 flex-1 truncate text-[11px] text-text-tertiary">{folder}</span> : <span className="flex-1" />}
        {deleted && <span className="shrink-0 text-[11px] text-text-tertiary">{deletedLabel}</span>}
        {file.latest_source === 'ai_suggestion' && (
          <span className="shrink-0 rounded border border-warning-border bg-warning-bg px-1 py-0.5 text-[10px] leading-none text-warning">
            {t('artifacts.suggestionBadge', { defaultValue: 'suggestion' })}
          </span>
        )}
        <span aria-hidden="true" title={revisionLabel} className={`shrink-0 tabular-nums text-[11px] text-text-tertiary ${hover ? 'invisible' : ''}`}>
          {revisionCount}
        </span>
      </button>
      {/* The delete button takes the revision count's place while the row is hovered. */}
      <button
        onClick={(event) => {
          event.stopPropagation()
          setMenuOpen(false)
          onDelete()
        }}
        title={t('artifacts.deleteFileHistoryTitle', { defaultValue: 'Delete all history for this file' })}
        aria-label={`${t('artifacts.deleteFileHistoryTitle')} · ${file.file_path}`}
        className={`absolute right-1 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-text-muted transition-colors hover:text-danger focus-visible:text-danger ${hover ? 'opacity-100' : 'opacity-0'} focus:opacity-100`}
      >
        <Icon name="trash" size={12} />
      </button>
      {menuOpen && (
        <div
          role="menu"
          aria-label={t('artifacts.fileRow.menuTitle', { defaultValue: 'File actions' })}
          className="absolute z-20 w-max min-w-[8rem] max-w-[min(20rem,calc(100vw-16px))] rounded-md border border-surface-border bg-surface-raised p-1 shadow-[0_12px_20px_rgb(var(--theme-shadow-rgb)_/_0.35)]"
          style={{ left: `${menuPosition.left}px`, top: `${menuPosition.top}px` }}
        >
          <button
            ref={menuItemRef}
            type="button"
            role="menuitem"
            disabled={deleted}
            onClick={(event) => {
              event.stopPropagation()
              setMenuOpen(false)
              onOpenInEditor?.()
            }}
            className="w-full rounded px-2 py-1.5 text-left text-text-secondary transition-colors hover:bg-surface-panel hover:text-text-primary disabled:pointer-events-none disabled:opacity-50"
          >
            {t('artifacts.fileRow.openInEditor', { defaultValue: 'Open in editor' })}
          </button>
        </div>
      )}
    </div>
  )
}
