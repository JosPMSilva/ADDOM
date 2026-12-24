import test from 'node:test'
import assert from 'node:assert/strict'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { mapActivityToCanonicalExecutionEvents } from '../../src/renderer/store/chat/live-execution-store-activity.mjs'
import { reduceCanonicalExecutionEvent } from '../../src/renderer/store/chat/live-execution-canonical-reducer.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { hasUnresolvedExecutionFailures, summarizeExecutionActions } from '../../src/renderer/components/chat/execution-collapsed-summary.mjs'
import { toToolEventInput } from '../../src/main/chat/tool-event-mapper.mjs'

const t = (_key, values) => values.defaultValue
function project(calls) {
  let state = {}
  for (const [index, [toolName, isError]] of calls.entries()) {
    let payload
    recordToolStepOutcome({ tc: { name: toolName }, toolInput: {}, toolEventInput: {}, result: isError ? 'Tool error: invalid field' : 'ok', isError,
      decision: 'approved', threadId: 'thread', turnId: 'turn', stepId: `step-${index}`, sequence: index + 1, startedAt: index + 1, finishedAt: index + 2,
      send: (channel, value) => { if (channel === 'chat:tool-result') payload = value },
    })
    for (const event of mapActivityToCanonicalExecutionEvents({ ...payload, type: 'result', id: `result-${index}`, sessionId: `step-${index}`, eventKind: 'tool_result', kind: 'tool_result' })) state = reduceCanonicalExecutionEvent(state, event)
  }
  return buildExecutionStreamItems(state.turnsById.turn, { tools: true })
}

test('two failed plan calls followed by success recover the header while retaining evidence', () => {
  const items = project([['plan_direction_update', true], ['plan_direction_update', true], ['plan_direction_update', false]])
  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
  assert.doesNotMatch(summarizeExecutionActions({ items, t }), /failed/)
  assert.equal(items[0].items.filter(item => item.state === 'failed').length, 2)
})

test('success of a different unnamed plan tool never hides the failed tool', () => {
  const items = project([['plan_direction_update', true], ['plan_read', false]])
  assert.equal(hasUnresolvedExecutionFailures({ items }), true)
  assert.match(summarizeExecutionActions({ items, t }), /1 step failed/)
})

test('a failed retry after success remains unresolved, including legacy history', () => {
  const items = project([['plan_direction_update', true], ['plan_direction_update', false], ['plan_direction_update', true]])
  assert.equal(hasUnresolvedExecutionFailures({ items }), true)
  assert.match(summarizeExecutionActions({ items, t }), /1 step failed/)
  const events = [true, false].map((isError, index) => ({ id: `event-${index}`, sessionId: `legacy-${index}`, kind: 'tool_result', toolName: 'plan_direction_update', activity: { isError } }))
  assert.equal(hasUnresolvedExecutionFailures({ events }), false)
  assert.equal(hasUnresolvedExecutionFailures({ items: [{ kind: 'tool', toolKind: 'tool', sessionId: 'a', state: 'failed' }, { kind: 'tool', toolKind: 'tool', sessionId: 'b', state: 'succeeded' }] }), true)
})

test('plan direction events retain bounded diagnostic fields instead of an empty input', () => {
  const value = toToolEventInput('plan_direction_update', { recommended_plan_profile: 'implementation', recommendation_rationale: 'x'.repeat(181), draft_recommended_plan: true, questions: [], expected_revision: 0 })
  assert.equal(value.recommended_plan_profile, 'implementation')
  assert.equal(value.recommendation_rationale_chars, 181)
  assert.equal(value.draft_recommended_plan, true)
})

test('a failed plan_document_write without a path recovers when its retry writes Plan.md', () => {
  let state = {}
  const steps = [
    { isError: true, result: 'old_text did not match the managed plan document.', writeArtifactMeta: null },
    { isError: false, result: 'Saved Plan.md', writeArtifactMeta: { filePath: '.addom/plans/Plan.md', changeType: 'updated' } },
  ]
  for (const [index, step] of steps.entries()) {
    let payload
    recordToolStepOutcome({
      tc: { name: 'plan_document_write' }, toolInput: { edits: [] }, toolEventInput: { edits: [] },
      result: step.result, isError: step.isError, decision: 'approved', writeArtifactMeta: step.writeArtifactMeta,
      threadId: 'thread', turnId: 'turn', stepId: `plan-${index}`, sequence: index + 1, startedAt: index + 1, finishedAt: index + 2,
      send: (channel, value) => { if (channel === 'chat:tool-result') payload = value },
    })
    for (const event of mapActivityToCanonicalExecutionEvents({ ...payload, type: 'result', id: `res-${index}`, sessionId: `plan-${index}`, eventKind: 'tool_result', kind: 'tool_result' })) {
      state = reduceCanonicalExecutionEvent(state, event)
    }
  }
  const items = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.equal(items[0].label, 'Failed to write file · old_text did not match the managed plan document.')
  assert.equal(items[1].label, 'Wrote Plan.md')
  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
  assert.doesNotMatch(summarizeExecutionActions({ items, t }), /failed/)
})

test('browser_element_not_found is not counted as denied and clears after a succeeding browser step', () => {
  let state = {}
  const steps = [
    { decision: 'denied', denyReason: 'policy_denied', isError: true, toolErrorCode: 'browser_element_not_found', result: 'Browser element not found: browser_action. This tool call did not run.' },
    { decision: 'approved', denyReason: '', isError: false, toolErrorCode: '', result: 'Clicked button' },
  ]
  for (const [index, step] of steps.entries()) {
    let payload
    recordToolStepOutcome({
      tc: { name: 'browser_action' }, toolInput: { action: 'click', selector: '#go' }, toolEventInput: { action: 'click', selector: '#go' },
      result: step.result, isError: step.isError, decision: step.decision, denyReason: step.denyReason, toolErrorCode: step.toolErrorCode,
      threadId: 'thread', turnId: 'turn', stepId: `browser-${index}`, sequence: index + 1, startedAt: index + 1, finishedAt: index + 2,
      send: (channel, value) => { if (channel === 'chat:tool-result') payload = value },
    })
    for (const event of mapActivityToCanonicalExecutionEvents({ ...payload, type: 'result', id: `bres-${index}`, sessionId: `browser-${index}`, eventKind: 'tool_result', kind: 'tool_result' })) {
      state = reduceCanonicalExecutionEvent(state, event)
    }
  }
  const items = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  const summary = summarizeExecutionActions({ items, t })
  assert.doesNotMatch(summary, /denied/i)
  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
})

test('a plan read is its own read step, never a plan update, and its success does not settle a failed update', () => {
  const items = project([['plan_read', false], ['planning_skill_read', false]])
  assert.deepEqual(items.map(item => [item.toolKind, item.label]), [['plan_read', 'Read plan'], ['plan_read', 'Read plan']])
  assert.doesNotMatch(summarizeExecutionActions({ items, t }), /Updated plan/)
  const failed = project([['plan_direction_update', true], ['plan_read', false]])
  assert.equal(hasUnresolvedExecutionFailures({ items: failed }), true)
})
