// The user can leave a plan at any stage: plan_drop ends it, clears its steps from the task
// list and keeps its files; with delete_plan_id it removes a dropped plan's files, and always asks first.
import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'

import {
  readPlanState,
  savePlanDirection,
  selectPlanAuthoringProfile,
  writeManagedPlanDocument,
} from '../../src/main/chat/plan-runtime-state.mjs'
import { readTaskList, writeTaskList } from '../../src/main/chat/task-list-state.mjs'
import { planDrop, planImplement } from '../../src/main/tools/todo-tools.mjs'
import { resolveModeCapability } from '../../src/main/chat/turn-mode.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { buildPlanLifecycleProjection } from '../../src/main/chat/plan-lifecycle-event.mjs'
import { applyDeferredToolSurface, listDeferredToolFamilies, searchDeferredTools } from '../../src/main/chat/deferred-tool-surface.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { getDecisionTitle } from '../../src/renderer/components/tool-approval-decision-title.mjs'

function setup(t, threadId) {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-drop-'))
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-drop-project-'))
  t.after(() => { fs.rmSync(userDataPath, { recursive: true, force: true }); fs.rmSync(projectRoot, { recursive: true, force: true }) })
  const options = { threadId, userDataPath }
  const direction = savePlanDirection(projectRoot, { summary: 'Add a retry budget to the uploader.', expected_revision: 0 }, options)
  const selected = selectPlanAuthoringProfile(projectRoot, { selected_profile: 'implementation',
    expected_revision: direction.plan.revision, expected_direction_revision: direction.plan.direction.revision }, options)
  const ready = writeManagedPlanDocument(projectRoot, { content: '# Retry budget\n\nCap the uploader retries.',
    expected_revision: selected.plan.revision }, options)
  return { projectRoot, options, ready }
}

test('plan_drop leaves a plan under implementation: no active plan, no steps, files kept', async (t) => {
  const { projectRoot, options } = setup(t, 'drop-implementing')
  await planImplement(projectRoot, {}, { ...options, mode: 'execute' })
  writeTaskList(projectRoot, { tasks: [{ content: 'Add the retry budget.', status: 'in_progress' }] }, options)
  assert.equal(readTaskList(projectRoot, options).tasks.length, 1, 'Execute keeps the list for the approved plan')

  const result = await planDrop(projectRoot, {}, { ...options, mode: 'execute' })
  assert.equal(result.plan.lifecycle, 'superseded')
  assert.equal(result.plan.supersededByPlanId, '')
  assert.match(result.note, /no longer apply/)
  assert.equal(readPlanState(projectRoot, options).plan.planId, '', 'the thread has no active plan')
  assert.equal(readTaskList(projectRoot, options)?.tasks?.length || 0, 0, 'its steps left the task list')
  const kept = readPlanState(projectRoot, { ...options, planId: result.dropped_plan_id }).plan
  assert.equal(kept.lifecycle, 'superseded')
  assert.ok(fs.existsSync(kept.document.filePath), 'the plan file stays on disk')

  const projection = buildPlanLifecycleProjection(result, {}, options.threadId)
  assert.equal(projection.channel, 'chat:plan-lifecycle-event')
  assert.equal(projection.payload.kind, 'plan_dropped')
  assert.equal(projection.payload.threadId, options.threadId)

  const again = await planDrop(projectRoot, {}, { ...options, mode: 'execute' })
  assert.equal(again.event, undefined, 'nothing left to drop')
})

test('plan_drop leaves a plan under review and clears a list kept beside it; notes stay', async (t) => {
  const { projectRoot, options } = setup(t, 'drop-review')
  writeTaskList(projectRoot, { tasks: [{ content: 'Own step', status: 'pending' }], add_notes: ['Keep me'] }, options)
  const result = await planDrop(projectRoot, {}, { ...options, mode: 'plan' })
  assert.equal(result.plan.lifecycle, 'superseded')
  const list = readTaskList(projectRoot, options)
  assert.equal(list.tasks.length, 0)
  assert.deepEqual(list.notes.map((note) => note.text), ['Keep me'])
})

