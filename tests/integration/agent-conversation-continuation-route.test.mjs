import assert from 'node:assert/strict'
import test from 'node:test'

import { createAgentConversationContinuationRouteResolver } from '../../src/main/agents/agent-conversation-continuation-route.mjs'
import { createManagedConversationContinuation } from '../../src/main/agents/agent-managed-followup.mjs'
import { resolveAgentPolicyFromSettings } from '../../src/common/agents/agent-settings.mjs'
import { resolveAgentPolicyProfile } from '../../src/common/agents/agent-policy-profile.mjs'
import { resolveAgentProviderRuntimeSettings } from '../../src/main/moa/agent-runtime-provider-runtime.mjs'

const conversation = Object.freeze({
  projectId: 'project_01',
  roleId: 'reviewer',
  providerRoute: { providerId: 'openai', modelId: 'gpt-6-luna' },
})

function createResolver({ roles, projectPath = 'C:/workspace/project-01', readiness, savedNode, agentSettings } = {}) {
  const keys = []
  const resolver = createAgentConversationContinuationRouteResolver({
    db: {
      prepare(sql) {
        return { get: () => sql.includes('agent_node_conversation_bindings')
          ? (savedNode ? { contract_json: JSON.stringify(savedNode) } : null)
          : (projectPath ? { path: projectPath } : null) }
      },
    },
    getSettings: () => ({
      moaRoles: roles || [{
        id: 'reviewer', name: 'Reviewer', providerId: 'openai', model: 'gpt-6-luna',
      }],
      moaPolicy: { requireConfiguredApiKey: true },
      agentSettings: agentSettings || { defaultProfile: 'high' },
      providerRuntimeSettings: { openai: { streamTimeoutMs: 1234 } },
    }),
    getKey(providerId) {
      keys.push(providerId)
      return 'vault-secret'
    },
    resolveCredentialReadiness: () => readiness || ({
      ready: true, authMethod: 'chatgpt_plan', apiKey: '',
    }),
  })
  return { keys, resolver }
}

test('conversation continuation route rehydrates role, project, policy, and provider access in main', () => {
  const { resolver } = createResolver()
  const route = resolver(conversation)
  assert.equal(route.supported, true)
  assert.equal(route.role.id, 'reviewer')
  assert.equal(route.projectFolder, 'C:/workspace/project-01')
  assert.equal(route.policyProfileId, 'high')
  assert.equal(route.agentRuntime.openAIExecutionAuthSnapshot.authMethod, 'chatgpt_plan')
  assert.equal(route.agentRuntime.providerRuntimeSettings.openai.streamTimeoutMs, 1234)
})

test('saved ad-hoc and overridden-preset conversations resume the actual definition after restart', () => {
  for (const kind of ['ad_hoc', 'preset']) {
    const definition = { kind, label: 'Race reviewer', instructions: 'Inspect concurrency.', reasoningEffort: 'high' }
    const savedNode = { roleId: 'custom-review', roleLabel: 'Race reviewer', providerId: 'openai', modelId: 'gpt-6-luna',
      permissionSnapshot: { level: 'read_only' }, metadata: { agentDefinition: definition } }
    const { resolver, keys } = createResolver({ roles: [], savedNode })
    const route = resolver({ ...conversation, id: 'conversation_01', roleId: savedNode.roleId })
    assert.equal(route.supported, true)
    assert.equal(route.role.systemPrompt, 'Inspect concurrency.')
    assert.equal(route.role.reasoningEffort, 'high')
    assert.equal(route.role.canWriteFiles, kind === 'ad_hoc')
    assert.equal(route.apiKey, '')
    assert.deepEqual(keys, [])
  }
})

test('legacy blank preset reasoning inherits while explicit model defaults stay cleared', () => {
  for (const [kind, savedEffort, expected] of [['preset', '', 'high'], ['preset', undefined, 'high'],
    ['preset', null, undefined], ['ad_hoc', '', undefined], ['ad_hoc', null, undefined]]) {
    const savedNode = { roleId: 'reviewer', roleLabel: 'Reviewer', providerId: 'openai', modelId: 'gpt-6-luna',
      permissionSnapshot: { level: 'read_only' }, metadata: { agentDefinition: { kind, label: 'Reviewer',
        instructions: 'Review.', reasoningEffort: savedEffort } } }
    const route = createResolver({ savedNode }).resolver({ ...conversation, id: 'conversation_01' })
    assert.equal(resolveAgentProviderRuntimeSettings('openai', { openai: { reasoningEffort: 'high' } }, route.role.reasoningEffort).reasoningEffort, expected)
  }
})

