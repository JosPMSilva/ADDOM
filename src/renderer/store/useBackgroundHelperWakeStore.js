import { create } from 'zustand'

// Whether a thread owes its main agent a turn because background helpers finished.
// pending: finished helpers no turn has read yet. inFlight: the ones the open turn took; if that
//   turn does not complete they are pending again.
// pendingCommands: the text of each finished command, so a paused notice can name it.
// hold: why ADDOM will not start that turn itself. It is the last turn's outcome when that was not
//   a plain completion, so a helper that finishes after the turn ended is held too.
// openTurnId: the turn in progress. ADDOM waits for its end event, which is what sets the hold.
// autoTurns: automatic turns in a row. Any other turn resets it.
// running: helpers still working on this thread, as the main process reports them.

export const MAX_AUTOMATIC_HELPER_TURNS = 3

const emptyThread = () => ({ pending: [], inFlight: [], pendingKinds: {}, pendingCommands: {}, hold: '', autoTurns: 0, waking: false, openTurnId: '', running: 0, runningCommands: 0 })
const clean = value => String(value ?? '').trim()

function pruneKinds(kinds = {}, keepIds = []) {
  const keep = new Set(keepIds)
  return Object.fromEntries(Object.entries(kinds || {}).filter(([id]) => keep.has(id)))
}

