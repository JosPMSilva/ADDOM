import test from 'node:test'
import assert from 'node:assert/strict'
import { resolvePreCallPromptBudgetProfile } from '../../src/main/chat/chat-stream-precall-budget-profile.mjs'
import { resolveProviderPromptBudgetProfile } from '../../src/main/chat/provider-prompt-budget-profile.mjs'

function observation(inputTpmLimit) {
  return {
    inputTpmLimit, lastObservedAt: Date.now(), profileSource: 'observed_headers',
    confidence: 'observed_stable', organizationId: 'org_fixture', workspaceId: 'workspace_fixture',
  }
}

test('precall budgets use current learned limits even when they tighten an earlier profile', async () => {
  const promptBudgetProfile = resolveProviderPromptBudgetProfile({
    providerId: 'anthropic', learnedBudgetProfile: observation(5_000_000),
  })
  const next = await resolvePreCallPromptBudgetProfile({
    providerId: 'anthropic', apiKey: 'fixture', promptBudgetProfile,
    resolveLearnedBudgetProfile: async ({ organizationId, workspaceId }) => {
      assert.equal(organizationId, 'org_fixture')
      assert.equal(workspaceId, 'workspace_fixture')
      return observation(30_000)
    },
  })
  assert.equal(next.localPreflightInputCeilingTokens, 20_000)
})

test('precall learned-budget refresh preserves explicit runtime hard-guard settings', async () => {
  const next = await resolvePreCallPromptBudgetProfile({
    providerId: 'anthropic', apiKey: 'fixture',
    providerRuntimeSettings: { anthropic: { promptPreflightHardGuardEnabled: false } },
    resolveLearnedBudgetProfile: async () => observation(5_000_000),
  })
  assert.equal(next.promptPreflightHardGuardEnabled, false)
  assert.equal(next.localPreflightInputCeilingTokens, null)
})

test('precall leaves the model window binding when there is no learned rate telemetry', async () => {
  const promptBudgetProfile = resolveProviderPromptBudgetProfile({ providerId: 'anthropic' })
  const next = await resolvePreCallPromptBudgetProfile({
    providerId: 'anthropic', apiKey: 'fixture', promptBudgetProfile,
    resolveLearnedBudgetProfile: async () => null,
  })
  assert.equal(next, promptBudgetProfile)
  assert.equal(next.localPreflightInputCeilingTokens, null)
})

test('precall lookup is skipped for other providers and missing credentials', async () => {
  for (const input of [{ providerId: 'openai', apiKey: 'fixture' }, { providerId: 'anthropic', apiKey: '' }]) {
    const next = await resolvePreCallPromptBudgetProfile({
      ...input,
      resolveLearnedBudgetProfile: async () => { assert.fail('Unexpected credential lookup') },
    })
    assert.equal(next.providerId, input.providerId)
  }
})
