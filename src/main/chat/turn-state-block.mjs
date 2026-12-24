import fs from 'node:fs'
import { describeModeToolCeiling, isPlanModeOnlyTool, normalizeChatMode } from './turn-mode.mjs'
import { readPlanState } from './plan-runtime-state.mjs'
import {
  buildActivePlanAuthoringPrompt,
  buildActivePlanDecisionPrompt,
  buildPlanActionPrompt,
} from './plan-runtime-prompts.mjs'
import { describePlanLifecycle } from './plan-lifecycle-text.mjs'
import { isApprovedPlanFinished } from '../../common/chat/managed-plan-progress.mjs'
import { renderUnfinishedReads } from './turn-read-progress.mjs'
import { createTurnClock } from './local-time-line.mjs'
import { readTaskList, recordTaskListTurn, renderTaskListForModel, STALE_TASK_LIST_STEPS } from './task-list-state.mjs'
import { getDb } from '../memory/db.mjs'
import { headCheckpointId, readStoredCheckpoint } from './continuity/checkpoint-store.mjs'

export const TURN_STATE_MARKER = '[ADDOM Turn State]'
export const TURN_STATE_END_MARKER = '[ADDOM Turn State END]'

const TURN_STATE_HEADER = `${TURN_STATE_MARKER}\nADDOM renders this block from its durable state for every request. It is not a user message. `
  + 'It replaces any earlier Turn State, and any mode, plan stage or next step stated in older messages or summaries. '
  + 'It is internal runtime state: do not acknowledge, confirm or repeat it in progress notes or replies.'

function modeOnlyBlock(mode, planLine = '') {
  return [TURN_STATE_HEADER, `Mode: ${mode}.`, describeModeToolCeiling(mode), planLine, TURN_STATE_END_MARKER].filter(Boolean).join('\n')
}

// A plan has ended when a newer one superseded it or every step of the approved plan is done.
function planEnded(plan) {
  return plan?.lifecycle === 'superseded' || isApprovedPlanFinished(plan)
}

// Outside plan mode, the thread's live plan document is named so a question about the plan
// leads to reading it rather than to an older summary. It is rendered per request from the
// plan record, so it never piles up across compactions; an ended or deleted plan has no line.
function activePlanDocumentLine(projectRoot, options) {
  let plan = null
  try { plan = readPlanState(projectRoot, options).plan } catch { return '' }
  const filePath = plan?.planId && !planEnded(plan) ? String(plan.document?.filePath || '') : ''
  if (!filePath || !fs.existsSync(filePath)) return ''
  return `Plan document: ${filePath} · revision ${Number(plan.document.revision || plan.revision || 0)} · ${describePlanLifecycle(plan.lifecycle)}. `
    + 'Read it before answering a question about the plan.'
}

// The one next-step table: the long form goes to the Turn State block, the short one to the state line.
function nextPlanStep(plan, actionRunning) {
  const revision = Number(plan?.revision || 0)
  const stage = plan?.direction?.stage || ''
  switch (plan?.lifecycle) {
    case 'awaiting_decision':
      if (stage === 'collecting_answers') return { short: 'wait for the user\'s Direction Card answers',
        long: 'Wait for the user\'s answers in the Direction Card. Do not repeat its questions in prose.' }
      if (stage === 'synthesizing') return actionRunning
        ? { short: 'plan_direction_finalize once', long: 'Call plan_direction_finalize once, as the lifecycle action above says.' }
        : { short: 'wait for ADDOM\'s direction synthesis', long: 'ADDOM runs the direction synthesis. Do not write the plan yet.' }
      return { short: 'wait for the user to accept the direction',
        long: 'Wait for the user to accept the direction by choosing a plan-authoring profile, or to request changes.' }
    case 'drafting':
      return { short: `plan_document_write with expected_revision ${revision}`,
        long: `Write the complete managed plan with the selected profile, then call plan_document_write with expected_revision ${revision}.` }
    case 'revising': {
      const pending = Array.isArray(plan.review?.pendingChanges) ? plan.review.pendingChanges.length : 0
      return { short: `plan_document_write with expected_revision ${revision}`
        + (pending ? ` and ${pending} pending review change${pending === 1 ? '' : 's'}` : ''),
      long: `Apply every pending review change, steps included, in one plan_document_write call with exact edits and expected_revision ${revision}.` }
    }
    case 'ready_for_review':
      return { short: 'wait for the user\'s review; do not implement',
        long: 'The managed plan document is under the user\'s review. Answer questions about it; changes arrive as review annotations. Do not implement it.' }
    case 'approved':
      return { short: 'wait for the user to switch to Execute',
        long: 'The plan is approved. Implementation starts only when the user switches to execute mode. To replace it, call plan_direction_update.' }
    case 'superseded':
      return { short: 'plan_direction_update for a new plan',
        long: 'This plan was superseded. To plan new work, inspect the repository evidence, then call plan_direction_update.' }
    default:
      return { short: 'plan_direction_update',
        long: 'Inspect the repository evidence, then call plan_direction_update: zero questions and draft_recommended_plan: true when no clarification is needed, otherwise one to five focused questions.' }
  }
}

