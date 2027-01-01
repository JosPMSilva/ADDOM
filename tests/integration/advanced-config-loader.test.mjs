import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseToml } from 'smol-toml'

import { describeAdvancedConfigSpecs, validateAdvancedConfigTomlObject } from '../../src/main/advanced-config-schema.mjs'

function makeUserData() {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-advanced-config-'))
  process.env.ADDOM_USER_DATA_PATH = userDataPath
  return userDataPath
}

async function importAdvancedConfig(tag) {
  const url = pathToFileURL(path.resolve('src/main/advanced-config.mjs')).href
  return await import(`${url}?${tag}-${Date.now()}-${Math.random()}`)
}

test('shipped advanced example stays aligned with the strict schema', () => {
  const exampleToml = fs.readFileSync(path.resolve('build/advanced/advanced.example.toml'), 'utf8')
  const parsed = parseToml(exampleToml)
  const result = validateAdvancedConfigTomlObject(parsed)

  assert.deepEqual(result.errors, [])
})

test('the file ADDOM creates is the shipped example, each key explained', async () => {
  const exampleToml = fs.readFileSync(path.resolve('build/advanced/advanced.example.toml'), 'utf8')
  const { DEFAULT_ADVANCED_CONFIG_TOML } = await importAdvancedConfig('template')
  assert.equal(DEFAULT_ADVANCED_CONFIG_TOML, exampleToml)
  const lines = exampleToml.split('\n')
  lines.forEach((line, index) => {
    if (!/^# [a-z_]+ = /.test(line)) return
    assert.match(lines[index - 1], /^# (?![a-z_]+ = )\S/, `${line} has an explanation above it`)
  })
})

test('advanced config bootstrap creates a commented default file without producing an overlay', async () => {
  const userDataPath = makeUserData()
  try {
    const advanced = await importAdvancedConfig('bootstrap')
    const result = advanced.getAdvancedConfig()
    const advancedTomlPath = path.join(userDataPath, 'advanced.toml')
    const diagnosticsPath = path.join(userDataPath, 'advanced-config-diagnostics.json')

    assert.equal(fs.existsSync(advancedTomlPath), true)
    assert.equal(fs.existsSync(diagnosticsPath), true)
    assert.equal(result.diagnostics.ok, true)
    assert.equal(result.diagnostics.status, 'created')
    assert.equal(result.diagnostics.created, true)
    assert.deepEqual(result.overlay, {})
    assert.match(fs.readFileSync(advancedTomlPath, 'utf8'), /\[providers\.openai\.runtime\]/)

    const persistedDiagnostics = JSON.parse(fs.readFileSync(diagnosticsPath, 'utf8'))
    assert.equal(persistedDiagnostics.status, 'created')
    assert.deepEqual(persistedDiagnostics.overlayKeys, [])
  } finally {
    try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('advanced config maps valid TOML snake_case keys to a camelCase overlay', async () => {
  const userDataPath = makeUserData()
  try {
    fs.writeFileSync(path.join(userDataPath, 'advanced.toml'), [
      '[runtime]',
      'live_execution_stream_enabled = false',
      '',
      '[attachment_text_extraction]',
      'max_chars_per_attachment = 8000',
      '',
      '[command_safety.install_sandbox]',
      'enabled = true',
      'preferred_backend = "docker"',
      'network_enforcement_mode = "strict"',
      'cache_dirs = ["C:/cache/npm"]',
      '',
      '[providers.openai.runtime]',
      'transport_mode = "responses_stream"',
      'websocket_fallback_to_stream = false',
      'web_search_context_size = "high"',
      '',
      '[providers.openai.hosted_tools]',
      'enabled = true',
      'enabled_tools = ["web_search", "file_search"]',
      '',
      '[providers.anthropic.runtime]',
      'prompt_preflight_hard_guard_enabled = false',
      '',
      '[providers.moonshot.runtime]',
      '',
      '[model_catalog.paused_providers]',
      'groq = true',
      '',
      '[agents]',
      'max_duration_ms = 60000',
    ].join('\n'), 'utf8')

    const advanced = await importAdvancedConfig('valid')
    const result = advanced.getAdvancedConfig()

    assert.equal(result.diagnostics.ok, true)
    assert.equal(result.diagnostics.status, 'valid')
    assert.equal(result.overlay.liveExecutionStreamEnabled, false)
    assert.equal(result.overlay.attachmentTextExtraction.maxCharsPerAttachment, 8000)
    assert.equal(result.overlay.commandSafety.installSandboxEnabled, true)
    assert.equal(result.overlay.commandSafety.preferredBackend, 'docker')
    assert.deepEqual(result.overlay.commandSafety.cacheDirs, ['C:/cache/npm'])
    assert.equal(result.overlay.providerRuntimeSettings.openai.transportMode, 'responses_stream')
    assert.equal(result.overlay.providerRuntimeSettings.openai.websocketFallbackToStream, false)
    assert.deepEqual(result.overlay.providerRuntimeSettings.openai.enabledHostedTools, ['web_search', 'file_search'])
    assert.equal(result.overlay.providerRuntimeSettings.anthropic.promptPreflightHardGuardEnabled, false)
    assert.equal(result.overlay.modelCatalogVisibility.pausedProviders.groq, true)
    assert.equal(result.overlay.agentSettings.limits.maxDurationMs, 60000)
  } finally {
    try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('advanced config sets delegation limits and rejects values past the guardrails', async () => {
  const userDataPath = makeUserData()
  try {
    const tomlPath = path.join(userDataPath, 'advanced.toml')
    fs.writeFileSync(tomlPath, [
      '[agents.delegation]',
      'max_agent_calls = 200',
      'max_output_chars = 500000',
      'max_identical_tool_rounds = 50',
      'max_loop_recovery_attempts = 10',
      'stream_idle_timeout_ms = 1800000',
    ].join('\n'), 'utf8')
    const valid = (await importAdvancedConfig('delegation')).getAdvancedConfig()
    assert.equal(valid.diagnostics.ok, true)
    assert.deepEqual(valid.overlay.moaPolicy, {
      maxAgentCalls: 200,
      maxAgentOutputChars: 500_000,
      maxConsecutiveIdenticalToolRounds: 50,
      maxLoopRecoveryAttempts: 10,
      agentStreamIdleTimeoutMs: 1_800_000,
    })

    fs.writeFileSync(tomlPath, '[agents.delegation]\nmax_agent_calls = 201\n', 'utf8')
    const tooHigh = (await importAdvancedConfig('delegation-high')).getAdvancedConfig()
    assert.equal(tooHigh.diagnostics.ok, false)
    assert.deepEqual(tooHigh.overlay, {})

    // The task count follows agents.max_descendants, so the delegation section has no task key.
    fs.writeFileSync(tomlPath, '[agents.delegation]\nmax_tasks = 3\n', 'utf8')
    const taskKey = (await importAdvancedConfig('delegation-tasks')).getAdvancedConfig()
    assert.ok(taskKey.diagnostics.errors.some((error) => error.code === 'unknown_key'))
  } finally {
    try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

// Each commented "# key = value" line must show the value ADDOM uses when the key is absent,
// and the note above it must give the schema's range or allowed values.
test('the shipped template shows the runtime defaults and the schema ranges', async () => {
  const userDataPath = makeUserData()
  try {
    const exampleToml = fs.readFileSync(path.resolve('build/advanced/advanced.example.toml'), 'utf8')
    const specByPath = new Map(describeAdvancedConfigSpecs().map((entry) => [entry.tomlPath, entry]))
    const settingsUrl = pathToFileURL(path.resolve('src/main/settings.mjs')).href
    const { applyAdvancedOverlay } = await import(`${settingsUrl}?template-defaults-${Date.now()}`)
    const defaults = applyAdvancedOverlay({}, {})
    const readTarget = (targetPath) => targetPath.split('.').reduce((node, key) => node?.[key], defaults)

    const uncommented = []
    const listed = new Set()
    let section = ''
    const lines = exampleToml.split('\n')
    lines.forEach((line, index) => {
      const header = line.match(/^\[([a-z_.]+)\]$/)
      if (header) {
        section = header[1]
        uncommented.push(line)
        return
      }
      const setting = line.match(/^# ([a-z_]+) = (.+)$/)
      if (!setting) return
      uncommented.push(line.slice(2))
      const tomlPath = `${section}.${setting[1]}`
      const entry = specByPath.get(tomlPath)
      assert.ok(entry, `${tomlPath} is a schema key`)
      const shown = parseToml(`value = ${setting[2]}`).value
      assert.deepEqual(shown, readTarget(entry.targetPath), `${tomlPath} shows the runtime default`)

      const note = lines[index - 1]
      if (entry.type === 'integer' || entry.type === 'number') {
        const range = [...note.matchAll(/\((-?[\d.]+)-([\d.]+)\)/g)].at(-1)
        assert.ok(range, `${tomlPath} note gives a range`)
        assert.deepEqual([Number(range[1]), Number(range[2])], [entry.min, entry.max], `${tomlPath} range`)
      }
      const allowed = entry.enum || entry.values
      if (allowed) {
        const quoted = [...note.matchAll(/"([^"]+)"/g)].map((match) => match[1])
        assert.deepEqual([...new Set(quoted)].sort(), [...allowed].sort(), `${tomlPath} allowed values`)
      } else if (entry.type === 'string_array') {
        assert.match(note, new RegExp(`up to ${entry.maxItems}\\)`), `${tomlPath} item limit`)
      } else if (entry.maxLength) {
        assert.match(note, new RegExp(`up to ${entry.maxLength} characters\\)`), `${tomlPath} length limit`)
      }
      listed.add(tomlPath)
    })
    const missing = [...specByPath.keys()].filter((tomlPath) => !listed.has(tomlPath))
    assert.deepEqual(missing, [], 'every schema key is listed in the template')

    // Uncommenting everything must be a valid file that changes nothing.
    const validation = validateAdvancedConfigTomlObject(parseToml(uncommented.join('\n')))
    assert.deepEqual(validation.errors, [])
    assert.deepEqual(applyAdvancedOverlay({}, validation.overlay), defaults)
  } finally {
    try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('removed keys are unknown to advanced.toml', () => {
  for (const [section, key] of [
    ['runtime', 'per_thread_background_sessions'],
    ['continuity', 'architecture'],
    ['continuity', 'latency_p95_target_ms'],
    ['continuity', 'provider_truncation_enabled'],
    ['providers.openai.runtime', 'auto_create_project_vector_store'],
    ['providers.openai.runtime', 'auto_attach_project_vector_store'],
  ]) {
    const result = validateAdvancedConfigTomlObject(parseToml(`[${section}]\n${key} = true\n`))
    assert.ok(result.errors.some((error) => error.code === 'unknown_key'), `${section}.${key}`)
  }
})

test('advanced config rejects unknown keys and ignores the whole overlay', async () => {
  const userDataPath = makeUserData()
  try {
    fs.writeFileSync(path.join(userDataPath, 'advanced.toml'), [
      '[attachment_text_extraction]',
      'max_chars_per_attachment = 8000',
      'surprise_knob = true',
    ].join('\n'), 'utf8')

    const advanced = await importAdvancedConfig('unknown')
    const result = advanced.getAdvancedConfig()

    assert.equal(result.diagnostics.ok, false)
    assert.equal(result.diagnostics.status, 'invalid')
    assert.deepEqual(result.overlay, {})
    assert.ok(result.diagnostics.errors.some((error) => error.path === 'attachment_text_extraction.surprise_knob' && error.code === 'unknown_key'))
    assert.ok(result.diagnostics.warnings.some((warning) => warning.code === 'overlay_ignored'))
  } finally {
    try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('advanced config rejects auth, consent, secret, destructive, and hard-bypass TOML keys', async () => {
  const userDataPath = makeUserData()
  try {
    fs.writeFileSync(path.join(userDataPath, 'advanced.toml'), [
      '[providers.openai.auth]',
      'auth_method = "account"',
      '',
      '[providers.openai.runtime]',
      'remote_data_warning_acknowledged_at = 123',
      'auth_secret_ref = "openai:mcp:docs"',
      '',
      '[command_safety]',
      'allow_global_system_installs = true',
      '',
      '[destructive_actions]',
      'delete_history = true',
      '',
      '[secrets]',
      'openai_api_key = "sk-nope"',
    ].join('\n'), 'utf8')

    const advanced = await importAdvancedConfig('rejected')
    const result = advanced.getAdvancedConfig()
    const rejectedPaths = result.diagnostics.errors
      .filter((error) => error.code === 'rejected_key')
      .map((error) => error.path)

    assert.equal(result.diagnostics.ok, false)
    assert.deepEqual(result.overlay, {})
    assert.ok(rejectedPaths.includes('providers.openai.auth.auth_method'))
    assert.ok(rejectedPaths.includes('providers.openai.runtime.remote_data_warning_acknowledged_at'))
    assert.ok(rejectedPaths.includes('providers.openai.runtime.auth_secret_ref'))
    assert.ok(rejectedPaths.includes('command_safety.allow_global_system_installs'))
    assert.ok(rejectedPaths.includes('destructive_actions.delete_history'))
    assert.ok(rejectedPaths.includes('secrets.openai_api_key'))
  } finally {
    try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('advanced config reload is read-only and does not write effective values into settings.json', async () => {
  const userDataPath = makeUserData()
  try {
    const settingsPath = path.join(userDataPath, 'settings.json')
    fs.writeFileSync(settingsPath, JSON.stringify({ attachmentTextExtraction: { maxCharsPerAttachment: 3500 } }, null, 2), 'utf8')
    fs.writeFileSync(path.join(userDataPath, 'advanced.toml'), [
      '[attachment_text_extraction]',
      'max_chars_per_attachment = 9000',
    ].join('\n'), 'utf8')

    const advanced = await importAdvancedConfig('readonly')
    const result = advanced.reloadAdvancedConfig()

    assert.equal(result.overlay.attachmentTextExtraction.maxCharsPerAttachment, 9000)
    assert.equal(JSON.parse(fs.readFileSync(settingsPath, 'utf8')).attachmentTextExtraction.maxCharsPerAttachment, 3500)
  } finally {
    try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('agent run time comes only from advanced.toml, never from settings.json', async () => {
  const userDataPath = makeUserData()
  try {
    const settingsPath = path.join(userDataPath, 'settings.json')
    fs.writeFileSync(settingsPath, JSON.stringify({ agentSettings: { limits: { maxCostUsd: 5, maxDurationMs: 1_800_000 } } }, null, 2), 'utf8')
    const settingsUrl = pathToFileURL(path.resolve('src/main/settings.mjs')).href
    const settings = await import(`${settingsUrl}?run-time-${Date.now()}`)
    assert.equal(settings.getSettings().agentSettings.limits.maxDurationMs, 0)
    assert.equal(settings.getSettings().agentSettings.limits.maxCostUsd, 5)

    fs.writeFileSync(path.join(userDataPath, 'advanced.toml'), '[agents]\nmax_duration_ms = 600000\n', 'utf8')
    ;(await importAdvancedConfig('run-time')).reloadAdvancedConfig()
    const effective = settings.getSettings()
    assert.equal(effective.agentSettings.limits.maxDurationMs, 600_000)

    await settings.setSettingsPatch({ agentSettings: { ...effective.agentSettings, limits: { ...effective.agentSettings.limits, maxCostUsd: 7 } } })
    const stored = JSON.parse(fs.readFileSync(settingsPath, 'utf8')).agentSettings.limits
    assert.equal(stored.maxCostUsd, 7)
    assert.equal('maxDurationMs' in stored, false)
  } finally {
    try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('settings.json cannot turn OpenAI background responses on', async () => {
  const userDataPath = makeUserData()
  try {
    const stored = { providerRuntimeSettings: { openai: { enableBackgroundMode: true } } }
    fs.writeFileSync(path.join(userDataPath, 'settings.json'), JSON.stringify(stored), 'utf8')
    const settingsUrl = pathToFileURL(path.resolve('src/main/settings.mjs')).href
    const settings = await import(`${settingsUrl}?background-off-${Date.now()}`)
    assert.equal(settings.getSettings().providerRuntimeSettings.openai.enableBackgroundMode, false)
  } finally {
    try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})
