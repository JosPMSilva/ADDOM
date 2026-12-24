import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

import {
  normalizeChatTurnOptions,
  persistTurnUserMessage,
  persistCompactionCommandUserMessage,
  resolveEffectiveTurnUserMessage,
} from '../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs'
import { sanitizeHistoryMessageForModel } from '../../src/renderer/components/chat/chat-panel-attachment-utils.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'

test('Plan action turn options retain only a bounded typed lifecycle action', () => {
  const input = {
    planAction: {
      kind: 'synthesize_direction',
      planId: 'plan-1',
      requestId: 'request-1',
      expectedRevision: 4,
      expectedDirectionRevision: 3,
      expectedAnswerRevision: 2,
      ignored: 'drop-me',
    },
  }
  const expected = {
    kind: 'synthesize_direction',
    planId: 'plan-1',
    requestId: 'request-1',
    expectedRevision: 4,
    expectedDirectionRevision: 3,
    expectedAnswerRevision: 2,
  }
  assert.deepEqual(normalizeChatTurnOptions(input).planAction, expected)
  assert.deepEqual(preloadNormalizers.normalizeChatTurnOptions(input).planAction, expected)

  const revision = {
    planAction: {
      kind: 'revise_plan',
      planId: 'plan-1',
      requestId: 'plan-revision-1',
      expectedRevision: 8,
      expectedDirectionRevision: 3,
      ignored: 'drop-me',
    },
  }
  const expectedRevision = {
    kind: 'revise_plan',
    planId: 'plan-1',
    requestId: 'plan-revision-1',
    expectedRevision: 8,
    expectedDirectionRevision: 3,
  }
  assert.deepEqual(normalizeChatTurnOptions(revision).planAction, expectedRevision)
  assert.deepEqual(preloadNormalizers.normalizeChatTurnOptions(revision).planAction, expectedRevision)
})

test('persistTurnUserMessage keeps attachment parts when the visible prompt is empty', () => {
  const persistedEvents = []
  persistTurnUserMessage({
    persistTimelineEvent: (kind, payload) => persistedEvents.push({ kind, ...payload }),
    userMessage: '',
    fallbackUserEntry: {
      role: 'user',
      content: [{ type: 'image', attachmentId: 'att-1', mediaType: 'image/png', filename: 'diagram.png' }],
    },
    turnId: 'turn-image',
    meta: { threadId: 'thread-1', providerId: 'openai' },
  })

  assert.equal(persistedEvents[0].kind, 'user_message')
  assert.deepEqual(persistedEvents[0].meta.userContentParts, [{
    type: 'image',
    attachmentId: 'att-1',
    kind: 'image',
    mediaType: 'image/png',
    filename: 'diagram.png',
  }])
})

const require = createRequire(import.meta.url)
const preloadNormalizers = require('../../src/preload/preload-normalizers.cjs')

test('resolveEffectiveTurnUserMessage prefers explicit currentUserMessage over persisted history', () => {
  const result = resolveEffectiveTurnUserMessage({
    hasExplicitCurrentUserMessage: true,
    currentUserMessage: 'Use the new prompt, not the previous one.',
    messages: [
      { role: 'user', content: 'Previous prompt from persisted history.' },
      { role: 'assistant', content: 'Old answer.' },
    ],
  })

  assert.equal(result.userMessage, 'Use the new prompt, not the previous one.')
  assert.equal(result.fallbackUserMessage, 'Previous prompt from persisted history.')
})

test('resolveEffectiveTurnUserMessage keeps an explicit empty prompt empty (plan turns)', () => {
  const result = resolveEffectiveTurnUserMessage({
    hasExplicitCurrentUserMessage: true,
    currentUserMessage: '',
    messages: [
      { role: 'user', content: 'Should not replace an intentional empty prompt.' },
    ],
  })

  assert.equal(result.userMessage, '')
  assert.equal(result.fallbackUserMessage, 'Should not replace an intentional empty prompt.')
})

