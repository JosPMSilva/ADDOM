import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-quiet-final-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'profile')
const { registerProject, createThread, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createChatStreamDelivery } = await import('../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs')
const { finalizeRoundWithoutTools } = await import('../../src/main/chat/chat-turn-events.mjs')
const { planActionSettled, planCardEndsTurn } = await import('../../src/main/chat/plan-lifecycle-event.mjs')
const { savePlanDirection, selectPlanAuthoringProfile, writeManagedPlanDocument } = await import('../../src/main/chat/plan-runtime-state.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
after(() => { closeDb(); fs.rmSync(fixture, { recursive: true, force: true }) })

function draftingPlan(projectFolder, threadId) {
  const direction = savePlanDirection(projectFolder, { summary: 'Bootstrap the agent.', expected_revision: 0 }, { threadId })
  const selected = selectPlanAuthoringProfile(projectFolder, {
    selected_profile: 'implementation',
    expected_revision: direction.plan.revision,
    expected_direction_revision: direction.plan.direction.revision,
  }, { threadId })
  assert.equal(selected.plan.lifecycle, 'drafting')
  return selected.plan
}

// The last round of a draft_plan turn: text and no tool call, stopReason stop, usage 575 output /
// 147 reasoning. Its text must not be dropped.
function finishLikeRoundThree({ projectFolder, threadId, turnId, planAction, text }) {
  const sent = []
  const delivery = createChatStreamDelivery({
    event: { sender: { isDestroyed: () => false, send: (channel, payload) => sent.push({ channel, payload }) } },
    activeThreadId: threadId, activeTurnId: turnId, activeAssistantMessageId: `${turnId}-assistant`,
    providerId: 'anthropic', runtime: 'anthropic',
    quietFinal: () => planActionSettled(planAction, { projectFolder, threadId }),
  })
  finalizeRoundWithoutTools({
    send: delivery.send, persistTimelineEvent: delivery.persistTimelineEvent, commitFinalTurn: delivery.commitFinalTurn,
    assistantText: text, mode: 'plan', providerId: 'anthropic', model: 'claude-haiku-5-5',
    threadId, turnId, round: 3, stopReason: 'stop', assistantMessageId: `${turnId}-assistant`,
  })
  return listTimeline(threadId).filter(row => row.turnId === turnId)
}

test('a draft_plan turn that ends before the plan is written keeps its answer, and a blank end is not allowed', () => {
  const { project } = registerProject(path.join(fixture, 'unsettled'))
  const { thread } = createThread(project.id, 'Plan')
  const plan = draftingPlan(project.path, thread.id)
  const planAction = { kind: 'draft_plan', planId: plan.planId, expectedRevision: plan.revision, expectedDirectionRevision: plan.direction.revision }
  assert.equal(planActionSettled(planAction, { projectFolder: project.path, threadId: thread.id }), false,
    'not settled, so the round runner does not allow a blank completion')
  const rows = finishLikeRoundThree({ projectFolder: project.path, threadId: thread.id, turnId: 'turn-unsettled', planAction,
    text: 'I could not write the plan: the repository is empty.' })
  const final = rows.find(row => row.kind === 'assistant_message')
  assert.equal(final?.content, 'I could not write the plan: the repository is empty.')
})

test('a draft_plan turn whose plan was written stays quiet and records the dropped closing text', () => {
  const { project } = registerProject(path.join(fixture, 'settled'))
  const { thread } = createThread(project.id, 'Plan')
  const plan = draftingPlan(project.path, thread.id)
  const planAction = { kind: 'draft_plan', planId: plan.planId, expectedRevision: plan.revision, expectedDirectionRevision: plan.direction.revision }
  const ready = writeManagedPlanDocument(project.path, { content: '# Plan\n\n## Steps\n\n- Bootstrap', expected_revision: plan.revision },
    { threadId: thread.id })
  assert.equal(ready.plan.lifecycle, 'ready_for_review')
  assert.equal(planActionSettled(planAction, { projectFolder: project.path, threadId: thread.id }), true)
  const rows = finishLikeRoundThree({ projectFolder: project.path, threadId: thread.id, turnId: 'turn-settled', planAction,
    text: 'The plan is ready for review.' })
  assert.equal(rows.some(row => row.kind === 'assistant_message'), false, 'the plan card is the review surface')
  const completed = rows.find(row => row.kind === 'turn_completed')
  assert.equal(completed?.meta?.status, 'ok')
  assert.equal(completed?.meta?.droppedFinalTextChars, 'The plan is ready for review.'.length)
  // The prompt asks for no answer, so an obedient model ends blank: quiet, with nothing dropped.
  const blank = finishLikeRoundThree({ projectFolder: project.path, threadId: thread.id, turnId: 'turn-settled-blank', planAction, text: '' })
  assert.equal(blank.some(row => row.kind === 'assistant_message'), false)
  const blankCompleted = blank.find(row => row.kind === 'turn_completed')
  assert.equal(blankCompleted?.meta?.status, 'ok')
  assert.equal('droppedFinalTextChars' in (blankCompleted?.meta || {}), false)
})

test('no plan action, or one for an unknown plan, is never settled', () => {
  assert.equal(planActionSettled(null), false)
  assert.equal(planActionSettled({ kind: 'revise_plan', planId: 'missing', requestId: 'r1' }, { projectFolder: path.join(fixture, 'none') }), false)
})

test('a turn may end without words only when its last step put up the plan card', () => {
  const step = (toolName, extra = {}) => ({ toolName, decision: 'approved', isError: false, ...extra })
  assert.equal(planCardEndsTurn([step('read_file'), step('plan_direction_update')]), true)
  assert.equal(planCardEndsTurn([step('plan_document_write')]), true)
  assert.equal(planCardEndsTurn([step('plan_direction_update'), step('read_file')]), false, 'more work came after the card')
  assert.equal(planCardEndsTurn([step('plan_direction_update', { isError: true })]), false)
  assert.equal(planCardEndsTurn([step('plan_direction_update', { decision: 'denied' })]), false)
  assert.equal(planCardEndsTurn([]), false)
})
