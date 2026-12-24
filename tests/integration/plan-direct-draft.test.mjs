import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { planDirectionUpdate, planDocumentWrite } from '../../src/main/tools/todo-tools.mjs'
import { readPlanState } from '../../src/main/chat/plan-runtime-state.mjs'
import { WORKSPACE_TOOLS } from '../../src/main/tools/tool-definitions-workspace.mjs'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-direct-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const project = path.join(root, 'project')
  fs.mkdirSync(project)
  return { project, options: { threadId: 'plan-direct', userDataPath: path.join(root, 'data'), mode: 'plan' } }
}
const direction = {
  summary: 'Add the missing parser regression test.', questions: [], expected_revision: 0,
  recommended_plan_profile: 'implementation', recommendation_rationale: 'A small, bounded change.',
  draft_recommended_plan: true,
}

test('the model can choose direct authoring and save a reviewable plan in the same turn', async t => {
  const { project, options } = fixture(t)
  const result = await planDirectionUpdate(project, direction, options)
  assert.equal(result.plan.lifecycle, 'drafting')
  assert.equal(result.plan.profile.selectedProfile, 'implementation')
  assert.equal(result.plan.profile.directionRevision, result.plan.direction.revision)
  assert.match(result.draftingContext.instructions, /plan/i)
  const plan = '# Parser regression\n\nThe parser drops a trailing comma.\n\n## Steps\n\n1. Add a failing test.\n2. Fix the parser.'
  const written = await planDocumentWrite(project, { expected_revision: result.plan.revision, content: plan }, options)
  assert.equal(written.plan.lifecycle, 'ready_for_review')
  assert.equal(written.document.content, plan)
  assert.equal(readPlanState(project, options).plan.lifecycle, 'ready_for_review')
})

test('direct drafting names invalid fields and preserves revision until a corrected retry', async t => {
  const { project, options } = fixture(t)
  for (const [patch, message] of [
    [{ recommended_plan_profile: undefined }, /recommended_plan_profile.*required/],
    [{ recommended_plan_profile: 'unknown' }, /recommended_plan_profile.*implementation/],
    [{ recommendation_rationale: undefined }, /recommendation_rationale.*required/],
    [{ recommendation_rationale: ' ' }, /recommendation_rationale.*required/],
    [{ recommendation_rationale: 'x'.repeat(181) }, /recommendation_rationale.*180/],
  ]) {
    await assert.rejects(planDirectionUpdate(project, { ...direction, ...patch }, options), message)
    assert.equal(readPlanState(project, options).plan.revision, 0)
  }
  const result = await planDirectionUpdate(project, { ...direction, recommendation_rationale: 'x'.repeat(180) }, options)
  assert.equal(result.plan.lifecycle, 'drafting')
})

test('the drafting schema publishes its conditional requirements and exact rationale cap', () => {
  const schema = WORKSPACE_TOOLS.find(tool => tool.name === 'plan_direction_update').parameters
  assert.equal(schema.properties.recommendation_rationale.maxLength, 180)
  assert.match(schema.properties.recommended_plan_profile.description, /[Rr]equired.*draft_recommended_plan/)
  assert.match(schema.properties.recommendation_rationale.description, /[Rr]equired.*draft_recommended_plan/)
  assert.match(schema.properties.draft_recommended_plan.description, /recommended_plan_profile.*recommendation_rationale/)
  const invalid = validateToolInput('plan_direction_update', { ...direction, recommendation_rationale: 'x'.repeat(181) })
  assert.equal(invalid.success, false)
  assert.match(invalid.error.message, /recommendation_rationale is 181 characters; the limit is 180/)
  assert.equal(validateToolInput('plan_direction_update', { ...direction, recommendation_rationale: '🙂'.repeat(180) }).success, true)
})

test('direct authoring cannot skip questions, invent a profile or bypass stale revisions', async t => {
  const { project, options } = fixture(t)
  await assert.rejects(planDirectionUpdate(project, {
    ...direction, questions: [{ id: 'q', question: 'Which parser?' }],
  }, options), /clarification/)
  await assert.rejects(planDirectionUpdate(project, {
    ...direction, recommended_plan_profile: 'unknown',
  }, options), /recommended_plan_profile/)
  assert.equal(readPlanState(project, options).plan.revision, 0)
  const result = await planDirectionUpdate(project, direction, options)
  await assert.rejects(planDirectionUpdate(project, direction, options), /[Ss]tale/)
  assert.equal(readPlanState(project, options).plan.revision, result.plan.revision)
})

test('a model that needs answers keeps the direction workflow and cannot write early', async t => {
  const { project, options } = fixture(t)
  const result = await planDirectionUpdate(project, {
    ...direction, draft_recommended_plan: false, questions: [{ id: 'q', question: 'Which parser?' }],
  }, options)
  assert.equal(result.plan.lifecycle, 'awaiting_decision')
  assert.equal(result.plan.direction.stage, 'collecting_answers')
  await assert.rejects(planDocumentWrite(project, { content: '# Too soon', expected_revision: result.plan.revision }, options), /accepted plan direction/)
})
