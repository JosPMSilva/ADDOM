import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createOpenAIResponseMetaEmitter,
  maybeQueueOpenAIBackgroundTurn,
} from '../../src/main/chat/chat-stream-openai-round.mjs'
import { buildChatUsagePayload } from '../../src/main/chat/chat-usage-payload.mjs'
import { getProviderUsageFixture } from '../fixtures/provider-usage-fixtures.mjs'

test('openai response meta emitter persists account reroute diagnostics on the original turn', () => {
  const timelineEvents = []
  const emitter = createOpenAIResponseMetaEmitter({
    activeThreadId: 'thread-account-reroute',
    activeTurnId: 'turn-account-reroute',
    providerId: 'openai',
    model: 'gpt-5.3-codex',
    round: 1,
    send: () => {},
    persistTimelineEvent: (kind, payload) => timelineEvents.push({ kind, payload }),
  })

  emitter({
    authMethod: 'account',
    transportMode: 'account_transport',
    responseId: 'turn-account-reroute',
    requestedModelId: 'gpt-5.3-codex',
    modelId: 'gpt-5.2',
    accountModelReroutes: [{
      fromModel: 'gpt-5.3-codex',
      toModel: 'gpt-5.2',
      reason: 'highRiskCyberActivity',
    }],
  })

  assert.equal(timelineEvents.length, 1)
  assert.equal(timelineEvents[0].kind, 'openai_continuity_status')
  assert.equal(timelineEvents[0].payload.meta.turnId, 'turn-account-reroute')
  assert.equal(timelineEvents[0].payload.meta.requestedModelId, 'gpt-5.3-codex')
  assert.equal(timelineEvents[0].payload.meta.modelId, 'gpt-5.2')
  assert.deepEqual(timelineEvents[0].payload.meta.accountModelReroutes, [{
    fromModel: 'gpt-5.3-codex',
    toModel: 'gpt-5.2',
    reason: 'highRiskCyberActivity',
  }])
})

