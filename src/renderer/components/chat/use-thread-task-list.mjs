import { useEffect, useState } from 'react'
import { peekThreadRead, shareThreadRead } from './thread-read-share.mjs'

const CHANGED_EVENT = 'addom:task-list-changed'
const EMPTY = { taskList: null, earlierNotes: [] }

// A change made outside a task_list_write result (a deleted note, a plan approved or terminated from the
// side panel); every view of the thread reads again.
export function notifyTaskListChanged(threadId = '') {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: { threadId: String(threadId || '') } }))
}

// Reads the thread's open task list and notes from the main process when the thread opens,
// after each task_list_write result, after a plan lifecycle change, after a user edit, and when
// refreshKey changes (a turn starting or ending).
// The shown state stays until the new read lands; a view opening on a thread read recently shows
// that answer until its own read lands. Views that read at the same moment share one call.
// Returns { taskList, earlierNotes }: the list ({ planId, tasks, notes } or null) and the notes
// the model replaced, for the Notes view only.
export function useThreadNotesState({ threadId = '', projectFolder = '', refreshKey = '' } = {}) {
  const [state, setState] = useState({ key: '', taskList: null, earlierNotes: [] })
  const key = threadId && projectFolder ? `${projectFolder}\n${threadId}` : ''

  useEffect(() => {
    const chatApi = typeof window !== 'undefined' ? window.addom?.chat : null
    if (!key || typeof chatApi?.getTaskList !== 'function') return undefined
    let disposed = false
    // Reads can overlap; only the newest one started may land, so an older answer never wins.
    let latestRead = 0
    const load = () => {
      const read = ++latestRead
      shareThreadRead('task-list', key, () => chatApi.getTaskList({ threadId, projectFolder }))
        .then((result) => {
          if (disposed || read !== latestRead) return
          setState(readNotesState(key, result))
        })
        .catch(() => {})
    }
    load()
    const forThread = (data) => String(data?.threadId || '') === threadId
    const onChanged = (event) => { if (forThread(event?.detail)) load() }
    window.addEventListener(CHANGED_EVENT, onChanged)
    const unsubscribers = [
      typeof chatApi.onToolResult === 'function'
        ? chatApi.onToolResult((data = {}) => { if (String(data?.toolName || '') === 'task_list_write' && forThread(data)) load() })
        : null,
      typeof chatApi.onPlanLifecycleEvent === 'function'
        ? chatApi.onPlanLifecycleEvent((data = {}) => { if (forThread(data)) load() })
        : null,
    ]
    return () => {
      disposed = true
      window.removeEventListener(CHANGED_EVENT, onChanged)
      for (const unsubscribe of unsubscribers) if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [key, threadId, projectFolder, refreshKey])

  if (state.key === key) return state
  const held = key ? peekThreadRead('task-list', key) : undefined
  return held === undefined ? EMPTY : readNotesState(key, held)
}

function readNotesState(key, result) {
  return { key, taskList: result?.taskList || null, earlierNotes: Array.isArray(result?.earlierNotes) ? result.earlierNotes : [] }
}

/** The thread's open task list and notes ({ planId, tasks, notes }) or null. */
export function useThreadTaskList(options = {}) {
  return useThreadNotesState(options).taskList
}
