import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let buildActiveSettingsSections = null
let buildSettingsCategories = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/settings/SettingsPanelSections.jsx')
  buildActiveSettingsSections = mod?.buildActiveSettingsSections || null
  buildSettingsCategories = mod?.buildSettingsCategories || null
})

after(async () => {
  await closeViteSsrLoader()
})

function baseArgs(overrides = {}) {
  return {
    activeCategoryId: 'providers',
    providers: [],
    openaiRuntimeSettings: {
      hostedToolsEnabled: false,
      enabledHostedTools: [],
    },
    commandSafety: {
      installSandboxEnabled: false,
      showDeveloperOptions: false,
    },
    permissionMode: 'ask',
    ...overrides,
  }
}

test('settings providers section stays minimal', () => {
  assert.equal(typeof buildActiveSettingsSections, 'function')
  const sections = buildActiveSettingsSections(baseArgs({ activeCategoryId: 'providers' }))

  const ids = sections.map((section) => section.id)
  assert.deepEqual(ids, ['api-keys'])
})

test('settings providers section exposes Project knowledge only when advanced OpenAI file_search is enabled', () => {
  const sections = buildActiveSettingsSections(baseArgs({
    activeCategoryId: 'providers',
    openaiRuntimeSettings: {
      hostedToolsEnabled: true,
      enabledHostedTools: ['file_search'],
    },
  }))

  const ids = sections.map((section) => section.id)
  assert.deepEqual(ids, ['api-keys', 'openai-project-knowledge'])
})

test('settings providers section shows Context compaction once a provider is set up', () => {
  const ids = (providers) => buildActiveSettingsSections(baseArgs({ providers })).map((section) => section.id)
  const count = (providers) => buildSettingsCategories({ providers }).find((row) => row.id === 'providers')?.sectionCount
  assert.deepEqual(ids([{ id: 'openai', hasApiKey: false, hasAccountSession: false }]), ['provider-accounts'])
  assert.deepEqual(ids([{ id: 'ollama', hasCredential: true }]), ['api-keys', 'auto-compact'])
  assert.deepEqual(ids([{ id: 'deepseek', hasApiKey: true }]), ['api-keys', 'auto-compact'])
  assert.deepEqual(ids([{ id: 'openai', hasApiKey: false, hasAccountSession: true }]), ['provider-accounts', 'auto-compact'])
  assert.deepEqual(ids([{ id: 'anthropic', hasApiKey: true }]), ['api-keys', 'auto-compact'])
  assert.equal(count([]), 1)
  assert.equal(count([{ id: 'anthropic', hasApiKey: true }]), 2)
})

test('settings categories keep unrelated controls out of General', () => {
  const sections = buildActiveSettingsSections(baseArgs({ activeCategoryId: 'general' }))
  const ids = sections.map((section) => section.id)
  // The usage guide and updates are rows inside About.
  assert.deepEqual(ids, [
    'language',
    'notifications',
    'about',
  ])
})

test('settings appearance, terminal, and agents categories preserve their existing controls', () => {
  assert.deepEqual(
    buildActiveSettingsSections(baseArgs({ activeCategoryId: 'appearance' })).map((section) => section.id),
    // Theme holds mode, tone and accent; "Fonts and code" holds the fonts and the syntax scheme.
    ['appearance-mode', 'fonts', 'ui-scaling', 'custom-colors'],
  )
  assert.deepEqual(
    buildActiveSettingsSections(baseArgs({ activeCategoryId: 'terminal' })).map((section) => section.id),
    ['terminal'],
  )
  assert.deepEqual(
    buildActiveSettingsSections(baseArgs({ activeCategoryId: 'agents' })).map((section) => section.id),
    ['moa-agents', 'agent-roles'],
  )
})

test('no visible section heading repeats its category name', () => {
  const categories = buildSettingsCategories(baseArgs())
  for (const category of categories) {
    const titles = buildActiveSettingsSections(baseArgs({ activeCategoryId: category.id })).map((section) => section.title)
    // A lone section shows no heading (SettingsPanelContent showHeading).
    if (titles.length < 2) continue
    assert.ok(!titles.includes(category.label), `${category.id}: ${titles.join(', ')}`)
  }
  const agents = buildActiveSettingsSections(baseArgs({ activeCategoryId: 'agents' }))
  assert.equal(agents.find((section) => section.id === 'moa-agents')?.title, 'Delegation')
})

