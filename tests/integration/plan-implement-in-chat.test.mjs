// The user can order a plan under review implemented in chat instead of pressing Implement. The model's
// plan_implement call makes the button's change, so the side pane and the composer settle and a later
// click cannot start a second implementation. ADDOM checks the limits, never the user's wording.
import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'

import {
  addPlanReviewChange,
  readPlanState,
  savePlanDirection,
  selectPlanAuthoringProfile,
  writeManagedPlanDocument,
} from '../../src/main/chat/plan-runtime-state.mjs'
import { planImplement } from '../../src/main/tools/todo-tools.mjs'
import { resolveModeCapability, PLAN_WORKFLOW_TOOL_NAMES } from '../../src/main/chat/turn-mode.mjs'
import { buildPlanLifecycleProjection } from '../../src/main/chat/plan-lifecycle-event.mjs'
import { buildPlanStateLine } from '../../src/main/chat/turn-state-block.mjs'
import { resolveManagedPlanPrimaryAction } from '../../src/renderer/components/chat/document-companion-plan-review.mjs'

function setup(t, threadId) {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-chat-'))
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-chat-project-'))
  t.after(() => { fs.rmSync(userDataPath, { recursive: true, force: true }); fs.rmSync(projectRoot, { recursive: true, force: true }) })
  const options = { threadId, userDataPath }
  const direction = savePlanDirection(projectRoot, { summary: 'Add a retry budget to the uploader.', expected_revision: 0 }, options)
  const selected = selectPlanAuthoringProfile(projectRoot, { selected_profile: 'implementation',
    expected_revision: direction.plan.revision, expected_direction_revision: direction.plan.direction.revision }, options)
  const ready = writeManagedPlanDocument(projectRoot, { content: '# Plan\n\nCap the uploader retries.\n\n## Steps\n\n1. Add the retry budget.',
    expected_revision: selected.plan.revision }, options)
  return { projectRoot, options, ready }
}

test('plan_implement approves a plan under review, returns its text, and settles the Implement button', async (t) => {
  const { projectRoot, options, ready } = setup(t, 'chat-order')
  assert.equal(resolveManagedPlanPrimaryAction(ready.plan)?.kind, 'implement')
  assert.match(buildPlanStateLine(projectRoot, { ...options, mode: 'execute' }), /call plan_implement first/)

  const result = await planImplement(projectRoot, {}, { ...options, mode: 'execute' })
  assert.equal(result.plan.lifecycle, 'approved')
  assert.match(result.content, /Add the retry budget/)
  // The chat order starts the build as the button does: the task list first, even for one step.
  assert.match(result.note, /^Start with task_list_write: one task per implementation step or phase/)
  assert.match(result.note, /even when the plan has a single step/)
  assert.equal(readPlanState(projectRoot, options).plan.lifecycle, 'approved')
  assert.equal(resolveManagedPlanPrimaryAction(result.plan), null, 'no Implement button for an approved plan')
  assert.doesNotMatch(buildPlanStateLine(projectRoot, { ...options, mode: 'execute' }), /plan_implement/)

  // The same lifecycle event the side pane and the composer already listen to.
  const projection = buildPlanLifecycleProjection(result, {}, options.threadId)
  assert.equal(projection.channel, 'chat:plan-lifecycle-event')
  assert.equal(projection.payload.lifecycle, 'approved')
  assert.equal(projection.payload.planId, result.plan.planId)

  const again = await planImplement(projectRoot, {}, { ...options, mode: 'execute' })
  assert.equal(again.event, undefined, 'a second order changes nothing')
  assert.match(again.note, /already approved/)
})

test('plan_implement refuses a plan with pending review changes, and runs in Execute only', async (t) => {
  const { projectRoot, options, ready } = setup(t, 'pending-changes')
  addPlanReviewChange(projectRoot, { expected_revision: ready.plan.revision, heading_anchor: 'Steps', block_id: 'paragraph-1',
    block_kind: 'paragraph', block_text: 'Add the retry budget.', instruction: 'Cap it at three.' }, options)
  await assert.rejects(planImplement(projectRoot, {}, { ...options, mode: 'execute' }), /pending review changes/)
  assert.equal(readPlanState(projectRoot, options).plan.lifecycle, 'ready_for_review')

  assert.ok(PLAN_WORKFLOW_TOOL_NAMES.includes('plan_implement'))
  assert.equal(resolveModeCapability('plan_implement', 'execute').allowed, true)
  for (const mode of ['plan', 'thinking']) assert.equal(resolveModeCapability('plan_implement', mode).allowed, false, mode)
})
