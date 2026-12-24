import test from 'node:test'
import assert from 'node:assert/strict'
import { enforceMoaProductionGuardrails } from '../../src/common/moa/moa-guardrails.mjs'
import { DEFAULT_MOA_POLICY, normalizeMoaPolicy } from '../../src/main/moa/moa-policy.mjs'

test('production delegation leaves agent calls uncapped by default and keeps a chosen call cap', () => {
  const fresh = enforceMoaProductionGuardrails({ moaPolicy: normalizeMoaPolicy(undefined, DEFAULT_MOA_POLICY) })
  assert.equal(fresh.moaPolicy.maxAgentCalls, 0)
  for (const [configured, expected] of [[undefined, 0], [0, 0], [2, 2], [6, 6], [30, 30], [200, 200], [500, 200], [-3, 0]]) {
    const guarded = enforceMoaProductionGuardrails({ moaPolicy: { maxAgentCalls: configured } })
    assert.equal(guarded.moaPolicy.maxAgentCalls, expected)
    assert.equal(guarded.moaPolicy.agentWriteAccessEnabled, true)
  }
})

test('enforceMoaProductionGuardrails keeps role and policy write choices with useful caps', () => {
  const guarded = enforceMoaProductionGuardrails({
    moaRoles: Array.from({ length: 25 }).map((_, idx) => ({
      id: `role_${idx + 1}`,
      name: `Role ${idx + 1}`,
      providerId: 'openai',
      model: 'gpt-4o',
      canWriteFiles: true,
    })),
    moaPolicy: {
      maxTasksPerDelegation: 20,
      maxAgentCalls: 20,
      agentWriteAccessEnabled: true,
    },
  })

  assert.equal(guarded.moaRoles.length, 20)
  assert.ok(guarded.moaRoles.every((row) => row.canWriteFiles === true))
  assert.equal(guarded.moaPolicy.maxTasksPerDelegation, 6)
  assert.equal(guarded.moaPolicy.maxAgentCalls, 20)
  assert.equal(guarded.moaPolicy.maxConsecutiveNearDuplicateExplorationRounds, 8)
  assert.equal(guarded.moaPolicy.maxAgentStagedFilesPerTask, 12)
  assert.equal(guarded.moaPolicy.maxAgentStagedFilesPerDelegation, 24)
  assert.equal(guarded.moaPolicy.agentWriteAccessEnabled, true)
  assert.equal(enforceMoaProductionGuardrails({ moaPolicy: { agentWriteAccessEnabled: false } }).moaPolicy.agentWriteAccessEnabled, false)
  assert.equal('runtimeRoleAllowedToolClasses' in guarded.moaPolicy, false)
})
