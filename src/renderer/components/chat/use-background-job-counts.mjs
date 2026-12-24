import { useEffect, useState } from 'react'
import { subscribeBackgroundJobs } from './background-jobs-poller.js'
import { countActiveBackgroundJobs, selectBackgroundJobs } from './background-job-state.mjs'

const NO_COUNTS = Object.freeze({ total: 0, running: 0, latestCommand: '' })

// How many jobs there are and how many still run, for every thread or only the given one. The
// counts come from the shared jobs poll; a poll that leaves them unchanged does not re-render.
export function useBackgroundJobCounts(threadId) {
  const [counts, setCounts] = useState(NO_COUNTS)
  useEffect(() => subscribeBackgroundJobs((next) => {
    const all = Array.isArray(next?.jobs) ? next.jobs : []
    const jobs = threadId === undefined ? all : selectBackgroundJobs(all, { scope: 'thread', threadId })
    const total = jobs.length
    const running = countActiveBackgroundJobs(jobs)
    // The first row is the newest running job, else the newest finished one.
    const latest = selectBackgroundJobs(jobs, { scope: 'all' })[0]
    const latestCommand = String(latest?.command || '').trim()
    setCounts((current) => (
      current.total === total && current.running === running && current.latestCommand === latestCommand
        ? current
        : { total, running, latestCommand }
    ))
  }), [threadId])
  return counts
}
