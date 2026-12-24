import { create } from 'zustand'
import {
  MAX_QUEUED_TURN_MESSAGES,
  TURN_MESSAGE_STATUS,
  normalizeTurnMessageAttachments,
  normalizeTurnMessageText,
} from '../../common/chat/turn-user-message.mjs'
import { toTurnMessageQueueSnapshot } from '../../common/chat/turn-message-queue-snapshot.mjs'

// Messages the user sends while a turn runs, per thread.
// queued: wait for the running turn to end; each one then starts its own turn, in order.
// inTurn: handed to the running turn; it reads them at its next step. Any it never read
//   go back to the front of the queue when the turn ends.
// paused: the last turn was stopped, failed, asked a question, or ended while the thread
//   was not open, so the queue waits for the user instead of sending on its own.
// flushSeq: bumped when the queue may send its next message.
// Queues are saved in the profile so they survive a restart; see connectTurnMessageQueueStorage.

function normalizeId(value) {
  return String(value ?? '').trim()
}

function emptyThread() {
  return { queued: [], inTurn: [], paused: false, pausedReason: '', flushSeq: 0 }
}

function readThread(state, threadId) {
  return state.threads[threadId] || emptyThread()
}

function writeThread(state, threadId, patch) {
  return { threads: { ...state.threads, [threadId]: { ...readThread(state, threadId), ...patch } } }
}

