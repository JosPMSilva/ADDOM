import test from 'node:test'
import assert from 'node:assert/strict'

import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'

test('a hydrated plan_document_ready event adds no execution-stream noise', () => {
  const mapped = mapTimelineFromPersistedEvents([{
    eventId: 41,
    kind: 'plan_document_ready',
    turnId: 'turn_plan',
    createdAt: 100,
    content: 'Managed plan ready for review.',
    meta: {
      threadId: 'thread_plan',
      projectRoot: 'C:\\repo',
      planId: 'plan_1',
      revision: 4,
      lifecycle: 'ready_for_review',
      document: {
        kind: 'managed_plan',
        planId: 'plan_1',
        filePath: 'C:\\user-data\\plan_1.md',
        revision: 4,
      },
    },
  }])

  assert.equal(mapped.toolActivity.length, 0)
})

function planDocumentReadyEvent(eventId, turnId) {
  return {
    eventId,
    kind: 'plan_document_ready',
    turnId,
    createdAt: eventId,
    content: 'Managed plan ready for review.',
    meta: {
      threadId: 'thread_plan',
      projectRoot: 'C:\repo',
      planId: 'plan_1',
      revision: 4,
      lifecycle: 'ready_for_review',
      plan: {
        planId: 'plan_1',
        lifecycle: 'ready_for_review',
        direction: { stage: 'review', summary: 'Localize the button.' },
        document: { planId: 'plan_1', revision: 4 },
      },
    },
  }
}

const implementAction = {
  eventId: 52,
  kind: 'user_action',
  turnId: 'turn_implement',
  createdAt: 52,
  content: '',
  meta: { timelineAction: 'implement_plan', threadId: 'thread_plan', turnId: 'turn_implement' },
}

test('an implemented plan no longer offers its direction after hydration', () => {
  const mapped = mapTimelineFromPersistedEvents([planDocumentReadyEvent(41, 'turn_plan'), implementAction])

  assert.equal(mapped.pendingPlanDirection, null)
  assert.equal(mapped.messages.filter((message) => message.timelineAction === 'implement_plan').length, 1)
})

test('a plan written after an implementation offers its direction again', () => {
  const mapped = mapTimelineFromPersistedEvents([
    planDocumentReadyEvent(41, 'turn_plan'),
    implementAction,
    planDocumentReadyEvent(63, 'turn_next_plan'),
  ])

  assert.equal(mapped.pendingPlanDirection.lifecycle, 'ready_for_review')
})

test('a plan ended with Terminate plan no longer offers its direction after hydration, and keeps its marker', () => {
  const terminateAction = { ...implementAction, eventId: 53, turnId: 'turn_terminate', meta: { timelineAction: 'terminate_plan', threadId: 'thread_plan', turnId: 'turn_terminate' } }
  const mapped = mapTimelineFromPersistedEvents([planDocumentReadyEvent(41, 'turn_plan'), terminateAction])

  assert.equal(mapped.pendingPlanDirection, null)
  assert.equal(mapped.messages.filter((message) => message.timelineAction === 'terminate_plan').length, 1)
})
