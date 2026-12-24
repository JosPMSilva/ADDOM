import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-settings-production-boundary-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const settingsPath = path.join(userDataPath, 'settings.json')
const {
  getSettings,
  getPersistedSettings,
  setSettingsPatch,
} = await import('../../src/main/settings.mjs')

const NORMAL_SETTINGS_PATHS = Object.freeze([
  'uiLocale',
  'permissionMode',
  'riskyActionPolicy',
  'uiScaling.mode',
  'uiScaling.scale',
  'appearance.mode',
  'appearance.accent',
  'appearance.accentHue',
  'appearance.contrast',
  'appearance.syntax',
  'appearance.overrides',
  'appearance.schedule',
  'backgroundTone.tone',
  'backgroundTone.lightTone',
  'chatTypography.scale',
  'terminal.fontSize',
  'terminal.fontFamily',
  'terminal.defaultShell',
  'terminal.defaultCwdBehavior',
  'terminal.copyOnSelection',
  'attachmentTextExtraction.enabled',
])

const ADVANCED_TOML_PATHS = Object.freeze([
  'commandSafety.installSandboxEnabled',
  'commandSafety.preferredBackend',
  'commandSafety.sandboxNetworkEnforcementMode',
  'moaPolicy.agentWriteAccessEnabled',
  'moaPolicy.maxTasksPerDelegation',
  'attachmentTextExtraction.engine',
  'attachmentTextExtraction.maxCharsPerAttachment',
])

const NEVER_TOML_PATHS = Object.freeze([
  'providerAuthSettings.openai.authMethod',
  'providerTermsAcknowledgements',
  'providerRuntimeSettings.openai.remoteDataWarningAcknowledgedAt',
])

const DEDICATED_STORE_CANDIDATE_PATHS = Object.freeze([
  'moaRoles',
  'customPipelines',
  'providerRuntimeSettings.openai.hostedToolConfig.mcp.servers',
])

function getPathValue(source, dottedPath) {
  return String(dottedPath || '')
    .split('.')
    .filter(Boolean)
    .reduce((current, key) => (current == null ? undefined : current[key]), source)
}

function collectDuplicates(groups) {
  const seen = new Set()
  const duplicates = new Set()
  for (const paths of groups) {
    for (const dottedPath of paths) {
      if (seen.has(dottedPath)) duplicates.add(dottedPath)
      seen.add(dottedPath)
    }
  }
  return [...duplicates]
}

