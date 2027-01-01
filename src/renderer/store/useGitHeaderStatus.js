import { useEffect } from 'react'
import { create } from 'zustand'
import useChatStore from './useChatStore.js'
import { createGitHeaderStatusPoller } from './git-header-status-poller.mjs'

// The latest Git summary per project folder, shared by the header chip and the Git panel.
const useGitHeaderStatusStore = create(() => ({ byFolder: {} }))

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'
const isStreaming = () => Boolean(useChatStore.getState().streamingId)

export const gitHeaderStatusPoller = createGitHeaderStatusPoller({
  fetchStatus: (folder) => window.addom?.git?.getHeaderStatus?.(folder) ?? null,
  onStatus: (folder, status) => useGitHeaderStatusStore.setState((state) => (
    state.byFolder[folder] === status ? state : { byFolder: { ...state.byFolder, [folder]: status } }
  )),
  isPaused: isHidden,
})

// A turn starting or ending changes what the panel allows. Main counts the turn a moment after it
// shows here, so look again until it agrees, a few times at most (another chat may be working too).
const TURN_CHECKS = 5
const TURN_CHECK_MS = 1_000
let turnCheckTimer = null
async function followTurnChange(left = TURN_CHECKS) {
  clearTimeout(turnCheckTimer)
  await gitHeaderStatusPoller.refreshAll()
  const { byFolder } = useGitHeaderStatusStore.getState()
  const agrees = gitHeaderStatusPoller.watchedFolders().some((folder) => byFolder[folder]?.busy) === isStreaming()
  if (agrees || left <= 1) return
  clearTimeout(turnCheckTimer)
  turnCheckTimer = setTimeout(() => { void followTurnChange(left - 1) }, TURN_CHECK_MS)
}

const FOCUS_REFRESH_GAP_MS = 1_000
let lastFocusRefresh = 0
function refreshOnFocus() {
  const now = Date.now()
  if (now - lastFocusRefresh < FOCUS_REFRESH_GAP_MS) return
  lastFocusRefresh = now
  void gitHeaderStatusPoller.refreshAll()
}

let pauseListenersAttached = false
function attachPauseListeners() {
  if (pauseListenersAttached || typeof document === 'undefined') return
  pauseListenersAttached = true
  document.addEventListener('visibilitychange', () => {
    if (!isHidden()) void gitHeaderStatusPoller.refreshAll()
  })
  // Back from a terminal or another app beside this window: visibility did not change, focus did.
  if (typeof window !== 'undefined') window.addEventListener('focus', refreshOnFocus)
  useChatStore.subscribe((state, previous) => {
    if (Boolean(previous.streamingId) !== Boolean(state.streamingId)) void followTurnChange()
  })
}

/** Changes when files, staging or commits do; '' until the first read. The stamp covers what the counts miss. */
export const gitHeaderStatusKey = (status) => (status === undefined ? '' : status
  ? [status.branch, status.added, status.removed, status.files, status.stamp].join('|')
  : 'unavailable')

// The folder's latest Git summary: undefined until first read, null when the folder is not a repository.
export function useGitHeaderStatus(projectFolder = '') {
  const folder = String(projectFolder || '').trim()
  useEffect(() => {
    if (!folder || !window.addom?.git?.getHeaderStatus) return undefined
    attachPauseListeners()
    return gitHeaderStatusPoller.watch(folder)
  }, [folder])
  return useGitHeaderStatusStore((state) => (folder ? state.byFolder[folder] : undefined))
}