for (const withFailedAgent of [false, true]) test(`queued background turns preserve continuity and delegation failure (${withFailedAgent})`, async () => {
  const sent = []
  const terminal = []
  const timelineEvents = []
  const emitOpenAIResponseMeta = createOpenAIResponseMetaEmitter({
    activeProjectId: 'project-openai-background',
    activeThreadId: 'thread-openai-background',
    activeTurnId: 'turn-openai-background',
    providerId: 'openai',
    model: 'gpt-5.2',
    round: 1,
    providerRuntimeSettings: {
      openai: {
        continuityMode: 'local_first_hybrid',
        promptCachingEnabled: true,
      },
    },
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => timelineEvents.push({ kind, payload }),
  })

  const queued = await maybeQueueOpenAIBackgroundTurn({
    openAIContinuityEnabled: true,
    activeAssistantMessageId: 'assistant_bg_1',
    providerId: 'openai',
    apiKey: 'sk-test',
    history: [{ role: 'user', content: 'Continue.' }],
    options: { model: 'gpt-5.2' },
    providerRuntimeSettings: {
      openai: {
        continuityMode: 'local_first_hybrid',
        promptCachingEnabled: true,
        },
    },
    activeProjectId: 'project-openai-background',
    activeThreadId: 'thread-openai-background',
    activeTurnId: 'turn-openai-background',
    tools: {},
    openAIRequestContextForRound: {
      previousResponseId: 'resp_prev_bg_1',
      store: true,
    },
    projectFolder: 'C:/Users/example/Documents/ADDOM',
    assistantFinalPhase: 'final',
    model: 'gpt-5.2',
    emitOpenAIResponseMeta,
    rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    modelContext: {},
    promptOccupancyEstimateTokens: 12_000,
    round: 1,
    send: (channel, payload) => sent.push({ channel, payload }),
    sendTurnState: (phase, payload) => terminal.push({phase, payload}),
    persistTimelineEvent: (kind, payload) => timelineEvents.push({ kind, payload }),
    emitTurnRuntimeDiagnostics: () => {},
    turnReasoningSegments: [],
    turnToolResults: withFailedAgent ? [{moa:{agents:[{status:'failed'}]}}] : [],
    userMessage: 'Continue.',
    mode: 'chat',
    loop: {},
    prepareOpenAIBackgroundTurn: async () => ({
      eligible: true,
      modelId: 'gpt-5.2',
      messages: [{ role: 'user', content: 'Continue.' }],
      openaiOptions: { store: true },
    }),
    createOpenAIBackgroundJob: async ({ requestContextUsed, onCompleted }) => {
      assert.equal(requestContextUsed?.previousResponseId, 'resp_prev_bg_1')
      await onCompleted({
        job: { id: 'oaibg-test-1', promptPreview: 'Continue.' },
        payload: {
          text: 'Background answer.',
          providerReasoningParts: [{ type: 'reasoning', text: 'Checked the plan.', providerOptions: { openai: { itemId: 'rs_background_fixture' } } }],
          reasoning: '',
          usage: { inputTokens: 3, outputTokens: 2, reasoningTokens: 0, totalTokens: 5 },
          stopReason: 'stop',
          providerResponseMeta: {
            responseId: 'resp_bg_done_1',
            conversationId: 'conv_bg_done_1',
            background: true,
            status: 'completed',
          },
        },
      })
      return {
        job: { id: 'oaibg-test-1', promptPreview: 'Continue.' },
        providerResponseMeta: {
          responseId: 'resp_bg_queue_1',
          conversationId: 'conv_bg_queue_1',
          background: true,
          status: 'queued',
        },
      }
    },
    finalizeOpenAIBackgroundJob: () => {},
    buildChatUsagePayload: () => null,
    emitUsageEvent: () => {},
    emitReasoningDone: () => {},
    touchProjectUsageByThread: () => {},
    runPostTurnTasks: () => {},
  })

  assert.equal(queued, true)
  assert.equal(terminal.find(row => row.phase === 'completed').payload.status, withFailedAgent ? 'completed_with_errors' : 'ok')
  const continuityStatuses = sent.filter((row) => row.channel === 'chat:openai-continuity-status')
  assert.equal(continuityStatuses.length, 2)
  for (const row of continuityStatuses) {
    assert.equal(row.payload.previousResponseIdUsed, 'resp_prev_bg_1')
  }
  const backgroundCompleted = sent.find((row) => row.channel === 'chat:background-response-completed')
  assert.ok(backgroundCompleted)
  assert.equal(backgroundCompleted.payload.messageId, 'assistant_bg_1')
  assert.equal(backgroundCompleted.payload.assistantMessageId, 'assistant_bg_1')
  assert.equal(backgroundCompleted.payload.providerHistoryParts?.[0]?.providerOptions?.openai?.itemId, 'rs_background_fixture')
  assert.deepEqual(backgroundCompleted.payload.finalDocument, {
    schemaVersion: 1,
    threadId: 'thread-openai-background',
    turnId: 'turn-openai-background',
    messageId: 'assistant_bg_1',
    ownership: 'final-document',
    text: 'Background answer.',
    parts: [{
      threadId: 'thread-openai-background',
      turnId: 'turn-openai-background',
      messageId: 'assistant_bg_1',
      partId: 'assistant_bg_1:final-document:1',
      appendOrder: 1,
      sequence: 1,
      status: 'completed',
      ownership: 'final-document',
      kind: 'markdown',
      text: 'Background answer.',
    }],
  })
  const persistedAssistant = timelineEvents.find((row) => row.kind === 'assistant_message')
  assert.ok(persistedAssistant)
  assert.equal(persistedAssistant.payload.meta.assistantMessageId, 'assistant_bg_1')
  assert.deepEqual(persistedAssistant.payload.meta.finalDocument, backgroundCompleted.payload.finalDocument)
})