test('resolveEffectiveTurnUserMessage falls back to the latest persisted user text content', () => {
  const result = resolveEffectiveTurnUserMessage({
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'Earlier prompt.' }] },
      { role: 'assistant', content: 'Answer.' },
      { role: 'user', content: [{ type: 'text', text: 'Latest prompt from history.' }] },
    ],
  })

  assert.equal(result.userMessage, 'Latest prompt from history.')
  assert.equal(result.fallbackUserMessage, 'Latest prompt from history.')
})

test('chat turn option normalizers preserve only supported processing modes', () => {
  assert.equal(normalizeChatTurnOptions({ processingMode: 'fast' }).processingMode, 'fast')
  assert.equal(normalizeChatTurnOptions({ processingMode: 'turbo' }).processingMode, undefined)
  assert.equal(preloadNormalizers.normalizeChatTurnOptions({ processingMode: 'standard' }).processingMode, 'standard')
  assert.equal(preloadNormalizers.normalizeChatTurnOptions({ processingMode: 'turbo' }).processingMode, undefined)
})

test('chat turn option normalizers discard obsolete renderer-owned plan state', () => {
  const legacyPlanState = {
    mode: 'plan',
    summary: 'Renderer-owned state must not cross the preload boundary.',
    canonicalPlan: { messageId: 'legacy_plan' },
  }

  for (const normalize of [normalizeChatTurnOptions, preloadNormalizers.normalizeChatTurnOptions]) {
    assert.equal(normalize({ planState: legacyPlanState }).planState, undefined)
  }
})

test('chat turn option normalizers preserve only bounded required agent delegation fields', () => {
  const input = {
    route: 'orchestrated_fanout',
    ignored: 'drop me',
    tasks: Array.from({ length: 105 }, (_, index) => ({
      task_id: ` task_${index + 1} `,
      agentRoleId: ` role_${index + 1} `,
      agentRole: ` Reviewer ${index + 1} `,
      instruction: ` Inspect surface ${index + 1}. `,
      injected_context: 'x'.repeat(10_000),
      expected_output_format: 'Return findings.',
      providerId: 'must-not-cross-renderer-boundary',
    })),
  }

  for (const normalize of [normalizeChatTurnOptions, preloadNormalizers.normalizeChatTurnOptions]) {
    const required = normalize({ requiredAgentDelegation: input }).requiredAgentDelegation
    assert.equal(required.route, 'orchestrated_fanout')
    assert.equal(required.tasks.length, 100)
    assert.deepEqual(Object.keys(required.tasks[0]).sort(), [
      'agentRole',
      'agentRoleId',
      'expected_output_format',
      'injected_context',
      'instruction',
      'task_id',
    ])
    assert.equal(required.tasks[0].task_id, 'task_1')
    assert.equal(required.tasks[0].injected_context.length, 4_000)
  }
})

 test('standalone compaction commands survive hydration without entering model history', () => {
  const events = []
  persistCompactionCommandUserMessage({
    persistTimelineEvent: (kind, payload) => events.push({ kind, ...payload }),
    turnOptions: normalizeChatTurnOptions({ openai: { forceManualCompaction: true, commandOnly: true } }),
    threadId: 'thread-compact', turnId: 'turn-compact',
  })
  assert.equal(events.length, 1)
  assert.equal(events[0].content, '/compact')
  assert.equal(events[0].turn, 'turn-compact')
  const mapped = mapTimelineFromPersistedEvents([{
    ...events[0], eventId: 1, turnId: events[0].turn, createdAt: 100,
  }])
  const user = mapped.timeline.find(row => row?.message?.role === 'user')?.message
  assert.equal(user.content, '/compact')
  assert.equal(sanitizeHistoryMessageForModel(user), null)
  assert.equal(sanitizeHistoryMessageForModel({ role: 'user', content: 'Please explain /compact.' }).content, 'Please explain /compact.')
  for (const openai of [{}, { forceManualCompaction: true }, { commandOnly: true }]) {
    persistCompactionCommandUserMessage({ persistTimelineEvent: (kind, payload) => events.push({kind, ...payload}), turnOptions: { openai } })
  }
  assert.equal(events.length, 1)
})
