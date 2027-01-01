import crypto from 'node:crypto'
import { beginAutomationTurn } from './automation-turns.mjs'
import { readRunOutcome } from './automation-outcome.mjs'
import { localDateKey } from '../../common/automations/automation-schedule.mjs'

const MINUTE_MS = 60 * 1000
export const CHECK_EVERY_MS = 30 * 1000
const WATCH_EVERY_MS = 5 * 1000
const WAIT_LIMIT_MS = 60 * MINUTE_MS
// Stops an unanswered card just before the card itself gives up and the agent works on without it.
const APPROVAL_MARGIN_MS = WATCH_EVERY_MS * 2
const STOP_GRACE_MS = 20 * 1000

const unattendedNote = (name, dueAt) => `[Started by the automation "${name}", due ${new Date(dueAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}. `
  + 'Nobody may be at the computer. Finish in this turn: do not leave work running or ask a question unless you cannot go on without the answer. Automation runs have no helper agents; that is not the user\'s setting. To tell the user this run found something, use the automations tool with worth_a_look.]'

/**
 * Starts due automations, one at a time, watches the running one and records how it ended.
 *
 * `turns` is how it reaches the chat: { ready(), keysLocked(providerId), isBusy(path), projectPath(id), createThread(value),
 * saveMode(threadId, mode), start(payload), cancel(threadId, turnId, ending), settle(threadId, turnId), openApprovals(threadId),
 * events(threadId, turnId), chatExists(threadId) }.
 */
