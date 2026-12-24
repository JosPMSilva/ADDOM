import { normalizeSubagentStep, requestedSubagentStep, subagentStepRank } from '../../common/agents/agent-delegation-grant.mjs'
import { priceReportedTokenUsage } from './chat-cost-estimator.mjs'
import { describeDelegationRaise } from '../../common/agents/delegation-step-raise.mjs'
import { resolveProviderCredentialReadiness } from '../moa/provider-credential-readiness.mjs'

// The card a delegation asks before any agent starts. It goes
// through the tool-approval pipeline under this name, so it renders inline in
// the turn, times out to Deny and is never remembered.
export const DELEGATION_APPROVAL_TOOL = 'delegation_request'

function agentCount(tasks) {
  return (Array.isArray(tasks) ? tasks : []).reduce((sum, task) => {
    const count = Math.trunc(Number(task?.count))
    return sum + (Number.isFinite(count) && count > 0 ? count : 1)
  }, 0)
}

// Only the stated step and the user's settings decide; ADDOM never reads the
// request's wording. `start` asks before any agent starts (the "Ask
// before delegating" switch); `step` asks only for a subagent step above the
// setting.
export function delegationApprovalNeed({ agentSettings = {}, requestedStep, tasks = [] } = {}) {
  const step = requestedSubagentStep(requestedStep, agentSettings?.subagentStep)
  const setting = normalizeSubagentStep(agentSettings?.subagentStep)
  const aboveSetting = subagentStepRank(step) > subagentStepRank(setting)
  const ask = agentSettings?.askBeforeDelegating === true
  if (!ask && !aboveSetting) return null
  return { kind: ask ? 'start' : 'step', agentCount: agentCount(tasks), requestedStep: step, settingStep: setting, aboveSetting }
}

// Spend is capped in dollars, so a route the cap cannot measure needs the user's
// word before any agent starts on it. Local routes run on the user's own
// machine and plan-included routes bill no tokens, so neither is capped or asked.
// The auth is the one dispatch uses (resolveAuthMethod), never a role field.
export function delegationUnpricedRoutes({ agentSettings = {}, descriptors = [], resolveAuthMethod = null } = {}) {
  const cap = Number(agentSettings?.limits?.maxCostUsd)
  if (!(Number.isFinite(cap) && cap > 0)) return []
  const routes = new Map()
  for (const descriptor of Array.isArray(descriptors) ? descriptors : []) {
    const providerId = String(descriptor?.providerId || '').trim()
    const model = String(descriptor?.model || '').trim()
    if (!providerId || routes.has(`${providerId}/${model}`)) continue
    const priced = priceReportedTokenUsage({
      providerId, model, authMethod: String((typeof resolveAuthMethod === 'function' ? resolveAuthMethod(descriptor) : '') || ''),
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    })
    if (priced.costAvailable !== true && priced.costBasis !== 'included_in_plan') routes.set(`${providerId}/${model}`, true)
  }
  return [...routes.keys()]
}

// The readiness check the agent executor runs before dispatch decides the auth, so an
// OpenAI route counts as plan-included only when it will really run on the account.
export function delegationDispatchAuth({ getApiKey = null, requireConfiguredApiKey = true } = {}) {
  return descriptor => resolveProviderCredentialReadiness(descriptor?.providerId, { model: descriptor?.model,
    requireConfiguredApiKey, getApiKey }).authMethod
}

export function delegationCostNeed(input = {}) {
  const routes = delegationUnpricedRoutes(input)
  if (!routes.length) return null
  return { kind: 'cost', agentCount: agentCount(input.tasks), requestedStep: 'off', settingStep: 'off', aboveSetting: false, routes }
}

// One card, not two in a row: when the start or step card is due anyway, it carries the
// unpriced routes, and Allow covers both. It then asks to start the agents, so Deny starts none.
export function combineDelegationNeeds(startNeed = null, costNeed = null) {
  if (!startNeed || !costNeed) return startNeed || costNeed || null
  return { ...startNeed, kind: 'start', routes: costNeed.routes }
}

function boundedCount(value, fallback = 0) {
  const count = Math.trunc(Number(value))
  return Number.isFinite(count) && count >= 0 ? Math.min(count, 64) : fallback
}

