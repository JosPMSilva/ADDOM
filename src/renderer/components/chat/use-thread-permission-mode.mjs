import { useCallback, useEffect, useState } from 'react'
import { normalizePermissionMode } from '../../../common/chat/permission-mode.mjs'

function workspaceApi() {
  return globalThis.window?.addom?.workspace ?? null
}

/**
 * The open thread's permission mode. A thread uses the mode picked for it; one without a pick uses
 * the default mode from settings, so it follows a change of that default. Main keeps the picks and
 * reads them at every step, so a pick here never changes another thread.
 */
export default function useThreadPermissionMode({ threadId = '', defaultMode = 'ask' } = {}) {
  const tid = String(threadId || '').trim()
  const fallback = normalizePermissionMode(defaultMode)
  const [pick, setPick] = useState({ threadId: '', mode: '' })

  useEffect(() => {
    if (!tid) return undefined
    const api = workspaceApi()
    if (typeof api?.getThreadPermissionMode !== 'function') return undefined
    let cancelled = false
    void Promise.resolve(api.getThreadPermissionMode(tid)).then((result) => {
      if (cancelled) return
      setPick({ threadId: tid, mode: result?.picked ? normalizePermissionMode(result.permissionMode) : '' })
    }).catch(() => {
      if (!cancelled) setPick({ threadId: tid, mode: '' })
    })
    return () => { cancelled = true }
  }, [tid])

  const permissionMode = pick.threadId === tid && pick.mode ? pick.mode : fallback

  // Saves a pick for the open thread; returns the mode now in force, or null when it could not be saved.
  const saveThreadPermissionMode = useCallback(async (nextMode) => {
    const api = workspaceApi()
    if (!tid || typeof api?.setThreadPermissionMode !== 'function') return null
    const result = await api.setThreadPermissionMode(tid, normalizePermissionMode(nextMode))
    const saved = normalizePermissionMode(result?.permissionMode)
    setPick({ threadId: tid, mode: saved })
    return saved
  }, [tid])

  return { permissionMode, saveThreadPermissionMode }
}
