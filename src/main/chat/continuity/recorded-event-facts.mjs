import { validBrowserActionEvidence, isBrowserRuntimeContextEvent } from '../../../common/browser-action-evidence.mjs'
// Only typed, host-recorded execution events establish facts. Prose is never parsed here.
function decisionTarget(input = {}, toolName = '') {
  const target = {}
  for (const key of ['path', 'cwd', 'command', 'url', 'old_path', 'new_path', 'targetNodeId', 'agentId', ...(toolName === 'automations' ? ['action', 'id', 'name'] : [])]) {
    if (typeof input[key] === 'string') target[key] = input[key]
  }
  if (Array.isArray(input.targetPaths)) target.paths = input.targetPaths.filter(p => typeof p === 'string')
  return target
}

export function recordedEventFacts(event, { historical = false } = {}) {
  if (isBrowserRuntimeContextEvent(event)) return []
  const meta = event.meta || {}
  const toolResult = ['tool_result', 'tool_result_late'].includes(event.kind)
  const facts = []
  const add = (type, payload, evidenceClass = 'verified_execution') => facts.push({ type, payload, evidenceClass })
  if ((['user_message', 'midturn_user_message'].includes(event.kind) || (event.kind === 'user_action' && String(event.content || '').trim()))
    && event.role === 'user') {
    add('user_request', { text: event.content, scope: 'unscoped_request' }, 'recorded_user_text')
  }
  if (event.kind === 'approval_decision' && meta.explicitUserDecision === true && meta.approvalId
    && ['approved', 'denied'].includes(meta.decision)) {
    add('user_decision', { approvalId: meta.approvalId, toolName: meta.toolName,
      decision: meta.decision, denyReason: meta.denyReason || '', scope: meta.scope || 'once',
      target: decisionTarget(meta.toolInput, meta.toolName) })
  }
  if (event.kind === 'file_change' && meta.isError !== true && meta.filePath) {
    const change = {}
    for (const key of ['filePath', 'changeType', 'oldPath', 'newPath', 'newRevId', 'prevRevId', 'applied', 'staged', 'workspaceMode']) {
      if (['string', 'boolean', 'number'].includes(typeof meta[key])) change[key] = meta[key]
    }
    add('file_change', change)
  }
  if (historical && toolResult && meta.decision === 'denied'
    && meta.denyReason === 'user_denied' && !meta.approvalId) {
    add('user_decision', { toolName: meta.toolName, decision: 'denied', denyReason: 'user_denied',
      scope: 'unknown', target: decisionTarget(meta.toolInput), legacyScopeUnverified: true })
  }
  if (event.kind.startsWith('plan_') && meta.planId && meta.plan && typeof meta.plan === 'object') {
    add('plan_state', { planId: meta.planId, revision: meta.revision, lifecycle: meta.lifecycle, plan: meta.plan,
      ...(typeof meta.document?.text === 'string' ? { document: { revision: meta.document.revision, text: meta.document.text } } : {}) })
  }
  if (event.kind === 'browser_action' || toolResult && meta.toolName === 'browser_action') {
    for (const fact of Array.isArray(meta.executionFacts) ? meta.executionFacts : []) {
      if (validBrowserActionEvidence(fact, { turnId: event.turnId })) add('browser_action', fact.payload)
    }
  }
  if (toolResult && meta.isError === false && meta.decision === 'approved') {
    for (const fact of Array.isArray(meta.executionFacts) ? meta.executionFacts : []) {
      if (meta.toolName !== 'git_commit' || fact?.version !== 1 || fact.type !== 'commit') continue
      const p = fact.payload
      if (p && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(p.oid || '') && typeof p.subject === 'string'
        && typeof p.repositoryRoot === 'string' && Array.isArray(p.changedPaths) && p.changedPaths.every(v => typeof v === 'string')) {
        add('commit', p)
      }
    }
  }
  return facts
}
