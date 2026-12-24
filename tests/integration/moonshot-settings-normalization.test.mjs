import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moonshot-settings-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { getSettings } = await import('../../src/main/settings.mjs')
const { normalizeMoonshotProviderRuntimeSettings } = await import('../../src/common/api-clients/moonshot-runtime-settings.mjs')

test.after(() => {
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('moonshot runtime settings default to the provider defaults', () => {
  const settings = getSettings()
  assert.deepEqual(settings.providerRuntimeSettings?.moonshot, {
    defaultMaxOutputTokensOverride: 0,
    toolResultBudgetCharsOverride: 0,
    promptPreflightHardGuardEnabled: true,
  })
})

test('moonshot runtime settings normalize overrides', () => {
  const first = normalizeMoonshotProviderRuntimeSettings({
    defaultMaxOutputTokensOverride: '6000',
    toolResultBudgetCharsOverride: '16000',
    promptPreflightHardGuardEnabled: false,
  })

  assert.deepEqual(first, {
    defaultMaxOutputTokensOverride: 6_000,
    toolResultBudgetCharsOverride: 16_000,
    promptPreflightHardGuardEnabled: false,
  })

  const second = normalizeMoonshotProviderRuntimeSettings({
    ...first,
    defaultMaxOutputTokensOverride: -1,
    toolResultBudgetCharsOverride: 0,
    promptPreflightHardGuardEnabled: 'invalid',
  })

  assert.equal(second.defaultMaxOutputTokensOverride, 0)
  assert.equal(second.toolResultBudgetCharsOverride, 0)
  assert.equal(second.promptPreflightHardGuardEnabled, true)
})
