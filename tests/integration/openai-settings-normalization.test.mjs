import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-openai-settings-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { getSettings } = await import('../../src/main/settings.mjs')
const { normalizeOpenAIProviderRuntimeSettings } = await import('../../src/common/api-clients/openai-runtime-types.mjs')

test.after(() => {
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('web search is the only OpenAI hosted tool on by default', () => {
  const settings = getSettings()
  assert.equal(settings.providerAuthSettings?.openai?.authMethod, 'chatgpt_plan')
  assert.deepEqual(settings.providerRuntimeSettings?.openai, {
    transportMode: 'responses_auto',
    websocketFallbackToStream: true,
    websocketWarmupEnabled: false,
    hostedToolsEnabled: true,
    enabledHostedTools: ['web_search'],
    backgroundJobPersistenceEnabled: true,
    backgroundRecoveryMode: 'auto_resume',
    reasoningSummary: 'auto',
    reasoningEffort: 'provider_default',
    textVerbosity: 'provider_default',
    serviceTier: 'auto',
    promptCachingEnabled: true,
    promptCacheRetention: 'in_memory',
    continuityMode: 'local_first_hybrid',
    usePreviousResponseId: true,
    useConversationState: false,
    autoCompactTokenLimit: 0,
    defaultMaxOutputTokensOverride: 0,
    toolResultBudgetCharsOverride: 0,
    promptPreflightHardGuardEnabled: true,
    enableBackgroundMode: false,
    webSearchContextSize: 'medium',
    webSearchApproximateLocationEnabled: false,
    fileHandlingMode: 'persistent_reusable',
    fileSearchMaxNumResults: 8,
    imageGenerationOutputFormat: 'webp',
    imageGenerationQuality: 'medium',
    remoteDataWarningAcknowledgedAt: 0,
    hostedToolConfig: {
      mcp: {
        servers: [],
      },
      shell: {
        environmentType: 'container_auto',
        networkPolicy: 'provider_default',
        memoryLimit: 'provider_default',
      },
      local_shell: {
        enabled: false,
        requireApproval: 'always',
        workingDirectoryPolicy: 'workspace_only',
        allowEnvironmentOverrides: false,
      },
      apply_patch: {
        enabled: false,
        requireApproval: 'always',
        workspaceOnly: true,
      },
    },
  })
})

test('an explicit choice wins over the web search default', () => {
  assert.deepEqual(normalizeOpenAIProviderRuntimeSettings({ enabledHostedTools: [] }).enabledHostedTools, [])
  assert.equal(normalizeOpenAIProviderRuntimeSettings({ hostedToolsEnabled: false }).hostedToolsEnabled, false)
})

test('openai runtime settings normalize hosted tools and keep earlier values', () => {
  const first = normalizeOpenAIProviderRuntimeSettings({
    transportMode: 'RESPONSES_WEBSOCKET_EXPERIMENTAL',
    websocketFallbackToStream: false,
    websocketWarmupEnabled: true,
    hostedToolsEnabled: true,
    enabledHostedTools: [
      'web_search',
      'WEB_SEARCH',
      'code_interpreter',
      'unsupported_tool',
      'image_generation',
    ],
    reasoningSummary: 'AUTO',
    reasoningEffort: 'ULTRA',
    textVerbosity: 'HIGH',
    serviceTier: 'priority',
    defaultMaxOutputTokensOverride: '12000',
    toolResultBudgetCharsOverride: '32000',
    promptPreflightHardGuardEnabled: false,
    promptCacheRetention: '24h',
    webSearchContextSize: 'HIGH',
    fileSearchMaxNumResults: '22',
    imageGenerationOutputFormat: 'PNG',
    imageGenerationQuality: 'HIGH',
    remoteDataWarningAcknowledgedAt: '5678',
  })

  assert.deepEqual(first, {
    transportMode: 'responses_websocket_experimental',
    websocketFallbackToStream: false,
    websocketWarmupEnabled: true,
    hostedToolsEnabled: true,
    enabledHostedTools: [
      'web_search',
      'code_interpreter',
      'image_generation',
    ],
    backgroundJobPersistenceEnabled: true,
    backgroundRecoveryMode: 'auto_resume',
    reasoningSummary: 'auto',
    reasoningEffort: 'ultra',
    textVerbosity: 'high',
    serviceTier: 'priority',
    promptCachingEnabled: true,
    promptCacheRetention: '24h',
    continuityMode: 'local_first_hybrid',
    usePreviousResponseId: true,
    useConversationState: false,
    autoCompactTokenLimit: 0,
    defaultMaxOutputTokensOverride: 12_000,
    toolResultBudgetCharsOverride: 32_000,
    promptPreflightHardGuardEnabled: false,
    enableBackgroundMode: false,
    webSearchContextSize: 'high',
    webSearchApproximateLocationEnabled: false,
    fileHandlingMode: 'persistent_reusable',
    fileSearchMaxNumResults: 22,
    imageGenerationOutputFormat: 'png',
    imageGenerationQuality: 'high',
    remoteDataWarningAcknowledgedAt: 5678,
    hostedToolConfig: {
      mcp: {
        servers: [],
      },
      shell: {
        environmentType: 'container_auto',
        networkPolicy: 'provider_default',
        memoryLimit: 'provider_default',
      },
      local_shell: {
        enabled: false,
        requireApproval: 'always',
        workingDirectoryPolicy: 'workspace_only',
        allowEnvironmentOverrides: false,
      },
      apply_patch: {
        enabled: false,
        requireApproval: 'always',
        workspaceOnly: true,
      },
    },
  })

  const second = normalizeOpenAIProviderRuntimeSettings({
    ...first,
    enabledHostedTools: ['file_search', 'file_search'],
    serviceTier: 'invalid',
    defaultMaxOutputTokensOverride: -1,
    toolResultBudgetCharsOverride: 0,
    promptPreflightHardGuardEnabled: 'invalid',
  })

  assert.equal(second.hostedToolsEnabled, true)
  assert.equal(second.transportMode, 'responses_websocket_experimental')
  assert.equal(second.websocketFallbackToStream, false)
  assert.equal(second.websocketWarmupEnabled, true)
  assert.deepEqual(second.enabledHostedTools, ['file_search'])
  assert.equal(second.serviceTier, 'auto')
  assert.equal(second.defaultMaxOutputTokensOverride, 0)
  assert.equal(second.toolResultBudgetCharsOverride, 0)
  assert.equal(second.promptPreflightHardGuardEnabled, true)
  assert.equal(second.remoteDataWarningAcknowledgedAt, 5678)
})

test('openai runtime settings accept auto transport mode and keep it as the default fallback', () => {
  const next = normalizeOpenAIProviderRuntimeSettings({
    transportMode: 'RESPONSES_AUTO',
  })

  assert.equal(next.transportMode, 'responses_auto')

  const fallback = normalizeOpenAIProviderRuntimeSettings({
    ...next,
    transportMode: 'unknown_mode',
  })

  assert.equal(fallback.transportMode, 'responses_auto')
})