function cleanNeed(input = {}) {
  const kind = ['start', 'raise', 'cost'].includes(input.kind) ? input.kind : 'step'
  return {
    kind,
    agentCount: Math.max(1, boundedCount(input.agent_count, 1)),
    requestedStep: normalizeSubagentStep(input.subagent_step),
    settingStep: normalizeSubagentStep(input.setting_step),
    ...(kind === 'cost' || kind === 'start' ? {
      routes: (Array.isArray(input.routes) ? input.routes : []).slice(0, 8).map(route => String(route || '').trim().slice(0, 120)).filter(Boolean),
    } : {}),
    ...(kind === 'raise' ? {
      usedExtraAgents: boundedCount(input.used_extra_agents),
      nextExtraAgents: boundedCount(input.next_extra_agents),
    } : {}),
  }
}

export function buildDelegationApprovalPolicy(toolInput = {}) {
  const need = cleanNeed(toolInput)
  return {
    type: 'delegation_policy_v1',
    policyDecision: 'prompt',
    // Asked in every permission mode, for this request only.
    confirmEachTime: true,
    ...need,
    aboveSetting: need.kind !== 'raise' && subagentStepRank(need.requestedStep) > subagentStepRank(need.settingStep),
  }
}

// The over-limit card. A helper whose spawn was refused because the
// request used up its extra agents asks, through the parent turn, to move the
// grant one step up (delegation-step-raise.mjs). The runtime applies the newer
// grant only after Allow and checks the spawn again; anything else keeps the
// refusal. A raise adds agents only; it never refills the run's budget. A step
// at or below the user's subagent setting applies without a card (withinSetting).
export function createSpawnStepApprover(requestHelperToolApproval, { settingStep = 'off' } = {}) {
  if (typeof requestHelperToolApproval !== 'function') return null
  const setting = normalizeSubagentStep(settingStep)
  const approver = async ({ currentPolicy, nextPolicy, agentRole = '', signal = null } = {}) => {
    const raise = describeDelegationRaise(currentPolicy, nextPolicy)
    if (!raise) return { approved: false }
    const outcome = await requestHelperToolApproval({
      toolName: DELEGATION_APPROVAL_TOOL,
      toolCallId: '',
      agentRole,
      toolInput: {
        kind: 'raise',
        subagent_step: raise.toStep,
        setting_step: raise.fromStep,
        used_extra_agents: raise.usedExtraAgents,
        next_extra_agents: raise.nextExtraAgents,
      },
      signal,
    })
    return { approved: outcome?.decision === 'approved', denyReason: String(outcome?.denyReason || '') }
  }
  approver.withinSetting = (nextPolicy) => setting !== 'off'
    && subagentStepRank(normalizeSubagentStep(nextPolicy?.effectiveStep)) <= subagentStepRank(setting)
  return approver
}

// Asks the user through the parent turn. Without a way to ask (no turn to
// show a card in), a start card is refused and a step card keeps the setting;
// the reason says so, since that is not the user's choice.
export async function requestDelegationApproval({ loop, need, signal = null, stepId = '', stepSequence = 0 } = {}) {
  if (!need) return { approved: true, approvedStep: '', denyReason: '' }
  if (typeof loop?.requestHelperToolApproval !== 'function') {
    return { approved: false, approvedStep: '', denyReason: 'approval_unavailable' }
  }
  const outcome = await loop.requestHelperToolApproval({
    origin: 'assistant',
    stepId,
    stepSequence,
    toolName: DELEGATION_APPROVAL_TOOL,
    toolCallId: '',
    toolInput: {
      kind: need.kind,
      agent_count: need.agentCount,
      subagent_step: need.requestedStep,
      setting_step: need.settingStep,
      ...(Array.isArray(need.routes) && need.routes.length ? { routes: need.routes } : {}),
    },
    signal,
  })
  const approved = outcome?.decision === 'approved'
  return { approved, approvedStep: approved && need.aboveSetting ? need.requestedStep : '', denyReason: approved ? '' : String(outcome?.denyReason || 'user_denied') }
}

// What the root is told when a start card did not end in Allow. Only Deny is
// the user's choice; a card left unanswered, cancelled with the turn or never
// shown is said as such, and only a card ADDOM could not show is an error.
const START_DECLINES = Object.freeze({
  user_denied: { code: 'delegation_declined', isError: false,
    message: 'The user chose not to start agents. Briefly tell the user, in the answer\'s language, that agents were not started at their choice. Answer without agents. Attribute your own work to yourself, not to agents.' },
  timeout: { code: 'delegation_approval_timeout', isError: false,
    message: 'The request to start agents was not answered in time, so no agent started. Answer it yourself without agents.' },
  cancelled: { code: 'delegation_approval_cancelled', isError: false,
    message: 'The request to start agents was cancelled before an answer, so no agent started.' },
})