function newMessageId() {
  try {
    return crypto.randomUUID()
  } catch {
    return `turn-message-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  }
}

// Saved messages from a previous run. After a restart every saved queue waits for the user:
// the turn it was waiting for did not finish, so nothing is sent on its own. Messages the
// turn never read come first.
export function restoreQueuedThreads(saved = {}) {
  const threads = {}
  for (const [threadId, thread] of Object.entries(toTurnMessageQueueSnapshot(saved))) {
    const returned = thread.inTurn.map((item) => ({ ...item, returned: true }))
    const keepReason = thread.paused && thread.pausedReason
    threads[threadId] = { ...emptyThread(), queued: [...returned, ...thread.queued], paused: true, pausedReason: keepReason || 'restart' }
  }
  return threads
}

// Restored threads go in front of anything queued since the app opened; ids already
// present are not added twice.
function mergeRestoredThreads(current = {}, restored = {}) {
  const threads = { ...current }
  for (const [threadId, thread] of Object.entries(restored)) {
    const existing = current[threadId]
    if (!existing) { threads[threadId] = thread; continue }
    const ids = new Set([...existing.queued, ...existing.inTurn].map((item) => item.id))
    threads[threadId] = {
      ...existing,
      queued: [...thread.queued.filter((item) => !ids.has(item.id)), ...existing.queued],
      paused: true,
      pausedReason: existing.paused ? existing.pausedReason : thread.pausedReason,
    }
  }
  return threads
}

const useTurnMessageQueueStore = create((set, get) => ({
  threads: {},

  getThread: (threadId) => readThread(get(), normalizeId(threadId)),

  // Returns the queued entry, or null when empty or the queue is full. A message taken back
  // from a turn (returned) already held a place, so it always fits.
  enqueue: (threadId, { id = '', text = '', attachments = [], returned = false } = {}) => {
    const key = normalizeId(threadId)
    const body = normalizeTurnMessageText(text)
    const normalizedAttachments = normalizeTurnMessageAttachments(attachments)
    if (!key || (!body && normalizedAttachments.length === 0)) return null
    const thread = readThread(get(), key)
    if (!returned && thread.queued.length >= MAX_QUEUED_TURN_MESSAGES) return null
    const entry = {
      id: normalizeId(id) || newMessageId(),
      text: body,
      ...(normalizedAttachments.length > 0 ? { attachments: normalizedAttachments } : {}),
      createdAt: Date.now(),
    }
    set((s) => writeThread(s, key, { queued: [...readThread(s, key).queued, entry] }))
    return entry
  },

  removeQueued: (threadId, id) => {
    const key = normalizeId(threadId)
    const entryId = normalizeId(id)
    const entry = readThread(get(), key).queued.find((item) => item.id === entryId) || null
    if (!entry) return null
    set((s) => writeThread(s, key, { queued: readThread(s, key).queued.filter((item) => item.id !== entryId) }))
    return entry
  },

  trackInTurn: (threadId, { id = '', text = '', attachments = [], status = 'sending' } = {}) => {
    const key = normalizeId(threadId)
    const entryId = normalizeId(id)
    if (!key || !entryId) return
    const normalizedAttachments = normalizeTurnMessageAttachments(attachments)
    set((s) => {
      const thread = readThread(s, key)
      const others = thread.inTurn.filter((item) => item.id !== entryId)
      return writeThread(s, key, {
        inTurn: [...others, {
          id: entryId,
          text: normalizeTurnMessageText(text),
          ...(normalizedAttachments.length > 0 ? { attachments: normalizedAttachments } : {}),
          status,
        }],
      })
    })
  },

  setInTurnStatus: (threadId, id, status) => {
    const key = normalizeId(threadId)
    const entryId = normalizeId(id)
    set((s) => {
      const thread = readThread(s, key)
      if (!thread.inTurn.some((item) => item.id === entryId)) return {}
      return writeThread(s, key, {
        inTurn: thread.inTurn.map((item) => (item.id === entryId ? { ...item, status } : item)),
      })
    })
  },

  dropInTurn: (threadId, id) => {
    const key = normalizeId(threadId)
    const entryId = normalizeId(id)
    set((s) => writeThread(s, key, { inTurn: readThread(s, key).inTurn.filter((item) => item.id !== entryId) }))
  },

  // The turn read the message: it is part of the turn now, wherever it was waiting.
  markConsumed: (threadId, id) => {
    const key = normalizeId(threadId)
    const entryId = normalizeId(id)
    if (!key || !entryId) return
    set((s) => {
      const thread = readThread(s, key)
      return writeThread(s, key, {
        inTurn: thread.inTurn.filter((item) => item.id !== entryId),
        queued: thread.queued.filter((item) => item.id !== entryId),
      })
    })
  },

  // The window reloaded while this thread's turn ran on: the messages the turn has not read are
  // shown as sent to it again (the restored queue had returned them), and the queue waits for the
  // turn as before, instead of for the user.
  reattachInTurn: (threadId, messages = []) => {
    const key = normalizeId(threadId)
    if (!key) return
    const unread = (Array.isArray(messages) ? messages : [])
      .map((message) => {
        const attachments = normalizeTurnMessageAttachments(message?.attachments)
        return {
          id: normalizeId(message?.clientMessageId),
          text: normalizeTurnMessageText(message?.text),
          ...(attachments.length > 0 ? { attachments } : {}),
        }
      })
      .filter((message) => message.id && (message.text || (message.attachments?.length || 0) > 0))
    set((s) => {
      const thread = readThread(s, key)
      const ids = new Set(unread.map((message) => message.id))
      const shown = new Set(thread.inTurn.map((message) => message.id))
      return writeThread(s, key, {
        inTurn: [...thread.inTurn, ...unread.filter((message) => !shown.has(message.id)).map((message) => ({ ...message, status: TURN_MESSAGE_STATUS.pending }))],
        queued: thread.queued.filter((message) => !ids.has(message.id)),
        ...(thread.pausedReason === 'restart' ? { paused: false, pausedReason: '' } : {}),
      })
    })
  },

  // outcome: completed | stopped | failed | question | away
  turnEnded: (threadId, { outcome = 'completed' } = {}) => {
    const key = normalizeId(threadId)
    if (!key) return
    set((s) => {
      const thread = readThread(s, key)
      const unread = thread.inTurn.map((item) => ({
        id: item.id,
        text: item.text,
        ...(Array.isArray(item.attachments) && item.attachments.length > 0 ? { attachments: item.attachments } : {}),
        createdAt: Date.now(),
        returned: true,
      }))
      if (unread.length === 0 && thread.queued.length === 0) return writeThread(s, key, { inTurn: [], paused: false, pausedReason: '' })
      // A paused queue stays paused until the user sends from it. A question pause ends
      // with the turn that follows it (the answer): that turn's own outcome decides.
      const answered = thread.paused && thread.pausedReason === 'question' && outcome !== 'question'
      const keepPause = thread.paused && !answered
      const paused = keepPause || outcome !== 'completed'
      return writeThread(s, key, {
        inTurn: [],
        queued: [...unread, ...thread.queued],
        paused,
        pausedReason: keepPause ? thread.pausedReason : (paused ? outcome : ''),
        flushSeq: paused ? thread.flushSeq : thread.flushSeq + 1,
      })
    })
  },

  // flush: false when the caller starts the next turn itself; the queue then continues
  // after that turn completes.
  resume: (threadId, { flush = true } = {}) => {
    const key = normalizeId(threadId)
    if (!key) return
    set((s) => {
      const thread = readThread(s, key)
      return writeThread(s, key, { paused: false, pausedReason: '', flushSeq: flush ? thread.flushSeq + 1 : thread.flushSeq })
    })
  },

  // The thread was deleted: its waiting messages go with it.
  forgetThread: (threadId) => {
    const key = normalizeId(threadId)
    if (!key || !get().threads[key]) return
    set((s) => {
      const threads = { ...s.threads }
      delete threads[key]
      return { threads }
    })
  },
}))

// Loads the saved queue once, then saves every change through main, which writes it to the
// profile at once (a crash keeps it). Nothing is saved before the load, so an early change
// cannot replace the saved queue.
export function connectTurnMessageQueueStorage({ load, save } = {}) {
  if (typeof load !== 'function' || typeof save !== 'function') return () => {}
  let lastSaved = ''
  let unsubscribe = () => {}
  let stopped = false
  const saveNow = (threads) => {
    const snapshot = toTurnMessageQueueSnapshot(threads)
    const serialized = JSON.stringify(snapshot)
    if (serialized === lastSaved) return
    lastSaved = serialized
    const failed = () => { if (lastSaved === serialized) lastSaved = '' }
    try {
      Promise.resolve(save({ threads: snapshot }))
        .then((result) => { if (result?.saved === false) failed() }, failed)
    } catch { failed() }
  }
  const ready = Promise.resolve()
    .then(() => load())
    .catch(() => null)
    .then((result) => {
      if (stopped) return
      const restored = restoreQueuedThreads(result?.threads)
      lastSaved = JSON.stringify(toTurnMessageQueueSnapshot(result?.threads))
      if (Object.keys(restored).length > 0) {
        useTurnMessageQueueStore.setState((s) => ({ threads: mergeRestoredThreads(s.threads, restored) }))
      }
      saveNow(useTurnMessageQueueStore.getState().threads)
      unsubscribe = useTurnMessageQueueStore.subscribe((next, previous) => {
        if (next.threads !== previous.threads) saveNow(next.threads)
      })
    })
  const disconnect = () => { stopped = true; unsubscribe() }
  disconnect.ready = ready
  return disconnect
}

let storageReady = Promise.resolve()
if (typeof window !== 'undefined' && window.addom?.chat?.loadTurnMessageQueue) {
  storageReady = connectTurnMessageQueueStorage({
    load: () => window.addom.chat.loadTurnMessageQueue(),
    save: (payload) => window.addom.chat.saveTurnMessageQueue(payload),
  }).ready
}

// Resolves once the saved queue has loaded (at once when there is none to load).
export function turnMessageQueueReady() {
  return storageReady
}

export default useTurnMessageQueueStore
