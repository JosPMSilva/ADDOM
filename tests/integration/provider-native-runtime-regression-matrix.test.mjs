import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveProviderModelAdapter } from '../../src/common/api-clients/provider-model-adapters.mjs'
import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'

function buildTools(names = []) {
  return Object.fromEntries(
    names.map((name) => [name, { description: `${name} tool`, inputSchema: {} }]),
  )
}

test('provider-native runtime matrix keeps Perplexity on provider-owned search semantics without provider tool execution', async () => {
  const adapter = resolveProviderModelAdapter('perplexity', 'sonar-pro')
  const surface = await resolveRuntimeToolSurface({
    providerId: 'perplexity',
    modelId: 'sonar-pro',
    addomTools: buildTools(['read_file']),
    adapterProfile: adapter,
  })

  assert.equal(adapter.providerNativeRuntime.supported, true)
  assert.equal(adapter.providerNativeRuntime.mode, 'provider_owned_runtime')
  assert.equal(adapter.allowProviderNativeTools, false)
  assert.equal(surface.resolvedToolSurface.toolSurfaceKind, 'perplexity_search')
})

test('provider-native runtime matrix keeps generic tool support separate from provider-native ownership', () => {
  const generic = resolveProviderModelAdapter('openai', 'unknown-openai-build')
  const openaiHosted = resolveProviderModelAdapter('openai', 'gpt-5.4')

  assert.equal(generic.toolFamily, 'generic_addom_native')
  assert.equal(generic.providerNativeRuntime.supported, false)
  assert.equal(generic.allowProviderNativeTools, false)

  assert.equal(openaiHosted.toolFamily, 'openai_hosted')
  assert.equal(openaiHosted.providerNativeRuntime.supported, false)
  assert.equal(openaiHosted.allowProviderNativeTools, true)
})
