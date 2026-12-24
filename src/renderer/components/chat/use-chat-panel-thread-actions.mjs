import { getWorkspaceThreadDisplayTitle } from '../workspace/workspace-thread-display-title.mjs'
import { useCallback } from 'react'
import { prepareWorkspaceDisposalIntent } from '../workspace/workspace-disposal-intent.mjs'
import { backgroundJobsDialogDetails } from '../workspace/background-job-lines.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { requestAppAlert, requestAppConfirm } from '../../store/useAppStore.js'

const QUOTED_TITLE_MAX_CHARS = 60

// A long title quoted in a sentence ends at a word with an ellipsis, so the sentence still reads.
export function quotedThreadTitle(title = '') {
  const text = String(title || '').replace(/\s+/g, ' ').trim()
  if (text.length <= QUOTED_TITLE_MAX_CHARS) return text
  const cut = text.slice(0, QUOTED_TITLE_MAX_CHARS)
  const wordEnd = cut.lastIndexOf(' ')
  return `${(wordEnd > QUOTED_TITLE_MAX_CHARS / 2 ? cut.slice(0, wordEnd) : cut).replace(/[\s.,;:!?(–-]+$/u, '')}…`
}

export function useChatPanelThreadActions({
  activeThreadId = '',
  activeThread = null,
  setActiveThread = async () => {},
  createThread = async () => {},
  renameCurrentThread = async () => {},
  deleteCurrentThread = async () => {},
  clearToolActivity = () => {},
  setCreateThreadModalOpen = () => {},
  setNewThreadTitle = () => {},
  newThreadTitle = '',
  setRenameThreadModalOpen = () => {},
  setRenameThreadTitle = () => {},
  renameThreadTitle = '',
} = {}) {
  const { t } = useRendererTranslation(['core'])

  const openDeleteThreadModal = useCallback(async () => {
    if (!activeThreadId) return
    const intent = await prepareWorkspaceDisposalIntent({
      workspaceApi: window.addom.workspace,
      action: 'delete-thread',
      scope: 'thread',
      threadId: activeThreadId,
    })
    const currentTitle = activeThread ? quotedThreadTitle(getWorkspaceThreadDisplayTitle(activeThread, t)) : ''
    const confirmed = await requestAppConfirm({
      title: t('chat.threadModals.clear.deleteTitle', { defaultValue: 'Delete thread?' }),
      message: intent.stopActive
        ? t('workspaceDisposal.threadDeleteActiveMessage', {
            defaultValue: 'Active work in this thread will stop before deletion. Project Memory, Artifacts, and project files remain available.',
          })
        : t('chat.threadModals.clear.deleteMessage', {
            defaultValue: 'This thread{{threadTitle}} will be removed from ADDOM. Project Memory and Artifacts remain available, and no project files are changed.',
            threadTitle: currentTitle ? ` (“${currentTitle}”)` : '',
          }),
      ...backgroundJobsDialogDetails(intent.backgroundJobs, t),
      confirmLabel: intent.stopActive
        ? t('workspaceDisposal.stopAndDelete', { defaultValue: 'Stop and delete' })
        : t('chat.threadModals.clear.deleteConfirm', { defaultValue: 'Delete thread' }),
      cancelLabel: t('chat.threadModals.common.cancel', { defaultValue: 'Cancel' }),
      tone: 'danger',
    })
    if (!confirmed) return

    const targetThreadId = activeThreadId
    const result = await deleteCurrentThread({ stopActive: intent.stopActive, reportError: false })
    if (result?.error === 'background_jobs_stop_failed') {
      await requestAppAlert({
        title: t('workspaceDisposal.threadDeleteStopFailedTitle', { defaultValue: 'Could not delete thread' }),
        message: t('workspaceDisposal.backgroundJobsStopFailed', {
          defaultValue: 'Some background commands could not be stopped, so nothing was changed.',
        }),
        ...backgroundJobsDialogDetails(result.backgroundJobs, t, false),
      })
      return
    }
    if (!result?.ok) {
      await requestAppAlert({
        title: t('workspaceDisposal.threadDeleteStopFailedTitle', { defaultValue: 'Could not delete thread' }),
        message: t('workspaceDisposal.threadDeleteFailed', { defaultValue: 'Nothing was deleted. Please try again.' }),
      })
      return
    }
    clearToolActivity(targetThreadId)
  }, [activeThread, activeThreadId, clearToolActivity, deleteCurrentThread, t])

  const handleThreadSelect = useCallback(async (threadId) => {
    const tid = String(threadId ?? '').trim()
    if (!tid || tid === activeThreadId) return
    await setActiveThread(tid)
  }, [activeThreadId, setActiveThread])

  const handleCreateThread = useCallback(async () => {
    setNewThreadTitle('')
    setCreateThreadModalOpen(true)
  }, [setNewThreadTitle, setCreateThreadModalOpen])

  const handleCreateThreadSubmit = useCallback(async () => {
    const enteredTitle = String(newThreadTitle ?? '').trim()
    await createThread(enteredTitle || 'New Thread', { titleSource: enteredTitle ? 'manual' : 'default' })
    setCreateThreadModalOpen(false)
    setNewThreadTitle('')
  }, [createThread, newThreadTitle, setCreateThreadModalOpen, setNewThreadTitle])

  const handleRenameThread = useCallback(async () => {
    if (!activeThreadId) return
    const currentTitle = getWorkspaceThreadDisplayTitle(activeThread, t)
    setRenameThreadTitle(currentTitle)
    setRenameThreadModalOpen(true)
  }, [activeThreadId, activeThread, setRenameThreadTitle, setRenameThreadModalOpen, t])

  const handleRenameThreadSubmit = useCallback(async () => {
    const currentTitle = getWorkspaceThreadDisplayTitle(activeThread, t)
    const clean = String(renameThreadTitle || '').trim()
    if (!clean) return
    if (clean !== currentTitle) {
      await renameCurrentThread(clean)
    }
    setRenameThreadModalOpen(false)
  }, [activeThread, renameCurrentThread, renameThreadTitle, setRenameThreadModalOpen, t])

  return {
    handleThreadSelect,
    handleCreateThread,
    handleCreateThreadSubmit,
    handleRenameThread,
    handleRenameThreadSubmit,
    openDeleteThreadModal,
  }
}
