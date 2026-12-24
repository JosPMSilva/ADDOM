import test from 'node:test'
import assert from 'node:assert/strict'
import { buildManagedPlanImplementationPrompt } from '../../src/common/chat/managed-plan-implementation-prompt.mjs'
import { MAX_TASKS } from '../../src/main/chat/task-list-state.mjs'

test('implementation keeps the accepted document intact and records progress through the task list', () => {
  const handoff = { planId: 'accepted-plan', revision: 7, threadId: 'thread-one' }
  const content = '# Plan\n\nFix src/math.js and run its tests.'
  const prompt = buildManagedPlanImplementationPrompt({ handoff, content })
  assert.ok(prompt.includes(JSON.stringify(handoff)))
  assert.ok(prompt.endsWith(content))
  assert.match(prompt, /accepted document is immutable and is the specification/)
  assert.match(prompt, /The plan is already approved: do not call plan_implement\./)
  // The list is always written, even for a one-step plan, and covers every phase unless the plan or user narrows it.
  assert.match(prompt, /Start with task_list_write: one task per implementation step or phase the plan asks to build/)
  assert.match(prompt, /covering all of them unless the plan or the user limits the build/)
  assert.match(prompt, /even when the plan has a single step/)
  // A plan longer than the list's cap: the rule names the cap the list enforces, so the first write
  // fits.
  assert.match(prompt, new RegExp(`The list holds at most ${MAX_TASKS} tasks: when the plan has more steps, join neighboring ones into one task, in order\\.`))
  assert.match(prompt, /completed work and verification in your final answer/)
})

test('a built prompt parses back by position into its handoff, directives and plan; other text does not', async () => {
  const { parseManagedPlanImplementationPrompt } = await import('../../src/common/chat/managed-plan-implementation-prompt.mjs')
  const handoff = { planId: 'accepted-plan', revision: 7, threadId: 'thread-one', planPath: '.addom/plans/plan.md' }
  const content = '# Plan\n\nManaged Plan.md:\nstays in the plan.'
  const parsed = parseManagedPlanImplementationPrompt(buildManagedPlanImplementationPrompt({ handoff, content }))
  assert.deepEqual(parsed.handoff, handoff)
  assert.equal(parsed.content, content)
  assert.ok(parsed.preamble.startsWith('[ADDOM Accepted Managed Plan]\n') && parsed.preamble.endsWith('final answer.'))
  for (const text of ['Fix it.', '[ADDOM Accepted Managed Plan]\nnot json\nManaged Plan.md:\nx', '[ADDOM Accepted Managed Plan]\n[1]\nManaged Plan.md:\nx',
    ` [ADDOM Accepted Managed Plan]\n{}\nManaged Plan.md:\nx`, '[ADDOM Accepted Managed Plan]\n{}\nno label']) {
    assert.equal(parseManagedPlanImplementationPrompt(text), null, text)
  }
})
