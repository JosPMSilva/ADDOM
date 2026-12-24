import test from 'node:test'
import assert from 'node:assert/strict'

import { compactPlanToolResult, formatToolResultForDisplay } from '../../src/common/chat/tool-result-display.mjs'

test('tool result display summarizes plan results without object coercion', () => {
  const display = formatToolResultForDisplay('plan_read', {
    todos: [
      { id: 'task_1', content: 'Review runtime', status: 'completed' },
    ],
    summary: 'Plan approved, revision 6. Execute progress: 1 of 1 steps completed.',
  })

  assert.equal(display, 'Plan approved, revision 6. Execute progress: 1 of 1 steps completed.')
})

test('tool result display renders structured question payloads as readable clarification text', () => {
  const display = formatToolResultForDisplay('question_user', {
    header: 'Schema Choice',
    question: 'Patch-first only?',
    options: [
      { label: 'Yes', description: 'Use patch-first only' },
      { label: 'No', description: 'Keep direct write tools too' },
    ],
  })

  assert.match(display, /Schema Choice:/)
  assert.match(display, /Patch-first only\?/)
  assert.match(display, /- Yes: Use patch-first only/)
  assert.match(display, /- No: Keep direct write tools too/)
  // A header that already ends in punctuation gets no colon ("What next?", not "What next?:").
  assert.match(formatToolResultForDisplay('question_user', { header: 'What next?', question: 'Keep it?' }), /^What next\?\nKeep it\?/)
})

test('plan mutation tool results drop redundant plan text and internal lifecycle events while preserving row identity', () => {
  const planMarkdown = '# Plan\n\n## Steps\n\n1. Ship it\n2. Verify it'
  const writeResult = {
    savedCopyPath: '.addom/plans/2026-12-08-ship.md',
    plan: {
      planId: 'plan_1',
      revision: 3,
      lifecycle: 'ready_for_review',
      direction: { summary: 'Verbose direction history', questions: [{ id: 'q1', prompt: 'Which?' }] },
      document: { kind: 'managed_plan', planId: 'plan_1', revision: 3, projectCopyPath: '.addom/plans/2026-12-08-ship.md' },
    },
    document: {
      kind: 'managed_plan',
      planId: 'plan_1',
      revision: 3,
      projectCopyPath: '.addom/plans/2026-12-08-ship.md',
      projectCopySaved: true,
      content: planMarkdown,
    },
    event: { kind: 'plan_document_ready', planId: 'plan_1', revision: 3 },
    addomState: 'ADDOM state: Plan mode · revision 3',
  }

  const display = formatToolResultForDisplay('plan_document_write', writeResult)
  const parsed = JSON.parse(display)
  assert.equal(Object.keys(parsed)[0], 'savedCopyPath')
  assert.equal(parsed.savedCopyPath, '.addom/plans/2026-12-08-ship.md')
  assert.equal('event' in parsed, false)
  assert.equal('addomState' in parsed, false)
  assert.equal('direction' in parsed.plan, false)
  assert.equal('content' in parsed.document, false)
  assert.equal(parsed.document.contentChars, planMarkdown.length)
  assert.equal(parsed.document.contentLines, 6)
  assert.equal(display.includes('Ship it'), false)

  // Direction updates drop the duplicate internal event payload while keeping plan and draftingContext.
  const directionCompact = compactPlanToolResult('plan_direction_update', {
    plan: { planId: 'plan_1', revision: 1, direction: { summary: 'Keep direction' } },
    draftingContext: { instructions: 'Draft now.' },
    event: { kind: 'plan_direction_ready', direction: { summary: 'Keep direction' } },
  })
  assert.equal('event' in directionCompact, false)
  assert.equal(directionCompact.plan.direction.summary, 'Keep direction')
  assert.equal(directionCompact.draftingContext.instructions, 'Draft now.')

  // plan_read and plan_implement keep explicit plan content; plan_implement drops only internal event.
  const readCompact = compactPlanToolResult('plan_read', { plan: { revision: 3 }, content: planMarkdown })
  assert.equal(readCompact.content, planMarkdown)
  const implCompact = compactPlanToolResult('plan_implement', {
    plan: { revision: 4 },
    content: planMarkdown,
    event: { kind: 'plan_updated', revision: 4 },
  })
  assert.equal(implCompact.content, planMarkdown)
  assert.equal('event' in implCompact, false)
})
