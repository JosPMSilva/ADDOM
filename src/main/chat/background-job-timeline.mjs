import { onBackgroundJobNotice, onWakeBackgroundCommandsChange } from '../tools/command-tools-background.mjs'
import { createCanonicalRootEventWriter } from './canonical-root-event-writer.mjs'
import { formatBackgroundJobNotices, setBackgroundJobDeliveryNotifier } from './background-job-notices.mjs'

const RUNNING_COMMANDS_CHANNEL = 'chat:background-commands-running'

// Persistence is independent of model delivery: jobs can end while the thread is idle.
export function registerBackgroundJobTimeline({
  subscribe = onBackgroundJobNotice,
  subscribeRunning = onWakeBackgroundCommandsChange,
  createWriter = createCanonicalRootEventWriter,
  send = () => {},
  onError = () => {},
} = {}) {
  setBackgroundJobDeliveryNotifier((threadId, notices = []) => {
    for (const notice of notices) {
      if (notice?.wakeOnExit !== true) continue
      send('chat:background-job-ended', {
        threadId,
        notice: { ...notice, outputTail: undefined, delivered: true },
      })
    }
  })
  const unEnded = subscribe((threadId, notice) => {
    if (!threadId || !notice?.id) return
    const content = formatBackgroundJobNotices([notice])
    const payload = { threadId, notice, content }
    try {
      createWriter({ threadId, turnId: `job-end:${notice.id}`, send }).commitAndProject('background_job_ended', {
        role: 'system', content,
        canonicalEventId: `background-job-ended:${notice.id}`,
        meta: { ...payload, emittedAt: notice.stoppedAt },
      }, { channel: 'chat:background-job-ended', payload })
    } catch (error) { onError(error) }
  })
  const unRunning = subscribeRunning((threadId, count) => {
    if (!threadId) return
    send(RUNNING_COMMANDS_CHANNEL, { threadId, count })
  })
  return () => {
    setBackgroundJobDeliveryNotifier(null)
    unEnded?.()
    unRunning?.()
  }
}
