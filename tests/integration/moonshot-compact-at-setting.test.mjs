import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeProviderRuntimeSettings } from '../../src/common/api-clients/openai-runtime-types.mjs'

test('a Kimi "compact at" value survives settings normalization', () => {
  const set = normalizeProviderRuntimeSettings({ moonshot: { autoCompactTokenLimit: 300_000 } })
  assert.equal(set.moonshot.autoCompactTokenLimit, 300_000)
})

test('clearing the Kimi value removes it', () => {
  const cleared = normalizeProviderRuntimeSettings({ moonshot: { autoCompactTokenLimit: 0 } },
    normalizeProviderRuntimeSettings({ moonshot: { autoCompactTokenLimit: 300_000 } }))
  assert.equal('autoCompactTokenLimit' in cleared.moonshot, false)
})
