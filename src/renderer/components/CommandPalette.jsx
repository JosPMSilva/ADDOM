import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useAppStore from '../store/useAppStore.js'
import useWorkspaceStore from '../store/useWorkspaceStore.js'
import useChatStore from '../store/useChatStore.js'
import useEditorStore from '../store/useEditorStore.js'
import { DIALOG_Z_IMMERSIVE } from './dialog-layering.mjs'
import { restoreDialogFocus, useDialogFocusTrap } from './use-dialog-focus-trap.mjs'
import { buildEditorCapabilityActionTitle } from './editor/editor-setup-hints.mjs'
import { useShallow } from 'zustand/react/shallow'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { useCommandPaletteTerminalActions } from './command-palette-terminal-actions.mjs'
import { createPanelCommands } from './command-palette-panel-commands.mjs'
import Icon from './ui/Icon.jsx'
import { primaryShortcut } from '../utils/primary-shortcut.mjs'
import { shortcutAria, shortcutLabel } from '../utils/keyboard-shortcut-input.mjs'
import {
  MAX_RECENT_COMMANDS,
  commandResult,
  compareCommandPaletteItems,
  findFirstEnabledIndex,
  isWorkspaceActive,
  normalizeCommandPaletteKey,
  readRecentCommands,
  scoreCommand,
  writeRecentCommands,
} from './command-palette-ordering.mjs'

const ALL_CATEGORY_FILTER = 'all'
const RECENT_CATEGORY_FILTER = 'recent'

