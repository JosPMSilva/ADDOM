import React from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore, { requestAppConfirm } from '../../store/useAppStore.js'
import useChatStore from '../../store/useChatStore.js'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import Icon from '../ui/Icon.jsx'
import ScrollTopFade from '../ui/ScrollTopFade.jsx'
import BackgroundJobRow, { STOP_BUTTON_CLASS } from './BackgroundJobRow.jsx'
import { backgroundCommandOutcome, backgroundJobRowKey as rowKey, mergePanelRows, partitionThreadBackgroundJobs } from './background-job-state.mjs'
import useBackgroundJobs from './useBackgroundJobs.js'
import usePanelCommands from './usePanelCommands.js'
import { refreshBackgroundJobList } from './background-jobs-poller.js'

function folderName(value = '') {
  const parts = String(value || '').split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] || ''
}

/** The side panel's Commands view: this thread's commands, plus any still running elsewhere. */
export default function BackgroundJobsCompanionView({ shown = true }) {
  const { activeProjectId, activeThreadId, projectFolder } = useAppStore(useShallow((s) => ({
    activeProjectId: s.activeProjectId || '',
    activeThreadId: s.activeThreadId || '',
    projectFolder: s.projectFolder || '',
  })))
  const { threads, threadsProjectId } = useWorkspaceStore(useShallow((s) => ({
    threads: s.threads,
    threadsProjectId: s.threadsProjectId || '',
  })))
  const projectThreads = React.useMemo(() => (
    activeProjectId && threadsProjectId && threadsProjectId !== activeProjectId ? [] : threads
  ), [activeProjectId, threads, threadsProjectId])
  const pushToolActivity = useChatStore((s) => s.pushToolActivity)
  const {
    backgroundJobs,
    jobsLoading,
    jobsError,
    jobsStoppingId,
    handleStopBackgroundJob,
    handleStopAllBackgroundJobs,
  } = useBackgroundJobs({ pushToolActivity, enabled: shown })
  const threadIds = React.useMemo(() => (activeThreadId ? [activeThreadId] : []), [activeThreadId])
  const { commands, refreshCommands } = usePanelCommands(threadIds, { follow: shown, enabled: shown })
  const handleClearFinished = React.useCallback(async () => {
    const ids = activeThreadId ? [activeThreadId] : []
    await window.addom?.processes?.clearFinished?.(ids, { all: !activeThreadId })
    await Promise.all([refreshCommands(), refreshBackgroundJobList()])
  }, [activeThreadId, refreshCommands])
  return (
    <BackgroundJobsPanelBody
      jobs={mergePanelRows(backgroundJobs, commands)}
      onClearFinished={handleClearFinished}
      activeThreadId={activeThreadId}
      threads={projectThreads}
      projectFolder={projectFolder}
      loading={jobsLoading}
      error={jobsError}
      busyId={jobsStoppingId}
      onStopJob={handleStopBackgroundJob}
      onStopAll={handleStopAllBackgroundJobs}
    />
  )
}

