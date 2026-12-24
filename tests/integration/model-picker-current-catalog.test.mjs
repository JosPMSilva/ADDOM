import test from 'node:test'
import assert from 'node:assert/strict'
import { buildStaticProviderManifest, canonicalizeRegistryModelSelection } from '../../src/common/api-clients/model-registry.mjs'
import { GENERATED_MODEL_CATALOG_SNAPSHOT } from '../../src/common/api-clients/generated/model-catalog.snapshot.mjs'

test('Anthropic picker lists only the current Claude models and maps retired ids onto them', () => {
  const provider = buildStaticProviderManifest().find((row) => row.id === 'anthropic')
  assert.deepEqual(provider.models.map((row) => row.id), [
    'claude-opus-5-6',
    'claude-sonnet-5-6',
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'claude-fable-5-2',
    'claude-fable-5-1',
    'claude-haiku-5-5',
  ])
  const family = (id) => id.match(/^claude-(opus|sonnet|fable|haiku)/)?.[1]
  const catalog = GENERATED_MODEL_CATALOG_SNAPSHOT.find((row) => row.providerId === 'anthropic')
  for (const model of catalog.models) {
    if (model.deprecated) continue
    const selection = canonicalizeRegistryModelSelection('anthropic', model.id)
    assert.equal(provider.models.some((row) => row.id === selection.modelId), true, model.id)
    assert.equal(family(selection.modelId), family(model.id), model.id)
  }
  assert.equal(canonicalizeRegistryModelSelection('anthropic', 'claude-opus-4-1').reason, 'unknown')
})