export function createAutomationRunner({
  store, turns, dailyLimitMs = () => 2 * 60 * MINUTE_MS, onEnded = () => {}, onMissed = () => {}, onChange = () => {}, now = Date.now,
} = {}) {
  let current = null
  let closing = false
  let checking = null
  let checkTimer = null
  let watchTimer = null
  // Since when a waiting run could not start, and why at the last look. Its turn in the queue does not count.
  const heldBack = new Map()

  // Everything due is written down first, also while a run is open, so nothing depends on this window of time.
  function claimDue() {
    for (const automation of store.listAutomations()) {
      if (automation.status !== 'active') continue
      const { run, missed } = store.claimDueRun(automation.id, now())
      if (missed && !run && automation.schedule.kind === 'once') onMissed({ automation, run: missed })
      if (run || missed) onChange()
    }
  }

  async function startNext() {
    if (current || closing || !turns.ready()) return
    for (const run of store.listWaitingRuns()) {
      const automation = store.getAutomation(run.automationId)
      const skip = (reason) => {
        heldBack.delete(run.id)
        const skipped = store.skipRun(run.id, reason, { now: now() })
        // It has no other time to run at.
        if (skipped && !run.manual && reason !== 'paused' && automation.schedule.kind === 'once') onMissed({ automation, run: skipped })
        onChange()
      }
      if (automation.status === 'paused' && !run.manual) { skip('paused'); continue }
      if (store.workedOn(localDateKey(now())) >= dailyLimitMs()) { skip('daily_limit'); continue }
      const held = heldBack.get(run.id)
      if (held && now() - held.since > WAIT_LIMIT_MS) { skip(held.reason); continue }
      const reason = turns.keysLocked(automation.providerId) ? 'keys_locked' : await turns.isBusy(turns.projectPath(automation.projectId)) ? 'waited_too_long' : ''
      if (reason) {
        heldBack.set(run.id, { since: held?.since ?? now(), reason })
        continue
      }
      if (closing || current || store.getRun(run.id)?.status !== 'waiting') return
      const latest = store.getAutomation(run.automationId)
      if (latest) { heldBack.delete(run.id); return void begin(latest, run) }
    }
  }

  function begin(automation, run) {
    const startedAt = now()
    const threadId = turns.createThread(automation)
    const turnId = `user_${startedAt}_${crypto.randomUUID().slice(0, 8)}`
    const job = { runId: run.id, automationId: automation.id, threadId, turnId, activeMs: 0, seenAt: startedAt, limitMs: automation.stopAfterMinutes * MINUTE_MS, ending: null }
    turns.saveMode(threadId, automation.permissionMode)
    store.startRun(run.id, { threadId, turnId, now: startedAt })
    current = job
    const release = beginAutomationTurn(threadId, {
      turnId, automationId: automation.id, runId: run.id, name: automation.name, dueAt: run.dueAt, startedAt,
      providerId: automation.providerId, effort: automation.effort,
      onNeedsYou: (reason) => stopCurrent('needs_you', reason),
    })
    watchTimer = setInterval(watch, WATCH_EVERY_MS)
    onChange()
    job.done = (async () => {
      const turn = Promise.resolve().then(() => turns.start({
        providerId: automation.providerId, model: automation.model, mode: 'execute', turnOptions: {},
        projectId: automation.projectId, projectFolder: turns.projectPath(automation.projectId), threadId, turnId,
        assistantMessageId: `assistant_${startedAt}_${crypto.randomUUID().slice(0, 8)}`,
        currentUserMessage: automation.prompt,
        messages: [{ role: 'user', content: `${automation.prompt}\n\n${unattendedNote(automation.name, run.dueAt)}`, addomHistory: { turnId } }],
      })).catch((error) => { job.error = error })
      const stuck = new Promise((resolve) => { job.giveUp = resolve })
      await Promise.race([turn, stuck])
      clearInterval(watchTimer)
      // Whatever goes wrong while recording the end, the next automation must be able to start.
      try {
        count()
        close(job, { settled: await settle(job) })
      } catch (error) {
        warn('recording the end of a run failed', error)
      } finally {
        release()
        if (current === job) current = null
        if (!closing) void check()
      }
    })()
  }

  const warn = (what, error) => console.warn(`[automations] ${what}:`, String(error?.message || error))

  async function settle(job) {
    try { return (await turns.settle(job.threadId, job.turnId))?.ok !== false } catch { return false }
  }

  // Time only counts while ADDOM really watched: not asleep, and not while a card waits for the user.
  function count() {
    const job = current
    const at = now()
    const step = Math.min(Math.max(0, at - job.seenAt), WATCH_EVERY_MS * 3)
    job.seenAt = at
    const waiting = turns.openApprovals(job.threadId)
    if (waiting.length === 0) {
      job.activeMs += step
      store.addWorked(localDateKey(at), step)
    }
    return waiting
  }

  function watch() {
    if (!current || current.ending) return
    let waiting
    try { waiting = count() } catch (error) { return warn('watching a run failed', error) }
    if (waiting.some((approval) => Number(approval.expiresAt) - now() <= APPROVAL_MARGIN_MS)) stopCurrent('needs_you', 'approval')
    else if (current.activeMs >= current.limitMs) stopCurrent('stopped', 'time_limit')
    else if (store.workedOn(localDateKey(now())) >= dailyLimitMs()) stopCurrent('stopped', 'daily_limit')
  }

  function stopCurrent(status, reason) {
    const job = current
    if (!job || job.ending) return job?.done
    job.ending = { status, reason }
    void Promise.resolve(turns.cancel(job.threadId, job.turnId, job.ending)).catch(() => {})
    setTimeout(() => job.giveUp?.(), STOP_GRACE_MS).unref?.()
    return job.done
  }

  function close(job, { settled }) {
    const read = turns.chatExists(job.threadId) ? readRunOutcome(turns.events(job.threadId, job.turnId), job.turnId)
      : { status: 'stopped', reason: 'chat_deleted', detail: '' }
    const outcome = job.ending
      ? { ...read, countsAsFailure: true, ...job.ending }
      : job.error ? { status: 'failed', reason: 'error', detail: String(job.error?.message || job.error).slice(0, 300) } : read
    if (outcome.status === 'finished' && !settled) outcome.reason = 'left_running'
    current = null
    const automation = store.getAutomation(job.automationId)
    if (automation) {
      const { run, paused } = store.finishRun(job.runId, { ...outcome, activeMs: job.activeMs, now: now() })
      onEnded({ automation: store.getAutomation(job.automationId), run, paused })
    }
    onChange()
  }

  // One check at a time; a call during one waits for the next round instead of overlapping it.
  function check() {
    if (closing) return Promise.resolve()
    checking ||= (async () => { claimDue(); await startNext() })()
      .catch((error) => warn('check failed', error))
      .finally(() => { checking = null })
    return checking
  }

  return {
    start() {
      store.closeLeftoverRuns(now())
      checkTimer = setInterval(() => { void check() }, CHECK_EVERY_MS)
      return check()
    },
    check,
    current: () => (current ? { runId: current.runId, automationId: current.automationId, threadId: current.threadId } : null),
    runNow(automationId) {
      const run = store.claimManualRun(automationId, now())
      onChange()
      void check()
      return run
    },
    async stop(automationId, reason = 'user') {
      for (const run of store.listWaitingRuns()) if (run.automationId === automationId) store.finishRun(run.id, { status: 'stopped', reason, now: now() })
      if (current?.automationId === automationId) await stopCurrent('stopped', reason)
      onChange()
    },
    async close() {
      closing = true
      clearInterval(checkTimer)
      if (current) {
        const job = current
        const stopped = stopCurrent('stopped', 'app_closed')
        // Its commands stop at once: a turn that is slow to end must not leave them for ADDOM to keep running.
        await settle(job)
        await stopped
      }
      store.closeLeftoverRuns(now())
    },
  }
}
