import test from 'node:test'
import assert from 'node:assert/strict'

import { estimateDispatchedPromptOccupancy } from '../../src/main/chat/context-occupancy-estimator.mjs'
import { preparePreCallRoundContext } from '../../src/main/chat/chat-stream-precall-round.mjs'
import { getProviderUsageFixture } from '../fixtures/provider-usage-fixtures.mjs'
import { countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'
import { createBaseArgs } from './chat-stream-precall-round-test-helpers.mjs'

test('an unmeasured dispatch estimate is the serialized envelope, with the raw text estimate kept as a diagnostic', () => {
  const cases = [
    {
      providerId: 'openai',
      expectedInputTokens: getProviderUsageFixture('openai')?.expected?.inputTokens,
      history: [
        { role: 'system', content: 'You are ADDOM. Keep edits small and production safe.' },
        { role: 'user', content: 'Open src/app.js, src/auth.js, and src/session.js. Explain the refresh path.' },
        { role: 'assistant', content: 'Inspecting the auth flow and session pipeline now.' },
      ],
      activeToolDefinitions: {
        read_file: {
          description: 'Read a file.',
          inputSchema: {
            type: 'object',
            properties: {
              path: { type: 'string' },
            },
            required: ['path'],
          },
        },
      },
      maxAbsoluteError: 4,
    },
    {
      providerId: 'openaiCompatible',
      expectedInputTokens: getProviderUsageFixture('openaiCompatible')?.expected?.inputTokens,
      history: [
        { role: 'system', content: 'You are ADDOM.' },
        { role: 'user', content: 'Open src/app.js.' },
        { role: 'assistant', content: 'Inspecting the file now.' },
      ],
      activeToolDefinitions: {
        read_file: {
          description: 'Read a file.',
          inputSchema: {
            type: 'object',
            properties: {
              path: { type: 'string' },
            },
            required: ['path'],
          },
        },
      },
      maxAbsoluteError: 4,
    },
  ]

  for (const testCase of cases) {
    const estimated = estimateDispatchedPromptOccupancy({
      history: testCase.history,
      activeToolDefinitions: testCase.activeToolDefinitions,
      providerId: testCase.providerId,
      model: 'fixture-model',
    })

    assert.ok(
      Math.abs(estimated.diagnostics.rawTokenEstimate - testCase.expectedInputTokens) <= testCase.maxAbsoluteError,
      `${testCase.providerId} raw estimate diagnostic changed`,
    )
    assert.equal(estimated.tokenEstimate, countContextEnvelope(testCase.history, testCase.activeToolDefinitions,
      { providerId: testCase.providerId, model: 'fixture-model' }))
    assert.equal(estimated.diagnostics.envelopeEstimateTokens, estimated.tokenEstimate)
    assert.equal(estimated.occupancyConfidence, 'rough_estimate')
  }
})

test('preparePreCallRoundContext upgrades the final fallback estimate after transformed history and tool schema inspection', async () => {
  const { args } = createBaseArgs({
    providerId: 'gemini',
    model: 'gemini-2.5-flash',
    history: [
      { role: 'system', content: 'You are ADDOM.' },
      { role: 'user', content: 'Open src/auth.js and summarize the refresh flow.' },
    ],
    activeToolDefinitions: {
      read_file: {
        description: 'Read a file from disk.',
        inputSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute path.' },
          },
          required: ['path'],
        },
      },
    },
    buildPreCallContinuityInput: ({ history = [] } = {}) => ({
      preCallOccupancyEstimateTokens: 30,
      continuityInput: {
        history,
        round: 1,
        rollingTotalTokens: 0,
        contextOccupancyTokens: 30,
        userMessage: 'Open src/auth.js and summarize the refresh flow.',
      },
    }),
    estimateHistoryTokens: () => 30,
    continuityRuntime: {
      async applyBeforeModelCall(payload = {}) {
        return {
          history: Array.isArray(payload.history) ? payload.history : [],
          compaction: null,
        }
      },
    },
    providerRuntimeSettings: null,
  })

  const result = await preparePreCallRoundContext(args)

  assert.equal(result.preCallOccupancyEstimateTokens, 30)
  assert.ok(result.promptOccupancyEstimateTokens > 30)
  assert.equal(result.promptOccupancyEstimateConfidence, 'rough_estimate')
  assert.equal(result.promptOccupancyEstimateMethod, 'dispatch_envelope_v1')
  assert.equal(args.errorDiagnostics.promptOccupancyEstimateConfidence, 'rough_estimate')
  assert.equal(args.errorDiagnostics.promptOccupancyEstimateMethod, 'dispatch_envelope_v1')
})

