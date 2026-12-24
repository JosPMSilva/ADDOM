import test from 'node:test'
import assert from 'node:assert/strict'
import { GENERATED_MODEL_CATALOG_SNAPSHOT } from '../../src/common/api-clients/generated/model-catalog.snapshot.mjs'
import { GENERATED_MODEL_CATALOG_MERGED } from '../../src/common/api-clients/generated/model-catalog.merged.mjs'
import { mergeModelCatalog } from '../../src/common/api-clients/model-catalog-merge.mjs'
import { getMergedModelCatalogSnapshot } from '../../src/common/api-clients/model-catalog.mjs'

test('curated overrides and OpenRouter routes use the supplied snapshot on the first generation', () => {
  const { providers } = mergeModelCatalog({ generatedSnapshot: [
    { providerId: 'anthropic', models: [{ id: 'new-claude', label: 'New Claude' }] },
    { providerId: 'openai', models: [{ id: 'gpt-5.4', limits: { context: 123456, output: 9876 } }] },
  ] })
  assert.ok(providers.find(p => p.providerId === 'anthropic').models.some(m => m.id === 'new-claude'))
  const route = providers.find(p => p.providerId === 'openrouter').models.find(m => m.id === 'openai/gpt-5.4')
  assert.equal(route.limits.context, 123456)
  assert.equal(route.limits.output, 9876)
})

// The app reads the merged catalog the generator wrote. An edited override or schema rule changes
// what the merge gives, so this fails until `npm run catalog:generate` writes it again.
test('the committed merged catalog is the snapshot merged with the current overrides', () => {
  const live = mergeModelCatalog({ generatedSnapshot: GENERATED_MODEL_CATALOG_SNAPSHOT })
  assert.equal(JSON.stringify(GENERATED_MODEL_CATALOG_MERGED), JSON.stringify(live))
  assert.equal(JSON.stringify(getMergedModelCatalogSnapshot()), JSON.stringify(live.providers))
})