test('settings shell exposes eight focused categories without dashboard badges', () => {
  const categories = buildSettingsCategories({
    projectFolder: '',
    updateStatus: null,
    providerRows: [],
    configuredProviderCount: 0,
    permissionMode: 'ask',
    commandSafety: {
      installSandboxEnabled: false,
      showDeveloperOptions: false,
    },
    moaRoles: [],
    uiLocale: 'system',
    activeProjectId: '',
    activeThreadId: '',
    openaiRuntimeSettings: {
      hostedToolsEnabled: false,
      enabledHostedTools: [],
    },
  })

  assert.deepEqual(categories.map((row) => row.id), [
    'general',
    'appearance',
    'providers',
    'agents',
    'terminal',
    'browser',
    'tools_safety',
    'data_privacy',
  ])
  assert.deepEqual(categories.map((row) => row.label), [
    'General',
    'Appearance',
    'Providers',
    'Agents',
    'Terminal',
    'Browser',
    'Safety',
    'Data',
  ])
  assert.ok(categories.every((row) => Array.isArray(row.badges) && row.badges.length === 0))
  assert.equal(categories.find((row) => row.id === 'general')?.sectionCount, 5)
})

test('settings safety section hides sandbox and developer diagnostics dashboards', () => {
  const toolSections = buildActiveSettingsSections(baseArgs({
    activeCategoryId: 'tools_safety',
    permissionMode: 'autonomy',
    commandSafety: {
      installSandboxEnabled: true,
      showDeveloperOptions: true,
    },
    permissionModeChangePending: false,
    handlePermissionModeChange: () => {},
    projectFolder: String.raw`C:\Users\example\Documents\ADDOM`,
    sandboxBackendStatus: { backend: 'docker', available: true, reason: '' },
    sandboxStatusLoading: false,
    refreshSandboxBackendStatus: () => {},
    handleApplyCommandSafetyTemplate: () => {},
    handleToggleShowDeveloperOptions: () => {},
  }))

  const toolIds = toolSections.map((section) => section.id)
  assert.deepEqual(toolIds, ['execution-mode', 'command-safety', 'always-allowed-commands'])
})

test('settings category counts reflect the production safety surface', () => {
  assert.equal(typeof buildSettingsCategories, 'function')

  const categories = buildSettingsCategories({
    projectFolder: '',
    updateStatus: null,
    providerRows: [],
    configuredProviderCount: 0,
    permissionMode: 'ask',
    commandSafety: {
      installSandboxEnabled: false,
      showDeveloperOptions: false,
    },
    moaRoles: [],
    activeProjectId: '',
    activeThreadId: '',
    openaiRuntimeSettings: {
      hostedToolsEnabled: false,
      enabledHostedTools: [],
    },
  })
  const tools = categories.find((row) => row.id === 'tools_safety')

  assert.equal(tools?.sectionCount, 3)
  assert.ok(Array.isArray(tools?.badges) && tools.badges.length === 0)
})

test('settings provider category count stays compact by default', () => {
  const categories = buildSettingsCategories({
    projectFolder: '',
    updateStatus: null,
    providerRows: [],
    configuredProviderCount: 0,
    permissionMode: 'ask',
    commandSafety: {
      installSandboxEnabled: false,
      showDeveloperOptions: false,
    },
    moaRoles: [],
    activeProjectId: '',
    activeThreadId: '',
    openaiRuntimeSettings: {
      hostedToolsEnabled: false,
      enabledHostedTools: [],
    },
  })
  const providers = categories.find((row) => row.id === 'providers')

  assert.equal(providers?.sectionCount, 1)
  assert.ok(Array.isArray(providers?.badges) && providers.badges.length === 0)
})

test('settings provider category count grows when Project knowledge is enabled', () => {
  const categories = buildSettingsCategories({
    projectFolder: '',
    updateStatus: null,
    providerRows: [],
    configuredProviderCount: 0,
    permissionMode: 'ask',
    commandSafety: {
      installSandboxEnabled: false,
      showDeveloperOptions: false,
    },
    moaRoles: [],
    activeProjectId: '',
    activeThreadId: '',
    openaiRuntimeSettings: {
      hostedToolsEnabled: true,
      enabledHostedTools: ['file_search'],
    },
  })
  const providers = categories.find((row) => row.id === 'providers')

  assert.equal(providers?.sectionCount, 2)
  assert.ok(Array.isArray(providers?.badges) && providers.badges.length === 0)
})

test('the settings page keeps its scrollbar space so content does not shift when it starts to scroll', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'src/renderer/components/settings/SettingsPanelContent.jsx'), 'utf8')
  assert.match(source, /overflow-y-auto \[scrollbar-gutter:stable\] px-4 py-5/)
})
