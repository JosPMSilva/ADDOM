import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeOpenRouterLiveModelRow, mergeOpenRouterManifestModels } from '../../src/common/api-clients/openrouter-live-models.mjs'
import { buildProviderModelSelectionList } from '../../src/common/api-clients/model-catalog-visibility.mjs'
import { createSharedStreamWithTools, createSharedInlineCompletion, resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { recordOpenRouterLiveModels, resetOpenRouterLiveModels } from '../../src/common/api-clients/openrouter-live-model-cache.mjs'
import { buildOpenRouterLiveCapabilities, normalizeCapabilities, canExecuteResolvedToolSurface } from '../../src/main/api-clients/ai-provider-capability-probes-support.mjs'
import { emitStreamFailure } from '../../src/main/chat/chat-stream-error-output.mjs'
import { resolveOpenRouterUnavailableReason } from '../../src/renderer/components/chat/provider-model-selector-view-model.mjs'

const live = (id, outputs, inputs = ['text']) => normalizeOpenRouterLiveModelRow({ id,
  supported_parameters: ['tools', 'tool_choice'], architecture: { input_modalities: inputs, output_modalities: outputs } })
const rows = [live('vendor/text', ['text']), live('vendor/vision', ['text'], ['text', 'image', 'audio']),
  live('vendor/image', ['image', 'text']), live('vendor/audio', ['audio']),
  live('openai/gpt-oss-safeguard-20b', ['text']), live('vendor/unknown')]

test('ordinary and tools-only selection exclude media, classifiers and unknown output metadata', () => {
  for (const toolsOnly of [false, true]) {
    const list = buildProviderModelSelectionList({ providerId: 'openrouter', models: rows, toolsOnly })
    assert.deepEqual(list.map((row) => row.id), ['vendor/text', 'vendor/vision'])
    for (const selectedModel of rows.slice(2).map((row) => row.id)) {
      const selected = buildProviderModelSelectionList({ providerId: 'openrouter', models: rows, selectedModel, toolsOnly })
      assert.ok(selected.some((row) => row.id === selectedModel && row.chatEligibility?.eligible === false))
    }
  }
  const models = mergeOpenRouterManifestModels(rows, [{ id: 'vendor/static', capabilities: { outputModalities: ['text'] } }])
  assert.equal(models.find((row) => row.id === 'vendor/image').selectable, false)
  assert.equal(models.find((row) => row.id === 'vendor/static').selectable, false)
  const stale = mergeOpenRouterManifestModels([live('vendor/vision')], [rows[1]])[0]
  assert.equal(stale.selectable, false, 'missing fresh output metadata cannot inherit an older claim')
  assert.equal(buildProviderModelSelectionList({ providerId: 'openrouter', models: [
    { id: 'vendor/static', capabilities: { outputModalities: ['text'] } },
    { id: 'vendor/missing' },
  ] }).length, 1)
})

test('chat and inline dispatch reject incompatible current selections before transport through the existing error path', async () => {
  const previousFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => { calls++; return Response.json({ error: { message: 'synthetic stop' } }, { status: 400 }) }
  recordOpenRouterLiveModels(rows)
  try {
    for (const model of rows.slice(2, 5).map((row) => row.id)) {
      for (const create of [createSharedStreamWithTools, createSharedInlineCompletion]) {
        await assert.rejects(create({ adapter: resolveProviderAdapter('openrouter'), providerId: 'openrouter', apiKey: 'synthetic',
          messages: [{ role: 'user', content: 'Hello' }], options: { model, messages: [{ role: 'user', content: 'Hello' }] } }),
        (error) => error.code === 'openrouter_route_ineligible' && error.reasonCode.startsWith('openrouter_'))
      }
    }
    assert.equal(calls, 0)
    const capabilities = normalizeCapabilities(buildOpenRouterLiveCapabilities(rows[2].id, rows[2]))
    assert.equal(capabilities.chatEligibility.eligible, false)
    assert.equal(canExecuteResolvedToolSurface(capabilities), false)
    assert.equal(capabilities.supportsChatToolSurface, false)
    assert.equal(capabilities.supportsAnyToolSurface, false)
    let payload
    emitStreamFailure({ outerErr: Object.assign(new Error('openrouter_media_output_unsupported'), {
      code: 'openrouter_route_ineligible', reasonCode: 'openrouter_media_output_unsupported' }),
    providerId: 'openrouter', model: rows[2].id, send: (channel, value) => { if (channel === 'chat:error') payload = value } })
    assert.equal(payload.providerErrorCode, 'openrouter_route_ineligible')
    assert.equal(payload.reasonCode, 'openrouter_media_output_unsupported')
    // Unknown output metadata and ids missing from the cached list (custom
    // ids, newer models) are not known to be wrong, so they reach the provider.
    for (const model of [...rows.slice(0, 2).map((row) => row.id), 'vendor/unknown', 'vendor/not-in-cached-list']) {
      await createSharedStreamWithTools({ adapter: resolveProviderAdapter('openrouter'), providerId: 'openrouter', apiKey: 'synthetic',
        messages: [{ role: 'user', content: 'Hello' }], options: { model } }).catch(() => {})
    }
    assert.equal(calls, 4)
  } finally { globalThis.fetch = previousFetch; resetOpenRouterLiveModels() }
})

test('reviewed static OpenRouter routes for curated chat models stay eligible without a live row', async () => {
  const { getModelCatalogProvider } = await import('../../src/common/api-clients/model-catalog.mjs')
  const { resolveRegistryModel } = await import('../../src/common/api-clients/model-registry.mjs')
  const { resolveOpenRouterChatEligibility } = await import('../../src/common/api-clients/openrouter-chat-eligibility.mjs')
  const reasonFor = (id) => resolveOpenRouterChatEligibility(resolveRegistryModel('openrouter', id)?.model).reasonCode || 'eligible'
  for (const id of ['anthropic/claude-opus-5.5', 'openai/gpt-6-sol',
    'x-ai/grok-4.6', 'deepseek/deepseek-v4.1-flash']) {
    assert.equal(reasonFor(id), 'eligible', id)
  }
  assert.equal(reasonFor('openai/gpt-oss-safeguard-20b'), 'openrouter_classifier_route')
  const ineligible = getModelCatalogProvider('openrouter').models
    .map((row) => [row.id, reasonFor(row.id)])
    .filter(([, reason]) => reason !== 'eligible' && reason !== 'openrouter_classifier_route')
  assert.deepEqual(ineligible, [])
})

test('a stored ineligible route says in the picker why it cannot be chosen', () => {
  const merged = mergeOpenRouterManifestModels(rows, [])
  const reason = (id, t) => resolveOpenRouterUnavailableReason(merged.find((row) => row.id === id), t)
  assert.equal(reason('vendor/text'), '')
  assert.equal(reason('openai/gpt-oss-safeguard-20b'), 'Safety classifier, not a chat model.')
  assert.equal(reason('vendor/image'), 'Does not return plain text replies, so it cannot run chat turns.')
  assert.equal(reason('vendor/audio'), 'Does not return plain text replies, so it cannot run chat turns.')
  assert.equal(reason('vendor/unknown'), 'OpenRouter does not list what this model returns.')
  assert.equal(reason('vendor/unknown', (key) => `t:${key}`), 't:core:chat.modelMenu.openrouterOutputUnknown')
})