function pendingReviewChanges(plan) {
  const changes = plan?.lifecycle === 'revising' && Array.isArray(plan.review?.pendingChanges) ? plan.review.pendingChanges : []
  if (changes.length === 0) return ''
  return ['Pending review changes:', ...changes.map((change, index) => [
    `${index + 1}. Instruction: ${change.instruction}`,
    ...(change.blockKind || change.blockId
      ? [`   Target block: ${change.blockKind || 'block'}${change.blockId ? ` (${change.blockId})` : ''}`]
      : []),
    ...(change.headingAnchor ? [`   Section: ${change.headingAnchor}`] : []),
    ...(change.blockText ? [`   Block text: ${change.blockText}`] : []),
  ].join('\n'))].join('\n')
}

// The mode and the active plan step, rendered from durable state for each
// request. It is never stored in the thread history (only earlier copies sent
// in this turn stay in the request), so a summary cannot restate an old mode
// or step over it. A strict render validates the
// typed lifecycle action as the turn starts; later renders drop an action
// that is no longer pending, since its own tool call completed it.
export function buildTurnStateBlock(projectRoot = '', { threadId = '', mode = 'execute', planAction = null,
  strict = false, ...storageOptions } = {}) {
  const normalizedMode = normalizeChatMode(mode)
  const options = { threadId, mode: normalizedMode, ...storageOptions }
  if (normalizedMode !== 'plan') return modeOnlyBlock(normalizedMode, activePlanDocumentLine(projectRoot, options))
  const { plan } = readPlanState(projectRoot, options)
  let actionPrompt = ''
  if (planAction) {
    try { actionPrompt = buildPlanActionPrompt(projectRoot, { ...options, action: planAction }) }
    catch (error) { if (strict) throw error }
  }
  const planLine = plan.planId
    ? `Plan: ${plan.planId} · revision ${plan.revision} · lifecycle ${plan.lifecycle}${plan.direction?.stage ? ` · direction stage ${plan.direction.stage}` : ''}`
    : 'Plan: none yet.'
  return [
    TURN_STATE_HEADER,
    'Mode: plan.',
    describeModeToolCeiling('plan'),
    planLine,
    buildActivePlanDecisionPrompt(projectRoot, options),
    buildActivePlanAuthoringPrompt(projectRoot, options),
    // The revision action lists the same changes with the document they apply to.
    actionPrompt ? `Running lifecycle action:\n${actionPrompt}` : pendingReviewChanges(plan),
    `Next step: ${nextPlanStep(plan, !!actionPrompt).long}`,
    TURN_STATE_END_MARKER,
  ].filter(Boolean).join('\n')
}

