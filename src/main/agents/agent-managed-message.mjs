import { isManagedDescendant } from './agent-managed-runtime-values.mjs'

const FINISHED_ATTEMPT_STATUSES = new Set(['completed', 'failed', 'cancelled', 'interrupted'])

export function createManagedSendMessage({
  messageBroker,
  resolveMessageTarget,
  sessionsByAttempt,
  conversationRepository = null,
  onRootMessage = null,
  now = Date.now,
}) {
  return async function sendMessage({ owner, targetNodeId: reference, text }) {
    const { graph, target } = resolveMessageTarget(owner, reference)
    const targetNodeId = target.id
    const persisted = messageBroker.send({
      runId: owner.runId,
      fromNodeId: owner.nodeId,
      toNodeId: targetNodeId,
      text,
    })
    if (!persisted.persisted) return { ...persisted, targetNodeId }
    // Messages addressed to the root chat do not enter a child attempt session: mark them delivered
    // durably on the root node (attemptId: null) and notify the root turn/waiter immediately.
    if (targetNodeId === graph.run.rootNodeId) {
      const fromNode = graph.nodes.find((node) => node.id === owner.nodeId) || null
      const fromConversationId = conversationRepository?.getConversationBindingForNode?.(owner.nodeId)?.conversationId || ''
      const fromShortId = fromConversationId
        ? (conversationRepository?.getRootHelperShortId?.(graph.run.threadId, fromConversationId) || '')
        : ''
      const recorded = messageBroker.recordDelivery({
        runId: owner.runId,
        targetNodeId,
        attemptId: null,
        messageId: persisted.messageId,
        deliveryState: 'delivered',
      })
      onRootMessage?.({
        runId: owner.runId,
        threadId: graph.run.threadId,
        projectId: graph.run.projectId,
        fromNodeId: owner.nodeId,
        fromConversationId,
        ...(fromShortId ? { fromShortId } : {}),
        fromLabel: String(fromNode?.roleLabel || fromNode?.metadata?.agentDefinition?.label || 'Agent'),
        targetNodeId,
        messageId: persisted.messageId,
        text: String(text || '').trim(),
        createdAt: now(),
      })
      return { ...recorded, targetNodeId }
    }
    const targetAttempt = graph.attempts
      .filter((attempt) => attempt.nodeId === targetNodeId)
      .sort((left, right) => right.attemptNumber - left.attemptNumber)[0]
    const targetSession = targetAttempt ? sessionsByAttempt.get(targetAttempt.id) : null
    // A finished agent never reads the message; only a new turn reaches it.
    if (targetAttempt && FINISHED_ATTEMPT_STATUSES.has(targetAttempt.status)) {
      const closed = messageBroker.recordUndeliverable({ runId: owner.runId, targetNodeId, messageId: persisted.messageId, reason: 'target_finished' })
      return { ...closed, targetNodeId,
        hint: isManagedDescendant(target, owner.nodeId)
          ? 'This agent has finished and will not read the message. Use followup_agent to give it a new turn.'
          : 'This agent has finished and will not read the message.' }
    }
    if (!targetSession || !['starting', 'running', 'waiting'].includes(targetAttempt.status)) {
      return { ...persisted, targetNodeId, reason: 'target_inactive' }
    }
    const delivery = { runId: owner.runId, targetNodeId, attemptId: targetAttempt.id, messageId: persisted.messageId }
    try {
      const receipt = await targetSession.adapter.message(targetSession.session.sessionId, { text, ...delivery })
      if (receipt?.delivered !== true) return { ...messageBroker.recordDelivery({ ...delivery,
        deliveryState: 'delivery_failed', reason: receipt?.reason || 'active_session_delivery_failed' }), targetNodeId }
      return { ...messageBroker.recordDelivery({ ...delivery, deliveryState: 'delivered' }), targetNodeId }
    } catch {
      return { ...messageBroker.recordDelivery({ ...delivery, deliveryState: 'delivery_failed', reason: 'active_session_delivery_failed' }), targetNodeId }
    }
  }
}

export function createManagedRootSendMessage({
  repository,
  messageBroker,
  sessionsByAttempt,
}) {
  return async function sendMessageFromRoot({ runId, targetNodeId, text }) {
    const graph = repository.getRunGraph(runId)
    if (!graph) throw new TypeError(`Agent run ${runId} was not found`)
    if (FINISHED_ATTEMPT_STATUSES.has(graph.run.status)) {
      return { persisted: false, delivered: false, consumed: false, reason: 'target_finished', targetNodeId }
    }
    const target = graph.nodes.find((node) => node.id === targetNodeId)
    if (!target || target.id === graph.run.rootNodeId) {
      throw new TypeError(`Agent node ${targetNodeId} was not found in run ${runId}`)
    }
    const targetAttempt = graph.attempts
      .filter((attempt) => attempt.nodeId === targetNodeId)
      .sort((left, right) => right.attemptNumber - left.attemptNumber)[0]
    if (!targetAttempt || FINISHED_ATTEMPT_STATUSES.has(targetAttempt.status)) {
      return { persisted: false, delivered: false, consumed: false, reason: 'target_finished', targetNodeId }
    }
    const persisted = messageBroker.send({
      runId,
      fromNodeId: graph.run.rootNodeId,
      toNodeId: targetNodeId,
      text,
    })
    if (!persisted.persisted) return { ...persisted, targetNodeId }
    const targetSession = sessionsByAttempt.get(targetAttempt.id)
    if (!targetSession || !['starting', 'running', 'waiting'].includes(targetAttempt.status)) {
      return {
        ...persisted,
        targetNodeId,
        reason: targetAttempt.status === 'queued' ? 'target_queued' : 'target_inactive',
      }
    }
    const delivery = { runId, targetNodeId, attemptId: targetAttempt.id, messageId: persisted.messageId }
    try {
      const receipt = await targetSession.adapter.message(targetSession.session.sessionId, { text, ...delivery })
      if (receipt?.delivered !== true) {
        return {
          ...messageBroker.recordDelivery({
            ...delivery,
            deliveryState: 'delivery_failed',
            reason: receipt?.reason || 'active_session_delivery_failed',
          }),
          targetNodeId,
        }
      }
      return { ...messageBroker.recordDelivery({ ...delivery, deliveryState: 'delivered' }), targetNodeId }
    } catch {
      return {
        ...messageBroker.recordDelivery({
          ...delivery,
          deliveryState: 'delivery_failed',
          reason: 'active_session_delivery_failed',
        }),
        targetNodeId,
      }
    }
  }
}
