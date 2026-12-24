import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useEditorStore from '../../store/useEditorStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ActionButton from '../ui/ActionButton.jsx'
import Icon from '../ui/Icon.jsx'
import FileTypeIcon, { FolderTypeIcon } from './FileTypeIcon.jsx'
import { primaryShortcut } from '../../utils/primary-shortcut.mjs'
import { isOmittedEntriesNode } from './deferred-tree-nodes.mjs'
import {
  flattenVisibleTree,
  resolveFileTreeKeyboardNavigation,
} from './editor-file-tree-helpers.mjs'

export function FileTree({
  tree,
  loading,
  projectFolder,
  onOpenFile,
  activeFilePath,
  onRefresh,
  onOpenProjectFolder,
  onEntryActions,
  onEntryFocus,
  headerActions = null,
  width = 220,
}) {
  const { t } = useRendererTranslation(['core'])
  const { expandedDirs, toggleDir } = useEditorStore()
  const projectName = projectFolder?.split(/[\\/]/).pop()
    ?? t('core:editor.fileTree.projectFallback', { defaultValue: 'Project' })
  const normalizedProjectFolder = String(projectFolder || projectName).trim()
  const projectFolderSeparatorIndex = Math.max(
    normalizedProjectFolder.lastIndexOf('/'),
    normalizedProjectFolder.lastIndexOf('\\'),
  )
  const projectPathLeaf = projectFolderSeparatorIndex >= 0
    ? normalizedProjectFolder.slice(projectFolderSeparatorIndex + 1)
    : normalizedProjectFolder
  const visibleNodes = useMemo(() => flattenVisibleTree(tree, expandedDirs), [expandedDirs, tree])
  const showInitialLoading = loading && tree.length === 0
  const showRefreshing = loading && tree.length > 0
  const [focusedItemPath, setFocusedItemPath] = useState('')
  const treeItemRefs = useRef(new Map())
  const pendingFocusPathRef = useRef('')

  useEffect(() => {
    if (visibleNodes.length === 0) {
      pendingFocusPathRef.current = ''
      if (focusedItemPath) setFocusedItemPath('')
      return
    }

    const hasFocusedPath = focusedItemPath && visibleNodes.some((node) => node.path === focusedItemPath)
    const hasActivePath = activeFilePath && visibleNodes.some((node) => node.path === activeFilePath)
    const nextPath = hasActivePath
      ? activeFilePath
      : hasFocusedPath
        ? focusedItemPath
        : visibleNodes[0].path

    if (nextPath && nextPath !== focusedItemPath) {
      setFocusedItemPath(nextPath)
    }
  }, [activeFilePath, focusedItemPath, visibleNodes])

  useEffect(() => {
    const pendingPath = String(pendingFocusPathRef.current || '').trim()
    if (!pendingPath) return
    const node = treeItemRefs.current.get(pendingPath)
    if (!node) return
    node.focus()
    pendingFocusPathRef.current = ''
  }, [focusedItemPath, visibleNodes])

  const handleItemFocus = useCallback((path, type) => {
    setFocusedItemPath(path)
    onEntryFocus?.({ path, type })
  }, [onEntryFocus])

  const registerTreeItemRef = useCallback((itemPath, node) => {
    const normalizedPath = String(itemPath || '').trim()
    if (!normalizedPath) return
    if (node) {
      treeItemRefs.current.set(normalizedPath, node)
      return
    }
    treeItemRefs.current.delete(normalizedPath)
  }, [])

  const focusTreeItem = useCallback((itemPath) => {
    const normalizedPath = String(itemPath || '').trim()
    if (!normalizedPath) return
    pendingFocusPathRef.current = normalizedPath
    setFocusedItemPath(normalizedPath)
    const node = treeItemRefs.current.get(normalizedPath)
    if (node) {
      node.focus()
      pendingFocusPathRef.current = ''
    }
  }, [])

  const handleTreeItemKeyDown = useCallback((event, itemPath) => {
    const result = resolveFileTreeKeyboardNavigation({
      tree,
      expandedDirs,
      focusedPath: itemPath,
      key: event.key,
    })
    if (!result) return

    event.preventDefault()

    if (result.action?.type === 'toggleDir') {
      toggleDir(result.action.path)
    } else if (result.action?.type === 'openFile') {
      onOpenFile?.(result.action.path)
    }

    if (result.focusPath) {
      focusTreeItem(result.focusPath)
    }
  }, [expandedDirs, focusTreeItem, onOpenFile, toggleDir, tree])

  return (
    <div style={{ width }} data-surface-region="sidebar" className="shrink-0 min-h-0 h-full flex flex-col bg-surface overflow-hidden">
      <div data-surface-region="header" className="flex h-panel-header min-w-0 shrink-0 items-center gap-2 border-b border-divider pl-3 pr-1.5">
        <span
          tabIndex={0}
          title={normalizedProjectFolder}
          aria-label={t('core:editor.fileTree.projectFolderPath', {
            defaultValue: 'Project folder: {{path}}',
            path: normalizedProjectFolder,
          })}
          className="flex min-w-0 flex-1 items-center overflow-hidden text-[12px] font-medium text-text-secondary focus-inset"
          data-ui="editor-file-tree-project-name"
        >
          {/* The folder name identifies the project; the full path stays in the tooltip and label. */}
          <span aria-hidden="true" className="min-w-0 truncate">{projectPathLeaf}</span>
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {showRefreshing && (
            <span className="text-[10px] text-text-muted animate-pulse">
              {t('core:editor.fileTree.syncing', { defaultValue: 'Syncing' })}
            </span>
          )}
          {/* The project browser passes its own row of actions; the plain tree keeps these two. */}
          {headerActions || (<>
          <button
            type="button"
            onClick={onOpenProjectFolder}
            aria-label={t('core:editor.fileTree.openProjectFolder', { defaultValue: 'Open project folder' })}
            title={t('core:editor.fileTree.openProjectFolder', { defaultValue: 'Open project folder' })}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-panel hover:text-text-primary"
          >
            <Icon name="folder-open" className="text-[14px]" />
          </button>
          <button
            type="button"
            onClick={onRefresh}
            aria-label={t('core:editor.fileTree.refresh', { defaultValue: 'Refresh file tree' })}
            title={t('core:editor.fileTree.refresh', { defaultValue: 'Refresh file tree' })}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-panel hover:text-text-primary"
          >
            <Icon name="arrows-clockwise" className={`text-[14px] ${showRefreshing ? 'animate-spin' : ''}`} />
          </button>
          </>)}
        </div>
      </div>

      <div
        role="tree"
        aria-label={t('core:editor.fileTree.ariaLabel', {
          defaultValue: '{{projectName}} files',
          projectName,
        })}
        aria-busy={loading}
        className="file-tree-scroll flex-1 min-h-0 overflow-y-auto overflow-x-hidden py-1"
      >
        <div className="min-w-0 pb-2">
          {showInitialLoading && (
            <p role="status" className="text-text-muted text-xs px-4 py-2">
              {t('core:editor.fileTree.loading', { defaultValue: 'Loading...' })}
            </p>
          )}
          {!loading && tree.length === 0 && (
            <p className="text-text-muted text-xs px-4 py-2">
              {t('core:editor.fileTree.emptyProject', { defaultValue: 'Empty project.' })}
            </p>
          )}
          {tree.map((node) => (
            <TreeNode
              key={node.path}
              node={node}
              depth={0}
              expandedDirs={expandedDirs}
              toggleDir={toggleDir}
              onOpenFile={onOpenFile}
              onEntryActions={onEntryActions}
              activeFilePath={activeFilePath}
              focusedItemPath={focusedItemPath}
              onItemFocus={handleItemFocus}
              onItemKeyDown={handleTreeItemKeyDown}
              registerTreeItemRef={registerTreeItemRef}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function TreeNode({
  node,
  depth,
  expandedDirs,
  toggleDir,
  onOpenFile,
  activeFilePath,
  focusedItemPath,
  onItemFocus,
  onItemKeyDown,
  registerTreeItemRef,
  onEntryActions,
}) {
  const { t } = useRendererTranslation(['core'])
  const indent = depth * 12 + 8

  if (isOmittedEntriesNode(node)) {
    return (
      <div className="py-1 pr-2 text-[11px] text-text-muted" style={{ paddingLeft: indent + 16 }} data-ui="editor-file-tree-omitted">
        {t('core:editor.fileTree.moreItemsNotShown', {
          defaultValue: 'More items not shown: {{total}}',
          total: Number(node.omittedCount || 0),
        })}
      </div>
    )
  }

  if (node.type === 'dir') {
    const open = expandedDirs.has(node.path)
    // Dependency and build-output folders stay listed but dimmed; their contents load on demand.
    const generated = node.deferredReason === 'generated'
    const statusRowStyle = { paddingLeft: indent + 30 }
    return (
      <>
        <button
          ref={(element) => registerTreeItemRef(node.path, element)}
          type="button"
          onClick={() => toggleDir(node.path)}
          onFocus={() => onItemFocus?.(node.path, node.type)}
          onContextMenu={(event) => { event.preventDefault(); onEntryActions?.(node, event) }}
          onKeyDown={(event) => {
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); onEntryActions?.(node, event); return }
            onItemKeyDown?.(event, node.path)
          }}
          role="treeitem"
          aria-expanded={open}
          aria-busy={node.loading ? 'true' : undefined}
          title={generated
            ? t('core:editor.fileTree.generatedFolderHint', { defaultValue: 'Dependency or build output. Contents load when you open it.' })
            : undefined}
          tabIndex={focusedItemPath === node.path ? 0 : -1}
          className={`group flex items-center gap-1.5 w-full min-w-0 text-left py-1 pr-2 hover:text-text-primary hover:bg-surface-border/35 focus-inset transition-colors text-xs ${generated ? 'text-text-muted/70' : 'text-text-secondary'}`}
          style={{ paddingLeft: indent }}
          data-deferred={node.deferred ? 'true' : undefined}
        >
          <Icon
            name="caret-right"
            className={`text-[12px] opacity-60 transition-transform ${open ? 'rotate-90' : ''}`}
          />
          <FolderTypeIcon folderName={node.name} open={open} dimmed={generated} />
          <span className="min-w-0 flex-1 truncate">{node.name}</span>
        </button>
        {open && (
          <div role="group">
            {node.loading ? (
              <div className="py-1 pr-2 text-[11px] text-text-muted" style={statusRowStyle} role="status">
                {t('core:editor.fileTree.loadingFolder', { defaultValue: 'Loading…' })}
              </div>
            ) : null}
            {node.loadError ? (
              <div className="py-1 pr-2 text-[11px] text-danger-soft" style={statusRowStyle} role="alert">
                {t('core:editor.fileTree.folderLoadFailed', { defaultValue: 'Could not load this folder.' })}
              </div>
            ) : null}
            {node.children?.map((child) => (
              <TreeNode
                key={child.path}
                node={child}
                depth={depth + 1}
                expandedDirs={expandedDirs}
                toggleDir={toggleDir}
                onOpenFile={onOpenFile}
                onEntryActions={onEntryActions}
                activeFilePath={activeFilePath}
                focusedItemPath={focusedItemPath}
                onItemFocus={onItemFocus}
                onItemKeyDown={onItemKeyDown}
                registerTreeItemRef={registerTreeItemRef}
              />
            ))}
          </div>
        )}
      </>
    )
  }

  const active = activeFilePath === node.path
  return (
    <button
      ref={(element) => registerTreeItemRef(node.path, element)}
      type="button"
      onClick={() => onOpenFile(node.path)}
      onFocus={() => onItemFocus?.(node.path, node.type)}
      onContextMenu={(event) => { event.preventDefault(); onEntryActions?.(node, event) }}
      onKeyDown={(event) => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); onEntryActions?.(node, event); return }
        onItemKeyDown?.(event, node.path)
      }}
      role="treeitem"
      aria-selected={active}
      tabIndex={focusedItemPath === node.path ? 0 : -1}
      title={node.path}
      className={[
        'flex items-center gap-1.5 w-full min-w-0 text-left py-1 pr-2 text-xs transition-colors focus-inset',
        // The open file fills the whole row, like the selected thread in the sidebar.
        active
          ? 'bg-surface-panel text-text-primary'
          : 'text-text-secondary hover:text-text-primary hover:bg-surface-border/35',
      ].join(' ')}
      style={{ paddingLeft: indent + 16 }}
    >
      <FileTypeIcon fileName={node.name} />
      <span className="min-w-0 flex-1 truncate">{node.name}</span>
    </button>
  )
}