// One line of mode and plan state read from disk, never from the conversation. Plan tool
// results and mode refusals carry it as structured data (addomState, stateLine), and only the
// model's copy ends with it, after any preview, so a cut result still has it and the card does not.
export function buildPlanStateLine(projectRoot = '', { threadId = '', mode = 'execute', planAction = null, ...storageOptions } = {}) {
  const normalizedMode = normalizeChatMode(mode)
  const modeName = normalizedMode === 'plan' ? 'Plan' : normalizedMode === 'thinking' ? 'Thinking' : 'Execute'
  let plan = null
  try { plan = readPlanState(projectRoot, { threadId, mode: normalizedMode, ...storageOptions }).plan }
  catch { return `ADDOM state: ${modeName} mode · plan state unreadable` }
  const planPart = plan?.planId
    ? `plan ${describePlanLifecycle(plan.lifecycle)} · revision ${Number(plan.revision || 0)}`
    : 'no plan yet'
  // In Execute, the user may order a plan under review implemented in chat instead of pressing Implement.
  const orderInChat = normalizedMode === 'execute' && plan?.lifecycle === 'ready_for_review' && plan.document
    ? ' · if the user orders it implemented, call plan_implement first' : ''
  if (normalizedMode !== 'plan') return `ADDOM state: ${modeName} mode · ${planPart}${orderInChat}`
  return `ADDOM state: Plan mode · ${planPart} · next: ${nextPlanStep(plan, Boolean(planAction)).short}`
}

// Files the turn has read only in part go inside the block, before its end marker. Key routes
// render the block for every request, so the positions survive any compaction (turn-read-progress.mjs).
function beforeEnd(block, text) {
  if (!text) return block
  const end = block.lastIndexOf(TURN_STATE_END_MARKER)
  return end < 0 ? block : `${block.slice(0, end)}${text}\n${block.slice(end)}`
}

function withReadProgress(block, { threadId, turnId }) {
  return beforeEnd(block, renderUnfinishedReads({ threadId, turnId }))
}

// The thread's open task list and its notes ride in the block in Execute, so compaction never
// drops them. Rendering only reads; the renderer's creation counts the turn.
const showsTaskList = (taskList, mode) => Boolean(taskList) && normalizeChatMode(mode) === 'execute'

// The model's steps after the list's last write that the newest checkpoint holds: its tool-call
// rows up to the newest event the checkpoint covers, summarized or kept as text. The write's own
// call row comes before the write, so it is never counted.
function stepsCoveredSinceWrite(threadId, list) {
  const written = Date.parse(list?.updatedAt || '')
  if (!threadId || !Number.isFinite(written)) return 0
  const db = getDb()
  const id = headCheckpointId(db, threadId)
  const checkpoint = id ? readStoredCheckpoint(db, threadId, id) : null
  const through = Math.max(Number(checkpoint?.throughEventId) || 0, Number(checkpoint?.keptThroughEventId) || 0)
  if (!through) return 0
  return Number(db.prepare(`SELECT count(*) AS n FROM chat_events WHERE thread_id = ? AND kind = 'tool_pending' AND event_id <= ? AND created_at > ?`)
    .get(threadId, through, written)?.n) || 0
}

// Whether the model has run enough tool calls since its last task change to be reminded. A yes/no,
// so the block stays byte-stable between requests.
export function taskListIsStale(threadId, list, db = getDb()) {
  const changed = Date.parse(list?.tasksUpdatedAt || '')
  if (!threadId || !list?.tasks?.length || !Number.isFinite(changed)) return false
  const row = db.prepare(`SELECT count(*) AS n FROM (SELECT 1 FROM chat_events WHERE thread_id = ? AND kind = 'tool_pending' AND created_at > ? LIMIT ?)`)
    .get(threadId, changed, STALE_TASK_LIST_STEPS)
  return Number(row?.n) >= STALE_TASK_LIST_STEPS
}

function withTaskList(block, projectRoot, { threadId, mode, taskList }) {
  if (!showsTaskList(taskList, mode)) return { block, taskListStale: false }
  let list = null
  try { list = readTaskList(projectRoot, { threadId }) } catch { return { block, taskListStale: false } }
  let stepsSinceWrite = 0
  // The age is extra: an unreadable checkpoint store leaves it out, never the list.
  try { stepsSinceWrite = list ? stepsCoveredSinceWrite(threadId, list) : 0 } catch { /* list without its age */ }
  let taskListStale = false
  try { taskListStale = taskListIsStale(threadId, list) } catch { /* list without the reminder */ }
  return { block: beforeEnd(block, renderTaskListForModel(list, { stepsSinceWrite, taskListStale })), taskListStale }
}

