import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveOpenAIAssistantPhase } from '../../src/main/chat/assistant-phase-policy.mjs'

test('provider policy parity assistant phase keeps capability gaps separate from auth-phase drift', () => {
  const apiKeyUnsupported = resolveOpenAIAssistantPhase({
    modelId: 'gpt-4.1',
    authMethod: 'api_key',
    transportMode: 'responses_stream',
    activityKind: 'text-delta',
  })
  const accountUnsupported = resolveOpenAIAssistantPhase({
    modelId: 'gpt-4.1',
    authMethod: 'account',
    transportMode: 'account_transport',
    activityKind: 'item/agentMessage/delta',
  })

  assert.equal(apiKeyUnsupported, '')
  assert.equal(accountUnsupported, apiKeyUnsupported)
})