export function EmptyEditor({ onNewFile }) {
  const { t } = useRendererTranslation(['core'])
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-text-muted select-none bg-surface">
      <Icon name="files" className="text-[64px] mb-4 text-surface-border" />
      <p className="text-sm font-medium font-display tracking-tight text-text-secondary">
        {t('core:editor.emptyState.title', { defaultValue: 'Select a file from the tree to open it' })}
      </p>
      <p className="text-xs mt-1.5 opacity-60">
        {t('core:editor.emptyState.shortcutHint', { shortcut: primaryShortcut('S'), defaultValue: '{{shortcut}} to save | click x to close tab' })}
      </p>
      {onNewFile ? (
        <ActionButton variant="quiet" className="mt-4" onClick={onNewFile} data-ui="editor-empty-new-file">
          <Icon name="file-plus" size={14} />
          {t('core:editorBrowser.newFile')}
        </ActionButton>
      ) : null}
    </div>
  )
}

export function LoadingPane() {
  const { t } = useRendererTranslation(['core'])
  return (
    <div className="flex-1 flex items-center justify-center bg-surface">
      <p className="text-text-muted text-xs animate-pulse">
        {t('core:editor.loadingPane', { defaultValue: 'Loading...' })}
      </p>
    </div>
  )
}

export function ErrorPane({ message, reason = '', filePath = '' }) {
  const { t } = useRendererTranslation(['core'])
  const text = reason === 'file_link_outside_project'
    ? t('core:editor.panel.linkOutsideProject', { defaultValue: 'This link points outside the project. ADDOM did not open it.' })
    : reason === 'file_outside_project'
      ? t('core:editor.panel.pathOutsideProject', { defaultValue: 'This path is outside the project. ADDOM did not open it.' })
      : message
  return (
    <div className="flex-1 flex items-center justify-center bg-surface">
      <div className="max-w-lg px-4 text-sm text-text-secondary">
        <p>{text}</p>
        {filePath && <p className="mt-2 break-all font-mono text-xs text-text-tertiary">{filePath}</p>}
      </div>
    </div>
  )
}
