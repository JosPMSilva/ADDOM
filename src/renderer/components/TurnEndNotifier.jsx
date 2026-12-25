import { useEffect, useRef } from 'react'
import useAppStore from '../store/useAppStore.js'
import useSettingsStore from '../store/useSettingsStore.js'
import useWorkspaceStore from '../store/useWorkspaceStore.js'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { openApprovalThread } from './approval-thread-open.mjs'
import { windowNeedsAttention } from './approval-attention-model.mjs'
import { createTurnEndNotifications } from './turn-end-notifications.mjs'

/** A system notification when a turn ends while the window is in the background. Draws nothing. */
export default function TurnEndNotifier() {
  const { t } = useRendererTranslation(['core'])
  const translateRef = useRef(t)
  useEffect(() => { translateRef.current = t }, [t])

  useEffect(() => {
    const windowApi = window.addom?.window
    const notifications = createTurnEndNotifications({
      needsAttention: windowNeedsAttention,
      isEnabled: () => useSettingsStore.getState().coreSettings?.turnEndNotificationsEnabled !== false,
      notify: (notification) => windowApi?.notify?.(notification),
      dismiss: (id) => windowApi?.dismissNotification?.(id),
      openThread: openApprovalThread,
      translate: (...args) => translateRef.current(...args),
    })
    const readOpenThread = () => {
      const { activePanel, activeThreadId } = useAppStore.getState()
      if (activePanel === 'chat' && !windowNeedsAttention()) notifications.onThreadRead(activeThreadId)
    }
    notifications.setThreads(useWorkspaceStore.getState().threads)
    const cleanups = [
      useWorkspaceStore.subscribe((state, previous) => {
        if (state.threads !== previous.threads) notifications.setThreads(state.threads)
      }),
      useAppStore.subscribe((state, previous) => {
        if (state.activeThreadId !== previous.activeThreadId || state.activePanel !== previous.activePanel) readOpenThread()
      }),
      window.addom?.chat?.onTurnState?.((payload) => notifications.onTurnState(payload)),
      windowApi?.onNotificationClick?.(({ id } = {}) => notifications.onClick(id)),
      () => notifications.dispose(),
    ]
    window.addEventListener('focus', readOpenThread)
    return () => {
      window.removeEventListener('focus', readOpenThread)
      for (const cleanup of cleanups) cleanup?.()
    }
  }, [])

  return null
}