export function BackgroundJobsPanelBody({
  jobs,
  activeThreadId = '',
  threads,
  projectFolder = '',
  loading,
  error,
  busyId,
  onStopJob,
  onStopAll,
  onClearFinished,
  completedInitiallyOpen = null,
}) {
  const { t } = useRendererTranslation(['core'])
  const allRows = Array.isArray(jobs) ? jobs : []
  const { activeRows, finishedRows, otherActiveRows } = partitionThreadBackgroundJobs(allRows, activeThreadId)
  const hasThreadRows = activeRows.length > 0 || finishedRows.length > 0
  const hasAnyRows = hasThreadRows || otherActiveRows.length > 0
  const [expandedId, setExpandedId] = React.useState('')
  const [completedOpen, setCompletedOpen] = React.useState(completedInitiallyOpen)
  const [otherOpen, setOtherOpen] = React.useState(null)
  React.useEffect(() => {
    setCompletedOpen(completedInitiallyOpen)
    setOtherOpen(null)
  }, [activeThreadId, completedInitiallyOpen])
  const failedCount = finishedRows.filter((job) => backgroundCommandOutcome(job) === 'failed').length
  // Folded only while something is running, so the panel never opens empty. A job whose output is
  // being read stays in view when it finishes.
  const completedShown = (completedOpen ?? activeRows.length === 0) || finishedRows.some((job) => rowKey(job) === expandedId)
  // Running jobs from other threads auto-open only when this thread has no commands of its own.
  const otherShown = (otherOpen ?? !hasThreadRows) || otherActiveRows.some((job) => rowKey(job) === expandedId)
  const toggleCompleted = () => {
    if (completedShown) setExpandedId((current) => (finishedRows.some((job) => rowKey(job) === current) ? '' : current))
    setCompletedOpen(!completedShown)
  }
  const toggleOther = () => {
    if (otherShown) setExpandedId((current) => (otherActiveRows.some((job) => rowKey(job) === current) ? '' : current))
    setOtherOpen(!otherShown)
  }
  // Closing the output of a job that finished while it was open keeps the Completed section open.
  const toggleOutput = (key) => {
    if (expandedId === key && !completedOpen && finishedRows.some((job) => rowKey(job) === key)) setCompletedOpen(true)
    if (expandedId === key && otherOpen === false && otherActiveRows.some((job) => rowKey(job) === key)) setOtherOpen(true)
    setExpandedId((current) => (current === key ? '' : key))
  }
  const clearFinished = async () => {
    const confirmed = await requestAppConfirm({
      title: t('backgroundJobs.clearFinishedTitle', { defaultValue: 'Clear finished?' }),
      message: t('backgroundJobs.clearFinishedMessage', { defaultValue: 'Finished commands and jobs leave this list. Command output stays in the chat (an agent’s in its own view); the saved output of background jobs is deleted.' }),
      confirmLabel: t('backgroundJobs.clearFinishedConfirm', { defaultValue: 'Clear' }),
    })
    if (!confirmed) return
    await onClearFinished?.()
  }
  const allBusy = busyId === '__all__'
  const threadTitles = React.useMemo(() => new Map((Array.isArray(threads) ? threads : [])
    .map((thread) => [String(thread?.id || ''), String(thread?.title || '').trim()])), [threads])
  const threadLabel = (job) => {
    const id = String(job?.threadId || '').trim()
    if (id && id === String(activeThreadId || '').trim()) return ''
    if (id && threadTitles.has(id)) return threadTitles.get(id) || t('backgroundJobs.untitledThread', { defaultValue: 'Untitled thread' })
    const projectRoot = String(job?.projectRoot || '')
    if (projectRoot && projectFolder && folderName(projectRoot).toLowerCase() !== folderName(projectFolder).toLowerCase()) {
      return t('backgroundJobs.otherProject', { defaultValue: 'Project {{name}}', name: folderName(projectRoot) })
    }
    return id
      ? t('backgroundJobs.otherThread', { defaultValue: 'Another thread' })
      : t('backgroundJobs.unknownThread', { defaultValue: 'No thread recorded' })
  }
  const renderRow = (job, { showThread = false } = {}) => (
    <BackgroundJobRow
      key={rowKey(job)}
      t={t}
      job={job}
      threadLabel={showThread ? threadLabel(job) : ''}
      busyId={busyId}
      allBusy={allBusy}
      expanded={expandedId === rowKey(job)}
      onToggleOutput={() => toggleOutput(rowKey(job))}
      onStopJob={onStopJob}
    />
  )
  const stoppableIds = activeRows.filter((job) => job.canStop !== false).map((job) => String(job.id))

  return (
    <section className="flex h-full min-h-0 flex-col" data-ui="background-jobs-view" aria-label={t('backgroundJobs.title', { defaultValue: 'Commands' })}>
      <div className="min-h-0 flex-1 overflow-y-auto" data-scroll-fade-root="">
        <ScrollTopFade />
        {loading && !hasAnyRows ? (
          <p className="px-4 py-8 text-center text-xs text-text-secondary">
            {t('backgroundJobs.loading', { defaultValue: 'Loading commands...' })}
          </p>
        ) : !hasAnyRows ? (
          <div className="px-4 py-8 text-center text-xs text-text-secondary">
            <p>
              {activeThreadId
                ? t('backgroundJobs.emptyThread', { defaultValue: 'No commands in this thread yet.' })
                : t('backgroundJobs.emptyRecent', { defaultValue: 'No recent commands.' })}
            </p>
          </div>
        ) : (
          <div className="py-1">
            {activeRows.length > 0 ? (
              <>
                <p data-ui="background-jobs-running-heading" className="flex h-7 items-center gap-1.5 px-3 text-[11px] text-text-secondary">
                  <span>{t('backgroundJobs.runningHeading', { defaultValue: 'Running' })}</span>
                  <span className="tabular-nums text-text-tertiary">{activeRows.length}</span>
                </p>
                <ul>{activeRows.map((job) => renderRow(job, { showThread: !activeThreadId }))}</ul>
              </>
            ) : null}
            {finishedRows.length > 0 ? (
              <>
                <div className="flex h-7 items-center pr-2 transition-colors hover:bg-text-primary/[0.04]">
                  <button
                    type="button"
                    onClick={toggleCompleted}
                    aria-expanded={completedShown}
                    aria-controls={completedShown ? 'background-jobs-completed' : undefined}
                    data-ui="background-jobs-completed-toggle"
                    className="flex h-7 min-w-0 flex-1 items-center gap-1.5 px-3 text-[11px] text-text-secondary outline-none hover:text-text-primary focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/60"
                  >
                    <Icon name="caret-down" size={10} className={completedShown ? '' : '-rotate-90'} />
                    <span>{t('backgroundJobs.status.completed', { defaultValue: 'Completed' })}</span>
                    <span className="tabular-nums text-text-tertiary">{finishedRows.length}</span>
                    {failedCount > 0 ? (
                      <span data-ui="background-jobs-failed-count" className="tabular-nums text-danger-soft">
                        {t('backgroundJobs.failedCount', { defaultValue: '{count, plural, one {# failed} other {# failed}}', count: failedCount })}
                      </span>
                    ) : null}
                  </button>
                  {onClearFinished ? (
                    <button
                      type="button"
                      onClick={clearFinished}
                      data-ui="background-jobs-clear-finished"
                      className="h-6 shrink-0 rounded-md px-2 text-[11px] text-text-tertiary outline-none transition-colors hover:bg-text-primary/[0.07] hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent/60"
                    >
                      {t('backgroundJobs.clearFinished', { defaultValue: 'Clear finished' })}
                    </button>
                  ) : null}
                </div>
                {completedShown ? <ul id="background-jobs-completed">{finishedRows.map((job) => renderRow(job, { showThread: !activeThreadId }))}</ul> : null}
              </>
            ) : null}
            {otherActiveRows.length > 0 ? (
              <>
                <div className="flex h-7 items-center pr-2 transition-colors hover:bg-text-primary/[0.04]">
                  <button
                    type="button"
                    onClick={toggleOther}
                    aria-expanded={otherShown}
                    aria-controls={otherShown ? 'background-jobs-other-threads' : undefined}
                    data-ui="background-jobs-other-threads-toggle"
                    className="flex h-7 min-w-0 flex-1 items-center gap-1.5 px-3 text-[11px] text-text-secondary outline-none hover:text-text-primary focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/60"
                  >
                    <Icon name="caret-down" size={10} className={otherShown ? '' : '-rotate-90'} />
                    <span>{t('backgroundJobs.runningInOtherThreads', { defaultValue: 'Running in other threads' })}</span>
                    <span className="tabular-nums text-text-tertiary">{otherActiveRows.length}</span>
                  </button>
                </div>
                {otherShown ? <ul id="background-jobs-other-threads">{otherActiveRows.map((job) => renderRow(job, { showThread: true }))}</ul> : null}
              </>
            ) : null}
          </div>
        )}
      </div>

      {error ? (
        <p role="alert" className="shrink-0 border-t border-divider px-4 py-2 text-xs text-danger-soft">{error}</p>
      ) : null}

      {stoppableIds.length > 1 || allBusy ? (
        <footer className="flex shrink-0 items-center justify-end border-t border-divider px-3 py-1.5">
          <button
            type="button"
            onClick={() => onStopAll?.(activeThreadId ? stoppableIds : undefined)}
            disabled={allBusy}
            className={STOP_BUTTON_CLASS}
          >
            {allBusy
              ? t('backgroundJobs.stopping', { defaultValue: 'Stopping...' })
              : t('backgroundJobs.stopAll', { defaultValue: 'Stop all' })}
          </button>
        </footer>
      ) : null}
    </section>
  )
}