// An unpriced route without an answer never runs under a cap it cannot meet; the
// refusal names the routes and says whose choice it was.
export function delegationCostDecline(denyReason = '', routes = [], { child = false } = {}) {
  const reason = String(denyReason || '').trim() || 'user_denied'
  const list = (Array.isArray(routes) ? routes : []).filter(Boolean)
  const several = list.length > 1
  const subject = several
    ? `the routes ${list.join(', ')} have no known price, so the cost limit cannot apply to them`
    : `the route ${list[0] || ''} has no known price, so the cost limit cannot apply to it`
  const why = reason === 'user_denied' ? `The user chose not to run ${several ? 'them' : 'it'} without a cost limit.`
    : reason === 'approval_unavailable' ? 'ADDOM could not ask the user, so this was not their choice.'
      : 'The question was not answered.'
  return { code: 'delegation_cost_unpriced', isError: reason !== 'user_denied', denyReason: reason,
    message: child ? `No child started: ${subject}. ${why}`
      : `No agent started: ${subject}. ${why} Answer the request yourself without agents.` }
}

// A spawned child is held to the same rule as the delegation's start: a route
// the cost limit cannot measure runs only on the user's word, asked through the
// parent turn. Routes already allowed for this delegation are not asked again, and
// concurrent spawns on one route share one card. Without a way to ask, it is refused.
export function guardUnpricedChildRoutes(resolveRoute, { agentSettings = {}, approvedRoutes = [], requestHelperToolApproval = null } = {}) {
  if (typeof resolveRoute !== 'function') return resolveRoute
  const allowed = new Set(Array.isArray(approvedRoutes) ? approvedRoutes : [])
  const declined = new Set()
  const pending = new Map()
  return async (request = {}) => {
    const route = await resolveRoute(request)
    if (route?.error || !route?.role) return route
    const [unpriced] = delegationUnpricedRoutes({ agentSettings,
      descriptors: [{ providerId: route.role.providerId, model: route.role.model }],
      // The child's own dispatch snapshot; a route without one runs on its API key.
      resolveAuthMethod: () => route.agentRuntime?.openAIExecutionAuthSnapshot?.authMethod || '' })
    if (!unpriced || allowed.has(unpriced)) return route
    // The user already said no to this route in this delegation: refused without a second card.
    let answer = declined.has(unpriced) ? Promise.resolve({ decision: 'denied', denyReason: 'user_denied' }) : pending.get(unpriced)
    if (!answer) {
      answer = typeof requestHelperToolApproval !== 'function'
        ? Promise.resolve({ decision: 'denied', denyReason: 'approval_unavailable' })
        : requestHelperToolApproval({ toolName: DELEGATION_APPROVAL_TOOL, toolCallId: '',
          agentRole: String(request.parentRole?.name || ''),
          toolInput: { kind: 'cost', agent_count: 1, subagent_step: 'off', setting_step: 'off', routes: [unpriced] },
          signal: request.owner?.abortSignal || null }).catch(() => ({ decision: 'denied', denyReason: 'approval_unavailable' }))
      pending.set(unpriced, answer)
    }
    const outcome = await answer
    if (pending.get(unpriced) === answer) pending.delete(unpriced)
    if (outcome?.decision === 'approved') {
      allowed.add(unpriced)
      return route
    }
    const reason = String(outcome?.denyReason || 'user_denied')
    if (reason === 'user_denied') declined.add(unpriced)
    const decline = delegationCostDecline(reason, [unpriced], { child: true })
    return { error: { code: decline.code, message: decline.message, deny_reason: decline.denyReason } }
  }
}

export function delegationStartDecline(denyReason = '') {
  const reason = String(denyReason || '').trim() || 'user_denied'
  const key = reason === 'turn_ended' ? 'cancelled' : reason
  const known = Object.hasOwn(START_DECLINES, key) ? START_DECLINES[key] : null
  if (known) return { ...known, denyReason: reason }
  return { code: 'delegation_approval_unavailable', isError: true, denyReason: reason,
    message: "ADDOM could not ask the user to start agents, so no agent started. This was not the user's choice. Answer the request yourself without agents." }
}