test('queued openai background turns emit mapped provider occupancy instead of the pre-call estimate when usage is present', async () => {
  let emittedUsagePayload = null

  const queued = await maybeQueueOpenAIBackgroundTurn({
    openAIContinuityEnabled: true,
    activeAssistantMessageId: 'assistant_bg_usage_1',
    providerId: 'openai',
    apiKey: 'sk-test',
    history: [{ role: 'user', content: 'Continue.' }],
    options: { model: 'gpt-5.2' },
    providerRuntimeSettings: {
      openai: {
        continuityMode: 'local_first_hybrid',
        promptCachingEnabled: true,
      },
    },
    activeProjectId: 'project-openai-background-usage',
    activeThreadId: 'thread-openai-background-usage',
    activeTurnId: 'turn-openai-background-usage',
    tools: {},
    openAIRequestContextForRound: {
      previousResponseId: 'resp_prev_bg_usage_1',
      store: true,
    },
    projectFolder: 'C:/Users/example/Documents/ADDOM',
    assistantFinalPhase: 'final',
    model: 'gpt-5.2',
    emitOpenAIResponseMeta: () => {},
    rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    modelContext: { limitTokens: 400000, source: 'provider', provenance: 'provider' },
    promptOccupancyEstimateTokens: 12000,
    round: 1,
    send: () => {},
    sendTurnState: () => {},
    persistTimelineEvent: () => {},
    emitTurnRuntimeDiagnostics: () => {},
    turnReasoningSegments: [],
    turnToolResults: [],
    userMessage: 'Continue.',
    continuityRuntime: { persistTurnContinuity: () => {} },
    mode: 'chat',
    loop: {},
    prepareOpenAIBackgroundTurn: async () => ({
      eligible: true,
      modelId: 'gpt-5.2',
      messages: [{ role: 'user', content: 'Continue.' }],
      openaiOptions: { store: true },
    }),
    createOpenAIBackgroundJob: async ({ onCompleted }) => {
      await onCompleted({
        job: { id: 'oaibg-usage-1', promptPreview: 'Continue.' },
        payload: {
          text: 'Background answer.',
          reasoning: '',
          usage: getProviderUsageFixture('openai')?.expected,
          stopReason: 'stop',
          providerResponseMeta: {
            authMethod: 'api_key',
            transportMode: 'responses_stream',
            responseId: 'resp_bg_usage_done_1',
            conversationId: 'conv_bg_usage_done_1',
            background: true,
            status: 'completed',
          },
        },
      })
      return {
        job: { id: 'oaibg-usage-1', promptPreview: 'Continue.' },
        providerResponseMeta: {
          responseId: 'resp_bg_usage_queue_1',
          conversationId: 'conv_bg_usage_queue_1',
          background: true,
          status: 'queued',
        },
      }
    },
    finalizeOpenAIBackgroundJob: () => {},
    buildChatUsagePayload,
    emitUsageEvent: ({ usagePayload }) => { emittedUsagePayload = usagePayload },
    emitReasoningDone: () => {},
    asTokenCount: (value) => Number(value || 0) || 0,
    touchProjectUsageByThread: () => {},
    runPostTurnTasks: () => {},
  })

  assert.equal(queued, true)
  assert.ok(emittedUsagePayload)
  assert.equal(emittedUsagePayload.providerOccupancyTokens, 150)
  assert.equal(emittedUsagePayload.estimatedOccupancyTokens, 12000)
  assert.equal(emittedUsagePayload.effectiveOccupancyTokens, 150)
  assert.equal(emittedUsagePayload.contextOccupancyTokens, 150)
  assert.equal(emittedUsagePayload.rollingTotalTokens, 150)
  assert.equal(emittedUsagePayload.occupancySource, 'provider_last_request')
  assert.equal(emittedUsagePayload.occupancyConfidence, 'provider_verified')
})
