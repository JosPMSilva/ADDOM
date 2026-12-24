import {
  MAX_QUEUED_TURN_MESSAGES,
  MAX_TURN_MESSAGE_CHARS,
  TURN_MESSAGE_STATUS,
  buildTurnMessageAttachmentParts,
  formatTurnUserMessagePartsForModel,
  normalizeTurnMessageAttachments,
  normalizeTurnMessageText,
  summarizeTurnMessageAttachments,
} from '../../common/chat/turn-user-message.mjs'
import { buildPersistedUserContentParts } from './chat-attachment-parts.mjs'
import { preparePdfParts } from './pdf-input.mjs'

// Per-run inbox for messages the user sends while the turn runs. The ADDOM loop drains it
// before each model step that follows tool results; a provider runtime that takes input
// mid-turn (the OpenAI account runtime) registers a live delivery instead.

function normalizeId(value) {
  return String(value ?? '').trim()
}

export function ensureTurnUserMessageInbox(run = null) {
  if (!run || typeof run !== 'object') return null
  if (!run.turnUserMessages) {
    run.turnUserMessages = {
      pending: [],
      closed: false,
      liveDelivery: null,
      deliveryBusy: false,
      deliveringMessage: null,
      onConsumed: null,
      waiters: new Set(),
    }
  } else if (!(run.turnUserMessages.waiters instanceof Set)) {
    run.turnUserMessages.waiters = new Set()
  }
  return run.turnUserMessages
}

function notifyTurnUserMessageWaiters(inbox, message) {
  if (!(inbox?.waiters instanceof Set) || inbox.waiters.size === 0) return
  for (const listener of [...inbox.waiters]) {
    try { listener(message) } catch { /* non-fatal waiter callback */ }
  }
}

export function subscribePendingTurnUserMessage(run = null, listener = null) {
  const inbox = ensureTurnUserMessageInbox(run)
  if (!inbox || typeof listener !== 'function') return () => {}
  inbox.waiters.add(listener)
  return () => { inbox.waiters.delete(listener) }
}

export function attachTurnUserMessageConsumer(run = null, onConsumed = null) {
  const inbox = ensureTurnUserMessageInbox(run)
  if (inbox) inbox.onConsumed = typeof onConsumed === 'function' ? onConsumed : null
  return inbox
}

// Returns a function that removes this delivery again, unless another one replaced it.
export function setTurnUserMessageLiveDelivery(run = null, deliver = null) {
  const inbox = ensureTurnUserMessageInbox(run)
  if (!inbox || typeof deliver !== 'function') return () => {}
  inbox.liveDelivery = deliver
  return () => {
    if (inbox.liveDelivery === deliver) inbox.liveDelivery = null
  }
}

function reportConsumed(inbox, message, delivery, extra = {}) {
  try {
    return inbox.onConsumed?.({ ...message, delivery, ...extra })
  } catch {
    // Presentation of a consumed message is non-fatal.
    return null
  }
}

function beginLiveDelivery(inbox) {
  inbox.deliveryBusy = true
  inbox.deliveryCompletion = new Promise((resolve) => { inbox.resolveDeliveryCompletion = resolve })
}

function finishLiveDelivery(inbox) {
  const resolve = inbox.resolveDeliveryCompletion
  inbox.deliveringMessage = null
  inbox.deliveryBusy = false
  inbox.deliveryCompletion = null
  inbox.resolveDeliveryCompletion = null
  resolve?.()
}

// Stop live delivery before waiting. The runtime's bounded steering RPC may acknowledge
// acceptance after its terminal notification; record that acceptance before the root
// turn emits its terminal event and the renderer returns unread messages to the queue.
export async function waitForTurnUserMessageDelivery(run = null) {
  await run?.turnUserMessages?.deliveryCompletion
}

