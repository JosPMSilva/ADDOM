import test from 'node:test'
import assert from 'node:assert/strict'
import { deriveRegistryPricingProfiles } from '../../src/main/moa/registry-pricing-profiles.mjs'

function findProfile(list, providerId, model) {
  return (Array.isArray(list) ? list : []).find((row) => (
    String(row?.providerId || '').toLowerCase() === String(providerId).toLowerCase()
    && String(row?.model || '').toLowerCase() === String(model).toLowerCase()
  )) || null
}

test('deriveRegistryPricingProfiles seeds curated pricing rows from canonical model registry', () => {
  const profiles = deriveRegistryPricingProfiles()
  assert.ok(Array.isArray(profiles))
  assert.ok(profiles.length > 10)

  const gpt54 = findProfile(profiles, 'openai', 'gpt-5.4')
  assert.ok(gpt54)
  assert.ok(Number(gpt54.inputUsdPer1kTokens) > 0)
  assert.ok(Number(gpt54.outputUsdPer1kTokens) > 0)
})
