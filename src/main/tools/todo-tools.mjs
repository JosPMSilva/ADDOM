import {
  finalizePlanDirectionSynthesis,
  readManagedPlanDocument,
  readPlanState,
  savePlanDirection,
  writeManagedPlanDocument,
} from '../chat/plan-runtime-state.mjs'
import { clearTaskListTasks, describeTaskList, readTaskList, taskListChange, writeTaskList } from '../chat/task-list-state.mjs'
import { IMPLEMENT_TASK_LIST_RULE } from '../../common/chat/managed-plan-implementation-prompt.mjs'
import { isApprovedPlanFinished } from '../../common/chat/managed-plan-progress.mjs'
import { deleteDroppedPlan, describeDroppedPlan, dropThreadPlan, implementThreadPlan } from '../chat/plan-drop.mjs'

export function planStorageOptions(toolInput = {}, options = {}) {
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {}
  const runtime = options && typeof options === 'object' ? options : {}
  return {
    ...(runtime.threadId ? { threadId: runtime.threadId } : {}),
    ...(runtime.todoScopeKey ? { todoScopeKey: runtime.todoScopeKey } : {}),
    ...(runtime.planScopeKey ? { planScopeKey: runtime.planScopeKey } : {}),
    ...(runtime.userDataPath ? { userDataPath: runtime.userDataPath } : {}),
    ...(runtime.mode === 'plan' ? { allowReadyForReviewRevision: true } : {}),
    ...(input.expected_revision != null ? { expected_revision: input.expected_revision } : {}),
    ...(input.expectedRevision != null ? { expectedRevision: input.expectedRevision } : {}),
  }
}

function rejectToolSuppliedPlanId(toolInput = {}) {
  if (toolInput && typeof toolInput === 'object' && Object.hasOwn(toolInput, 'planId')) {
    throw new Error('Invalid plan ID: planId is runtime-managed and cannot be supplied by a tool call.')
  }
}

// The model gets one line, not the list: what the write changed, then the list's state. The list rides in
// Turn State, and the panel reads it over IPC; the row's label reads the line's first sentence.
export async function taskListWrite(projectRoot, toolInput = {}, options = {}) {
  const storage = { ...planStorageOptions({}, options), ...(options?.turnId ? { turnId: options.turnId } : {}) }
  const before = readTaskList(projectRoot, storage)
  const after = writeTaskList(projectRoot, toolInput, storage)
  return { summary: describeTaskList(after, taskListChange(before, toolInput)) }
}

export async function planRead(projectRoot, toolInput = {}, options = {}) {
  const effectiveOptions = planStorageOptions(toolInput, options)
  const state = readPlanState(projectRoot, effectiveOptions)
  const planId = state.plan?.document ? state.plan.planId : ''
  const read = planId ? readManagedPlanDocument(projectRoot, { ...effectiveOptions, planId }) : null
  return read?.ok
    ? { ...state, content: read.content }
    : state
}

export async function planDirectionUpdate(projectRoot, toolInput = {}, options = {}) {
  rejectToolSuppliedPlanId(toolInput)
  const effectiveOptions = planStorageOptions(toolInput, options)
  const before = readPlanState(projectRoot, effectiveOptions).plan
  const result = savePlanDirection(projectRoot, {
    ...toolInput,
    recommendation: {
      recommendedPlanProfile: toolInput?.recommended_plan_profile,
      rationale: toolInput?.recommendation_rationale,
    },
  }, effectiveOptions)
  // A new direction replaces an open approved plan: the list kept for it leaves with it, as on plan_drop.
  // A finished plan has no list of its own; the thread's later list stays.
  if (before?.lifecycle === 'approved' && !isApprovedPlanFinished(before) && result.plan?.planId !== before.planId) {
    clearTaskListTasks(projectRoot, effectiveOptions)
  }
  return result
}

export async function planDirectionFinalize(projectRoot, toolInput = {}, options = {}) {
  rejectToolSuppliedPlanId(toolInput)
  return finalizePlanDirectionSynthesis(
    projectRoot,
    toolInput,
    planStorageOptions(toolInput, options),
  )
}

// The user can order the plan implemented in chat instead of pressing Implement. This makes the button's
// change (the plan becomes approved), so the side pane and the composer stop offering Implement and
// Change direction, and a later click cannot start a second implementation. ADDOM checks the limits
// (Execute only, by the mode ceiling; a plan under review; no pending review changes), never wording.
export async function planImplement(projectRoot, toolInput = {}, options = {}) {
  rejectToolSuppliedPlanId(toolInput)
  const storage = planStorageOptions({}, options)
  const current = readPlanState(projectRoot, storage).plan
  if (!current?.planId || !current.document) throw new Error('This thread has no managed plan document to implement.')
  if (current.lifecycle === 'approved') return { plan: current, note: 'The plan was already approved for implementation; nothing changed.' }
  const { plan } = implementThreadPlan(projectRoot, { expected_revision: current.revision }, storage)
  const read = readManagedPlanDocument(projectRoot, { ...storage, planId: plan.planId })
  return {
    plan,
    event: { kind: 'plan_updated', planId: plan.planId, revision: plan.revision, origin: 'chat' },
    note: IMPLEMENT_TASK_LIST_RULE,
    ...(read?.ok ? { content: read.content } : {}),
  }
}

// The user tells the agent in chat to leave the plan and take another path, at any stage,
// implementation included. ADDOM checks only that a plan is active; the drop keeps the plan's files.
export async function planDrop(projectRoot, toolInput = {}, options = {}) {
  rejectToolSuppliedPlanId(toolInput)
  const deletePlanId = String(toolInput?.delete_plan_id || '').trim()
  if (deletePlanId && options?.mode === 'thinking') throw new Error('Deleting a plan changes files; it is not available in Thinking mode.')
  if (deletePlanId) return deleteDroppedPlan(projectRoot, { ...planStorageOptions({}, options), planId: deletePlanId })
  const dropped = dropThreadPlan(projectRoot, planStorageOptions({}, options))
  if (!dropped) return { note: describeDroppedPlan(null) }
  const { plan, taskListCleared } = dropped
  return {
    plan,
    event: { kind: 'plan_dropped', planId: plan.planId, revision: plan.revision, origin: 'chat' },
    dropped_plan_id: plan.planId,
    note: describeDroppedPlan(plan, { taskListCleared }),
  }
}

export async function planDocumentWrite(projectRoot, toolInput = {}, options = {}) {
  rejectToolSuppliedPlanId(toolInput)
  return writeManagedPlanDocument(projectRoot, toolInput, {
    ...planStorageOptions(toolInput, options), ...(options?.turnId ? { turnId: options.turnId } : {}),
  })
}
