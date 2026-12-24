import {
  checkDelegationAdmission,
  delegationBranchTaskId,
  describeSpawnRefusal,
  isEffortRaise,
  isEffortWithin,
  routeLimitEffort,
} from '../../common/agents/agent-delegation-grant.mjs'
import { readManagedDelegationAuthority } from './agent-managed-delegation-authority.mjs'
import { briefConstraints, buildBriefContext, parentAssignment } from '../moa/agent-brief.mjs'

// The effort asked for a delegated helper before its route adapted it: the
// pinned or requested level the definition resolver started from.
export function requestedHelperEffort(task, role) {
  const recorded = role?.agentDefinition?.requestedReasoningEffort
  if (recorded !== undefined) return String(recorded || '')
  return String(task?.reasoning_effort || role?.reasoningEffort || '')
}

// A route that only supports a higher level than was asked needs the
// user's approval. Until the approval card exists the helper does not start.
export function assertHelperEffortWithinRequest(task, role) {
  const requested = requestedHelperEffort(task, role)
  const effective = routeLimitEffort(role)
  if (!isEffortRaise({ requested, effective })) return
  throw Object.assign(new TypeError(`This helper's route runs at ${effective || 'its provider default'} reasoning, above the ${requested || 'provider default'} that was asked. Raising it needs the user's approval; pick a route that supports ${requested || 'the default'} or lower.`), {
    code: 'effort_above_request',
  })
}

function refusal(admission) {
  const message = describeSpawnRefusal(admission)
  const error = { code: 'spawn_not_granted', reason: admission.reason, message,
    ...(admission.routesWithinCeiling ? { ceiling: admission.ceiling, ready_alternatives: admission.routesWithinCeiling } : {}) }
  return { status: 'rejected', error, ...error }
}

// Checks a spawn_agent call against the run's delegation grant before any
// route is resolved. The count comes from the run's admitted helpers; the
// queue transaction checks it again (spawnParticipantAdmission), so this pre-check
// holds nothing. Old-style depth ceilings apply only to runs without a grant;
// with one, the grant's levels decide and its refusal explains why.
export function admitManagedSpawn({ policy, runAuthority = null, runId = '', node, parentRole = null, parentTask = null, reasoningEffort = '' } = {}) {
  if (!policy?.delegation && node.depth >= Number(policy?.effectiveLimits?.maxDepth ?? 0)) {
    throw new TypeError('Agent spawn rejected: max_depth')
  }
  let authority
  try { authority = readManagedDelegationAuthority({ runAuthority, runId, nodeId: node.id }) }
  catch { return { refusal: refusal({ reason: 'grant_unavailable' }) } }
  const admission = checkDelegationAdmission({
    delegationPolicy: authority.delegationPolicy, consumedExtraAgents: authority.consumedExtraAgents,
    logicalDepth: authority.logicalDepth, parentTask: { ...parentTask, branch_task_id: authority.branchTaskId },
    parentEffort: String(parentRole?.reasoningEffort || ''), requestedEffort: reasoningEffort, admissionKind: 'extra',
  })
  if (!admission.ok) return { refusal: refusal(admission) }
  return { reasoningEffort: admission.effort, ceiling: admission.ceiling, adjustments: admission.adjustment ? [admission.adjustment] : [] }
}

// The queue transaction's admission hook for a new child. `admission` carries
// the caller's admissionKind ('initial', 'extra' or 'followup'), participantId,
// branchTaskId and, when known, logicalDepth or the follow-up conversationClaim;
// the run authority refuses inside the same transaction that would queue the child, so
// a refusal leaves nothing queued.
export function spawnParticipantAdmission({ runAuthority, admission }) {
  if (!runAuthority || !admission?.admissionKind) return null
  return ({ graph, parent, node, attempt }) => runAuthority.admissionDrafts({
    graph, parent, node, attempt, ...admission })
}

// The task a spawned child receives: the brief its parent wrote, what the parent
// itself is working on, and the parent's constraints, which bind the child too.
// It answers in the language the root stated for the delegation.
export function spawnedChildTask({ taskId, instruction, brief = {}, parentLabel, parentTask = null }) {
  const assignment = parentAssignment(parentTask)
  return {
    task_id: taskId,
    instruction,
    injected_context: buildBriefContext({
      ...brief, instruction,
      constraints: [...briefConstraints(parentTask?.constraints), ...briefConstraints(brief.constraints)],
      parent: assignment ? `Your parent agent (${parentLabel}) is working on: ${assignment}` : '',
    }) || 'Task scope is defined by the instruction.',
    expected_output_format: String(brief.expected_output_format || '').trim() || 'Return a concise result to the parent agent.',
    branch_task_id: delegationBranchTaskId(parentTask),
    ...(parentTask?.response_language ? { response_language: parentTask.response_language } : {}),
  }
}

// The route resolver may change effort for the chosen model; it must not end
// up above the parent's. The refusal lists the ready routes the resolver found
// within the ceiling.
export function spawnRouteRefusal(route, grant) {
  const routeEffort = routeLimitEffort(route?.role)
  return route?.error
    ? { status: 'rejected', error: route.error, ...route.error }
    : (!isEffortWithin(routeEffort, grant.ceiling)
      ? refusal({ reason: 'effort_above_parent', ceiling: grant.ceiling, routeEffort,
        ...(Array.isArray(route?.routesWithinCeiling) ? { routesWithinCeiling: route.routesWithinCeiling } : {}) })
      : null)
}