export async function submitTurnUserMessage(run = null, { clientMessageId = '', text = '', attachments = [] } = {}) {
  const inbox = ensureTurnUserMessageInbox(run)
  const normalizedAttachments = normalizeTurnMessageAttachments(attachments)
  const message = {
    clientMessageId: normalizeId(clientMessageId),
    text: normalizeTurnMessageText(text),
    ...(normalizedAttachments.length > 0 ? { attachments: normalizedAttachments } : {}),
    receivedAt: Date.now(),
  }
  if (!inbox || !message.clientMessageId || (!message.text && normalizedAttachments.length === 0)) {
    return { status: TURN_MESSAGE_STATUS.notAccepted, reason: 'invalid' }
  }
  if (message.text.length > MAX_TURN_MESSAGE_CHARS) {
    return { status: TURN_MESSAGE_STATUS.notAccepted, reason: 'too_long' }
  }
  if (run.cancelled === true || inbox.closed) {
    return { status: TURN_MESSAGE_STATUS.notAccepted, reason: 'turn_ending' }
  }
  // Provider-owned live steering is text-only; messages with attachments queue for the next turn.
  if (inbox.liveDelivery && normalizedAttachments.length > 0) {
    return { status: TURN_MESSAGE_STATUS.notAccepted, reason: 'attachments_require_queue' }
  }
  // Earlier messages still waiting for the runtime go first.
  if (inbox.liveDelivery && inbox.pending.length === 0 && !inbox.deliveryBusy) {
    beginLiveDelivery(inbox)
    inbox.deliveringMessage = message
    try {
      await inbox.liveDelivery(message)
      reportConsumed(inbox, message, 'runtime')
      notifyTurnUserMessageWaiters(inbox, message)
      return { status: TURN_MESSAGE_STATUS.delivered }
    } catch (error) {
      return {
        status: TURN_MESSAGE_STATUS.notAccepted,
        reason: 'runtime_declined',
        detail: normalizeId(error?.message).slice(0, 300),
      }
    } finally {
      finishLiveDelivery(inbox)
      if (inbox.liveDelivery && !inbox.closed) void deliverPendingTurnUserMessages(run)
    }
  }
  if (inbox.pending.length >= MAX_QUEUED_TURN_MESSAGES) {
    return { status: TURN_MESSAGE_STATUS.notAccepted, reason: 'limit' }
  }
  inbox.pending.push(message)
  notifyTurnUserMessageWaiters(inbox, message)
  if (inbox.liveDelivery) void deliverPendingTurnUserMessages(run)
  return { status: TURN_MESSAGE_STATUS.pending }
}

// Hands messages that arrived before the live delivery existed to it, in order. A message
// the runtime declines stays pending and goes back to the queue when the turn ends.
export async function deliverPendingTurnUserMessages(run = null) {
  const inbox = run?.turnUserMessages
  if (!inbox?.liveDelivery || inbox.closed || inbox.deliveryBusy) return 0
  beginLiveDelivery(inbox)
  let delivered = 0
  try {
    while (inbox.pending.length > 0 && inbox.liveDelivery && !inbox.closed) {
      const message = inbox.pending[0]
      if (Array.isArray(message?.attachments) && message.attachments.length > 0) break
      inbox.deliveringMessage = message
      try {
        await inbox.liveDelivery(message)
      } catch {
        break
      }
      if (inbox.pending[0] === message) inbox.pending.shift()
      reportConsumed(inbox, message, 'runtime')
      delivered += 1
    }
  } finally {
    finishLiveDelivery(inbox)
  }
  return delivered
}

export function withdrawTurnUserMessage(run = null, clientMessageId = '') {
  const inbox = run?.turnUserMessages
  const id = normalizeId(clientMessageId)
  if (!inbox || !id) return false
  const index = inbox.pending.findIndex((entry) => entry.clientMessageId === id)
  if (index < 0) return false
  if (inbox.pending[index] === inbox.deliveringMessage) return false
  inbox.pending.splice(index, 1)
  return true
}

function roleOf(message) {
  return String(message?.role || '').trim()
}

