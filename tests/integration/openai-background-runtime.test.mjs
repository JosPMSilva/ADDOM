import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-openai-background-runtime-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

import { createStreamWithTools } from '../../src/main/api-clients/ai-provider.mjs'
import {
  __setOpenAIBackgroundClientFactoryForTests,
  __setOpenAIBackgroundTimingForTests,
  createOpenAIBackgroundResponse,
  } from '../../src/main/api-clients/openai-background-runtime.mjs'


test('openai background runtime polls to completion and returns response metadata', async () => {
  const seenBodies = []
  let retrieveCount = 0

  __setOpenAIBackgroundTimingForTests({ pollIntervalMs: 0, maxWaitMs: 1_000 })
  __setOpenAIBackgroundClientFactoryForTests(() => ({
    responses: {
      create: async (body) => {
        seenBodies.push(body)
        return {
          id: 'resp_bg_1',
          status: 'queued',
          model: 'gpt-5.6-sol',
          background: true,
          conversation: { id: 'conv_bg_1' },
        }
      },
      retrieve: async () => {
        retrieveCount += 1
        if (retrieveCount === 1) {
          return {
            id: 'resp_bg_1',
            status: 'in_progress',
            model: 'gpt-5.6-sol',
            background: true,
            conversation: { id: 'conv_bg_1' },
          }
        }
        return {
          id: 'resp_bg_1',
          status: 'completed',
          model: 'gpt-5.6-sol',
          background: true,
          conversation: { id: 'conv_bg_1' },
          service_tier: 'priority',
          output_text: 'Background response complete.',
          output: [
            {
              id: 'rs_1',
              type: 'reasoning',
              summary: [{ type: 'summary_text', text: 'Evaluated the request carefully.' }],
            },
          ],
          usage: {
            input_tokens: 11,
            output_tokens: 7,
            total_tokens: 20,
            output_tokens_details: {
              reasoning_tokens: 2,
            },
            input_tokens_details: {
              cached_tokens: 5,
            },
          },
        }
      },
      cancel: async () => {},
    },
  }))

  const result = await createOpenAIBackgroundResponse({
    apiKey: 'sk-test',
    modelId: 'gpt-5.6-sol',
    messages: [
      { role: 'system', content: 'You are ADDOM.' },
      { role: 'user', content: 'Summarize the repo state.' },
    ],
    runtimeSettings: {
      enableBackgroundMode: true,
      defaultMaxOutputTokensOverride: 3000,
    },
    openaiOptions: {
      store: true,
      serviceTier: 'priority',
      promptCacheKey: 'addom:openai:project:thread:gpt-5.6-sol:test',
      reasoningEffort: 'high',
      reasoningSummary: 'auto',
      textVerbosity: 'high',
    },
  })

  assert.equal(seenBodies.length, 1)
  assert.equal(seenBodies[0].background, true)
  assert.equal(seenBodies[0].max_output_tokens, 3000)
  assert.equal(result.providerResponseMeta.maxOutputTokens, 3000)
  assert.equal(seenBodies[0].store, true)
  assert.equal(seenBodies[0].service_tier, 'priority')
  assert.equal(seenBodies[0].reasoning.effort, 'high')
  assert.equal(seenBodies[0].reasoning.summary, 'auto')
  assert.equal(seenBodies[0].text.verbosity, 'high')
  assert.equal(seenBodies[0].instructions, undefined)
  assert.deepEqual(seenBodies[0].input, [
    { role: 'developer', content: 'You are ADDOM.' },
    { role: 'user', content: 'Summarize the repo state.' },
  ])

  assert.equal(result.stopReason, 'stop')
  assert.equal(result.text, 'Background response complete.')
  assert.equal(result.reasoning, 'Evaluated the request carefully.')
  assert.equal(result.usage.inputTokens, 11)
  assert.equal(result.usage.outputTokens, 7)
  assert.equal(result.usage.reasoningTokens, 2)
  assert.equal(result.usage.totalTokens, 20)
  assert.equal(result.usage.cachedInputTokens, 5)
  assert.deepEqual(result.usage.inputTokenDetails, {
    cachedTokens: 5,
    cacheReadTokens: 5,
  })
  assert.deepEqual(result.usage.outputTokenDetails, {
    reasoningTokens: 2,
    textTokens: 5,
  })
  assert.equal(result.providerResponseMeta.responseId, 'resp_bg_1')
  assert.equal(result.providerResponseMeta.conversationId, 'conv_bg_1')
  assert.equal(result.providerResponseMeta.cachedTokens, 5)
  assert.deepEqual(result.providerResponseMeta.usageTelemetry, result.usage)
  assert.equal(result.providerResponseMeta.status, 'completed')
  assert.equal(result.providerResponseMeta.background, true)
})

