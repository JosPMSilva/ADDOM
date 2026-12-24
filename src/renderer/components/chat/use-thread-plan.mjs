import { useEffect, useState } from 'react'
import { isPlanInProgress } from './chat-companion-plan.mjs'
import { shareThreadRead } from './thread-read-share.mjs'

// The id of the thread's plan while it is in progress: from the moment ADDOM shows it for review,
// through revisions and implementation, until it is dropped or its steps are all done. Empty
// otherwise. Re-reads on plan events, task-list writes (steps finishing) and when refreshKey
// changes (a turn starting or ending: Implement approves the plan without a plan event).
export function useThreadPlanInProgress({ threadId = '', projectFolder = '', refreshKey = '' } = {}) {
  const [state, setState] = useState({ key: '', planId: '' })
  const key = threadId && projectFolder ? `${projectFolder}\n${threadId}` : ''

  useEffect(() => {
    const documentsApi = typeof window !== 'undefined' ? window.addom?.documents : null
    const chatApi = typeof window !== 'undefined' ? window.addom?.chat : null
    if (!key || typeof documentsApi?.readPlanState !== 'function') return undefined
    let disposed = false
    // Reads can overlap; only the newest one started may land, so an older answer never wins.
    let latestRead = 0
    const load = () => {
      const read = ++latestRead
      shareThreadRead('plan-state', key, () => documentsApi.readPlanState({ projectRoot: projectFolder, threadId }))
        .then((result) => {
          if (disposed || read !== latestRead) return
          const plan = result?.plan
          setState({ key, planId: isPlanInProgress(plan) ? String(plan.planId || '') : '' })
        })
        .catch(() => {})
    }
    load()
    const forThread = (data) => String(data?.threadId || data?.plan?.threadId || '') === threadId
    const unsubscribers = [
      typeof chatApi?.onPlanDocumentReady === 'function'
        ? chatApi.onPlanDocumentReady((data = {}) => { if (forThread(data)) load() })
        : null,
      typeof chatApi?.onPlanLifecycleEvent === 'function'
        ? chatApi.onPlanLifecycleEvent((data = {}) => { if (forThread(data)) load() })
        : null,
      typeof chatApi?.onToolResult === 'function'
        ? chatApi.onToolResult((data = {}) => { if (String(data?.toolName || '') === 'task_list_write' && forThread(data)) load() })
        : null,
    ]
    return () => {
      disposed = true
      for (const unsubscribe of unsubscribers) if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [key, threadId, projectFolder, refreshKey])

  return state.key === key ? state.planId : ''
}