// True when the history ends with tool results (a system note or the image carrier of a
// tool result may follow them).
export function endsWithToolResults(history = []) {
  const rows = history.filter((message) => roleOf(message) !== 'system')
  const last = rows[rows.length - 1]
  if (roleOf(last) === 'tool') return true
  return roleOf(last) === 'user' && roleOf(rows[rows.length - 2]) === 'tool'
}

// Whether the newest non-user row is a tool result, however many notices followed it.
export function followsToolResults(history = []) {
  const rows = history.filter((message) => roleOf(message) !== 'system' && roleOf(message) !== 'user')
  return roleOf(rows[rows.length - 1]) === 'tool'
}

// Appends pending messages to the history before the next model step. They go in only
// after tool results, so the turn's request and the cached prefix before it stay as sent.
export async function drainTurnUserMessagesIntoHistory(run = null, history = [], { round = 0, onError = null, ...options } = {}) {
  const inbox = run?.turnUserMessages
  if (!inbox || inbox.closed || inbox.pending.length === 0 || !Array.isArray(history)) return []
  if (!endsWithToolResults(history)) return []
  const messages = []
  for (const message of [...inbox.pending]) {
    if (inbox.pending[0] !== message) continue
    const parts = buildTurnMessageAttachmentParts(message.attachments)
    let attachmentParts = parts
    if (parts.length) {
      try {
        attachmentParts = await preparePdfParts(parts, {
          ...options, history: [...history, { role: 'user', content: message.text }],
        })
      } catch (error) {
        if (options.signal?.aborted || run?.cancelled === true || error?.name === 'AbortError') break
        if (inbox.pending[0] === message) inbox.pending.shift()
        try { onError?.({ message, error }) } catch { /* non-fatal error callback */ }
        continue
      }
    }
    if (inbox.pending[0] !== message) continue // Withdrawn during extraction.
    messages.push(inbox.pending.shift())
    const content = formatTurnUserMessagePartsForModel(message.text, attachmentParts)
    const requestContent = normalizeTurnMessageText(message.text) || summarizeTurnMessageAttachments(message.attachments)
    const entry = {
      role: 'user',
      content,
      addomHistory: {
        ...(run.turnId ? { turnId: run.turnId } : {}),
        requestContent,
        ...(attachmentParts.length > 0 ? { userContentParts: attachmentParts } : {}),
      },
    }
    history.push(entry)
    const recorded = reportConsumed(inbox, message, 'next_step', {
      round,
      ...(attachmentParts.length > 0 ? { userContentParts: attachmentParts } : {}),
    })
    // The timeline writer returns the stored event; its id ties this row to its record, so a
    // checkpoint that covers the record also covers the row.
    const sourceEventId = Number(recorded?.event?.eventId) || 0
    if (sourceEventId > 0) entry.addomHistory.sourceEventId = sourceEventId
  }
  return messages
}

// Called when the turn stops taking messages. Whatever is left was never read; the
// renderer moves it back to the queue.
export function closeTurnUserMessageInbox(run = null) {
  const inbox = run?.turnUserMessages
  if (!inbox) return []
  inbox.closed = true
  inbox.liveDelivery = null
  return inbox.pending.splice(0)
}

// Shows and records a message once the turn has taken it: the renderer places it in the
// turn's activity, and the timeline keeps it for reload and for later turns' history.
export function createTurnUserMessageConsumer({
  send = () => {},
  persistTimelineEvent = () => {},
  threadId = '',
  turnId = '',
} = {}) {
  return ({ clientMessageId = '', text = '', userContentParts = [], delivery = '', round = 0 } = {}) => {
    const emittedAt = Date.now()
    const parts = buildPersistedUserContentParts(Array.isArray(userContentParts) ? userContentParts.filter(Boolean) : [])
    const meta = {
      threadId,
      turnId,
      clientMessageId,
      delivery,
      round,
      emittedAt,
      ...(parts.length > 0 ? { userContentParts: parts } : {}),
    }
    send('chat:turn-user-message', { ...meta, text, ...(parts.length > 0 ? { attachments: parts } : {}) })
    return persistTimelineEvent('midturn_user_message', { role: 'user', content: text, meta, turn: turnId })
  }
}
