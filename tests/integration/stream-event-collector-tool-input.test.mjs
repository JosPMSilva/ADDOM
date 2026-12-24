import test from 'node:test'
import assert from 'node:assert/strict'

import { createStreamEventCollector } from '../../src/main/api-clients/ai-provider-adapter-stream-helpers.mjs'

test('local tool argument deltas count as progress but open no provider tool row', () => {
  const statuses = []
  const collector = createStreamEventCollector({ onProviderToolStatus: (payload) => statuses.push(payload) })

  assert.equal(collector.handleChunk({ type: 'tool-input-start', id: 'call_local', toolName: 'list_directory' }), false)
  assert.equal(collector.handleChunk({ type: 'tool-input-delta', id: 'call_local', delta: '{"path":"notes"}' }), true)

  assert.deepEqual(statuses, [])
  assert.deepEqual(collector.providerToolStatuses, [])
})

test('provider-executed tool calls still report their input start and deltas', () => {
  const statuses = []
  const collector = createStreamEventCollector({ onProviderToolStatus: (payload) => statuses.push(payload) })

  collector.handleChunk({ type: 'tool-input-start', id: 'call_hosted', toolName: 'web_search', providerExecuted: true })
  collector.handleChunk({ type: 'tool-input-delta', id: 'call_hosted', delta: '{"query":"x"}' })

  assert.deepEqual(statuses.map((s) => [s.type, s.toolCallId]), [
    ['tool-input-start', 'call_hosted'],
    ['tool-input-delta', 'call_hosted'],
  ])
})