export default function CommandPalette({
  open,
  onClose,
  onOpenWorkspaceRail,
}) {
  const { t } = useRendererTranslation(['core'])
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const dialogRef = useRef(null)
  const openerRef = useRef(null)
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  // Set when the result list is replaced so selection lands on the first runnable command.
  const selectionResetPendingRef = useRef(true)
  const [selectedCategory, setSelectedCategory] = useState(ALL_CATEGORY_FILTER)
  const [recentCommandIds, setRecentCommandIds] = useState(readRecentCommands)

  const {
    projectFolder,
    activeProjectId,
    activeThreadId,
    activePanel,
    workspaceViewMode,
    setActivePanel,
    emitCommandPaletteEvent,
  } = useAppStore(useShallow((s) => ({
    projectFolder: s.projectFolder,
    activeProjectId: s.activeProjectId,
    activeThreadId: s.activeThreadId,
    activePanel: s.activePanel,
    workspaceViewMode: s.workspaceViewMode,
    setActivePanel: s.setActivePanel,
    emitCommandPaletteEvent: s.emitCommandPaletteEvent,
  })))
  const timeline = useChatStore((s) => s.timeline)
  const chatMode = useChatStore((s) => s.chatMode)
  const streamingId = useChatStore((s) => s.streamingId)
  const { tabs, activeTabId, serviceStateByTab } = useEditorStore(useShallow((s) => ({
    tabs: s.tabs,
    activeTabId: s.activeTab,
    serviceStateByTab: s.serviceStateByTab,
  })))

  const currentEditorTab = useMemo(
    () => (Array.isArray(tabs) ? tabs.find((tab) => tab.id === activeTabId) || null : null),
    [tabs, activeTabId],
  )

  const workspaceActive = isWorkspaceActive(workspaceViewMode, projectFolder)
  const hasActiveThread = !!activeThreadId
  const hasTimeline = Array.isArray(timeline) && timeline.length > 0
  const editorTabOpen = !!currentEditorTab
  const currentEditorServiceState = currentEditorTab ? (serviceStateByTab[currentEditorTab.id] ?? null) : null
  const currentEditorCapabilities = currentEditorServiceState?.capabilities || {}
  const editorFormatSupported = !!currentEditorCapabilities.formatting?.available
  const editorFixSupported = !!currentEditorCapabilities.codeActions?.available
  const editorMarkdownOpen = editorTabOpen && String(currentEditorTab.language || '').trim().toLowerCase() === 'markdown'
  const { openChatTerminal, terminalCommands } = useCommandPaletteTerminalActions({
    workspaceActive,
    activeThreadId,
    projectFolder,
    setActivePanel,
    emitCommandPaletteEvent,
  })

  const localizeCommandTitle = useCallback(
    (command) => {
      return t(`core:commandPalette.commands.${command.id}.title`, { defaultValue: command.title })
    },
    [t],
  )

  const localizeCommandCategory = useCallback(
    (category) => t(`core:commandPalette.categories.${normalizeCommandPaletteKey(category)}`, { defaultValue: category }),
    [t],
  )

  const localizeCommandReason = useCallback(
    (commandId, reason) => {
      const trimmedReason = String(reason || '').trim()
      if (!trimmedReason) return ''
      const normalizedReason = normalizeCommandPaletteKey(trimmedReason)
      const sharedFallback = t(`core:commandPalette.reasons.${normalizedReason}`, {
        defaultValue: trimmedReason,
      })
      return t(`core:commandPalette.commands.${commandId}.reasons.${normalizedReason}`, {
        defaultValue: sharedFallback,
      })
    },
    [t],
  )

  useEffect(() => {
    if (!open) return
    openerRef.current = document.activeElement
    setQuery('')
    selectionResetPendingRef.current = true
    setSelectedIndex(0)
    setSelectedCategory(ALL_CATEGORY_FILTER)
    const timer = setTimeout(() => inputRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [open])
  // Tab and Shift+Tab stay inside the modal palette. Focus return stays with `dismiss`,
  // so a command that ran keeps the focus it set.
  useDialogFocusTrap(open, dialogRef, { restoreFocus: false })

  // Dismissing returns focus to where the user was; a command that ran keeps the focus it set.
  const dismiss = useCallback(() => {
    onClose?.()
    restoreDialogFocus(openerRef.current, { closingDialog: dialogRef.current })
  }, [onClose])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        dismiss()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, dismiss])

  const emitPanelCommand = useCallback((targetPanel, type, payload = {}) => {
    if (targetPanel) setActivePanel(targetPanel)
    emitCommandPaletteEvent(type, payload)
  }, [emitCommandPaletteEvent, setActivePanel])

  const editorFormattingReason = buildEditorCapabilityActionTitle({
    capabilityKey: 'formatting',
    capability: currentEditorCapabilities.formatting,
    disabledFallbackTitle: 'Formatting is unavailable for the current file',
  }).replace(/^Format unavailable:\s*/i, '')
  const editorCodeActionsReason = buildEditorCapabilityActionTitle({
    capabilityKey: 'codeActions',
    capability: currentEditorCapabilities.codeActions,
    disabledFallbackTitle: 'Code actions are unavailable for the current file',
  }).replace(/^Fix unavailable:\s*/i, '')
  const commands = useMemo(() => {
    // The palette stays mounted while closed, and terminal sessions change with every output
    // chunk; building and translating every command then would block the window.
    if (!open) return []
    const defs = []
    const push = (def) => defs.push(def)

    push({
      id: 'nav.projectEntry',
      title: 'Open Projects',
      category: 'Navigation',
      aliases: ['projects', 'project switcher', 'workspace list', 'switch project', 'home'],
      getState: () => commandResult(true),
      run: () => onOpenWorkspaceRail?.(),
    })
    push({
      id: 'nav.chat',
      title: 'Go to Chat',
      category: 'Navigation',
      aliases: ['chat', 'open chat', 'panel chat'],
      getState: () => commandResult(workspaceActive, 'Open a project first'),
      run: () => setActivePanel('chat'),
    })
    push({
      id: 'nav.editor',
      title: 'Go to Editor',
      category: 'Navigation',
      aliases: ['editor', 'open editor', 'code'],
      getState: () => commandResult(workspaceActive, 'Open a project first'),
      run: () => setActivePanel('editor'),
    })
    push({
      id: 'nav.artifacts',
      title: 'Go to Artifacts',
      category: 'Navigation',
      aliases: ['artifacts', 'files', 'generated files'],
      getState: () => commandResult(workspaceActive, 'Open a project first'),
      run: () => setActivePanel('artifacts'),
    })
    push({
      id: 'nav.automations',
      title: 'Go to Automations',
      category: 'Navigation',
      aliases: ['automations', 'schedule', 'scheduled chats'],
      getState: () => commandResult(workspaceActive, 'Open a project first'),
      run: () => setActivePanel('automations'),
    })
    push({
      id: 'nav.memory',
      title: 'Go to Memory',
      category: 'Navigation',
      aliases: ['memory', 'context memory'],
      getState: () => commandResult(workspaceActive, 'Open a project first'),
      run: () => setActivePanel('memory'),
    })
    const inThread = () => commandResult(
      workspaceActive && hasActiveThread,
      !workspaceActive
        ? 'Open a project first'
        : 'Open/select a thread first',
    )
    push({
      id: 'chat.openTerminal',
      title: 'Open Terminal',
      category: 'Chat',
      shortcut: 'app.openTerminal',
      aliases: ['terminal', 'shell', 'console', 'open terminal', 'live shell', 'chat terminal', 'terminal browser'],
      getState: inThread,
      run: openChatTerminal,
    })
    createPanelCommands({ threadId: activeThreadId, getState: inThread, t }).forEach(push)
    terminalCommands.forEach(push)
    push({
      id: 'nav.settings',
      title: 'Go to Settings',
      category: 'Navigation',
      aliases: ['settings', 'preferences', 'config'],
      getState: () => commandResult(true),
      run: () => setActivePanel('settings'),
    })
    push({
      id: 'nav.shortcuts',
      title: 'Keyboard Shortcuts',
      category: 'Navigation',
      shortcut: 'app.shortcuts',
      aliases: ['shortcuts', 'keys', 'keybindings', 'hotkeys', 'keyboard'],
      getState: () => commandResult(true),
      run: () => useAppStore.getState().setShortcutsDialogOpen(true),
    })
    push({
      id: 'nav.toggleProjects',
      title: 'Show or Hide Project List',
      category: 'Navigation',
      shortcut: 'app.toggleProjects',
      aliases: ['sidebar', 'collapse sidebar', 'expand sidebar', 'hide projects', 'threads'],
      getState: () => commandResult((activePanel || 'chat') === 'chat', 'Go to Chat first'),
      run: () => {
        const rail = useWorkspaceStore.getState()
        rail.setWorkspaceRailOpen(!rail.workspaceRailOpen)
      },
    })
    push({
      id: 'nav.toggleSidePanel',
      title: 'Show or Hide Side Panel',
      category: 'Navigation',
      shortcut: 'app.toggleSidePanel',
      aliases: ['right panel', 'hide panel', 'show panel', 'companion'],
      getState: () => commandResult(workspaceActive && (activePanel || 'chat') === 'chat', workspaceActive ? 'Go to Chat first' : 'Open a project first'),
      run: () => useAppStore.getState().toggleChatCompanionPanel(),
    })
    push({
      id: 'nav.openProjectFolder',
      title: 'Open Project Folder',
      category: 'Navigation',
      aliases: ['open folder', 'reveal project', 'workspace folder', 'project path'],
      getState: () => commandResult(!!projectFolder, 'Open a project first'),
      run: () => window.addom?.shell?.openPath?.(projectFolder),
    })

    push({
      id: 'chat.thread.new',
      title: 'New Thread',
      category: 'Chat',
      aliases: ['create thread', 'thread new'],
      getState: () => commandResult(!!activeProjectId, 'Open a project first'),
      run: () => emitPanelCommand('chat', 'chat.thread.new'),
    })
    push({
      id: 'chat.thread.rename',
      title: 'Rename Current Thread',
      category: 'Chat',
      aliases: ['rename thread', 'thread name'],
      getState: () => commandResult(hasActiveThread, 'No active thread'),
      run: () => emitPanelCommand('chat', 'chat.thread.rename'),
    })
    push({
      id: 'chat.thread.delete',
      destructive: true,
      title: 'Delete Current Thread',
      category: 'Chat',
      aliases: ['delete thread', 'remove thread'],
      getState: () => commandResult(hasActiveThread, 'No active thread'),
      run: () => emitPanelCommand('chat', 'chat.thread.delete'),
    })
    push({
      id: 'chat.focusComposer',
      title: 'Focus Chat Composer',
      category: 'Chat',
      shortcut: 'app.focusComposer',
      aliases: ['focus input', 'chat input', 'type prompt'],
      getState: () => commandResult(hasActiveThread, 'Open/select a thread first'),
      run: () => emitPanelCommand('chat', 'chat.focusComposer'),
    })
    push({
      id: 'chat.jumpToLatest',
      title: 'Jump to Latest Message',
      category: 'Chat',
      aliases: ['latest message', 'bottom', 'scroll to bottom', 'jump latest'],
      getState: () => commandResult(hasActiveThread && hasTimeline, hasActiveThread ? 'Thread has no messages yet' : 'No active thread'),
      run: () => emitPanelCommand('chat', 'chat.jumpToLatest'),
    })
    push({
      id: 'chat.openThreadSelector',
      title: 'Open Thread Selector',
      category: 'Chat',
      aliases: ['thread selector', 'switch thread', 'thread list'],
      getState: () => commandResult(!!activeProjectId, 'Open a project first'),
      run: () => onOpenWorkspaceRail?.(),
    })
    push({
      id: 'chat.openBackgroundJobs',
      title: t('core:commandPalette.commands.chat.openBackgroundJobs.title', { defaultValue: 'Open Commands' }),
      category: 'Chat',
      aliases: ['background jobs', 'jobs', 'running jobs'],
      getState: () => commandResult(!!activeProjectId, 'Open a project first'),
      run: () => emitPanelCommand('chat', 'chat.openBackgroundJobs'),
    })
    push({
      id: 'chat.openDirectAgents',
      title: 'Open Agents Menu',
      category: 'Chat',
      aliases: ['direct agents', 'agents menu', 'open agents', 'agent quick actions'],
      getState: () => commandResult(
        !!(chatMode === 'execute' && activeThreadId && !streamingId),
        !activeThreadId
          ? 'Open/select a thread first'
          : (chatMode !== 'execute'
            ? 'Agents are only available in Execute mode'
            : 'Wait for the current response to finish'),
      ),
      run: () => emitPanelCommand('chat', 'chat.openDirectAgents'),
    })

    push({
      id: 'editor.formatDocument',
      title: 'Format Document',
      shortcut: 'editor.format',
      category: 'Editor',
      aliases: ['format', 'project format', 'pretty'],
      getState: () => commandResult(
        activePanel === 'editor' && editorFormatSupported,
        activePanel !== 'editor' || !editorTabOpen
          ? 'Open a file in Editor first'
          : (editorFormattingReason || 'Formatting is unavailable for the current file'),
      ),
      run: () => emitPanelCommand('editor', 'editor.formatDocument'),
    })
    push({
      id: 'editor.fixAutofixable',
      title: 'Fix Auto-fixable Issues',
      category: 'Editor',
      aliases: ['fix lint', 'autofix', 'project fixes'],
      getState: () => commandResult(
        activePanel === 'editor' && editorFixSupported,
        activePanel !== 'editor' || !editorTabOpen
          ? 'Open a file in Editor first'
          : (editorCodeActionsReason || 'Code actions are unavailable for the current file'),
      ),
      run: () => emitPanelCommand('editor', 'editor.fixAutofixable'),
    })
    push({
      id: 'editor.toggleProblemsPanel',
      title: 'Toggle Problems Panel',
      category: 'Editor',
      aliases: ['problems', 'diagnostics', 'errors panel'],
      getState: () => commandResult(activePanel === 'editor' && editorTabOpen, 'Open a file in Editor first'),
      run: () => emitPanelCommand('editor', 'editor.toggleProblemsPanel'),
    })
    push({
      id: 'editor.toggleOutlinePanel',
      title: 'Toggle Outline Panel',
      category: 'Editor',
      aliases: ['outline', 'symbols', 'symbol tree'],
      getState: () => commandResult(activePanel === 'editor' && editorTabOpen, 'Open a file in Editor first'),
      run: () => emitPanelCommand('editor', 'editor.toggleOutlinePanel'),
    })
    push({
      id: 'editor.markdownPreview.toggle',
      title: 'Markdown: Toggle Preview',
      shortcut: 'editor.markdownPreview',
      category: 'Editor',
      aliases: ['markdown preview', 'toggle markdown', 'preview markdown'],
      getState: () => commandResult(activePanel === 'editor' && editorMarkdownOpen, 'Open a Markdown file in Editor first'),
      run: () => emitPanelCommand('editor', 'editor.markdownPreview.toggle'),
    })
    push({
      id: 'editor.markdownPreview.open',
      title: 'Markdown: Open Preview to Side',
      category: 'Editor',
      aliases: ['open markdown preview', 'preview to side', 'markdown side preview'],
      getState: () => commandResult(activePanel === 'editor' && editorMarkdownOpen, 'Open a Markdown file in Editor first'),
      run: () => emitPanelCommand('editor', 'editor.markdownPreview.open'),
    })
    push({
      id: 'editor.aiSelection.explain',
      title: 'AI on Selection: Explain',
      category: 'Editor',
      aliases: ['explain selection', 'ai explain', 'selection explain'],
      getState: () => commandResult(activePanel === 'editor' && editorTabOpen, 'Open the Editor and select code first'),
      run: () => emitPanelCommand('editor', 'editor.aiSelection.explain'),
    })
    push({
      id: 'editor.aiSelection.fix',
      title: 'AI on Selection: Fix',
      category: 'Editor',
      aliases: ['fix selection', 'ai fix selection', 'selection bugfix'],
      getState: () => commandResult(activePanel === 'editor' && editorTabOpen, 'Open the Editor and select code first'),
      run: () => emitPanelCommand('editor', 'editor.aiSelection.fix'),
    })
    push({
      id: 'editor.aiSelection.refactor',
      title: 'AI on Selection: Refactor',
      category: 'Editor',
      aliases: ['refactor selection', 'ai refactor'],
      getState: () => commandResult(activePanel === 'editor' && editorTabOpen, 'Open the Editor and select code first'),
      run: () => emitPanelCommand('editor', 'editor.aiSelection.refactor'),
    })
    push({
      id: 'editor.aiSelection.tests',
      title: 'AI on Selection: Generate Tests',
      category: 'Editor',
      aliases: ['tests selection', 'write tests', 'generate tests'],
      getState: () => commandResult(activePanel === 'editor' && editorTabOpen, 'Open the Editor and select code first'),
      run: () => emitPanelCommand('editor', 'editor.aiSelection.tests'),
    })

    push({
      id: 'memory.openPanel',
      title: 'Open Memory Panel',
      category: 'Memory',
      aliases: ['memory panel', 'open memory'],
      getState: () => commandResult(workspaceActive, 'Open a project first'),
      run: () => setActivePanel('memory'),
    })

    return defs
  }, [
    workspaceActive,
    activeProjectId,
    activeThreadId,
    activePanel,
    chatMode,
    editorFixSupported,
    editorFormatSupported,
    editorCodeActionsReason,
    editorFormattingReason,
    editorMarkdownOpen,
    editorTabOpen,
    emitPanelCommand,
    hasActiveThread,
    hasTimeline,
    onOpenWorkspaceRail,
    open,
    openChatTerminal,
    projectFolder,
    streamingId,
    setActivePanel,
    t,
    terminalCommands,
  ])

  const recentIndexMap = useMemo(() => {
    const map = new Map()
    recentCommandIds.forEach((id, index) => {
      if (!map.has(id)) map.set(id, index)
    })
    return map
  }, [recentCommandIds])

  const localizedCommands = useMemo(
    () => commands.map((command) => ({
      ...command,
      title: localizeCommandTitle(command),
      category: localizeCommandCategory(command.category),
    })),
    [commands, localizeCommandCategory, localizeCommandTitle],
  )

  const items = useMemo(() => {
    return localizedCommands
      .map((command) => {
        const state = typeof command.getState === 'function' ? command.getState() : commandResult(true)
        const score = scoreCommand(command, query, recentIndexMap)
        return {
          ...command,
          visible: state.visible !== false,
          enabled: !!state.enabled,
          disabledReason: localizeCommandReason(command.id, state.reason),
          _score: score,
          _recent: recentIndexMap.has(command.id),
          _recentIndex: recentIndexMap.get(command.id) ?? Number.POSITIVE_INFINITY,
        }
      })
      .filter((item) => item.visible && item._score >= 0)
      .sort(compareCommandPaletteItems)
      .slice(0, 40)
  }, [localizedCommands, localizeCommandReason, query, recentIndexMap])

  const categoryFilters = useMemo(() => {
    const categories = Array.from(new Set(
      localizedCommands
        .map((command) => String(command.category || '').trim())
        .filter(Boolean),
    ))

    return [
      { id: ALL_CATEGORY_FILTER, label: t('core:commandPalette.filters.all', { defaultValue: 'All' }) },
      ...(recentCommandIds.length > 0 ? [{ id: RECENT_CATEGORY_FILTER, label: t('core:commandPalette.filters.recent', { defaultValue: 'Recent' }) }] : []),
      ...categories.map((category) => ({
        id: category.toLowerCase(),
        label: category,
      })),
    ]
  }, [localizedCommands, recentCommandIds.length, t])

  const filteredItems = useMemo(() => {
    if (selectedCategory === ALL_CATEGORY_FILTER) return items
    if (selectedCategory === RECENT_CATEGORY_FILTER) {
      return items.filter((item) => item._recent)
    }
    return items.filter((item) => String(item.category || '').trim().toLowerCase() === selectedCategory)
  }, [items, selectedCategory])

  useEffect(() => {
    if (!open) return
    if (filteredItems.length === 0) {
      setSelectedIndex(0)
      return
    }
    if (selectionResetPendingRef.current) {
      selectionResetPendingRef.current = false
      setSelectedIndex(findFirstEnabledIndex(filteredItems))
      return
    }
    setSelectedIndex((prev) => {
      const clamped = Math.max(0, Math.min(prev, filteredItems.length - 1))
      return clamped
    })
  }, [filteredItems, open])

  useEffect(() => {
    if (!open) return
    const listEl = listRef.current
    if (!listEl) return
    const node = listEl.querySelector(`[data-cmd-item-index="${selectedIndex}"]`)
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest' })
    }
  }, [selectedIndex, open])

  const executeCommand = async (item) => {
    if (!item || !item.enabled) return
    try {
      const result = await item.run?.()
      if (result !== false) {
        const nextRecent = [item.id, ...recentCommandIds.filter((id) => id !== item.id)].slice(0, MAX_RECENT_COMMANDS)
        setRecentCommandIds(nextRecent)
        writeRecentCommands(nextRecent)
      }
    } finally {
      onClose?.()
    }
  }

  if (!open) return null

  return (
    <div
      className={`fixed inset-0 ${DIALOG_Z_IMMERSIVE} bg-black/35 px-4 py-10 backdrop-blur-[1px]`}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return
        // Without this the click would move focus to the page after it has been returned.
        event.preventDefault()
        dismiss()
      }}
      data-ui="command-palette-backdrop"
    >
      <div
        className="mx-auto w-full max-w-xl overflow-hidden rounded-xl border border-border-strong bg-surface-raised text-text-primary shadow-[0_18px_46px_rgb(var(--theme-shadow-rgb)_/_0.34)]"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('core:commandPalette.title', { defaultValue: 'Command palette' })}
        data-ui="command-palette"
      >
        <div className="border-b border-surface-border px-3 py-2">
          <div className="flex items-center gap-2">
            <Icon name="magnifying-glass" className="shrink-0 text-[14px] text-text-muted" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                selectionResetPendingRef.current = true
                setSelectedIndex(0)
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  setSelectedIndex((prev) => Math.min(prev + 1, Math.max(0, filteredItems.length - 1)))
                  return
                }
                if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  setSelectedIndex((prev) => Math.max(prev - 1, 0))
                  return
                }
                if (event.key === 'Enter') {
                  event.preventDefault()
                  const item = filteredItems[selectedIndex]
                  if (item?.enabled) void executeCommand(item)
                }
              }}
              placeholder={t('core:commandPalette.searchPlaceholder', { defaultValue: 'Type a command or search...' })}
              className="h-8 flex-1 appearance-none rounded-md border border-surface-border bg-surface/35 px-2 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-tertiary focus:border-border-hover focus:bg-surface-panel/45"
              aria-label={t('core:commandPalette.searchAriaLabel', { defaultValue: 'Search commands' })}
              role="combobox"
              aria-expanded="true"
              aria-autocomplete="list"
              aria-activedescendant={filteredItems[selectedIndex] ? `command-palette-item-${filteredItems[selectedIndex].id}` : undefined}
              aria-controls="command-palette-results"
              data-ui="command-palette-search"
            />
            <div className="shrink-0 rounded border border-surface-border px-1.5 py-0.5 text-[10px] text-text-tertiary">
              {primaryShortcut('Shift+P')}
            </div>
          </div>
          <div
            className="mt-1 flex gap-1 overflow-x-auto"
            data-focus-inside=""
            aria-label={t('core:commandPalette.categories.ariaLabel', { defaultValue: 'Command categories' })}
            data-ui="command-palette-category-filters"
          >
            {categoryFilters.map((filter) => {
              const selected = filter.id === selectedCategory
              return (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(filter.id)
                    selectionResetPendingRef.current = true
                    setSelectedIndex(0)
                  }}
                  className={[
                    'shrink-0 rounded-md border px-2 py-0.5 text-[10px] leading-5 transition-colors',
                    selected
                      ? 'border-border-hover bg-surface-panel-alt text-text-primary'
                      : 'border-transparent text-text-muted hover:bg-surface-panel hover:text-text-secondary',
                  ].join(' ')}
                  aria-pressed={selected}
                  title={t('core:commandPalette.filters.filterByCategory', {
                    defaultValue: 'Filter commands by {{label}}',
                    label: filter.label,
                  })}
                  data-ui="command-palette-category-filter"
                >
                  {filter.label}
                </button>
              )
            })}
          </div>
        </div>

        <div
          ref={listRef}
          id="command-palette-results"
          className="max-h-[58vh] overflow-y-auto p-1.5"
          role="listbox"
          aria-label={t('core:commandPalette.results.commands', { defaultValue: 'Commands' })}
        >
          {filteredItems.length === 0 ? (
            <div className="px-3 py-7 text-center">
              <p className="text-[13px] text-text-secondary">{t('core:commandPalette.empty.title', { defaultValue: 'No commands match your search.' })}</p>
              <p className="mt-1 text-[11px] text-text-muted">{t('core:commandPalette.empty.description', { defaultValue: 'Try a different keyword or alias.' })}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {filteredItems.map((item, index) => {
                const selected = index === selectedIndex
                const recentLabel = t('core:commandPalette.filters.recent', { defaultValue: 'Recent' })
                const metadata = [
                  !item.enabled && item.disabledReason ? item.disabledReason : '',
                  item.enabled ? item.category : '',
                  query.trim().length === 0 && item._recent ? recentLabel : '',
                ].filter(Boolean).join(' / ')
                const title = metadata ? `${item.title} - ${metadata}` : item.title
                const keys = item.shortcut ? shortcutLabel(item.shortcut) : ''
                return (
                  <button
                    key={item.id}
                    type="button"
                    id={`command-palette-item-${item.id}`}
                    data-cmd-item-index={index}
                    data-ui="command-palette-item"
                    // Options are reached with the arrow keys from the search field, not with Tab.
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setSelectedIndex(index)}
                    onClick={() => {
                      if (item.enabled) void executeCommand(item)
                    }}
                    className={[
                      'group flex min-h-8 w-full items-center gap-3 rounded-md border px-2.5 py-1.5 text-left transition-colors',
                      selected
                        ? 'border-border-hover bg-surface-panel'
                        : 'border-transparent bg-transparent hover:bg-surface-panel/70',
                      item.enabled ? '' : 'text-text-muted',
                    ].join(' ')}
                    aria-disabled={!item.enabled}
                    aria-selected={selected}
                    aria-label={title}
                    aria-keyshortcuts={item.shortcut ? shortcutAria(item.shortcut) || undefined : undefined}
                    role="option"
                    title={title}
                  >
                    <span className={`min-w-0 flex-1 truncate text-[12px] font-medium ${item.enabled ? 'text-text-primary' : 'text-text-muted'}`}>
                      {item.title}
                    </span>
                    {metadata && (
                      <span
                        className={[
                          'min-w-0 max-w-0 overflow-hidden truncate whitespace-nowrap text-[10px] text-text-tertiary opacity-0 transition-opacity',
                          'group-hover:w-auto group-hover:max-w-[45%] group-hover:opacity-100 group-focus-visible:w-auto group-focus-visible:max-w-[45%] group-focus-visible:opacity-100',
                        ].join(' ')}
                        aria-hidden="true"
                        data-ui="command-palette-item-detail"
                      >
                        {metadata}
                      </span>
                    )}
                    {keys ? (
                      <kbd className="shrink-0 rounded border border-surface-border bg-surface px-1 font-sans text-[10px] text-text-tertiary" data-ui="command-palette-item-keys">
                        {keys}
                      </kbd>
                    ) : (
                      <span className={`shrink-0 text-[10px] ${selected && item.enabled ? 'text-text-muted' : 'text-transparent'}`}>
                        {item.enabled ? t('core:commandPalette.hint.enter', { defaultValue: 'Enter' }) : ''}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
