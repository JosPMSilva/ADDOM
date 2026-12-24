import test from 'node:test'
import assert from 'node:assert/strict'
import { estimateDelegationCost } from '../../src/main/moa/cost-estimator.mjs'
import { deriveRegistryPricingProfiles } from '../../src/main/moa/registry-pricing-profiles.mjs'

function pickPricedOpenAIModel(pricingProfiles = []) {
  return (Array.isArray(pricingProfiles) ? pricingProfiles : []).find((row) => (
    String(row?.providerId || '').trim().toLowerCase() === 'openai'
  ))?.model || 'gpt-5-mini'
}

function makeTask(taskId, agentRoleId, instruction = 'Review implementation', expected = 'Bullet list') {
  return {
    task_id: taskId,
    agent_role_id: agentRoleId,
    instruction,
    injected_context: 'src/main/ipc-handlers/chat.mjs\nFocus on cost and reliability.',
    expected_output_format: expected,
  }
}

test('estimateDelegationCost returns partial request-fee confidence for Perplexity models', () => {
  const pricingProfiles = deriveRegistryPricingProfiles()
  const packet = estimateDelegationCost({
    tasks: [makeTask('t1', 'pplx')],
    roles: [{ id: 'pplx', name: 'research', providerId: 'perplexity', model: 'sonar-pro' }],
    pricingProfiles,
  })

  assert.equal(packet.usdAvailable, true)
  assert.equal(packet.estimateConfidence, 'partial_request_fee')
  assert.match(String(packet.pricingWarning || ''), /request-fee|partial/i)
  assert.equal(packet.perTask.length, 1)
  assert.equal(packet.perTask[0].estimateConfidence, 'partial_request_fee')
})

test('estimateDelegationCost returns token_plus_pricing for registry-priced non-request-fee models', () => {
  const pricingProfiles = deriveRegistryPricingProfiles()
  const model = pickPricedOpenAIModel(pricingProfiles)
  const packet = estimateDelegationCost({
    tasks: [makeTask('t1', 'oa')],
    roles: [{ id: 'oa', name: 'coder', providerId: 'openai', model }],
    pricingProfiles,
  })

  assert.equal(packet.usdAvailable, true)
  assert.equal(packet.estimateConfidence, 'token_plus_pricing')
  assert.equal(packet.perTask[0].usdAvailable, true)
  assert.equal(packet.perTask[0].estimateConfidence, 'token_plus_pricing')
  assert.ok(Number(packet.estimatedUsd) > 0)
})

test('estimateDelegationCost falls back to token_only when no pricing profile is available', () => {
  const packet = estimateDelegationCost({
    tasks: [makeTask('t1', 'oa')],
    roles: [{ id: 'oa', name: 'coder', providerId: 'openai', model: 'gpt-4o-mini' }],
    pricingProfiles: [],
  })

  assert.equal(packet.usdAvailable, false)
  assert.equal(packet.estimatedUsd, null)
  assert.equal(packet.estimateConfidence, 'token_only')
})
