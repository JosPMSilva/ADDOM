import { useEffect, useRef, useState } from 'react'
import useEditorStore from './store/useEditorStore.js'
import { SAVE_CONFLICT_ANSWERS } from './components/editor/editor-close-tab.mjs'
import useAppStore, { requestAppChoice, requestAppAlert } from './store/useAppStore.js'
import { resolveEditorQuitDecision } from './editor-quit-decision.mjs'
import { resolveBackgroundJobsQuitDecision, selectRunningBackgroundCommands } from './background-jobs-quit-decision.mjs'
import { backgroundJobQuitSections } from './components/workspace/background-job-lines.mjs'

function resolveQuitBackgroundJobs(requestId, t, { systemEnd = false, isSystemEnd } = {}) {
  const listJobs = async () => {
    const payload = await window.addom.processes.listBackground('', { statusOnly: true })
    if (!Array.isArray(payload?.jobs)) throw new Error('background_jobs_payload_invalid')
    return selectRunningBackgroundCommands(payload)
  }
  return resolveBackgroundJobsQuitDecision({
    listJobs,
    systemEnd,
    isSystemEnd,
    logFailure: (stage, error) => console.warn(`[quit] background commands could not be listed (${stage}): ${String(error?.message || error)}`),
    confirmUnchecked: async () => {
      window.addom.app.replyQuitDecision(requestId, { needsAttention: true })
      const choice = await requestAppChoice({
        title: t('core:backgroundJobsQuit.uncheckedTitle', { defaultValue: 'ADDOM couldn\'t check for background commands' }),
        message: t('core:backgroundJobsQuit.uncheckedMessage', {
          defaultValue: 'Some agent background commands may still be running. Quit anyway, or cancel and try again in a moment?',
        }),
        choices: [
          { value: 'cancel', label: t('core:backgroundJobsQuit.cancel', { defaultValue: 'Cancel' }) },
          { value: 'quit', label: t('core:backgroundJobsQuit.quitAnyway', { defaultValue: 'Quit anyway' }) },
        ],
      })
      return choice === 'quit'
    },
    reportUnconfirmed: (jobs) => requestAppAlert({
      title: t('core:backgroundJobsQuit.unconfirmedTitle', { defaultValue: 'ADDOM couldn\'t confirm the commands stopped' }),
      message: t('core:backgroundJobsQuit.unconfirmedMessage', {
        defaultValue: 'ADDOM asked these background commands to stop but couldn\'t check the result. ADDOM will quit, and lists any still running the next time it opens.',
      }),
      detailSections: backgroundJobQuitSections(jobs, { t }),
    }),
    choose: async (jobs) => {
      window.addom.app.replyQuitDecision(requestId, { needsAttention: true })
      return requestAppChoice({
        title: t('core:backgroundJobsQuit.title', { defaultValue: 'Commands are still running' }),
        message: t('core:backgroundJobsQuit.message', {
          defaultValue: 'Commands started in ADDOM are still running. Stop them before quitting, or leave them running? ADDOM lists commands left running again the next time it opens.',
        }),
        detailSections: backgroundJobQuitSections(jobs, { t }),
        choices: [
          { value: 'cancel', label: t('core:backgroundJobsQuit.cancel', { defaultValue: 'Cancel' }) },
          { value: 'leave', label: t('core:backgroundJobsQuit.leave', { defaultValue: 'Leave running and quit' }) },
          { value: 'stop', label: t('core:backgroundJobsQuit.stop', { defaultValue: 'Stop all and quit' }) },
        ],
      })
    },
    stopJobs: (ids) => window.addom.processes.stopBackgroundCommands(ids),
    reportStillRunning: (jobs) => requestAppAlert({
      title: t('core:backgroundJobsQuit.stillRunningTitle', { defaultValue: 'Some commands are still running' }),
      message: t('core:backgroundJobsQuit.stillRunningMessage', {
        defaultValue: 'These background commands could not be stopped, so ADDOM stays open. Stop them in the Commands panel, or quit again and leave them running.',
      }),
      detailSections: backgroundJobQuitSections(jobs, { t }),
    }),
  })
}

export function useEditorQuitDecision(t) {
  const [exiting, setExiting] = useState(false)
  const handling = useRef(null)
  useEffect(() => window.addom?.app?.onPrepareQuit?.(async ({ requestId, systemEnd = false } = {}) => {
    if (!requestId) return
    if (handling.current) {
      if (handling.current.requestId === requestId && systemEnd === true) handling.current.systemEnd = true
      return
    }
    const request = { requestId, systemEnd: systemEnd === true }
    handling.current = request
    let allow = false
    const folder = useAppStore.getState().projectFolder
    try {
      allow = await resolveEditorQuitDecision({
        getDirtyTabs: () => useEditorStore.getState().getDirtyTabs(),
        choose: async () => {
          window.addom.app.replyQuitDecision(requestId, { needsAttention: true })
          return requestAppChoice({ title: t('editor.panel.closeDirty.title'), message: t('editor.panel.quit.message'), choices: [
            { value: 'cancel', label: t('editor.panel.closeDirty.cancel') },
            { value: 'discard', label: t('editor.panel.closeDirty.dontSave') },
            { value: 'save', label: t('editor.panel.closeDirty.save') },
          ] })
        },
        save: async () => {
          if (useAppStore.getState().projectFolder !== folder) return [{ ok: false }]
          const results = await useEditorStore.getState().saveAllDirtyTabs(folder)
          if (results.some((result) => !result.ok && !SAVE_CONFLICT_ANSWERS.includes(result.reason))) await requestAppAlert({
            title: t('editor.panel.saveFailed.title'), message: t('editor.panel.saveFailed.message'),
          })
          return results
        },
      })
      // Unsaved files come first; background commands are asked about only once they are settled.
      if (allow) allow = await resolveQuitBackgroundJobs(requestId, t, { systemEnd: systemEnd === true, isSystemEnd: () => request.systemEnd })
    } catch { allow = false }
    setExiting(allow)
    window.addom.app.replyQuitDecision(requestId, { allow })
    handling.current = null
  }), [t])
  return exiting
}