test('plan_drop with delete_plan_id removes a dropped plan and its unedited project copy, and keeps an edited copy', async (t) => {
  const { projectRoot, options, ready } = setup(t, 'drop-delete')
  const copyPath = path.join(projectRoot, ready.plan.document.projectCopyPath)
  assert.ok(fs.existsSync(copyPath), 'the plan has a project copy')
  await assert.rejects(planDrop(projectRoot, { delete_plan_id: ready.plan.planId }, options), /still active/)

  const dropped = await planDrop(projectRoot, {}, options)
  const managedPath = readPlanState(projectRoot, { ...options, planId: dropped.dropped_plan_id }).plan.document.filePath
  await assert.rejects(planDrop(projectRoot, { delete_plan_id: dropped.dropped_plan_id }, { ...options, mode: 'thinking' }), /Thinking/)
  const result = await planDrop(projectRoot, { delete_plan_id: dropped.dropped_plan_id }, options)
  assert.deepEqual([result.deleted, result.projectCopy], [true, 'deleted'])
  assert.equal(fs.existsSync(managedPath), false)
  assert.equal(fs.existsSync(copyPath), false)

  const second = setup(t, 'drop-delete-edited')
  const editedPath = path.join(second.projectRoot, second.ready.plan.document.projectCopyPath)
  fs.writeFileSync(editedPath, '# My own notes\n')
  const secondDrop = await planDrop(second.projectRoot, {}, second.options)
  const kept = await planDrop(second.projectRoot, { delete_plan_id: secondDrop.dropped_plan_id }, second.options)
  assert.equal(kept.projectCopy, 'kept_edited')
  assert.equal(fs.readFileSync(editedPath, 'utf8'), '# My own notes\n')
})

test('plan_drop runs in every mode without asking; deleting asks every time, Full access included', () => {
  for (const mode of ['execute', 'plan', 'thinking']) assert.equal(resolveModeCapability('plan_drop', mode).allowed, true, mode)
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'plan_drop', permissionMode, toolInput: {} }).action, 'approve', permissionMode)
    const decision = resolveToolApprovalPromptDecision({ toolName: 'plan_drop', permissionMode, toolInput: { delete_plan_id: 'p1' } })
    assert.deepEqual([decision.action, decision.confirmEachTime], ['prompt', true], permissionMode)
  }
  assert.equal(getDecisionTitle({ toolName: 'plan_drop', t: (_key, { defaultValue }) => defaultValue }), 'Delete plan', 'the card says what it asks for')
})

test('plan_drop waits behind tool_search under Plans, and a search for dropping the plan finds it', () => {
  const { tools, deferredTools } = applyDeferredToolSurface({ tools: toAISDKTools('ask', true), toolSurfaceKind: 'addom_native', toolSurfaceComponents: ['addom_native'] }, { loading: 'fallback' })
  assert.equal(Object.hasOwn(tools, 'plan_drop'), false, 'not in the listed tools')
  assert.ok(listDeferredToolFamilies(deferredTools).some((family) => family.title === 'Plans' && family.tools.includes('plan_drop')))
  assert.equal(searchDeferredTools({ query: 'drop the plan' }, deferredTools).matchedToolNames[0], 'plan_drop')
})

test('the delete prompt names the plan from ADDOM\'s record: its title and project copy', async (t) => {
  const { projectRoot, options } = setup(t, 'drop-delete-card')
  const dropped = await planDrop(projectRoot, {}, options)
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = options.userDataPath
  t.after(() => { if (previous === undefined) delete process.env.ADDOM_USER_DATA_PATH; else process.env.ADDOM_USER_DATA_PATH = previous })
  const { prepareToolApprovalInput } = await import('../../src/main/chat/chat-tool-step-approval.mjs')
  const { approvalToolInput } = await prepareToolApprovalInput({
    tc: { name: 'plan_drop' }, toolInput: { delete_plan_id: dropped.dropped_plan_id }, projectFolder: projectRoot, threadId: options.threadId,
  })
  assert.equal(approvalToolInput.delete_plan_id, dropped.dropped_plan_id)
  assert.equal(approvalToolInput.plan_title, 'Retry budget')
  assert.match(approvalToolInput.path, /\.addom\/plans\/.+\.md$/)
})
