import { useEffect, useRef } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore from '../../store/useAppStore.js'
import useAutomationsStore, { selectAutomationsWantAttention } from '../../store/useAutomationsStore.js'
import { openApprovalThread } from '../approval-thread-open.mjs'
import { windowNeedsAttention } from '../approval-attention-model.mjs'
import { createAutomationNotices } from './automation-notifications.mjs'

/** A system notification when an automation needs the user. It names the automation, never its results. Draws nothing. */
export default function AutomationNotifier() {
  const { t } = useRendererTranslation(['core'])
  const translateRef = useRef(t)
  const openThreadId = useAppStore((state) => (state.activePanel === 'chat' ? state.activeThreadId : '') || '')
  useEffect(() => { translateRef.current = t }, [t])

  // Reading a run's chat, however it was opened, settles what the run wanted from the user.
  // Not while ADDOM is hidden or behind another window: nobody reads it then.
  const automations = useAutomationsStore((state) => state.automations)
  useEffect(() => {
    if (!openThreadId || !selectAutomationsWantAttention({ automations })) return undefined
    const read = () => { if (!windowNeedsAttention()) window.addom.automations.opened({ threadId: openThreadId }).catch(() => {}) }
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [openThreadId, automations])

  useEffect(() => {
    const { automations, window: windowApi } = window.addom ?? {}
    const noticeFor = createAutomationNotices()
    const shown = new Map()
    const cleanups = [
      automations?.onEnded?.((ended) => {
        if (!windowNeedsAttention()) return
        const notice = noticeFor(ended)
        if (!notice) return
        const id = `automation:${ended.automation.id}`
        shown.set(id, ended)
        windowApi?.notify?.({ id, title: translateRef.current(`core:automations.notice.${notice}`), body: ended.automation.name })
      }),
      windowApi?.onNotificationClick?.(({ id } = {}) => {
        const ended = shown.get(id)
        if (!ended) return
        shown.delete(id)
        if (ended.run.threadId) { openApprovalThread({ threadId: ended.run.threadId, threadProjectId: ended.automation.projectId }); return }
        useAutomationsStore.getState().select(ended.automation.id)
        useAppStore.getState().setActivePanel('automations')
      }),
    ]
    return () => { for (const cleanup of cleanups) cleanup?.() }
  }, [])

  return null
}
