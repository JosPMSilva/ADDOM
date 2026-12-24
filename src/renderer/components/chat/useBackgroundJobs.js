import { useCallback, useEffect, useState } from 'react'
import { refreshBackgroundJobList, subscribeBackgroundJobs } from './background-jobs-poller.js'

export default function useBackgroundJobs({
  pushToolActivity,
  enabled = true,
}) {
  const [list, setList] = useState({ jobs: [], loaded: false, error: '' })
  const [actionError, setActionError] = useState('')
  const [jobsStoppingId, setJobsStoppingId] = useState('')

  // Every view shares one poll; only the first load shows as loading.
  useEffect(() => {
    if (!enabled) return undefined
    return subscribeBackgroundJobs((next) => {
      setList(next)
      // A later good load clears a failed stop's message, as a reload always has.
      if (next.loaded && !next.error) setActionError('')
    })
  }, [enabled])
  const refreshBackgroundJobs = useCallback(() => refreshBackgroundJobList(), [])
  const backgroundJobs = list.jobs
  const jobsLoading = !list.loaded
  const jobsError = actionError || list.error

  const handleStopBackgroundJob = useCallback(async (jobId) => {
    const id = String(jobId ?? '').trim()
    if (!id) return
    setJobsStoppingId(id)
    try {
      const result = await window.addom.processes.stopBackground(id)
      const stopped = !!result?.stopped
      pushToolActivity({
        type: 'result',
        isError: !stopped,
        decision: 'approved',
        label: stopped
          ? `Stopped background job ${id}`
          : `Could not stop background job ${id}`,
      })
      await refreshBackgroundJobs()
    } catch (err) {
      setActionError(String(err?.message ?? 'Failed to stop background job.'))
    } finally {
      setJobsStoppingId('')
    }
  }, [refreshBackgroundJobs, pushToolActivity])

  // With ids, stops only those jobs (the ones the current view shows); without, every job.
  const handleStopAllBackgroundJobs = useCallback(async (ids) => {
    setJobsStoppingId('__all__')
    try {
      let requested = 0
      let stopped = 0
      if (Array.isArray(ids)) {
        for (const id of ids) {
          requested += 1
          try {
            const result = await window.addom.processes.stopBackground(id)
            if (result?.stopped) stopped += 1
          } catch {
            /* keep stopping the remaining jobs */
          }
        }
      } else {
        const result = await window.addom.processes.stopAllBackground('')
        requested = Number(result?.requested ?? 0)
        stopped = Number(result?.stopped ?? 0)
      }
      pushToolActivity({
        type: 'result',
        isError: stopped < requested,
        decision: 'approved',
        label: `Stop all requested: ${requested}, stopped: ${stopped}`,
      })
      await refreshBackgroundJobs()
    } catch (err) {
      setActionError(String(err?.message ?? 'Failed to stop background jobs.'))
    } finally {
      setJobsStoppingId('')
    }
  }, [refreshBackgroundJobs, pushToolActivity])

  return {
    backgroundJobs,
    jobsLoading,
    jobsError,
    jobsStoppingId,
    handleStopBackgroundJob,
    handleStopAllBackgroundJobs,
  }
}
