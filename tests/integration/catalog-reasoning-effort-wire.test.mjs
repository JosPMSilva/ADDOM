import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedStreamWithTools } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { resolveRegistryModel } from '../../src/common/api-clients/model-registry.mjs'
import { resolveCatalogReasoningEffort } from '../../src/main/api-clients/provider-model-transform.mjs'
import deepseek from '../../src/main/api-clients/ai-provider-deepseek.mjs'
import moonshot from '../../src/main/api-clients/ai-provider-moonshot.mjs'
import gemini from '../../src/main/api-clients/ai-provider-gemini.mjs'
import grok from '../../src/main/api-clients/ai-provider-grok.mjs'
import groq from '../../src/main/api-clients/ai-provider-groq.mjs'
import openrouter from '../../src/main/api-clients/ai-provider-openrouter.mjs'
import mistral from '../../src/main/api-clients/ai-provider-mistral.mjs'
import { normalizeOpenRouterLiveModelRow } from '../../src/common/api-clients/openrouter-live-models.mjs'
import { recordOpenRouterLiveModels, resetOpenRouterLiveModels } from '../../src/common/api-clients/openrouter-live-model-cache.mjs'
import { listCatalogEffortValues } from '../../src/common/api-clients/catalog-reasoning-effort.mjs'

const adapters = { deepseek, moonshot, gemini, grok, groq, openrouter, mistral }

// Sends one turn through the real SDK and returns the first request body. The
// stub answers 400 so nothing past the request matters.
async function wireBody(providerId, model, providerRuntimeSettings, requestContext = {}) {
  const originalFetch = globalThis.fetch
  const bodies = [], warnings = []
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ error: { message: 'synthetic stop', code: 400 } }), {
      status: 400, headers: { 'content-type': 'application/json' } })
  }
  try {
    await createSharedStreamWithTools({ adapter: adapters[providerId], providerId, apiKey: 'synthetic',
      messages: [{ role: 'user', content: 'Hello' }],
      options: { model, providerRuntimeSettings, requestContext, onProviderWarning: (w) => warnings.push(w) } }).catch(() => {})
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.ok(bodies.length > 0, `${providerId} sent no request`)
  return { body: bodies[0], warnings }
}

// The chosen effort changes only its own fields: the body has the same fields
// as the catalog default's, less any named in drop.
async function assertSameFields(providerId, model, body, drop = []) {
  const { body: baseline } = await wireBody(providerId, model, { reasoningEffort: 'provider_default' })
  const fields = (value) => Object.keys(value).concat(Object.keys(value.generationConfig || {}).map((key) => `generationConfig.${key}`)).sort()
  assert.deepEqual(fields(body), fields(baseline).filter((key) => !drop.includes(key)))
}

const reasoningWarning = (warnings) => warnings.find((w) => w.meta?.code === 'reasoning_effort_not_supported')

test('Mistral Small sends reasoning_effort without changing other request fields', async () => {
  for (const model of ['mistral-small-2603']) {
    assert.deepEqual(listCatalogEffortValues('mistral', resolveRegistryModel('mistral', model)?.model), ['none', 'high'])
    for (const effort of ['none', 'high']) {
      const { body, warnings } = await wireBody('mistral', model, { reasoningEffort: effort })
      assert.equal(body.reasoning_effort, effort)
      assert.equal('reasoningEffort' in body, false)
      assert.equal(reasoningWarning(warnings), undefined)
      const { body: baseline } = await wireBody('mistral', model, { reasoningEffort: 'provider_default' })
      const rest = { ...body }
      delete rest.reasoning_effort
      assert.deepEqual(rest, baseline)
    }
    const unsupported = await wireBody('mistral', model, { reasoningEffort: 'medium' })
    assert.equal('reasoning_effort' in unsupported.body, false)
    assert.equal(reasoningWarning(unsupported.warnings)?.meta.reasoningEffort, 'medium')
  }
})

test('Mistral Large 4 always reasons: it sends low and high and never none', async () => {
  const model = 'mistral-large-4-0'
  assert.deepEqual(listCatalogEffortValues('mistral', resolveRegistryModel('mistral', model)?.model), ['low', 'high'])
  for (const effort of ['low', 'high']) {
    const { body, warnings } = await wireBody('mistral', model, { reasoningEffort: effort })
    assert.equal(body.reasoning_effort, effort)
    assert.equal(reasoningWarning(warnings), undefined)
  }
  // Mistral rejects none for Large 4, and the SDK cannot send medium yet.
  for (const effort of ['none', 'medium']) {
    const { body, warnings } = await wireBody('mistral', model, { reasoningEffort: effort })
    assert.equal('reasoning_effort' in body, false)
    assert.equal(reasoningWarning(warnings)?.meta.reasoningEffort, effort)
  }
})

