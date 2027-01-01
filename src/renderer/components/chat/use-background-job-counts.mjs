import { useEffect, useState } from 'react'
import { subscribeBackgroundJobs } from './background-jobs-poller.js'
import { countActiveBackgroundJobs, selectBackgroundJobs } from './background-job-state.mjs'

const NO_COUNTS = Object.freeze({ total: 0, running: 0 })

// How many jobs there are and how many still run, for every thread or only the given one. The
// counts come from the shared jobs poll; a poll that leaves them unchanged does not re-render.
export function useBackgroundJobCounts(threadId) {
  const [counts, setCounts] = useState(NO_COUNTS)
  useEffect(() => subscribeBackgroundJobs((next) => {
    const all = Array.isArray(next?.jobs) ? next.jobs : []
    const jobs = threadId === undefined ? all : selectBackgroundJobs(all, { scope: 'thread', threadId })
    const total = jobs.length
    const running = countActiveBackgroundJobs(jobs)
    setCounts((current) => (
      current.total === total && current.running === running
        ? current
        : { total, running }
    ))
  }), [threadId])
  return counts
}