test('conversation continuation route fails closed when configured identity or access changed', () => {
  const missingRole = createResolver({ roles: [] }).resolver(conversation)
  assert.deepEqual(missingRole, {
    supported: false,
    reason: 'agent_role_unavailable',
    message: 'The agent role used by this conversation is no longer configured.',
  })

  const changedRoute = createResolver({
    roles: [{ id: 'reviewer', providerId: 'openai', model: 'gpt-5.4' }],
  }).resolver(conversation)
  assert.equal(changedRoute.supported, false)
  assert.equal(changedRoute.reason, 'agent_route_changed')

  const unavailable = createResolver({
    readiness: { ready: false, code: 'account_signed_out', message: 'Sign in again.' },
  }).resolver(conversation)
  assert.equal(unavailable.supported, false)
  assert.equal(unavailable.reason, 'account_signed_out')
})

test('durable follow-ups preserve the user capacity profile, limits and provider caps', async () => {
  const agentSettings = { defaultProfile: 'conservative', limits: { maxDepth: 2, maxLiveAgents: 1, maxDescendants: 3 },
    providerConcurrencyCaps: { deepseek: 1 } }
  const route = createResolver({ agentSettings }).resolver(conversation)
  for (const legacy of [false, true]) {
    let inbound
    const agentRuntime = { ...route.agentRuntime }
    if (legacy) delete agentRuntime.policySettings
    const continueConversation = createManagedConversationContinuation({
      conversationRepository: { getConversationProjection: () => ({ conversation: { projectId: 'project_01', rootThreadId: 'thread_01' }, turns: [], messages: [], mailbox: [] }) },
      conversationMailbox: { enqueueInbound: value => { inbound = value; return value },
        claimNext: () => ({ ...inbound, leaseId: 'lease_01' }) },
      idFactory: prefix => `${prefix}_01`, now: () => 1000,
      executeTaskGraph: async options => {
        const policy = options.policySettings ? resolveAgentPolicyFromSettings(options.policySettings)
          : resolveAgentPolicyProfile(options.policyProfileId)
        assert.equal(policy.id, 'conservative')
        if (!legacy) {
          assert.equal(policy.effectiveLimits.maxDepth, 2)
          assert.equal(policy.effectiveLimits.maxLiveAgents, 1)
          assert.equal(policy.effectiveLimits.maxDescendants, 3)
          assert.deepEqual(policy.effectiveLimits.providerConcurrencyCaps, { deepseek: 1 })
        }
        return { status: 'completed' }
      },
    })
    await continueConversation({ ...route, agentRuntime, conversationId: 'conversation_01', text: 'Continue the review.' })
  }
})

test('a follow-up that asks for JSON gets structured output; any other format stays natural prose', async () => {
  const route = createResolver({}).resolver(conversation)
  const presentations = []
  for (const expectedOutputFormat of ['Return JSON with keys "files" and "summary".', 'A short note.', '']) {
    let inbound
    const continueConversation = createManagedConversationContinuation({
      conversationRepository: { getConversationProjection: () => ({ conversation: { projectId: 'project_01', rootThreadId: 'thread_01' }, turns: [], messages: [], mailbox: [] }) },
      conversationMailbox: { enqueueInbound: value => { inbound = value; return value },
        claimNext: () => ({ ...inbound, leaseId: 'lease_01' }) },
      idFactory: prefix => `${prefix}_01`, now: () => 1000,
      executeTaskGraph: async options => {
        presentations.push(options.tasks[0].task.outputPresentation)
        return { status: 'completed' }
      },
    })
    await continueConversation({ ...route, conversationId: 'conversation_01', text: 'Continue.', expectedOutputFormat })
  }
  assert.deepEqual(presentations, ['structured', 'natural', 'natural'])
})
