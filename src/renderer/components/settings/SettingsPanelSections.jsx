import React from 'react'
import OpenAIImageKeyNote from './OpenAIImageKeyNote.jsx'
import { getDefaultSettingsTranslator } from './settings-panel-ui-utils.mjs'
import OpenRouterCatalogVisibilitySection from './OpenRouterCatalogVisibilitySection.jsx'
import ApprovalCommandRulesBlock from './ApprovalCommandRulesBlock.jsx'
import ProviderAutoCompactBlock from './ProviderAutoCompactBlock.jsx'
import { autoCompactConfiguredProviderIds } from '../../../common/chat/auto-compact-setting.mjs'
import { providerCredentialGroupsPresent } from './provider-credential-groups.mjs'
import {
  ExecutionModeBlock,
  LanguageBlock,
  ApiKeysBlock,
  OpenAIRemoteAssetsBlock,
  CommandSafetyBlock,
  UiScalingBlock,
  BackgroundToneBlock,
  AppearanceModeBlock,
  AccentBlock,
  SyntaxSchemeBlock,
  FontBlock,
  CustomColorsBlock,
  SettingsTerminalBlock,
  SettingsBrowserBlock,
  SettingsNotificationsBlock,
  AgentPolicyBlock,
  AgentRolesBlock,
  DataResetBlock,
  AboutBlock,
} from './SettingsBlocks.jsx'

function shouldShowOpenAIProjectKnowledge(openaiRuntimeSettings = null) {
  if (!openaiRuntimeSettings || typeof openaiRuntimeSettings !== 'object') return false
  if (openaiRuntimeSettings.hostedToolsEnabled !== true) return false
  const enabledHostedTools = Array.isArray(openaiRuntimeSettings.enabledHostedTools)
    ? openaiRuntimeSettings.enabledHostedTools
    : []
  return enabledHostedTools.includes('file_search')
}

export function buildSettingsCategories({
  t,
  openaiRuntimeSettings,
  providers,
} = {}) {
  const providersSectionCount = providerCredentialGroupsPresent(providers).length
    + (autoCompactConfiguredProviderIds(providers).length > 0 ? 1 : 0)
    + (shouldShowOpenAIProjectKnowledge(openaiRuntimeSettings) ? 1 : 0)
  const safetySectionCount = 3
  const translate = typeof t === 'function' ? t : getDefaultSettingsTranslator()

  return [
    {
      id: 'general',
      groupId: 'general',
      label: translate('settings:categories.general.label', { defaultValue: 'General' }),
      description: translate('settings:categories.general.description', {
        defaultValue: 'Language, product guidance, updates, and app information.',
      }),
      badges: [],
      sectionCount: 5,
    },
    {
      id: 'appearance',
      groupId: 'appearance',
      label: translate('settings:categories.appearance.label', { defaultValue: 'Appearance' }),
      description: translate('settings:categories.appearance.description', {
        defaultValue: 'Choose a theme, interface density, reading scale, and workspace tone.',
      }),
      badges: [],
      sectionCount: 3,
    },
    {
      id: 'providers',
      groupId: 'providers',
      label: translate('settings:categories.providers.label', { defaultValue: 'Providers' }),
      description: translate('settings:categories.providers.description', {
        defaultValue: 'Sign in to accounts, save API keys and check local models.',
      }),
      badges: [],
      sectionCount: providersSectionCount,
    },
    {
      id: 'agents',
      groupId: 'agents',
      label: translate('settings:categories.agents.label', { defaultValue: 'Agents' }),
      description: translate('core:agentSetup.description', {
        defaultValue: 'Set persistent instructions and manage agent roles.',
      }),
      badges: [],
      sectionCount: 2,
    },
    {
      id: 'terminal',
      groupId: 'terminal',
      label: translate('settings:categories.terminal.label', { defaultValue: 'Terminal' }),
      description: translate('settings:categories.terminal.description', {
        defaultValue: 'Configure the terminal font, shell, working folder, and interaction behavior.',
      }),
      badges: [],
      sectionCount: 1,
    },
    {
      id: 'browser',
      groupId: 'browser',
      label: translate('settings:categories.browser.label', { defaultValue: 'Browser' }),
      description: translate('settings:categories.browser.description', {
        defaultValue: 'Search engine, cookies, blocked sites and browsing data.',
      }),
      badges: [],
      sectionCount: 1,
    },
    {
      id: 'tools_safety',
      groupId: 'safety',
      label: translate('settings:categories.toolsSafety.label', { defaultValue: 'Safety' }),
      description: translate('settings:categories.toolsSafety.description', {
        defaultValue: 'Execution mode, guardrails, and always-allowed commands.',
      }),
      badges: [],
      sectionCount: safetySectionCount,
    },
    {
      id: 'data_privacy',
      groupId: 'data',
      label: translate('settings:categories.dataPrivacy.label', { defaultValue: 'Data' }),
      description: translate('settings:categories.dataPrivacy.description', {
        defaultValue: 'Export, import, delete, or reset local ADDOM data.',
      }),
      badges: [],
      sectionCount: 1,
    },
  ]
}