test('OpenRouter sends its own reasoning object only for the efforts the route advertises', async () => {
  const row = normalizeOpenRouterLiveModelRow({ id: 'google/gemini-3.5-flash',
    reasoning: { supported_efforts: ['low', 'medium', 'high'], default_effort: 'medium' },
    architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } })
  recordOpenRouterLiveModels([row])
  try {
    assert.deepEqual(listCatalogEffortValues('openrouter', row), ['low', 'medium', 'high'])
    for (const effort of ['low', 'high']) {
      const { body, warnings } = await wireBody('openrouter', row.id, { reasoningEffort: effort })
      assert.deepEqual(body.reasoning, { effort })
      for (const key of ['reasoning_effort', 'google', 'xai', 'thinking', 'generationConfig']) assert.equal(key in body, false)
      assert.equal(reasoningWarning(warnings), undefined)
    }
    const unsupported = await wireBody('openrouter', row.id, { reasoningEffort: 'xhigh' })
    assert.equal(unsupported.body.reasoning?.effort, undefined)
    assert.equal(reasoningWarning(unsupported.warnings)?.meta.reasoningEffort, 'xhigh')
    const unset = await wireBody('openrouter', row.id, { reasoningEffort: 'provider_default' })
    assert.equal('reasoning' in unset.body, false)
    recordOpenRouterLiveModels([row, normalizeOpenRouterLiveModelRow({ id: 'vendor/no-effort',
      architecture: { output_modalities: ['text'] } })])
    const unknown = await wireBody('openrouter', 'vendor/no-effort', { reasoningEffort: 'high' })
    assert.equal('reasoning' in unknown.body, false)
    assert.equal(reasoningWarning(unknown.warnings)?.meta.reasoningEffort, 'high')
    assert.deepEqual(listCatalogEffortValues('openrouter', normalizeOpenRouterLiveModelRow({ id: 'vendor/unknown',
      supported_parameters: ['reasoning', 'reasoning_effort'] })), [])
  } finally {
    resetOpenRouterLiveModels()
  }
})

test('DeepSeek sends the chosen effort, and Off turns thinking off without an effort field', async () => {
  for (const effort of ['low', 'high', 'max']) {
    const { body, warnings } = await wireBody('deepseek', 'deepseek-flash', { reasoningEffort: effort })
    assert.equal(body.reasoning_effort, effort)
    assert.deepEqual(body.thinking, { type: 'enabled' })
    assert.equal(reasoningWarning(warnings), undefined)
    await assertSameFields('deepseek', 'deepseek-flash', body)
  }
  const { body } = await wireBody('deepseek', 'deepseek-v4-pro', { reasoningEffort: 'none' })
  await assertSameFields('deepseek', 'deepseek-v4-pro', body, ['reasoning_effort'])
  assert.deepEqual(body.thinking, { type: 'disabled' })
  assert.equal('reasoning_effort' in body, false)
  assert.equal('reasoningEffort' in body, false)
})

test('DeepSeek keeps the check-stage override on top of the chosen effort', async () => {
  const { body } = await wireBody('deepseek', 'deepseek-flash', { reasoningEffort: 'max' },
    { compactionCheck: { reasoningEffort: 'none' } })
  assert.deepEqual(body.thinking, { type: 'disabled' })
  assert.equal('reasoning_effort' in body, false)
})

test('DeepSeek sends no effort field when the catalog Off variant is selected', async () => {
  const { body } = await wireBody('deepseek', 'deepseek-flash', { modelVariantId: 'none' })
  assert.deepEqual(body.thinking, { type: 'disabled' })
  assert.equal('reasoning_effort' in body, false)
})

test('a value a provider does not document is not sent: the catalog default goes out and the turn says so', async () => {
  const { body, warnings } = await wireBody('deepseek', 'deepseek-flash', { reasoningEffort: 'medium' })
  assert.equal(body.reasoning_effort, 'high')
  assert.deepEqual(body.thinking, { type: 'enabled' })
  assert.equal(reasoningWarning(warnings).meta.reasoningEffort, 'medium')
  const unset = await wireBody('deepseek', 'deepseek-flash', { reasoningEffort: 'provider_default' })
  assert.equal(unset.body.reasoning_effort, 'high')
  assert.equal(reasoningWarning(unset.warnings), undefined)
})