test('openai background runtime sanitizes oversized prompt cache keys before create', async () => {
  const seenBodies = []

  __setOpenAIBackgroundTimingForTests({ pollIntervalMs: 0, maxWaitMs: 1_000 })
  __setOpenAIBackgroundClientFactoryForTests(() => ({
    responses: {
      create: async (body) => {
        seenBodies.push(body)
        return {
          id: 'resp_bg_key_1',
          status: 'completed',
          model: 'gpt-5.6-sol',
          background: true,
          output_text: 'ok',
          output: [],
          usage: {
            input_tokens: 1,
            output_tokens: 1,
            total_tokens: 2,
          },
        }
      },
      retrieve: async () => {
        throw new Error('retrieve should not be called when create already completed')
      },
      cancel: async () => {},
    },
  }))

  const oversizedPromptCacheKey = 'addom:openai:project_1772487519187_766cfb14:thread_1772487519187_9201f0a3:gpt-5.1:3103e019f7f0a7ab'
  await createOpenAIBackgroundResponse({
    apiKey: 'sk-test',
    modelId: 'gpt-5.6-sol',
    messages: [{ role: 'user', content: 'Hello' }],
    runtimeSettings: {
      enableBackgroundMode: true,
    },
    openaiOptions: {
      store: true,
      promptCacheKey: oversizedPromptCacheKey,
    },
  })

  assert.equal(seenBodies.length, 1)
  assert.equal(typeof seenBodies[0].prompt_cache_key, 'string')
  assert.equal(seenBodies[0].prompt_cache_key.length <= 64, true)
  assert.match(seenBodies[0].prompt_cache_key, /^addom:openai:ck:[0-9a-f]{40}$/)
})

test('createStreamWithTools routes eligible OpenAI turns through background mode', async () => {
  const chunks = []
  const reasoningChunks = []

  __setOpenAIBackgroundTimingForTests({ pollIntervalMs: 0, maxWaitMs: 1_000 })
  __setOpenAIBackgroundClientFactoryForTests(() => ({
    responses: {
      create: async () => ({
        id: 'resp_bg_2',
        status: 'completed',
        model: 'gpt-5.6-sol',
        background: true,
        conversation: { id: 'conv_bg_2' },
        output_text: 'Background route used.',
        output: [{
          id: 'rs_2',
          type: 'reasoning',
          summary: [{ type: 'summary_text', text: 'Background chain preserved.' }],
        }],
        usage: {
          input_tokens: 4,
          output_tokens: 3,
          total_tokens: 8,
          output_tokens_details: { reasoning_tokens: 1 },
        },
      }),
      retrieve: async () => {
        throw new Error('retrieve should not be called when create already completed')
      },
      cancel: async () => {},
    },
  }))

  const payload = await createStreamWithTools(
    'openai',
    'sk-test',
    [
      { role: 'system', content: 'You are ADDOM.' },
      { role: 'user', content: 'Give me a short answer.' },
    ],
    {
      model: 'gpt-5.6-sol',
      tools: {},
      providerRuntimeSettings: {
        enableBackgroundMode: true,
        promptCachingEnabled: true,
      },
      requestContext: {
        projectId: 'project-bg',
        threadId: 'thread-bg',
        openai: {
          store: true,
        },
      },
    },
    (chunk) => chunks.push(chunk),
    (chunk) => reasoningChunks.push(chunk),
  )

  assert.deepEqual(chunks, [{ chunk: 'Background route used.', phase: 'commentary' }])
  assert.equal(reasoningChunks.join(''), 'Background chain preserved.')
  assert.equal(payload.text, 'Background route used.')
  assert.equal(payload.reasoning, 'Background chain preserved.')
  assert.equal(payload.providerResponseMeta?.responseId, 'resp_bg_2')
  assert.equal(payload.providerResponseMeta?.usageTelemetry?.inputTokens, 4)
  assert.equal(payload.providerResponseMeta?.usageTelemetry?.outputTokens, 3)
  assert.equal(payload.providerResponseMeta?.usageTelemetry?.reasoningTokens, 1)
  assert.equal(payload.providerResponseMeta?.usageTelemetry?.totalTokens, 8)
  assert.equal(payload.providerResponseMeta?.background, true)
})