const useBackgroundHelperWakeStore = create((set, get) => {
  const patch = (threadId, update) => set((state) => {
    const key = clean(threadId)
    if (!key) return {}
    const thread = state.threads[key] || emptyThread()
    return { threads: { ...state.threads, [key]: { ...thread, ...update(thread) } } }
  })
  return {
    threads: {},
    getThread: threadId => get().threads[clean(threadId)] || emptyThread(),

    setRunning: (threadId, count) => patch(threadId, () => ({ running: Math.max(0, Number(count) || 0) })),

    setRunningCommands: (threadId, count) => patch(threadId, () => ({ runningCommands: Math.max(0, Number(count) || 0) })),

    // The user stopped the helpers or wake commands themselves: what they leave waits for the user.
    helpersStopped: threadId => patch(threadId, () => ({ hold: 'helpers_stopped' })),
    commandsStopped: threadId => patch(threadId, () => ({ hold: 'commands_stopped' })),

    helperFinished: (threadId, id, kind = 'helper') => patch(threadId, thread => (
      thread.pending.includes(id) || thread.inFlight.includes(id)
        ? {}
        : { pending: [...thread.pending, id], pendingKinds: { ...(thread.pendingKinds || {}), [id]: kind === 'agent_message' ? 'agent_message' : 'helper' } })),

    // Results that were already waiting when ADDOM last closed: the user decides when to use them.
    helperRestored: (threadId, id) => { get().helperFinished(threadId, id); patch(threadId, thread => ({ hold: thread.hold || 'restored' })) },

    commandFinished: (threadId, id, command = '') => patch(threadId, thread => (
      thread.pending.includes(id) || thread.inFlight.includes(id)
        ? {}
        : { pending: [...thread.pending, id], pendingKinds: { ...(thread.pendingKinds || {}), [id]: 'command' },
          pendingCommands: { ...(thread.pendingCommands || {}), [id]: clean(command) } })),

    // The open turn read this notice at one of its steps.
    helperDelivered: (threadId, id, kind = 'helper') => patch(threadId, thread => ({
      pending: thread.pending.filter(entry => entry !== id),
      inFlight: thread.inFlight.includes(id) ? thread.inFlight : [...thread.inFlight, id],
      pendingKinds: { ...(thread.pendingKinds || {}), [id]: kind === 'agent_message' ? 'agent_message' : 'helper' },
    })),

    commandDelivered: (threadId, id, command = '') => patch(threadId, thread => ({
      pending: thread.pending.filter(entry => entry !== id),
      inFlight: thread.inFlight.includes(id) ? thread.inFlight : [...thread.inFlight, id],
      pendingKinds: { ...(thread.pendingKinds || {}), [id]: 'command' },
      pendingCommands: { ...(thread.pendingCommands || {}), [id]: clean(command) || thread.pendingCommands?.[id] || '' },
    })),

    markWaking: threadId => patch(threadId, thread => ({ waking: true, autoTurns: thread.autoTurns + 1, releasedByUser: false })),

    // The app could not start the turn (no route, a missing folder). It waits for the user.
    wakeNotStarted: threadId => patch(threadId, thread => ({ waking: false, autoTurns: Math.max(0, thread.autoTurns - 1), hold: 'blocked' })),

    // A turn's history holds every notice that arrived before it started.
    turnStarted: (threadId, turnId = '') => patch(threadId, thread => ({
      pending: [], inFlight: [...new Set([...thread.inFlight, ...thread.pending])], hold: '',
      waking: false, openTurnId: clean(turnId) || 'open', autoTurns: thread.waking ? thread.autoTurns : 0,
    })),

    // A turn that fails before it starts has no open turn, and still ends here.
    turnEnded: (threadId, outcome = 'completed', turnId = '') => patch(threadId, (thread) => {
      const id = clean(turnId)
      if (id && thread.openTurnId && thread.openTurnId !== 'open' && thread.openTurnId !== id) return {}
      const closed = { waking: false, openTurnId: '' }
      // 'away' is a turn that completed while its thread was not open: it read its notices.
      if (outcome === 'completed' || outcome === 'away') {
        return { ...closed, inFlight: [], pendingKinds: pruneKinds(thread.pendingKinds, thread.pending),
          pendingCommands: pruneKinds(thread.pendingCommands, thread.pending), hold: outcome === 'away' ? 'away' : '' }
      }
      const nextPending = [...new Set([...thread.inFlight, ...thread.pending])]
      return { ...closed, pending: nextPending, inFlight: [], pendingKinds: pruneKinds(thread.pendingKinds, nextPending),
        pendingCommands: pruneKinds(thread.pendingCommands, nextPending), hold: outcome }
    }),

    holdForLimit: threadId => patch(threadId, () => ({ hold: 'limit' })),

    // The thread is open again: what finished while it was closed may go on, within the limit.
    threadOpened: threadId => patch(threadId, thread => (thread.hold === 'away' ? { hold: '' } : {})),

    // The user takes the waiting results, or changed the model after a failed turn.
    // byUser: the user's button on the paused notice, so the turn it lets start is theirs.
    release: (threadId, { byUser = false } = {}) => patch(threadId, () => ({ hold: '', autoTurns: 0, releasedByUser: byUser === true })),

    forgetThread: threadId => set((state) => {
      const key = clean(threadId)
      if (!state.threads[key]) return {}
      const threads = { ...state.threads }
      delete threads[key]
      return { threads }
    }),
  }
})

/** Whether ADDOM may start the wake turn now, and whether the limit has just been reached. */
export function decideHelperWake({ thread = emptyThread(), isStreaming = false, queueBusy = false, waitingOnUser = false } = {}) {
  const idle = !isStreaming && !queueBusy && !waitingOnUser && !thread.waking && !thread.openTurnId
  if (!thread.pending.length || !idle || thread.hold) return { wake: false, holdForLimit: false }
  // While delegated agents are still running on an idle thread, wait until all finish so a
  // multi-agent batch wakes once with every result instead of burning one auto-turn per agent.
  // Live agent messages and completed background commands still wake immediately.
  if (thread.running > 0) {
    const kinds = thread.pendingKinds || {}
    const urgent = thread.pending.some((id) => kinds[id] === 'agent_message' || kinds[id] === 'command')
    if (!urgent) return { wake: false, holdForLimit: false }
  }
  if (thread.autoTurns >= MAX_AUTOMATIC_HELPER_TURNS) return { wake: false, holdForLimit: true }
  return { wake: true, holdForLimit: false }
}

export default useBackgroundHelperWakeStore
