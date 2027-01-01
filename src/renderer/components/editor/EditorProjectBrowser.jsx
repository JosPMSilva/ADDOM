import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import useAppStore, { requestAppAlert, requestAppConfirm } from '../../store/useAppStore.js'
import useEditorStore from '../../store/useEditorStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useDialogFocusTrap } from '../use-dialog-focus-trap.mjs'
import { useDialogEscapeDismiss } from '../use-dialog-escape-dismiss.mjs'
import DialogShell from '../ui/DialogShell.jsx'
import ActionButton from '../ui/ActionButton.jsx'
import IconButton from '../ui/IconButton.jsx'
import Icon from '../ui/Icon.jsx'
import { primaryShortcut } from '../../utils/primary-shortcut.mjs'
import { FileTree } from './EditorFileTree.jsx'
import EditorFileTreeContextMenu from './EditorFileTreeContextMenu.jsx'
import PointerMenu, { POINTER_MENU_SEPARATOR } from '../ui/PointerMenu.jsx'
import { newEntryFolderPrefix, resolveFileTreeAbsolutePath } from './editor-file-tree-menu.mjs'
import { writeClipboardText } from '../../utils/clipboard-write.mjs'
import { buildEditorMutationConfirmation } from './editor-mutation-confirmation.mjs'
import { resolveShortcut } from '../../utils/keyboard-shortcut-input.mjs'

// Quick Open and project search name their shortcut in the toolbar label and in the dialog title.
const browserShortcut = (kind) => primaryShortcut(kind === 'quickOpen' ? 'P' : 'Shift+F')

const PLACEHOLDER_OPEN_REASONS = new Set(['file_too_large', 'file_not_text'])

// New file and New folder sit in the tree header; the rest live in its "More actions" menu.
const HEADER_ACTIONS = [['newFile', 'file-plus'], ['newFolder', 'folder-plus']]
const MORE_ACTIONS = [['quickOpen', 'file-magnifying-glass'], ['searchProject', 'magnifying-glass']]

const ACTION_KEYS = { create_file: 'newFile', create_directory: 'newFolder', rename: 'rename', delete: 'delete' }
const normalizePath = (value) => String(value || '').replaceAll('\\', '/').replace(/\/$/, '')