// An unreadable store leaves that section out, never the block.
function sectionText(source) {
  if (typeof source !== 'function') return ''
  try { return String(source() || '').trim() } catch { return '' }
}

// taskList false (the advanced.toml switch) leaves the task list out.
// One renderer serves one turn, so creating it ages the notes by one (idempotent per turn id;
// without a turn id nothing is counted).
// helpers lists the helpers this chat started, so the root can continue one by id.
// gitBranch names the checked-out branch, which the user can switch between turns.
// clock gives the user's local date and time, as the same text until it is due again.
// peers says what other threads of this project are doing, so their changes are not mistaken for noise.
export function createTurnStateRenderer(projectRoot = '', { threadId = '', turnId = '', mode = 'execute', planAction = null,
  taskList = false, gitBranch = null, helpers = null, commands = null, peers = null, clock = createTurnClock() } = {}) {
  if (showsTaskList(taskList, mode)) {
    // An unreadable store must never stop the turn; the render then leaves the list out.
    try { recordTaskListTurn(projectRoot, { threadId, turnId }) } catch { /* render still runs */ }
  }
  const render = () => {
    let block
    try { block = buildTurnStateBlock(projectRoot, { threadId, mode, planAction }) }
    // An unreadable plan store still names the mode and its tools.
    catch { block = modeOnlyBlock(normalizeChatMode(mode)) }
    // A compaction can keep the row an earlier copy follows: a new checkpoint starts the copies
    // over with one fresh copy after it, task list and read progress included.
    try { render.lastEpoch = threadId ? headCheckpointId(getDb(), threadId) || '' : '' } catch { render.lastEpoch = '' }
    const sections = [clock(render.lastEpoch), sectionText(gitBranch), sectionText(helpers), sectionText(commands), sectionText(peers)]
    const listed = withTaskList(block, projectRoot, { threadId, mode, taskList })
    // What needs a new copy where earlier copies stay in the request: the task list and read
    // progress leave it out, since the tool results that change them say so; the reminder stays.
    render.lastChangeKey = [sections.reduce(beforeEnd, block), listed.taskListStale ? 'task list stale' : ''].join('\n')
    return withReadProgress(sections.reduce(beforeEnd, listed.block), { threadId, turnId })
  }
  render.lastChangeKey = ''
  render.lastEpoch = ''
  return render
}

// The result for a call the chat mode does not allow. It names the mode and what it allows; the
// next plan step is in the state line, which the caller appends to the model's copy only.
export function buildModeToolRefusal(projectRoot = '', { toolName = '', mode = 'execute' } = {}) {
  void projectRoot
  const normalizedMode = normalizeChatMode(mode)
  const subject = `Tool error: ${String(toolName || 'this tool').trim()} did not run.`
  if (normalizedMode === 'thinking') {
    return `${subject} Thinking mode is read-only: files, commands, terminals and agents stay untouched. `
      + 'Answer from what the read-only tools show, or ask the user to switch to Execute.'
  }
  if (normalizedMode !== 'plan') {
    return isPlanModeOnlyTool(toolName)
      ? `${subject} The plan workflow (plan state, direction, plan document, planning skills) runs only in Plan mode, `
        + 'and switching modes is the user\'s choice. Continue in Execute, or ask the user to switch to Plan.'
      : subject
  }
  return `${subject} Plan mode: project files are read-only, and commands, terminals and agents do not run.`
}

// The refusal text plus the state line its caller appends to the model's copy.
export function buildModeToolRefusalOutcome(projectRoot = '', { toolName = '', threadId = '', mode = 'execute', planAction = null } = {}) {
  return {
    result: buildModeToolRefusal(projectRoot, { toolName, mode }),
    stateLine: buildPlanStateLine(projectRoot, { threadId, mode, planAction }),
  }
}
