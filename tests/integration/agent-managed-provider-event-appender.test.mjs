import test from 'node:test'
import assert from 'node:assert/strict'

import { createManagedProviderEventAppender } from '../../src/main/agents/agent-managed-provider-event-appender.mjs'

function createHarness() {
  const appended = []
  const discovered = []
  const appender = createManagedProviderEventAppender({
    collaborationProjection: {
      materializeProviderDiscoveredChild(_entry, event) {
        discovered.push(event)
      },
    },
    draft(kind, fields) {
      return { kind, ...fields }
    },
    eventStore: {
      append(event) {
        if (
          (event.kind === 'agent_commentary_delta' || event.kind === 'agent_reasoning_delta' || event.kind === 'agent_assistant_delta')
          && (typeof event.payload?.delta !== 'string' || !event.payload.delta)
        ) {
          throw new TypeError('event.payload.delta must be a non-empty string')
        }
        appended.push(event)
        return event
      },
    },
    repository: {
      getProviderEventScope() {
        return {
          parentNodeId: null,
          providerCorrelationKey: 'corr_1',
        }
      },
    },
  })
  return {
    appended,
    discovered,
    append(providerEvent, adapterId = 'addom-managed') {
      appender(
        { runId: 'run_1', nodeId: 'node_1', attemptId: 'attempt_1', adapterId },
        providerEvent,
      )
    },
  }
}

test('managed provider event appender drops empty deltas and keeps whitespace-only chunks between words', () => {
  const { appended, append } = createHarness()

  append({
    providerEventId: 'empty-1',
    kind: 'commentary',
    occurredAt: 1,
    payload: { delta: '' },
  })
  append({
    providerEventId: 'missing-1',
    kind: 'reasoning',
    occurredAt: 4,
    payload: {},
  })
  append({
    providerEventId: 'ok-1',
    kind: 'commentary',
    occurredAt: 5,
    payload: { delta: 'Alive.' },
  })

  assert.equal(appended.length, 1)
  assert.equal(appended[0].kind, 'agent_commentary_delta')
  assert.equal(appended[0].payload.delta, 'Alive.')

  for (const [n, kind] of ['assistant_delta', 'commentary', 'reasoning'].entries()) {
    append({ providerEventId: `ws-${n}`, kind, occurredAt: 10 + n, payload: { delta: ' ' } })
  }
  assert.deepEqual(appended.slice(1).map(row => row.payload.delta), [' ', ' ', ' '])
})

test('managed provider event appender maps provider text payloads onto delta', () => {
  const { appended, append } = createHarness()

  append({
    providerEventId: 'text-1',
    kind: 'commentary',
    occurredAt: 1,
    payload: { text: 'From native adapter.' },
  })
  append({
    providerEventId: 'text-ws',
    kind: 'reasoning',
    occurredAt: 2,
    payload: { text: '\n' },
  })

  assert.equal(appended.length, 2)
  assert.equal(appended[0].payload.delta, 'From native adapter.')
  assert.equal(appended[1].payload.delta, '\n')
})

test('managed provider event appender keeps assistant answer deltas out of commentary', () => {
  const { appended, append } = createHarness()

  append({
    providerEventId: 'assistant-1',
    kind: 'assistant_delta',
    occurredAt: 1,
    payload: { text: '{"summary":"transport payload"}', presentation: 'user' },
  })

  assert.equal(appended.length, 1)
  assert.equal(appended[0].kind, 'agent_assistant_delta')
  assert.equal(appended[0].payload.delta, '{"summary":"transport payload"}')
  assert.equal(appended[0].payload.presentation, 'user')
})

test('managed provider event appender prefers non-empty text when delta is trim-empty', () => {
  const { appended, append } = createHarness()

  append({
    providerEventId: 'dual-1',
    kind: 'commentary',
    occurredAt: 1,
    payload: { delta: '\n', text: 'Recovered from text.' },
  })

  assert.equal(appended.length, 1)
  assert.equal(appended[0].payload.delta, 'Recovered from text.')
})
