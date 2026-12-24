import { resolveThreadPermissionMode } from './thread-permission-mode.mjs'
import { resolveToolApprovalForStep } from './chat-tool-approval.mjs'
import { approvalDecisionScope } from './continuity/recorded-approval-decision.mjs'
import { runningBackgroundHelperCount, subscribeThreadAgentEvents } from './background-helper-runs.mjs'

// Tools a delegated helper may run only after the user approves each call in the parent chat.
const HELPER_APPROVAL_TOOL_NAMES = Object.freeze(['fetch_page'])

const threadApprovalBridges = new Map()
const bridgeByLoop = new WeakMap()

export function isHelperApprovalTool(toolName = '') {
  return HELPER_APPROVAL_TOOL_NAMES.includes(String(toolName || '').trim())
}

// The resolver marks its loop cancelled when the wait is aborted. A helper's own interrupt must
// not cancel the parent turn, so the helper gets a view: its own cancel flag and an abort signal
// joining the parent's and the helper's, while a network denial still lands on the parent turn.
function helperApprovalLoop(loop, signal = null) {
  const signals = [loop?.abortController?.signal, loop?.helperToolApprovalCloser?.signal, signal].filter(Boolean)
  const view = {
    cancelled: false,
    cancelReason: '',
    abortController: signals.length > 0
      ? { signal: signals.length === 1 ? signals[0] : AbortSignal.any(signals) }
      : null,
  }
  Object.defineProperty(view, 'networkDeniedForTurn', {
    enumerable: true,
    get: () => loop?.networkDeniedForTurn === true,
    set: (value) => { if (loop) loop.networkDeniedForTurn = value === true },
  })
  return view
}

const cancelled = Object.freeze({ decision: 'denied', denyReason: 'cancelled' })
const turnEnded = Object.freeze({ decision: 'denied', denyReason: 'turn_ended' })

function closeBridge(bridge) {
  if (!bridge || bridge.closed) return
  bridge.closed = true
  bridge.loop.helperToolApprovalClosed = true
  bridge.unsubAgents?.()
  bridge.unsubAgents = null
  if (bridge.onSenderDestroyed && bridge.context?.sender?.removeListener) {
    bridge.context.sender.removeListener('destroyed', bridge.onSenderDestroyed)
  }
  bridge.onSenderDestroyed = null
  if (bridge.threadId) {
    const set = threadApprovalBridges.get(bridge.threadId)
    if (set) {
      set.delete(bridge)
      if (set.size === 0) threadApprovalBridges.delete(bridge.threadId)
    }
  }
  bridge.loop.helperToolApprovalCloser?.abort()
}

async function resolveHelperToolApproval(bridge, request = {}) {
  const { loop, context } = bridge
  const signal = request.signal || null
  if (bridge.closed || loop.helperToolApprovalClosed === true) return turnEnded
  if (bridge.detached && context.sender?.isDestroyed?.()) return turnEnded
  if (loop.cancelled || loop.abortController?.signal?.aborted || signal?.aborted) return cancelled
  const toolName = String(request.toolName || '').trim()
  const toolInput = request.toolInput && typeof request.toolInput === 'object' ? request.toolInput : {}
  const label = String(request.agentRole || '').trim()
  let waited = false
  // A helper's call is approved under the mode stored now, as the parent's own calls are: a switch to Ask
  // mid-turn (or while detached after the parent turn ended) asks at the helper's next call too.
  const settings = context.settings || {}
  const liveMode = typeof loop.readPermissionMode === 'function'
    ? String(loop.readPermissionMode() || '').trim().toLowerCase()
    : (bridge.detached ? resolveThreadPermissionMode(bridge.threadId) : '')
  const stepSettings = liveMode && liveMode !== settings.permissionMode ? { ...settings, permissionMode: liveMode } : settings
  const outcome = await resolveToolApprovalForStep({
    sender: context.sender,
    wid: context.wid,
    tc: { id: String(request.toolCallId || ''), name: toolName },
    toolInput,
    toolEventInput: toolInput,
    // A helper approval is not another parent execution step. The assistant's pre-delegation
    // card may link its approval activity to that step without changing execution identity.
    stepId: '',
    approvalActivityStepId: request.origin === 'assistant' ? String(request.stepId || '') : '',
    stepSequence: Number(request.stepSequence || 0),
    stepStartedAt: Date.now(),
    activeThreadId: context.activeThreadId,
    activeTurnId: context.activeTurnId,
    projectFolder: context.projectFolder,
    loop: helperApprovalLoop(loop, signal),
    settings: stepSettings,
    send: context.send || (() => {}),
    sendTurnState: (state, payload) => {
      waited = true
      if (!bridge.detached) context.sendTurnState?.(state, payload)
    },
    persistTimelineEvent: context.persistTimelineEvent,
    ...(context.requestApprovalFn ? { requestApprovalFn: context.requestApprovalFn } : {}),
    // The delegation card is the assistant's own question, asked before any helper exists.
    approvalOrigin: request.origin === 'assistant'
      ? null
      : { surface: 'agent', label: label ? `helper ${label}` : 'helper', agentRole: label },
  })
  // An answer that lands after the bridge closed is void.
  if (bridge.closed || loop.helperToolApprovalClosed === true) return turnEnded
  const parentEnded = bridge.detached || loop.cancelled || loop.abortController?.signal?.aborted
  // The parent turn is still running the delegation once the card is answered, or once only
  // the helper that asked was interrupted.
  if (waited && !parentEnded) {
    context.sendTurnState?.('running_tool', {
      status: 'running_tool',
      label: 'running tool',
      stepId: String(request.stepId || ''),
      sequence: Number(request.stepSequence || 0),
      toolName: String(request.parentToolName || 'delegate_tasks'),
    })
  }
  if (outcome?.cancelled) return cancelled
  return {
    decision: outcome?.decision === 'approved' ? 'approved' : 'denied',
    denyReason: outcome?.decision === 'approved' ? '' : String(outcome?.denyReason || 'user_denied'),
    ...(outcome.approvalPromptShown && outcome.approvalId
      && (outcome.decision === 'approved' || outcome.denyReason === 'user_denied') ? {
        recordedDecision: { approvalId: outcome.approvalId, explicitUserDecision: true, scope: approvalDecisionScope(outcome.approvalMeta),
          toolName, toolInput, decision: outcome.decision, denyReason: outcome.denyReason || '' },
      } : {}),
  }
}

