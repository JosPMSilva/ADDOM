import test from 'node:test'
import assert from 'node:assert/strict'
import { agentRateLimitRetryDelay } from '../../src/main/moa/agent-runtime-helpers.mjs'

test('agent rate-limit waits honor Retry-After and bounded backoff', () => {
  assert.equal(agentRateLimitRetryDelay(1, 0), 2000)
  assert.equal(agentRateLimitRetryDelay(2, 1), 4000)
  assert.equal(agentRateLimitRetryDelay(1, 7), 7000)
  assert.equal(agentRateLimitRetryDelay(1, 31), null)
})
