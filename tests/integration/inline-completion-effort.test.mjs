import test from 'node:test'
import assert from 'node:assert/strict'
import { createInlineCompletion } from '../../src/main/api-clients/ai-provider.mjs'
import { resolveInlineCompletionRuntimeSettings } from '../../src/main/ipc-handlers/editor-completion-utils.mjs'

// The user's composer choices: a high OpenAI effort and a max DeepSeek effort.
const STORED = Object.freeze({ openai: { reasoningEffort: 'xhigh', serviceTier: 'flex' }, deepseek: { reasoningEffort: 'max' } })

// Sends one inline completion through the real SDK and returns the request body.
async function inlineBody(providerId, model) {
  const originalFetch = globalThis.fetch
  const bodies = []
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ error: { message: 'synthetic stop', code: 400 } }), {
      status: 400, headers: { 'content-type': 'application/json' } })
  }
  try {
    const providerRuntimeSettings = resolveInlineCompletionRuntimeSettings(providerId, STORED, model)
    await createInlineCompletion(providerId, 'synthetic', { model, maxOutputTokens: 160,
      messages: [{ role: 'user', content: 'complete this' }], providerRuntimeSettings, requestContext: {} }).catch(() => {})
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.ok(bodies.length > 0, `${providerId} sent no request`)
  return bodies[0]
}

const thinkingLevel = (body) => body.generationConfig?.thinkingConfig?.thinkingLevel

test('DeepSeek inline completions turn thinking off', async () => {
  const body = await inlineBody('deepseek', 'deepseek-flash')
  assert.deepEqual(body.thinking, { type: 'disabled' })
  assert.equal('reasoning_effort' in body, false)
})

test('Kimi K3.1 inline completions use low', async () => {
  assert.equal((await inlineBody('moonshot', 'kimi-k3.1-pro')).reasoning_effort, 'low')
  assert.equal((await inlineBody('moonshot', 'kimi-k3.1-pro-highspeed')).reasoning_effort, 'low')
})

test('Gemini inline completions use minimal on Helium and low on other Gemini 4 models', async () => {
  assert.equal(thinkingLevel(await inlineBody('gemini', 'gemini-helium')), 'minimal')
  assert.equal(thinkingLevel(await inlineBody('gemini', 'gemini-4-hydrogen')), 'low')
  assert.equal(thinkingLevel(await inlineBody('gemini', 'gemini-4-carbon')), 'low')
})

test('Grok inline completions use low', async () => {
  const body = await inlineBody('grok', 'grok-4.3')
  assert.deepEqual(body.reasoning, { effort: 'low' })
  assert.equal(body.store, false)
  assert.equal((await inlineBody('grok', 'grok-4.6')).reasoning.effort, 'low')
})

test('Groq inline completions use none where offered, else low', async () => {
  assert.equal((await inlineBody('groq', 'qwen/qwen3.6-27b')).reasoning_effort, 'none')
  assert.equal((await inlineBody('groq', 'openai/gpt-oss-120b')).reasoning_effort, 'low')
})

test('OpenAI keeps its own effort, and it never reaches other routes', () => {
  assert.deepEqual(resolveInlineCompletionRuntimeSettings('openai', STORED, 'gpt-5.5'), STORED.openai)
  for (const [providerId, model] of [['anthropic', 'claude-sonnet-4-6'], ['mistral', 'mistral-large-4-0'],
    ['grok', 'grok-4.3'], ['gemini', 'gemini-4-neon'], ['moonshot', 'kimi-k3.1-pro-highspeed']]) {
    const settings = resolveInlineCompletionRuntimeSettings(providerId, STORED, model)
    assert.notEqual(settings?.reasoningEffort, 'xhigh', `${providerId} ${model}`)
    assert.equal(settings?.serviceTier, 'flex')
  }
  for (const [providerId, model] of [['moonshot', 'kimi-k3.1-pro'], ['gemini', 'gemini-4-hydrogen'], ['grok', 'grok-4.6']]) {
    assert.notEqual(resolveInlineCompletionRuntimeSettings(providerId, STORED, model).reasoningEffort, 'xhigh')
  }
})