// A request waiting in line answers as soon as its helper, the turn or the line closes, without
// waiting for the requests ahead of it.
function settleEarly(pending, entries) {
  return new Promise((resolve, reject) => {
    const cleanups = []
    const finish = (settleFn, value) => {
      for (const cleanup of cleanups) cleanup()
      settleFn(value)
    }
    for (const [signal, result] of entries) {
      if (!signal) continue
      if (signal.aborted) return finish(resolve, result)
      const onAbort = () => finish(resolve, result)
      signal.addEventListener('abort', onAbort, { once: true })
      cleanups.push(() => signal.removeEventListener('abort', onAbort))
    }
    pending.then((value) => finish(resolve, value), (error) => finish(reject, error))
  })
}

/**
 * Gives the turn's helpers a way to ask the user, through the parent turn, before a gated tool
 * runs. Requests wait in line so one card shows at a time and a denial reaches the next request.
 * Attached once per turn; a helper without it cannot run a gated tool.
 */
export function attachHelperToolApproval(loop, context = {}) {
  if (!loop || typeof loop.requestHelperToolApproval === 'function') return
  loop.helperToolApprovalCloser = new AbortController()
  const threadId = String(context.activeThreadId || '').trim()
  const bridge = {
    loop,
    context,
    threadId,
    detached: false,
    closed: false,
    unsubAgents: null,
    onSenderDestroyed: null,
  }
  bridgeByLoop.set(loop, bridge)
  if (threadId) {
    let set = threadApprovalBridges.get(threadId)
    if (!set) {
      set = new Set()
      threadApprovalBridges.set(threadId, set)
    }
    set.add(bridge)
  }
  if (context.sender?.once) {
    bridge.onSenderDestroyed = () => closeBridge(bridge)
    context.sender.once('destroyed', bridge.onSenderDestroyed)
  }
  let queue = Promise.resolve()
  loop.requestHelperToolApproval = (request = {}) => {
    const next = queue.then(() => resolveHelperToolApproval(bridge, request))
    queue = next.catch(() => {})
    return settleEarly(next, [
      [loop.helperToolApprovalCloser.signal, turnEnded],
      [loop.abortController?.signal, cancelled],
      [request.signal, cancelled],
    ])
  }
}

// Closes the turn's approval bridge. When delegated agents are still running after a normal turn
// end (`keepAliveIfAgentsRunning: true`), the bridge stays attached at the thread level until all
// agents settle, the user stops them, or the window closes.
export function closeHelperToolApproval(loop, { keepAliveIfAgentsRunning = false } = {}) {
  if (!loop) return
  const bridge = bridgeByLoop.get(loop)
  if (!bridge) {
    loop.helperToolApprovalClosed = true
    loop.helperToolApprovalCloser?.abort()
    return
  }
  if (
    keepAliveIfAgentsRunning === true
    && bridge.threadId
    && !loop.cancelled
    && !loop.abortController?.signal?.aborted
    && runningBackgroundHelperCount(bridge.threadId) > 0
  ) {
    bridge.detached = true
    if (!bridge.unsubAgents) {
      bridge.unsubAgents = subscribeThreadAgentEvents(bridge.threadId, () => {
        if (runningBackgroundHelperCount(bridge.threadId) === 0) closeBridge(bridge)
      })
    }
    if (runningBackgroundHelperCount(bridge.threadId) === 0) closeBridge(bridge)
    return
  }
  closeBridge(bridge)
}

export function closeThreadHelperToolApprovals(threadId = '') {
  const key = String(threadId || '').trim()
  if (!key) return
  const set = threadApprovalBridges.get(key)
  if (!set) return
  for (const bridge of [...set]) closeBridge(bridge)
}
