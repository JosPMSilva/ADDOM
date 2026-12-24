import fs from 'node:fs'
import { deleteInactivePlanFiles, dropActivePlan, implementManagedPlan, readPlanState } from './plan-runtime-state.mjs'
import { clearTaskListTasks } from './task-list-state.mjs'
import { isApprovedPlanFinished } from '../../common/chat/managed-plan-progress.mjs'
import { projectPlanCopySaved, resolveProjectPlanCopy } from './managed-plan-project-copy.mjs'

// Leaving a plan. The user can leave a plan at any stage, implementation included: by telling
// the agent in chat to take another path, or with Terminate plan in the side panel. Either way the
// plan stops binding the thread: it is kept as superseded with no successor, its steps leave the task
// list, and its files stay on disk until the user asks for them to be deleted. Approving a plan
// clears the thread's open list the same way, since Execute starts the plan with a list of its own.

/**
 * Drops the thread's active plan. Returns { plan, taskListCleared }, or null when the thread has none.
 * taskListCleared says whether the open list left with it: a finished plan has no list of its own, so the
 * thread's later list stays. It is decided before the drop, since the dropped record reads as superseded.
 */
export function dropThreadPlan(projectRoot, options = {}) {
  const taskListCleared = !isApprovedPlanFinished(readPlanState(projectRoot, options).plan)
  const dropped = dropActivePlan(projectRoot, options)
  if (!dropped) return null
  if (taskListCleared) clearTaskListTasks(projectRoot, options)
  return { plan: dropped, taskListCleared }
}

/**
 * Approves the thread's plan for Execute (the Implement button, or plan_implement in chat). Execute starts
 * it with a new task list, so a list left open from earlier work leaves, as on a drop; notes stay.
 */
export function implementThreadPlan(projectRoot, input = {}, options = {}) {
  const result = implementManagedPlan(projectRoot, input, options)
  // A repeated approval (a second click) leaves the list Execute is already keeping for the plan.
  if (!result.alreadyApproved) clearTaskListTasks(projectRoot, options)
  return result
}

/** What the model and the plan view say about a plan the user dropped. */
export function describeDroppedPlan(plan = null, { by = 'chat', taskListCleared = true } = {}) {
  if (!plan) return 'This thread has no active plan; nothing was dropped.'
  const copy = plan.document?.projectCopyPath ? ` and its project copy ${plan.document.projectCopyPath}` : ''
  return [
    by === 'user' ? 'The user cancelled this plan from the side panel and stopped the turn.' : 'Plan dropped as the user asked.',
    taskListCleared
      ? 'Its steps no longer apply and the task list is cleared; follow the user\'s instructions from here.'
      : 'Its steps no longer apply; it had already finished, so your current task list stays. Follow the user\'s instructions from here.',
    `The plan is kept on disk as superseded (ADDOM's plan file${copy}).`,
    `Ask the user what to do next, and whether to keep the plan as superseded or delete it (plan_drop with delete_plan_id ${plan.planId}, in Plan or Execute mode; ADDOM asks the user to confirm).`,
  ].join(' ')
}

/**
 * Deletes a dropped or replaced plan: ADDOM's files always, and the project copy only while it still
 * holds the plan's own text (an edited copy is the user's and stays).
 */
export function deleteDroppedPlan(projectRoot, { planId = '', ...options } = {}) {
  const { plan: active } = readPlanState(projectRoot, options)
  if (active.planId && active.planId === planId) throw new Error('This plan is still active. Drop it first: plan_drop without delete_plan_id.')
  let content = ''
  const managed = readPlanState(projectRoot, { ...options, planId }).plan
  if (!managed?.planId) return { deleted: false, reason: 'plan_not_found' }
  try { content = managed.document?.filePath ? fs.readFileSync(managed.document.filePath, 'utf8') : '' } catch { content = '' }
  const copy = resolveProjectPlanCopy(projectRoot, managed.document)
  const copyOwned = Boolean(copy && content && projectPlanCopySaved(projectRoot, managed.document, content))
  deleteInactivePlanFiles(projectRoot, { ...options, planId })
  let projectCopy = copy && fs.existsSync(copy.filePath) ? 'kept_edited' : 'none'
  if (copyOwned) {
    try { fs.rmSync(copy.filePath, { force: true }); projectCopy = 'deleted' } catch { projectCopy = 'delete_failed' }
  }
  return { deleted: true, planId, projectCopy, projectCopyPath: copy?.relativePath || '' }
}
