import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveCompactionThresholds } from '../../src/common/chat/compaction-thresholds.mjs'

const route = { providerId: 'anthropic', model: 'claude-haiku-5-5', authMethod: 'api_key', inputLimitTokens: 1000000 }
test('price-tier avoidance is the default below the window point', () => {
  const normal = resolveCompactionThresholds(route)
  assert.equal(normal.triggerTokens, 95000)
  assert.equal(normal.priceSource, 'default')
})
test('the user compact-at value replaces the price and auto-compact defaults, under the window point', () => {
  const policy = resolveCompactionThresholds({ ...route, configuredTriggerTokens: 900000, compactionTriggerTokens: 95000 })
  assert.equal(policy.triggerTokens, 850000)
  assert.equal(policy.priceSource, 'user_trigger_override')
  assert.equal(policy.requestedTriggerTokens, 900000)
  assert.equal(policy.priceNotice.accepted, true)
  assert.equal(resolveCompactionThresholds({ ...route, configuredTriggerTokens: 200000 }).triggerTokens, 200000)
})
