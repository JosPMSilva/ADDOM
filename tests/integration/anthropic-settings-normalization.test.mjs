import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-anthropic-settings-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { normalizeAnthropicProviderRuntimeSettings } = await import('../../src/common/api-clients/openai-runtime-types.mjs')

test.after(() => {
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('anthropic runtime settings normalize public fields, and ignore hidden adaptive override inputs', () => {
  const first = normalizeAnthropicProviderRuntimeSettings({
    thinkingType: 'enabled',
    reasoningEffort: 'xhigh',
    defaultMaxOutputTokensOverride: '12000',
    toolResultBudgetCharsOverride: '24000',
    adaptiveInputCeilingOverrideTokens: '64000',
    adaptiveExplorationModeOverride: 'relaxed',
    promptPreflightHardGuardEnabled: false,
  })

  assert.deepEqual(first, {
    thinkingType: 'enabled',
    reasoningEffort: 'xhigh',
    autoCompactTokenLimit: 0,
    defaultMaxOutputTokensOverride: 12_000,
    toolResultBudgetCharsOverride: 24_000,
    promptPreflightHardGuardEnabled: false,
  })

  const second = normalizeAnthropicProviderRuntimeSettings({
    ...first,
    thinkingType: 'invalid',
    reasoningEffort: 'invalid',
    defaultMaxOutputTokensOverride: '-1',
    toolResultBudgetCharsOverride: '0',
    adaptiveInputCeilingOverrideTokens: '-1',
    adaptiveExplorationModeOverride: 'invalid',
    promptPreflightHardGuardEnabled: 'invalid',
  })

  assert.deepEqual(second, {
    thinkingType: 'disabled',
    reasoningEffort: 'provider_default',
    autoCompactTokenLimit: 0,
    defaultMaxOutputTokensOverride: 0,
    toolResultBudgetCharsOverride: 0,
    promptPreflightHardGuardEnabled: true,
  })
})