test('Kimi K3.1 sends reasoning_effort and never a thinking field', async () => {
  for (const effort of ['low', 'high', 'max']) {
    const { body } = await wireBody('moonshot', 'kimi-k3.1-pro', { reasoningEffort: effort })
    assert.equal(body.reasoning_effort, effort)
    assert.equal('thinking' in body, false)
    await assertSameFields('moonshot', 'kimi-k3.1-pro', body)
  }
})

test('Gemini sends the thinking level the model lists and keeps thought summaries', async () => {
  const { body } = await wireBody('gemini', 'gemini-4-hydrogen', { reasoningEffort: 'high' })
  assert.deepEqual(body.generationConfig.thinkingConfig, { includeThoughts: true, thinkingLevel: 'high' })
  await assertSameFields('gemini', 'gemini-4-hydrogen', body)
  const xhigh = await wireBody('gemini', 'gemini-4-hydrogen', { reasoningEffort: 'xhigh' })
  assert.equal(xhigh.body.generationConfig.thinkingConfig.thinkingLevel, 'xhigh')
  // Gemini Helium adds minimal through xhigh; Hydrogen lists low to xhigh (both default to high).
  const heliumMinimal = await wireBody('gemini', 'gemini-helium', { reasoningEffort: 'minimal' })
  assert.deepEqual(heliumMinimal.body.generationConfig.thinkingConfig, { includeThoughts: true, thinkingLevel: 'minimal' })
  assert.equal(reasoningWarning(heliumMinimal.warnings), undefined)
  const unlisted = await wireBody('gemini', 'gemini-4-hydrogen', { reasoningEffort: 'minimal' })
  assert.equal(unlisted.body.generationConfig.thinkingConfig.thinkingLevel, 'high')
  assert.equal(reasoningWarning(unlisted.warnings).meta.reasoningEffort, 'minimal')
})

test('Grok sends the efforts each model takes on Responses', async () => {
  assert.deepEqual(listCatalogEffortValues('grok', resolveRegistryModel('grok', 'grok-4.6')?.model), ['low', 'medium', 'high', 'xhigh'])
  for (const effort of ['low', 'medium', 'high', 'xhigh']) {
    const { body, warnings } = await wireBody('grok', 'grok-4.6', { reasoningEffort: effort })
    assert.deepEqual(body.reasoning, { effort })
    assert.equal(body.store, false)
    assert.deepEqual(body.include, ['reasoning.encrypted_content'])
    assert.equal('reasoning_effort' in body, false)
    assert.equal(reasoningWarning(warnings), undefined)
    await assertSameFields('grok', 'grok-4.6', body)
  }
  // Grok 4.7 keeps low and high until its wider levels are checked live.
  const medium = await wireBody('grok', 'grok-4.7', { reasoningEffort: 'medium' })
  assert.deepEqual(medium.body.reasoning, { effort: 'high' })
  assert.equal(reasoningWarning(medium.warnings).meta.reasoningEffort, 'medium')
})

test('Groq sends the efforts each model lists', async () => {
  const { body } = await wireBody('groq', 'openai/gpt-oss-120b', { reasoningEffort: 'high' })
  assert.equal(body.reasoning_effort, 'high')
  await assertSameFields('groq', 'openai/gpt-oss-120b', body)
  const qwen = await wireBody('groq', 'qwen/qwen3.6-27b', { reasoningEffort: 'none' })
  assert.equal(qwen.body.reasoning_effort, 'none')
  // gpt-oss documents low, medium and high; none stays unsent.
  const off = await wireBody('groq', 'openai/gpt-oss-20b', { reasoningEffort: 'none' })
  assert.equal(off.body.reasoning_effort, 'medium')
  assert.equal(reasoningWarning(off.warnings).meta.reasoningEffort, 'none')
})

test('routes outside the catalog table are left as they were', () => {
  for (const [providerId, model] of [['openai', 'gpt-5.5'], ['anthropic', 'claude-opus-5-5'], ['perplexity', 'sonar']]) {
    assert.equal(resolveCatalogReasoningEffort({ providerId, runtimeSettings: { reasoningEffort: 'high' },
      registryModel: resolveRegistryModel(providerId, model) }), null)
  }
})