test.after(() => {
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('settings production boundary catalog stays explicit and non-overlapping', () => {
  const settings = getSettings()
  assert.equal(Object.prototype.hasOwnProperty.call(settings, 'moaEnabled'), false)
  const duplicates = collectDuplicates([
    NORMAL_SETTINGS_PATHS,
    ADVANCED_TOML_PATHS,
    NEVER_TOML_PATHS,
    DEDICATED_STORE_CANDIDATE_PATHS,
  ])

  assert.deepEqual(duplicates, [])

  for (const dottedPath of [
    ...NORMAL_SETTINGS_PATHS,
    ...ADVANCED_TOML_PATHS,
    ...NEVER_TOML_PATHS,
    ...DEDICATED_STORE_CANDIDATE_PATHS,
  ]) {
    assert.notEqual(
      getPathValue(settings, dottedPath),
      undefined,
      `Expected current settings shape to include ${dottedPath}`,
    )
  }
})

test('settings production boundary keeps auth choices and consent ledgers distinct from advanced runtime knobs', async () => {
  const next = await setSettingsPatch({
    providerAuthSettings: {
      openai: {
        authMethod: 'api_key',
      },
    },
    providerTermsAcknowledgements: {
      openai: {
        termsVersion: '2026-04-25',
        acceptedAt: 1_745_532_800_000,
        providerName: 'OpenAI',
      },
    },
    providerRuntimeSettings: {
      openai: {
        remoteDataWarningAcknowledgedAt: 5678,
      },
    },
  })

  assert.equal(next.providerAuthSettings.openai.authMethod, 'api_key')
  assert.equal(next.providerTermsAcknowledgements.openai.termsVersion, '2026-04-25')
  assert.equal(next.providerRuntimeSettings.openai.remoteDataWarningAcknowledgedAt, 5678)

  const onDisk = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
  assert.equal(onDisk.providerAuthSettings.openai.authMethod, 'api_key')
  assert.equal(onDisk.providerTermsAcknowledgements.openai.termsVersion, '2026-04-25')
  assert.equal(onDisk.providerRuntimeSettings.openai.remoteDataWarningAcknowledgedAt, 5678)
})

test('settings production boundary keeps roles but shadows custom pipelines by default', async () => {
  const next = await setSettingsPatch({
    moaRoles: [{
      id: 'role_docs',
      name: 'Docs Reviewer',
      providerId: 'openai',
      model: 'gpt-5.4',
      canWriteFiles: false,
    }],
    customPipelines: [{
      id: 'pipeline_docs',
      name: 'Docs Review',
      description: 'Review documentation changes.',
      steps: [{
        stepId: 'review',
        roleId: 'role_docs',
        instruction: 'Review the docs patch.',
        expected_output_format: 'Findings',
      }],
    }],
    providerRuntimeSettings: {
      openai: {
        hostedToolConfig: {
          mcp: {
            servers: [{
              id: 'docs_server',
              label: 'Docs Server',
              enabled: true,
              serverUrl: 'https://example.com/mcp',
              serverDescription: 'Docs MCP endpoint',
              allowedTools: ['search_docs'],
              requireApproval: 'always',
              authSecretRef: 'openai:mcp:docs_server',
            }],
          },
        },
      },
    },
  })

  assert.equal(next.moaRoles.length, 1)
  assert.equal(next.moaRoles[0].id, 'role_docs')
  assert.equal(next.customPipelines.length, 0)
  assert.equal(next.providerRuntimeSettings.openai.hostedToolConfig.mcp.servers.length, 1)
  assert.equal(next.providerRuntimeSettings.openai.hostedToolConfig.mcp.servers[0].authSecretRef, 'openai:mcp:docs_server')

  const onDisk = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
  assert.equal(onDisk.moaRoles.length, 1)
  assert.equal(onDisk.customPipelines.length, 0)
  assert.equal(onDisk.providerRuntimeSettings.openai.hostedToolConfig.mcp.servers.length, 1)
  assert.equal(onDisk.providerRuntimeSettings.openai.hostedToolConfig.mcp.servers[0].authSecretRef, 'openai:mcp:docs_server')
  assert.equal('bearerToken' in onDisk.providerRuntimeSettings.openai.hostedToolConfig.mcp.servers[0], false)
})

test('advanced.toml owns its values: a save carrying them never stores them in settings.json', async () => {
  await setSettingsPatch({
    attachmentTextExtraction: { maxCharsPerAttachment: 4200 },
    providerAuthSettings: {
      openai: {
        authMethod: 'api_key',
      },
    },
    providerRuntimeSettings: {
      openai: {
        websocketFallbackToStream: false,
        hostedToolConfig: {
          mcp: {
            servers: [{
              id: 'overlay_safe_server',
              label: 'Overlay Safe Server',
              enabled: true,
              serverUrl: 'https://example.com/overlay-mcp',
              authSecretRef: 'openai:mcp:overlay_safe_server',
            }],
          },
        },
      },
    },
  })

  fs.writeFileSync(path.join(userDataPath, 'advanced.toml'), `
[attachment_text_extraction]
max_chars_per_attachment = 8800

[providers.openai.runtime]
websocket_fallback_to_stream = true
`, 'utf8')

  const effective = getSettings()
  const persisted = getPersistedSettings()

  assert.equal(effective.attachmentTextExtraction.maxCharsPerAttachment, 8800)
  assert.equal(effective.providerRuntimeSettings.openai.websocketFallbackToStream, true)
  assert.equal(effective.providerAuthSettings.openai.authMethod, 'api_key')
  assert.equal(effective.providerRuntimeSettings.openai.hostedToolConfig.mcp.servers[0].authSecretRef, 'openai:mcp:overlay_safe_server')

  // settings.json keeps what it owns (auth, MCP servers) and none of the advanced.toml values.
  assert.equal(persisted.providerAuthSettings.openai.authMethod, 'api_key')
  assert.equal(persisted.attachmentTextExtraction.maxCharsPerAttachment, 12_000)
  const onDisk = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
  assert.equal(onDisk.providerRuntimeSettings.openai.hostedToolConfig.mcp.servers.length, 1)
  assert.equal(Object.hasOwn(onDisk.attachmentTextExtraction || {}, 'maxCharsPerAttachment'), false)
  assert.equal(Object.hasOwn(onDisk.providerRuntimeSettings.openai, 'websocketFallbackToStream'), false)

  // Removing the key from advanced.toml returns the default, not a copy a save left behind.
  fs.writeFileSync(path.join(userDataPath, 'advanced.toml'), '', 'utf8')
  assert.equal(getSettings().attachmentTextExtraction.maxCharsPerAttachment, 12_000)
})

test('a Settings save that carries merged advanced.toml values keeps them out of settings.json', async () => {
  fs.writeFileSync(path.join(userDataPath, 'advanced.toml'), `
[agents]
max_duration_ms = 60000

[model_catalog.paused_providers]
groq = true
`, 'utf8')
  const effective = getSettings()
  assert.equal(effective.agentSettings.limits.maxDurationMs, 60000)
  assert.equal(effective.modelCatalogVisibility.pausedProviders.groq, true)

  // The renderer saves whole objects it read from the effective settings.
  await setSettingsPatch({
    agentSettings: { ...effective.agentSettings, limits: { ...effective.agentSettings.limits, maxCostUsd: 12 } },
    modelCatalogVisibility: effective.modelCatalogVisibility,
  })
  const onDisk = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
  assert.equal(onDisk.agentSettings.limits.maxCostUsd, 12)
  assert.equal(Object.hasOwn(onDisk.agentSettings.limits, 'maxDurationMs'), false)
  assert.equal(onDisk.modelCatalogVisibility.pausedProviders?.groq, undefined)

  fs.writeFileSync(path.join(userDataPath, 'advanced.toml'), '', 'utf8')
  const after = getSettings()
  assert.equal(after.agentSettings.limits.maxDurationMs, 0)
  assert.equal(after.modelCatalogVisibility.pausedProviders.groq, false)
  assert.equal(after.agentSettings.limits.maxCostUsd, 12)
})