export default function EditorProjectBrowser({ treeProps, ref }) {
  const { t } = useRendererTranslation(['core'])
  const projectFolder = treeProps.projectFolder
  const [view, setView] = useState(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [menu, setMenu] = useState(null)
  const [moreMenu, setMoreMenu] = useState(null)
  const dialogRef = useRef(null)
  // Enter pressed while the list still belongs to the previous text: the first match opens once it is here.
  const enterWaitsRef = useRef(false)
  // The tree row used last, or the file shown since: New file and New folder start in its folder.
  const placeRef = useRef(null)
  const rememberPlace = useCallback((node) => { placeRef.current = node }, [])
  const close = () => { if (!busy) setView(null) }
  useDialogFocusTrap(Boolean(view) && !busy, dialogRef)
  useDialogEscapeDismiss(Boolean(view), dialogRef, close)
  const open = (nextView, initialQuery = '') => {
    setView(nextView); setQuery(initialQuery); setResults([]); setTruncated(false); setError('')
  }
  useEffect(() => { setView(null); setMenu(null); setMoreMenu(null); placeRef.current = null }, [projectFolder])
  useEffect(() => { if (treeProps.activeFilePath) placeRef.current = { path: treeProps.activeFilePath, type: 'file' } }, [treeProps.activeFilePath, projectFolder])
  useEffect(() => {
    const handleKey = (event) => {
      if (useAppStore.getState().activePanel !== 'editor' || busy) return
      const shortcut = resolveShortcut(['editor.quickOpen', 'editor.searchProject'], event)
      if (shortcut === 'editor.quickOpen') {
        event.preventDefault(); event.stopPropagation(); open({ kind: 'quickOpen' })
      } else if (shortcut === 'editor.searchProject') {
        event.preventDefault(); event.stopPropagation(); open({ kind: 'searchProject' })
      }
    }
    window.addEventListener('keydown', handleKey, true)
    return () => window.removeEventListener('keydown', handleKey, true)
  }, [busy])
  const openResultRef = useRef(null)
  const browsing = view?.kind === 'quickOpen' || view?.kind === 'searchProject'
  useEffect(() => {
    if (!browsing) return undefined
    let cancelled = false
    enterWaitsRef.current = false
    setLoading(true)
    const timer = setTimeout(async () => {
      try {
        const api = window.addom?.file
        const result = view.kind === 'quickOpen'
          ? await api?.suggestReferences?.(projectFolder, query, { filesOnly: true })
          : query.trim() ? await api?.searchProjectText?.(projectFolder, query) : { ok: true, matches: [] }
        if (cancelled) return
        if (!result?.ok) throw new Error('file_browser_unavailable')
        const found = view.kind === 'quickOpen' ? (result.entries || []).map((entry) => ({ filePath: entry.path })) : result.matches || []
        setResults(found); setTruncated(result.truncated === true); setError('')
        if (enterWaitsRef.current && found[0]) void openResultRef.current(found[0])
        enterWaitsRef.current = false
      } catch { if (!cancelled) { setResults([]); setError(t('core:editorBrowser.failed')) } }
      finally { if (!cancelled) setLoading(false) }
    }, 150)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [browsing, view?.kind, query, projectFolder, t])

  const openResult = async (result) => {
    const store = useEditorStore.getState()
    const outcome = result.line
      ? await store.openFileAtLocation(projectFolder, result.filePath, result.line, result.column || 1, { source: 'editor_search' })
      : await store.openFile(projectFolder, result.filePath, { source: 'editor_quick_open' })
    // Oversized and non-text files open as a read-only notice tab, which is a successful open.
    if (outcome?.ok || PLACEHOLDER_OPEN_REASONS.has(outcome?.errorReason)) setView(null)
    else setError(t('core:editorBrowser.failed'))
  }
  useEffect(() => { openResultRef.current = openResult })
  // Errors show inside an open dialog; a menu action without one reports through an alert.
  const fail = (message = t('core:editorBrowser.failed'), title = t('core:editorBrowser.fileActions')) => {
    if (view) setError(message)
    else void requestAppAlert({ title, message })
  }
  const mutate = async (action, targetPath = query, node = view?.node) => {
    const filePath = action === 'rename' || action === 'delete' ? node?.path : targetPath.trim()
    const originalProject = projectFolder
    const affected = useEditorStore.getState().tabs.filter((tab) => {
      const candidate = normalizePath(tab.filePath)
      return candidate === normalizePath(filePath) || candidate.startsWith(normalizePath(filePath) + '/')
    })
    const dirty = affected.some((tab) => useEditorStore.getState().getTabSnapshot(tab.id)?.dirty)
    setBusy(true)
    try {
      if (action === 'delete' || dirty) {
        const confirmed = await requestAppConfirm({
          title: t(`core:editorBrowser.${ACTION_KEYS[action]}`), tone: 'danger',
          message: buildEditorMutationConfirmation(t, { action, filePath, newPath: targetPath.trim(), dirty }),
          confirmLabel: t(`core:editorBrowser.${ACTION_KEYS[action]}`), cancelLabel: t('core:common.cancel'),
        })
        if (!confirmed) return
      }
      if (useAppStore.getState().projectFolder !== originalProject) return
      const result = await window.addom?.file?.mutateEntry?.(projectFolder, {
        action, filePath, ...(action === 'rename' ? { newPath: targetPath.trim() } : {}),
      })
      if (useAppStore.getState().projectFolder !== originalProject) return
      if (!result?.ok) { fail(); return }
      if (action === 'delete' || action === 'rename') {
        placeRef.current = null
        for (const tab of affected) useEditorStore.getState().closeTab(tab.id, { force: true })
        if (action === 'rename') {
          for (const tab of affected) {
            const newPath = targetPath.trim() + normalizePath(tab.filePath).slice(normalizePath(filePath).length)
            await useEditorStore.getState().openFile(projectFolder, newPath, { source: 'editor_rename' })
          }
        }
      }
      await treeProps.onRefresh?.()
      setView(null)
      if (action === 'create_file') await useEditorStore.getState().openFile(projectFolder, filePath, { source: 'editor_create' })
    } catch { fail() }
    finally { setBusy(false) }
  }
  const openEntryMenu = (node, event) => {
    const anchor = event?.currentTarget || null
    const rect = anchor?.getBoundingClientRect?.()
    // A pointer opens the menu where it was clicked; the keyboard opens it under the row.
    const point = event?.type === 'contextmenu' && (event.clientX || event.clientY)
      ? { x: event.clientX, y: event.clientY }
      : { x: (rect?.left || 0) + 24, y: rect?.bottom || 0 }
    setMenu({ node, point, anchor })
  }
  const closeEntryMenu = (restoreFocus) => {
    const anchor = menu?.anchor
    setMenu(null)
    if (restoreFocus && anchor?.isConnected) anchor.focus()
  }
  const runEntryAction = async (action, node) => {
    closeEntryMenu(true)
    const api = window.addom?.file
    try {
      if (action === 'open') {
        await useEditorStore.getState().openFile(projectFolder, node.path, { source: 'editor_tree_menu' })
      } else if (action === 'open_external') {
        const result = await api?.openExternal?.(projectFolder, node.path)
        if (result?.ok !== true) fail(t('core:composerReferences.externalOpenError'), t('core:composerReferences.openExternal'))
      } else if (action === 'reveal') {
        const result = await api?.revealEntry?.(projectFolder, node.path)
        if (result?.ok !== true) fail(undefined, t('core:editorBrowser.revealInExplorer'))
      } else if (action === 'copy_path' || action === 'copy_relative_path') {
        const text = action === 'copy_path' ? resolveFileTreeAbsolutePath(projectFolder, node.path) : node.path
        if (!(await writeClipboardText(text))) fail()
      } else if (action === 'delete') {
        await mutate(action, '', node)
      } else if (ACTION_KEYS[action]) {
        open({ kind: 'mutation', action, node }, action === 'rename' ? node.path : newEntryFolderPrefix(node))
      }
    } catch { fail() }
  }
  const resultKeyboard = (event) => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
    const nodes = [...dialogRef.current.querySelectorAll('[data-file-browser-result]')]
    if (!nodes.length) return
    event.preventDefault()
    const index = nodes.indexOf(document.activeElement)
    const target = index < 0 ? (event.key === 'ArrowDown' ? 0 : nodes.length - 1)
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + nodes.length) % nodes.length
    nodes[target].focus()
  }
  const title = view?.kind === 'mutation' ? t(`core:editorBrowser.${ACTION_KEYS[view.action]}`)
    : t(`core:editorBrowser.${view?.kind || 'fileActions'}`, { shortcut: browserShortcut(view?.kind) })
  const modal = view ? (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-overlay-scrim p-4" onClick={(event) => { if (event.target === event.currentTarget) close() }}>
      <DialogShell ref={dialogRef} tabIndex={-1} title={title} className="max-w-xl" onKeyDown={resultKeyboard}
        footer={(
          <div className="flex justify-end gap-2">
            <ActionButton disabled={busy} onClick={close}>{t('core:common.cancel')}</ActionButton>
            {view.kind === 'mutation' ? (
              <ActionButton type="submit" form="editor-file-mutation" disabled={busy || !query.trim()} variant="primary">{title}</ActionButton>
            ) : null}
          </div>
        )}>
        {view.kind === 'mutation' ? (
          <form id="editor-file-mutation" onSubmit={(event) => { event.preventDefault(); void mutate(view.action) }}>
            <label className="block text-xs">{t('core:editorBrowser.filePath')}
              <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} disabled={busy}
                className="mt-1 block w-full rounded border border-surface-border bg-surface px-3 py-2 text-sm" />
            </label>
          </form>
        ) : (
          <div className="space-y-3">
            <label className="block text-xs">{t('core:editorBrowser.query')}
              <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  if (loading) enterWaitsRef.current = true
                  else if (results[0]) void openResult(results[0])
                }}
                className="mt-1 block w-full rounded border border-surface-border bg-surface px-3 py-2 text-sm" />
            </label>
            <p className="text-xs text-text-tertiary">{t('core:editorBrowser.scope')}</p>
            <div className="max-h-[45vh] overflow-y-auto" aria-busy={loading}>
              {results.map((result,index) => <button type="button" key={`${result.filePath}:${result.line || 0}:${result.column || 0}:${index}`} data-file-browser-result
                onClick={() => { void openResult(result) }} className="block w-full rounded px-2 py-2 text-left text-xs hover:bg-surface-panel-alt">
                <span className="font-mono">{result.filePath}{result.line ? `:${result.line}:${result.column}` : ''}</span>
                {result.text ? <span className="mt-1 block truncate text-text-secondary">{result.text}</span> : null}
              </button>)}
              {/* Quick Open lists files before any query, so an empty project says so too. */}
              {!loading && !results.length && (view?.kind === 'quickOpen' || query.trim()) ? <p role="status" className="py-2 text-xs text-text-secondary">{t('core:editorBrowser.noResults')}</p> : null}
            </div>
            {truncated ? <p role="status" className="text-xs text-text-tertiary">{t('core:editorBrowser.resultsLimit')}</p> : null}
          </div>
        )}
        {error ? <p role="alert" className="mt-2 text-xs text-danger-soft">{error}</p> : null}
      </DialogShell>
    </div>
  ) : null
  const openBrowserAction = (key) => open(key === 'newFile' || key === 'newFolder'
    ? { kind: 'mutation', action: key === 'newFile' ? 'create_file' : 'create_directory' } : { kind: key },
  key === 'newFile' || key === 'newFolder' ? newEntryFolderPrefix(placeRef.current) : '')
  useImperativeHandle(ref, () => ({ newFile: () => openBrowserAction('newFile') }))
  const toggleMoreMenu = (event) => {
    if (moreMenu) { setMoreMenu(null); return }
    const anchor = event.currentTarget
    const rect = anchor.getBoundingClientRect()
    setMoreMenu({ point: { x: rect.left, y: rect.bottom + 4 }, anchor, trigger: anchor })
  }
  const closeMoreMenu = (restoreFocus) => {
    const anchor = moreMenu?.anchor
    setMoreMenu(null)
    if (restoreFocus && anchor?.isConnected) anchor.focus()
  }
  const moreItems = [
    ...MORE_ACTIONS.map(([key, icon]) => ({ id: key, icon, label: t(`core:editorBrowser.${key}`, { shortcut: browserShortcut(key) }) })),
    POINTER_MENU_SEPARATOR,
    { id: 'refresh', icon: 'arrows-clockwise', label: t('core:editor.fileTree.refresh') },
    { id: 'openProjectFolder', icon: 'folder-open', label: t('core:editor.fileTree.openProjectFolder') },
  ]
  const runMoreAction = (id) => {
    closeMoreMenu(id === 'refresh')
    if (id === 'refresh') void treeProps.onRefresh?.()
    else if (id === 'openProjectFolder') treeProps.onOpenProjectFolder?.()
    else openBrowserAction(id)
  }
  const headerActions = (
    <>
      {HEADER_ACTIONS.map(([key, icon]) => (
        <IconButton key={key} label={t(`core:editorBrowser.${key}`, { shortcut: browserShortcut(key) })} onClick={() => openBrowserAction(key)}
          className="text-text-muted">
          <Icon name={icon} size={14} />
        </IconButton>
      ))}
      <IconButton label={t('core:chat.controlRail.moreActions')} aria-haspopup="menu" aria-expanded={moreMenu ? 'true' : 'false'}
        onClick={toggleMoreMenu} className="text-text-muted" data-ui="editor-file-tree-more">
        <Icon name="dots-three" size={14} />
      </IconButton>
    </>
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1"><FileTree {...treeProps} headerActions={headerActions} onEntryActions={openEntryMenu} onEntryFocus={rememberPlace} /></div>
      <EditorFileTreeContextMenu menu={busy ? null : menu} onClose={closeEntryMenu} onSelect={(action, node) => { void runEntryAction(action, node) }} />
      <PointerMenu menu={busy ? null : moreMenu} items={moreItems} label={t('core:chat.controlRail.moreActions')} dataUi="editor-file-tree-more-menu"
        onClose={closeMoreMenu} onSelect={runMoreAction} />
      {modal && typeof document !== 'undefined' ? createPortal(modal, document.body) : modal}
    </div>
  )
}
