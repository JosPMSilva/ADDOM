import useBackgroundHelperWakeStore from './useBackgroundHelperWakeStore.js'
import useChatStore from './useChatStore.js'
import useTerminalStore from './useTerminalStore.js'
import useToolStore from './useToolStore.js'
import useTurnMessageQueueStore from './useTurnMessageQueueStore.js'
import { forgetTimelineView } from '../components/chat/timeline-view-cache.mjs'

function normalizeId(value) {
  return String(value || '').trim()
}

export function normalizeThreadTerminalNavigationOptions(options = {}) {
  const source = options && typeof options === 'object' ? options : {}
  const terminal = source.terminal && typeof source.terminal === 'object' ? source.terminal : {}
  const focusMode = String(terminal.focusMode || '').trim().toLowerCase()
  return {
    terminal: {
      selectedTabId: String(terminal.selectedTabId || '').trim(),
      activeSessionId: String(terminal.activeSessionId || '').trim(),
      archivedSessionId: String(terminal.archivedSessionId || '').trim(),
      browserOpen: terminal.browserOpen === true,
      browserSection: String(terminal.browserSection || '').trim(),
      browserSelectionSessionId: String(terminal.browserSelectionSessionId || '').trim(),
      focusMode: focusMode === 'compact' || focusMode === 'browser' ? focusMode : '',
    },
  }
}

export function clearDeletedThreadRendererState(threadId, {
  successorThreadId = '',
  timelineRequestIndex = null,
} = {}) {
  const normalizedThreadId = normalizeId(threadId)
  if (!normalizedThreadId) return false
  timelineRequestIndex?.delete?.(normalizedThreadId)
  useChatStore.getState().removeThread?.(normalizedThreadId, { successorThreadId })
  useToolStore.getState().clearThread?.(normalizedThreadId)
  useTerminalStore.getState().clearThreadState?.(normalizedThreadId)
  useTurnMessageQueueStore.getState().forgetThread?.(normalizedThreadId)
  useBackgroundHelperWakeStore.getState().forgetThread?.(normalizedThreadId)
  forgetTimelineView(normalizedThreadId)
  return true
}
