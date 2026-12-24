import {
  MAX_QUEUED_TURN_MESSAGES,
  MAX_TURN_MESSAGE_CHARS,
  TURN_MESSAGE_STATUS,
  normalizeTurnMessageText,
} from '../../common/chat/turn-user-message.mjs'

// Delivery enters a live session's inbox; consumption is acknowledged only once
// the loop places that message into the next model request's history.
export function createManagedAgentInbox({ input, entry, repository, messageBroker, onUserTurnMessageConsumed = null }) {
  let closed = false
  const consumedUserMessageIds = new Set()
  const receive = async message => { input.inbox.push(message) }

  function submitUserTurnMessage({ clientMessageId = '', text = '' } = {}) {
    const id = String(clientMessageId || '').trim()
    const body = normalizeTurnMessageText(text)
    if (!id || !body) return { status: TURN_MESSAGE_STATUS.notAccepted, reason: 'invalid' }
    if (body.length > MAX_TURN_MESSAGE_CHARS) return { status: TURN_MESSAGE_STATUS.notAccepted, reason: 'too_long' }
    if (closed) return { status: TURN_MESSAGE_STATUS.notAccepted, reason: 'turn_ending' }
    const pendingUserCount = input.inbox.filter(item => item?.kind === 'user_turn_message').length
    if (pendingUserCount >= MAX_QUEUED_TURN_MESSAGES) return { status: TURN_MESSAGE_STATUS.notAccepted, reason: 'queue_full' }
    input.inbox.push({
      kind: 'user_turn_message',
      clientMessageId: id,
      text: body,
      runId: entry.runId,
      targetNodeId: entry.nodeId,
      attemptId: entry.attemptId,
      receivedAt: Date.now(),
    })
    return { status: TURN_MESSAGE_STATUS.pending, clientMessageId: id }
  }

  function withdrawUserTurnMessage(clientMessageId = '') {
    const id = String(clientMessageId || '').trim()
    if (!id) return { withdrawn: false, reason: 'invalid' }
    const index = input.inbox.findIndex(item => item?.kind === 'user_turn_message' && item.clientMessageId === id)
    if (index >= 0) {
      const [removed] = input.inbox.splice(index, 1)
      return { withdrawn: true, text: removed.text }
    }
    if (consumedUserMessageIds.has(id)) return { withdrawn: false, reason: 'already_consumed' }
    return { withdrawn: false, reason: closed ? 'turn_ending' : 'not_found' }
  }

  function listPendingUserTurnMessages() {
    if (closed) return []
    return input.inbox
      .filter(item => item?.kind === 'user_turn_message')
      .map(item => ({
        id: item.clientMessageId,
        text: item.text,
        status: TURN_MESSAGE_STATUS.pending,
        createdAt: Number(item.receivedAt || 0),
      }))
  }

  function close() {
    closed = true
    const leftover = []
    for (let index = input.inbox.length - 1; index >= 0; index -= 1) {
      if (input.inbox[index]?.kind === 'user_turn_message') {
        leftover.unshift(input.inbox.splice(index, 1)[0])
      }
    }
    return leftover
  }

  function consumeAgentMessages() {
    const messages = input.inbox.splice(0).filter(message =>
      (!message.attemptId || message.attemptId === entry.attemptId)
      && (!message.runId || message.runId === entry.runId)
      && (!message.targetNodeId || message.targetNodeId === entry.nodeId))
    const seen = new Set(messages.map(message => message.messageId).filter(Boolean))
    // A message sent before this queued attempt acquired a session remains durable.
    // Deliver it to this attempt, never to a replacement or a later follow-up.
    const pending = repository.getRunGraph(entry.runId)?.transcript || []
    for (const segment of pending) {
      if (segment.kind !== 'agent_message_received' || segment.nodeId !== entry.nodeId
        || segment.attemptId !== entry.attemptId || segment.payload.deliveryState !== 'persisted'
        || seen.has(segment.payload.messageId)) continue
      const message = { text: segment.payload.text, messageId: segment.payload.messageId,
        runId: entry.runId, targetNodeId: entry.nodeId, attemptId: entry.attemptId }
      messageBroker.recordDelivery({ ...message, deliveryState: 'delivered' })
      messages.push(message)
      seen.add(message.messageId)
    }
    const order = new Map(pending.map(segment => [segment.payload?.messageId, segment.runSequence]))
    return messages.sort((left, right) => (order.get(left.messageId) ?? Infinity) - (order.get(right.messageId) ?? Infinity))
  }

  function onAgentMessagesConsumed(messages) {
    for (const message of messages || []) {
      if (message?.kind === 'user_turn_message') {
        const text = String(message.text || '').trim()
        if (!message.clientMessageId || !text) continue
        consumedUserMessageIds.add(message.clientMessageId)
        try {
          onUserTurnMessageConsumed?.({
            clientMessageId: message.clientMessageId,
            text,
            delivery: 'inbox',
          })
        } catch { /* non-fatal presentation recording */ }
        continue
      }
      if (!message.messageId || !String(message.text || '').trim()) continue
      messageBroker.recordDelivery({ runId: entry.runId, targetNodeId: entry.nodeId,
        attemptId: entry.attemptId, messageId: message.messageId, deliveryState: 'consumed' })
    }
  }

  return {
    receive,
    submitUserTurnMessage,
    withdrawUserTurnMessage,
    listPendingUserTurnMessages,
    close,
    runtime: { consumeAgentMessages, onAgentMessagesConsumed },
  }
}
