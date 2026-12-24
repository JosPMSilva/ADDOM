import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const localesDir = path.resolve('src/renderer/i18n/locales')
const scannedKeys = [
  'core:executionStream.bridge.providerTool.imageGenerated',
  'settings:blocks.apiKeys.description',
  'core:chat.composer.placeholder.selectProvider',
  'core:chat.composerArea.selectProvider',
  'core:editor.diagnostics.outline.messages.realProviderMissing',
  'core:editor.diagnostics.setupHints.messages.codeActions.eslintProjectRequired',
  'core:editor.diagnostics.setupHints.messages.codeActions.realProviderMissing',
  'core:editor.diagnostics.setupHints.messages.formatting.realProviderMissing',
  'core:executionStream.bridge.providerTool.collectingInput',
  'settings:blocks.apiKeys.localProvider.modelCount',
  'settings:sections.providers.local.summary',
  'settings:blocks.apiKeys.noProviders',
  'core:chat.emptyState.needsProviderSetup',
  'settings:blocks.dataReset.dialogs.deleteAllLocalData.message',
  'settings:blocks.dataReset.exportPreflight.description',
  'settings:blocks.openRouterCatalogVisibility.browsingVisibilityDescription',
  'settings:blocks.openRouterCatalogVisibility.notAvailable',
  'core:chat.roleConfirmation.selectProvider',
  'settings:blocks.moaAgents.roles.providerPlaceholder',
  'core:chat.composerArea.selectedModelMissing',
  'core:chat.writeConflict.noModelSelected',
  'core:chat.controlRail.refreshModels',
  'core:chat.roleConfirmation.selectModel',
  'settings:blocks.moaAgents.roles.modelPlaceholder',
  'core:agentNavigator.partialVisibility',
  'core:chat.compliance.modelSwitch',
  'core:chat.compliance.newProvider',
  'core:chat.compliance.previousProvider',
  'core:chat.compliance.providerSwitch',
  'core:chat.composerArea.connectProvider',
  'core:chat.controlRail.extendedThinking.providerDefault',
  'core:chat.providerTerms.lead',
  'core:chat.providerTerms.providerFallback',
  'core:commandPalette.reasons.provider_model_switch_context_banner_is_not_active',
  'core:projectEntry.home.providerMissing',
  'core:slashCommands.descriptions.auto-compact',
  'settings:blocks.moaAgents.templateGallery.skills.api-security-reviewer.description',
  'settings:blocks.moaAgents.templateGallery.skills.tool-surface-architect.description',
  'settings:blocks.openRouterCatalogVisibility.backToProviders',
  'core:agentFailureNotice.localUnavailable',
  'core:agentFailureNotice.modelId',
  'core:agentFailureNotice.providerUnavailable',
  'core:chat.composerArea.openProviders',
  'core:chat.controlRail.manageProviders',
  'core:chat.controlRail.reasoningEffort.providerDefault',
  'core:chat.emptyState.connectProvider',
  'core:chat.providerRuntimeBadge.nativeLabel',
  'core:chat.providerRuntimeBadge.nativeTitle',
  'core:contextSafety.accountPlanLimitReset',
  'core:contextSafety.providerBilling',
  'core:editor.diagnostics.setupHints.messages.formatting.eslintProjectRequired',
  'core:editor.panel.fixActionTitle',
  'core:executionStream.bridge.providerTool.input',
  'core:executionStream.bridge.providerTool.output',
  'core:executionStream.bridge.providerTool.providerError',
  'core:executionStream.bridge.providerTool.running',
  'settings:alerts.restartRequired.message',
  'settings:alerts.uiScalingSaveFailed.message',
  'settings:blocks.dataReset.dialogs.deleteApiKeys.message',
  'settings:blocks.moaAgents.templateGallery.skills.provider-runtime-investigator.description',
  'settings:blocks.moaAgents.templateGallery.skills.provider-runtime-investigator.label',
]

const get = (value, dottedPath) => dottedPath.split('.').reduce((current, part) => current?.[part], value)
const locales = fs.readdirSync(localesDir).filter((locale) => !['en', 'en-XA'].includes(locale))
const placeholderNames = (value) => [...String(value).matchAll(/\{\{([^}]+)\}\}/gu)].map((match) => match[1]).sort()

test('provider, model and settings terminology matches each locale in the reviewed strings', () => {
  for (const locale of locales) {
    const providerLabel = JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'core.json'), 'utf8')).uiLabels.provider
    const core = JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'core.json'), 'utf8'))
    const modelLabel = core.uiLabels.model
    const settingsLabel = core.uiLabels.settings
    const forbidden = [
      ...(providerLabel.toLocaleLowerCase(locale) === 'provider' ? [] : ['providers?']),
      ...(modelLabel.toLocaleLowerCase(locale) === 'model' ? ['models'] : ['models?']),
      'settings',
    ]
    for (const entry of scannedKeys) {
      const [namespace, key] = entry.split(':')
      const dictionary = JSON.parse(fs.readFileSync(path.join(localesDir, locale, `${namespace}.json`), 'utf8'))
      const value = get(dictionary, key)
      assert.equal(typeof value, 'string', `${locale}:${entry} remains a string`)
      const sourceDictionary = JSON.parse(fs.readFileSync(path.join(localesDir, 'en', `${namespace}.json`), 'utf8'))
      assert.deepEqual(placeholderNames(value), placeholderNames(get(sourceDictionary, key)), `${locale}:${entry} keeps its interpolation contract`)
      const prose = value.replace(/\{\{[^}]+\}\}|`[^`]*`|\[\[canon:[^\]]+\]\]/gu, '')
      for (const pattern of forbidden) {
        assert.doesNotMatch(prose, new RegExp(`(?<![\\p{L}])${pattern}(?![\\p{L}])`, 'iu'), `${locale}:${entry} uses its localized terms (${providerLabel}, ${modelLabel}, ${settingsLabel})`)
      }
    }
  }
})