export function buildActiveSettingsSections({
  t,
  activeCategoryId,
  setInstructionsOpen,
  projectFolder,
  uiLocale,
  handleUiLocaleChange,
  turnEndNotificationsEnabled,
  handleTurnEndNotificationsChange,
  updateStatus,
  updateInfo,
  updatePct,
  handleCheckUpdate,
  handleDownloadUpdate,
  handleInstallUpdate,
  appVersion,
  uiScale,
  uiScalingSettings,
  handleUiScalingModeChange,
  handleUiScalingScaleChange,
  handleResetUiScaling,
  appearanceSettings,
  resolvedAppearance,
  handleAppearanceModeChange,
  handleAppearancePatch,
  backgroundToneSettings,
  handleBackgroundToneChange,
  terminalSettings,
  handleTerminalSettingsChange,
  browserSettings,
  handleBrowserSettingsChange,
  chatTypographySettings,
  handleChatTypographyScaleChange,
  handleResetChatTypographyScale,
  providers,
  setKeyForProvider,
  deleteKeyForProvider,
  setAuthMethodForProvider,
  activeProjectId,
  openaiProjectAssets,
  openaiAssetsBusy,
  modelCatalogVisibility,
  handleRefreshOpenAIProjectAssets,
  handleEnsureOpenAIProjectVectorStore,
  handleUploadOpenAIFiles,
  handleAttachOpenAIProjectFiles,
  handleRemoveOpenAIProjectAsset,
  handleDeleteOpenAIProjectVectorStore,
  handleModelCatalogVisibilityChange,
  permissionMode,
  openaiRuntimeSettings,
  moaRoles,
  setMoaRoles,
  agentSettings,
  setAgentSettings,
  roleTemplates,
  activeThreadId,
  localDataActionBusy,
  handleExportCurrentThread,
  handleImportThread,
  handleDeleteApiKeysNow,
  handleResetLocalDataAndRestart,
} = {}) {
  const translate = typeof t === 'function' ? t : getDefaultSettingsTranslator()
  const showOpenAIProjectKnowledge = shouldShowOpenAIProjectKnowledge(openaiRuntimeSettings)
  const autoCompactProviderIds = autoCompactConfiguredProviderIds(providers)
  switch (activeCategoryId) {
    case 'general':
      return [
        {
          id: 'language',
          title: translate('settings:sections.general.language.title', { defaultValue: 'Language' }),
          render: () => (
            <LanguageBlock
              uiLocale={uiLocale}
              onChangeUiLocale={handleUiLocaleChange}
            />
          ),
        },
        {
          id: 'notifications',
          title: translate('settings:sections.general.notifications.title', { defaultValue: 'Notifications' }),
          render: () => (
            <SettingsNotificationsBlock
              turnEndEnabled={turnEndNotificationsEnabled}
              onChangeTurnEnd={handleTurnEndNotificationsChange}
            />
          ),
        },
        {
          id: 'about',
          title: translate('settings:sections.general.about.title', { defaultValue: 'About' }),
          render: () => (
            <AboutBlock
              version={appVersion}
              updateStatus={updateStatus}
              updateInfo={updateInfo}
              updatePct={updatePct}
              onCheckUpdate={handleCheckUpdate}
              onDownloadUpdate={handleDownloadUpdate}
              onInstallUpdate={handleInstallUpdate}
              onOpenInstructions={() => setInstructionsOpen(true)}
            />
          ),
        },
      ]
    case 'appearance':
      return [
        {
          id: 'appearance-mode',
          title: translate('settings:sections.general.appearanceMode.title', { defaultValue: 'Theme' }),
          render: () => (
            <>
              <AppearanceModeBlock
                appearanceSettings={appearanceSettings}
                resolvedAppearance={resolvedAppearance}
                onAppearanceModeChange={handleAppearanceModeChange}
                onAppearancePatch={handleAppearancePatch}
              />
              <BackgroundToneBlock
                backgroundToneSettings={backgroundToneSettings}
                onBackgroundToneChange={handleBackgroundToneChange}
                resolvedAppearance={resolvedAppearance}
              />
              <AccentBlock
                appearanceSettings={appearanceSettings}
                resolvedAppearance={resolvedAppearance}
                onAccentChange={handleAppearancePatch}
              />
            </>
          ),
        },
        {
          id: 'fonts',
          title: translate('settings:sections.general.fontsAndCode.title', { defaultValue: 'Fonts and code' }),
          render: () => (
            <>
              <FontBlock
                appearanceSettings={appearanceSettings}
                onAppearancePatch={handleAppearancePatch}
              />
              <SyntaxSchemeBlock
                appearanceSettings={appearanceSettings}
                backgroundToneSettings={backgroundToneSettings}
                resolvedAppearance={resolvedAppearance}
                onAppearancePatch={handleAppearancePatch}
              />
            </>
          ),
        },
        {
          id: 'ui-scaling',
          title: translate('settings:sections.general.uiScaling.title', { defaultValue: 'Size & zoom' }),
          render: () => (
            <UiScalingBlock
              uiScale={uiScale}
              uiScalingSettings={uiScalingSettings}
              onUiScalingModeChange={handleUiScalingModeChange}
              onUiScalingScaleChange={handleUiScalingScaleChange}
              onResetUiScaling={handleResetUiScaling}
              chatTypographySettings={chatTypographySettings}
              onChatTypographyScaleChange={handleChatTypographyScaleChange}
              onResetChatTypographyScale={handleResetChatTypographyScale}
            />
          ),
        },
        {
          id: 'custom-colors',
          title: translate('settings:sections.general.customColors.title', { defaultValue: 'Custom colors' }),
          defaultOpen: false,
          render: () => (
            <CustomColorsBlock
              appearanceSettings={appearanceSettings}
              backgroundToneSettings={backgroundToneSettings}
              resolvedAppearance={resolvedAppearance}
              onAppearancePatch={handleAppearancePatch}
            />
          ),
        },
      ]
    case 'terminal':
      return [
        {
          id: 'terminal',
          title: translate('settings:sections.general.terminal.title', { defaultValue: 'Terminal defaults' }),
          render: () => (
            <SettingsTerminalBlock
              terminalSettings={terminalSettings}
              onChange={handleTerminalSettingsChange}
            />
          ),
        },
      ]
    case 'browser':
      return [
        {
          id: 'browser',
          title: translate('settings:categories.browser.label', { defaultValue: 'Browser' }),
          render: () => (
            <SettingsBrowserBlock
              browserSettings={browserSettings}
              onChange={handleBrowserSettingsChange}
            />
          ),
        },
      ]
    case 'agents':
      return [
        {
          id: 'moa-agents',
          title: translate('settings:sections.moa.policy.title', { defaultValue: 'Delegation' }),
          render: () => (
            <AgentPolicyBlock
              agentSettings={agentSettings}
              setAgentSettings={setAgentSettings}
              providers={providers}
            />
          ),
        },
        {
          id: 'agent-roles',
          title: translate('settings:sections.moa.agents.title', { defaultValue: 'Agent roles' }),
          summary: translate('settings:sections.moa.agents.summary', {
            defaultValue: 'Configure agent roles, models, skills, and instructions.',
          }),
          // The roster draws its own list box, apart from the settings rows above.
          plain: true,
          render: () => (
            <AgentRolesBlock
              moaRoles={moaRoles}
              setMoaRoles={setMoaRoles}
              providers={providers}
              modelCatalogVisibility={modelCatalogVisibility}
              roleTemplates={roleTemplates}
            />
          ),
        },
      ]
    case 'providers': {
      const credentialGroups = {
        accounts: {
          id: 'provider-accounts',
          title: translate('settings:sections.providers.accounts.title', { defaultValue: 'Accounts' }),
          summary: translate('settings:sections.providers.accounts.summary', {
            defaultValue: 'Sign in with your subscription, or use an API key instead.',
          }),
        },
        keys: {
          id: 'api-keys',
          title: translate('settings:sections.providers.apiKeys.title', { defaultValue: 'API keys' }),
          summary: translate('settings:sections.providers.apiKeys.summary', {
            defaultValue: 'Keys are encrypted and stay on this device.',
          }),
          // OpenRouter's row opens its model list from here.
          detailViews: {
            'openrouter-catalog': {
              id: 'openrouter-catalog',
              render: ({ closeDetailView }) => (
                <OpenRouterCatalogVisibilitySection
                  providers={providers}
                  value={modelCatalogVisibility?.openrouter}
                  onChange={handleModelCatalogVisibilityChange}
                  onClose={closeDetailView}
                />
              ),
            },
          },
        },
        local: {
          id: 'local-providers',
          title: translate('settings:sections.providers.local.title', { defaultValue: 'Local' }),
          summary: translate('settings:sections.providers.local.summary', {
            defaultValue: 'Models that run on this computer.',
          }),
        },
      }
      return [
        ...providerCredentialGroupsPresent(providers).map((group) => ({
          ...credentialGroups[group],
          defaultOpen: true,
          ...(group === 'accounts' ? {
            renderNote: () => <OpenAIImageKeyNote providers={providers} onSaveProviderKey={setKeyForProvider} />,
          } : {}),
          render: ({ openDetailView } = {}) => (
            <ApiKeysBlock
              group={group}
              providers={providers}
              onSaveProviderKey={setKeyForProvider}
              onDeleteProviderKey={deleteKeyForProvider}
              onSetProviderAuthMethod={setAuthMethodForProvider}
              openDetailView={openDetailView}
            />
          ),
        })),
        ...(autoCompactProviderIds.length > 0 ? [{
          id: 'auto-compact',
          title: translate('settings:sections.providers.autoCompact.title', { defaultValue: 'Automatic compaction' }),
          summary: translate('settings:sections.providers.autoCompact.summary', {
            defaultValue: 'When a conversation reaches this size, older messages are condensed so the model has room to keep working. In chat, /auto-compact does the same.',
          }),
          defaultOpen: false,
          render: () => <ProviderAutoCompactBlock providerIds={autoCompactProviderIds} />,
        }] : []),
        ...(showOpenAIProjectKnowledge ? [{
          id: 'openai-project-knowledge',
          title: translate('settings:sections.providers.openAiKnowledgeBase.title', {
            defaultValue: 'Project Knowledge',
          }),
          summary: translate('settings:sections.providers.openAiKnowledgeBase.summary', {
            defaultValue: 'Project-scoped files for OpenAI file_search retrieval when hosted tools are enabled in advanced config.',
          }),
          defaultOpen: true,
          render: () => (
            <OpenAIRemoteAssetsBlock
              providers={providers}
              activeProjectId={activeProjectId}
              openaiProjectAssets={openaiProjectAssets}
              openaiAssetsBusy={openaiAssetsBusy}
              onRefreshOpenAIProjectAssets={handleRefreshOpenAIProjectAssets}
              onEnsureOpenAIProjectVectorStore={handleEnsureOpenAIProjectVectorStore}
              onUploadOpenAIFiles={handleUploadOpenAIFiles}
              onAttachOpenAIProjectFiles={handleAttachOpenAIProjectFiles}
              onRemoveOpenAIProjectAsset={handleRemoveOpenAIProjectAsset}
              onDeleteOpenAIProjectVectorStore={handleDeleteOpenAIProjectVectorStore}
            />
          ),
        }] : []),
      ]
    }
    case 'tools_safety':
      return [
        {
          id: 'execution-mode',
          title: translate('settings:sections.toolsSafety.executionMode.title', { defaultValue: 'Execution mode' }),
          defaultOpen: true,
          render: () => (
            <ExecutionModeBlock
              permissionMode={permissionMode}
            />
          ),
        },
        {
          id: 'command-safety',
          title: translate('settings:sections.toolsSafety.commandSafety.title', {
            defaultValue: 'Guardrails',
          }),
          defaultOpen: false,
          render: () => (
            <CommandSafetyBlock
              projectFolder={projectFolder}
            />
          ),
        },
        {
          id: 'always-allowed-commands',
          title: translate('settings:sections.toolsSafety.alwaysAllowed.title', {
            defaultValue: 'Always allowed commands',
          }),
          defaultOpen: false,
          render: () => (
            <ApprovalCommandRulesBlock projectFolder={projectFolder} />
          ),
        },
      ]
    case 'data_privacy':
      return [
        {
          id: 'data-reset',
          title: translate('settings:sections.dataPrivacy.resetCleanup.title', {
            defaultValue: 'Reset & Cleanup',
          }),
          defaultOpen: true,
          render: () => (
            <DataResetBlock
              activeProjectId={activeProjectId}
              activeThreadId={activeThreadId}
              localDataActionBusy={localDataActionBusy}
              onExportCurrentThread={handleExportCurrentThread}
              onImportThread={handleImportThread}
              onDeleteApiKeysNow={handleDeleteApiKeysNow}
              onResetLocalDataAndRestart={handleResetLocalDataAndRestart}
            />
          ),
        },
      ]
    default:
      return []
  }
}
