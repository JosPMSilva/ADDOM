import { resolveApprovalThreadTitle } from './approval-attention-model.mjs'

// A queued message or a finished command can start the next turn at once. The thread is not done
// then, so the end waits this long before it is announced.
export const TURN_END_SETTLE_MS = 1500

const text = (value) => String(value ?? '').trim()

/** What a turn's end asks of the user, or '' when there is nothing to tell (they stopped it). */
export function turnEndKind(payload = {}) {
  if (text(payload.state).toLowerCase() !== 'completed') return ''
  if (text(payload.stopReason).toLowerCase() === 'question_user') return 'question'
  return text(payload.status).toLowerCase() === 'error' ? 'failed' : 'finished'
}

const TITLES = {
  finished: ['core:turnEndNotification.finished', 'ADDOM finished'],
  failed: ['core:turnEndNotification.failed', 'ADDOM stopped with an error'],
  question: ['core:turnEndNotification.question', 'ADDOM has a question for you'],
}

/**
 * Tells the user, through a system notification, that a turn ended while the window was in the
 * background. The click opens the thread; reading the thread takes the notification away.
 */
export function createTurnEndNotifications({
  needsAttention, isEnabled = () => true, hasOwnNotice = () => false, notify, dismiss, openThread, translate,
  setTimer = (run, ms) => setTimeout(run, ms), clearTimer = (timer) => clearTimeout(timer),
}) {
  // A thread leaves the list when the user opens another project, so its name is kept from before.
  const known = new Map()
  const waiting = new Map()
  const shown = new Map()
  const idFor = (threadId) => `turn-end:${threadId}`

  function drop(threadId) {
    clearTimer(waiting.get(threadId))
    waiting.delete(threadId)
    if (shown.delete(threadId)) dismiss(idFor(threadId))
  }
  function announce(threadId, kind, turnId) {
    waiting.delete(threadId)
    if (hasOwnNotice(threadId, turnId)) return
    // The switch in Settings silences ends, not questions: a question waits for the user.
    if (!needsAttention() || (kind !== 'question' && !isEnabled())) return
    const thread = known.get(threadId)
    const [key, defaultValue] = TITLES[kind]
    shown.set(threadId, { threadId, threadProjectId: text(thread?.projectId) })
    notify({
      id: idFor(threadId),
      title: translate(key, { defaultValue }),
      body: resolveApprovalThreadTitle(thread ? [thread] : [], { threadId }, translate),
    })
  }

  return {
    setThreads(threads) {
      for (const thread of Array.isArray(threads) ? threads : []) {
        const id = text(thread?.id)
        if (id) known.set(id, { id, title: thread.title, projectId: thread.projectId })
      }
    },
    onTurnState(payload = {}) {
      const threadId = text(payload.threadId)
      if (!threadId) return
      const kind = turnEndKind(payload)
      // A new turn, or a stop, makes an earlier end old news.
      if (['started', 'cancelled'].includes(text(payload.state).toLowerCase())) drop(threadId)
      if (!kind) return
      clearTimer(waiting.get(threadId))
      waiting.set(threadId, setTimer(() => announce(threadId, kind, text(payload.turnId)), TURN_END_SETTLE_MS))
    },
    onClick(id) {
      const target = [...shown.values()].find((entry) => idFor(entry.threadId) === id)
      if (!target) return
      shown.delete(target.threadId)
      openThread(target)
    },
    onThreadRead(threadId) { if (shown.has(threadId)) drop(threadId) },
    dispose() {
      for (const timer of waiting.values()) clearTimer(timer)
      waiting.clear()
    },
  }
}