test('openai background runtime cancels remote work when aborted mid-poll', async () => {
  let cancelCalls = 0
  const controller = new AbortController()

  __setOpenAIBackgroundTimingForTests({ pollIntervalMs: 0, maxWaitMs: 1_000 })
  __setOpenAIBackgroundClientFactoryForTests(() => ({
    responses: {
      create: async () => ({
        id: 'resp_bg_abort',
        status: 'queued',
        model: 'gpt-5.6-sol',
        background: true,
      }),
      retrieve: async () => {
        controller.abort()
        return {
          id: 'resp_bg_abort',
          status: 'in_progress',
          model: 'gpt-5.6-sol',
          background: true,
        }
      },
      cancel: async () => {
        cancelCalls += 1
      },
    },
  }))

  await assert.rejects(
    () => createOpenAIBackgroundResponse({
      apiKey: 'sk-test',
      modelId: 'gpt-5.6-sol',
      messages: [{ role: 'user', content: 'Hello' }],
      runtimeSettings: { enableBackgroundMode: true },
      openaiOptions: { store: true },
      abortSignal: controller.signal,
    }),
    (error) => {
      assert.equal(String(error?.name || ''), 'AbortError')
      return true
    },
  )

  assert.equal(cancelCalls, 1)
})

test('openai background runtime rejects generic OpenAI adapters before background dispatch', async () => {
  await assert.rejects(
    () => createOpenAIBackgroundResponse({
      apiKey: 'sk-test',
      modelId: 'custom-openai-model',
      messages: [{ role: 'user', content: 'Hello' }],
      runtimeSettings: { enableBackgroundMode: true },
      openaiOptions: { store: true },
    }),
    /unsupported_model/i,
  )
})

test('background keeps the new-turn cache boundary before changing runtime context', async () => {
  let body
  __setOpenAIBackgroundClientFactoryForTests(() => ({ responses: {
    create: async input => { body = input; return { id: 'background-boundary', status: 'completed', output_text: 'Done.' } },
  } }))
  const { prepareOpenAIContinuationMessages } = await import('../../src/main/api-clients/ai-provider-openai-runtime.mjs')
  const prepared = prepareOpenAIContinuationMessages([
    { role: 'system', content: 'Stable instructions.\n[ADDOM Runtime Context]\nterminal_tool_cycles=2\n[ADDOM EXECUTION BRIEF]\nCurrent\n[ADDOM EXECUTION BRIEF END]' },
    { role: 'user', content: 'Summarize.' },
  ], { openai: { store: true, previousResponseId: 'previous' } })
  await createOpenAIBackgroundResponse({ apiKey: 'synthetic-test-key', modelId: 'gpt-6-luna',
    messages: prepared.messages, runtimeSettings: { enableBackgroundMode: true },
    requestContext: { openai: prepared.openAIContext }, openaiOptions: { store: true } })
  assert.equal(body.previous_response_id, undefined)
  assert.equal(body.instructions, undefined)
  assert.equal(body.input[0].role, 'developer')
  assert.match(body.input[0].content, /Stable instructions\./)
  assert.equal(body.input[0].content.includes('ADDOM EXECUTION BRIEF'), false)
  assert.deepEqual(body.input[1].content[0].prompt_cache_breakpoint, { mode: 'explicit' })
  assert.match(body.input[1].content[1].text, /CURRENT TURN CONTEXT/)
})
