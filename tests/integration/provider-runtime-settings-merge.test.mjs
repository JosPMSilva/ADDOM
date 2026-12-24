// A settings patch for one field of one provider keeps that provider's other fields. Picking an
// effort in the composer must not clear the provider's "compact at" value.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-runtime-merge-'))
process.env.ADDOM_USER_DATA_PATH = fixture
const { setSettingsPatch, getPersistedSettings } = await import('../../src/main/settings.mjs')

test.after(() => fs.rmSync(fixture, { recursive: true, force: true }))

const runtime = providerId => getPersistedSettings().providerRuntimeSettings[providerId]
const patchRuntime = (providerId, value) => setSettingsPatch({ providerRuntimeSettings: { [providerId]: value } })

for (const providerId of ['gemini', 'deepseek', 'openrouter', 'anthropic', 'openai']) {
  test(`${providerId}: effort and "compact at" each survive a patch of the other`, async () => {
    await patchRuntime(providerId, { autoCompactTokenLimit: 100000 })
    await patchRuntime(providerId, { reasoningEffort: 'high' })
    assert.equal(runtime(providerId).autoCompactTokenLimit, 100000)
    assert.equal(runtime(providerId).reasoningEffort, 'high')
    await patchRuntime(providerId, { autoCompactTokenLimit: 120000 })
    assert.equal(runtime(providerId).reasoningEffort, 'high')
    assert.equal(runtime(providerId).autoCompactTokenLimit, 120000)
  })
}

test('a patch of one provider keeps the other providers and the compaction settings', async () => {
  await setSettingsPatch({ providerRuntimeSettings: { compaction: { model: { providerId: 'deepseek', modelId: 'deepseek-flash' }, spendingAlertUsd: 2 } } })
  await patchRuntime('compaction', { spendingAlertUsd: 3 })
  assert.equal(runtime('compaction').model?.modelId, 'deepseek-flash')
  assert.equal(runtime('compaction').spendingAlertUsd, 3)
  await patchRuntime('gemini', { reasoningEffort: 'low' })
  assert.equal(runtime('deepseek').autoCompactTokenLimit, 120000)
  assert.equal(runtime('compaction').spendingAlertUsd, 3)
})

test('a provider auth patch keeps the provider\'s other auth fields', async () => {
  const before = getPersistedSettings().providerAuthSettings.openai
  const [field] = Object.keys(before)
  assert.ok(field, 'OpenAI has auth settings')
  await setSettingsPatch({ providerAuthSettings: { openai: { [field]: before[field] } } })
  assert.deepEqual(getPersistedSettings().providerAuthSettings.openai, before)
})

test('an array patch for a provider map is ignored, not merged', async () => {
  const before = getPersistedSettings().providerRuntimeSettings
  await setSettingsPatch({ providerRuntimeSettings: [{ gemini: { reasoningEffort: 'max' } }] })
  assert.deepEqual(getPersistedSettings().providerRuntimeSettings, before)
})
