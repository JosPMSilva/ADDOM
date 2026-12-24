import React, { useState } from 'react'
import useAppStore, { requestAppConfirm } from '../../store/useAppStore.js'
import { savePermissionModeSelection } from '../permission-mode-persistence.mjs'
import { confirmPermissionModeEscalation } from '../permission-mode-escalation.mjs'
import useVaultStore from '../../store/useVaultStore.js'
import SettingsSection from './SettingsSection.jsx'
import SettingsApiKeyRow from './SettingsApiKeyRow.jsx'
import { providerCredentialGroup } from './provider-credential-groups.mjs'
import { PROVIDER_ROW_ICON_BUTTON } from './provider-row-layout.mjs'
import { normalizePermissionMode } from '../../../common/chat/permission-mode.mjs'
import {
  DEFAULT_UI_LOCALE,
  SYSTEM_UI_LOCALE,
  getUiLocaleDefinition,
  isExposedUiLocale,
  isShippedUiLocale,
  listUiLocaleOptions,
  normalizeUiLocale,
  resolveSystemUiLocale,
} from '../../../common/i18n/locale-config.mjs'
import Icon from '../ui/Icon.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { SETTINGS_SELECT } from './settings-controls.mjs'

const SHOW_DEV_SETTINGS_SURFACES = import.meta.env.DEV
const OPENROUTER_PROVIDER_ID = 'openrouter'
const PROVIDER_SORT_ORDER = new Map([
  ['openai', 0],
  ['openrouter', 2],
  ['anthropic', 3],
  ['gemini', 4],
  ['deepseek', 5],
  ['grok', 6],
])
const LOCAL_PROVIDER_NAMES = ['ollama', 'vm studio', 'lm studio', 'lmstudio']

function isLocalProvider(provider = {}) {
  const name = String(provider?.name || provider?.id || '').trim().toLowerCase()
  return LOCAL_PROVIDER_NAMES.some((token) => name.includes(token))
}

function getProviderSortRank(provider = {}) {
  const providerId = String(provider?.id || '').trim().toLowerCase()
  if (PROVIDER_SORT_ORDER.has(providerId)) return PROVIDER_SORT_ORDER.get(providerId)
  if (isLocalProvider(provider)) return 101
  return 100
}

function OpenRouterCatalogManageAction({ onOpen = () => {} }) {
  const t = useSettingsTranslator(['settings', 'core'])

  const label = t('settings:blocks.openRouterCatalogVisibility.showInlineAction', {
    defaultValue: 'Manage visibility',
  })
  return (
    <button
      type="button"
      data-ui="settings-openrouter-manage"
      onClick={onOpen}
      aria-label={label}
      title={label}
      className={`${PROVIDER_ROW_ICON_BUTTON} text-text-secondary hover:bg-surface-panel hover:text-text-primary`}
    >
      <Icon name="sliders-horizontal" size={14} />
    </button>
  )
}

const EXECUTION_MODES = ['ask', 'autonomy', 'full_access']

// The default mode new threads start in. Each thread keeps its own mode, set with the chat header's
// picker; a thread without a pick of its own follows this default.
export function ExecutionModeBlock({ permissionMode = 'ask' }) {
  const t = useSettingsTranslator(['settings', 'core'])
  const activeMode = normalizePermissionMode(permissionMode)
  const setPermissionMode = useAppStore((s) => s.setPermissionMode)
  const [saving, setSaving] = useState(false)
  const modeNameOf = (mode) => t(`settings:blocks.executionMode.mode.${mode === 'full_access' ? 'fullAccess' : mode}`, {
    defaultValue: mode === 'full_access' ? '[[canon:full_access]]' : `[[canon:${mode}]]`,
  })
  const changeDefault = async (nextMode) => {
    const normalized = normalizePermissionMode(nextMode)
    if (saving || normalized === activeMode) return
    setSaving(true)
    try {
      const allowed = await confirmPermissionModeEscalation({ nextMode: normalized, currentMode: activeMode, confirm: requestAppConfirm, t })
      if (!allowed) return
      const result = await savePermissionModeSelection({
        nextMode: normalized,
        currentPermissionMode: activeMode,
        settingsApi: globalThis.window?.addom?.settings ?? null,
      })
      setPermissionMode?.(result.permissionMode)
    } finally {
      setSaving(false)
    }
  }
  const summary = activeMode === 'full_access'
    ? t('settings:blocks.executionMode.summary.fullAccess', {
      defaultValue: '[[canon:full_access]] can run destructive commands, perform global installs, and request elevated host access without asking. Deleting or moving outside the project asks every time, in every mode; the system temporary folder is exempt in [[canon:full_access]]. Protected locations and prohibited operations stay blocked.',
    })
    : activeMode === 'autonomy'
      ? t('settings:blocks.executionMode.summary.autonomy', {
        defaultValue: 'Execute turns can act inside workspace guardrails without routine confirmation. Hard blocks and out-of-scope actions still surface explicitly.',
      })
      : t('settings:blocks.executionMode.summary.ask', {
        defaultValue: 'Execute turns continue normally for workspace-safe actions and pause when riskier network, install, or host-affecting steps need approval.',
      })


  return (
    <SettingsSection
      title={<><Icon name="shield-check" className="text-accent" size={18} /> {t('settings:blocks.executionMode.title', { defaultValue: 'Execution mode' })}</>}
    >
      <div data-ui="settings-execution-mode" className="contents">
        <FieldRow
          label={t('settings:blocks.executionMode.defaultLabel', { defaultValue: 'Default for new threads' })}
          description={summary}
          htmlFor="settings-execution-mode-default"
          // The panel draws its own section titles, so the scope note sits in the row where it is seen.
          status={t('settings:blocks.executionMode.description', {
            defaultValue: 'Each thread keeps its own mode; change it with the mode picker in the chat header.',
          })}
        >
          <select
            id="settings-execution-mode-default"
            data-ui="settings-execution-mode-default"
            className={SETTINGS_SELECT}
            value={activeMode}
            disabled={saving}
            onChange={(event) => { void changeDefault(event.target.value) }}
          >
            {EXECUTION_MODES.map((mode) => <option key={mode} value={mode}>{modeNameOf(mode)}</option>)}
          </select>
        </FieldRow>
      </div>
    </SettingsSection>
  )
}

export function LanguageBlock({
  uiLocale = SYSTEM_UI_LOCALE,
  onChangeUiLocale,
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const localeOptions = React.useMemo(() => listUiLocaleOptions(), [])
  const localeOptionValueSet = React.useMemo(
    () => new Set(localeOptions.map((entry) => entry.code)),
    [localeOptions],
  )
  const selectedUiLocale = normalizeUiLocale(uiLocale, SYSTEM_UI_LOCALE)
  const selectedLocaleDefinition = getUiLocaleDefinition(selectedUiLocale, DEFAULT_UI_LOCALE)
  const resolvedSystemLocale = React.useMemo(() => resolveSystemUiLocale({
    language: typeof navigator !== 'undefined' ? navigator.language : '',
    languages: typeof navigator !== 'undefined' && Array.isArray(navigator.languages) ? navigator.languages : [],
  }), [])
  const resolvedSystemLocaleDefinition = getUiLocaleDefinition(resolvedSystemLocale, DEFAULT_UI_LOCALE)
  const selectedUiLocaleIsExposed = selectedUiLocale === SYSTEM_UI_LOCALE || isExposedUiLocale(selectedUiLocale)
  const selectedLocaleIsValidationOnly = (
    selectedUiLocale !== SYSTEM_UI_LOCALE
    && isShippedUiLocale(selectedUiLocale)
    && !isExposedUiLocale(selectedUiLocale)
  )
  const selectedLocaleIsSavedOnly = (
    selectedUiLocale !== SYSTEM_UI_LOCALE
    && !isShippedUiLocale(selectedUiLocale)
  )
  const selectValue = selectedUiLocaleIsExposed && localeOptionValueSet.has(selectedUiLocale)
    ? selectedUiLocale
    : DEFAULT_UI_LOCALE

  return (
    <SettingsSection
      title={<><Icon name="translate" className="text-accent" size={18} /> {t('settings:blocks.language.title', { defaultValue: 'Language' })}</>}
      description={t('settings:blocks.language.description', {
        defaultValue: 'Choose the language of ADDOM’s interface.',
      })}
    >
      <div className="contents" data-ui="settings-language">
        <FieldRow
          htmlFor="settings-ui-locale"
          label={t('settings:blocks.language.appLanguage', { defaultValue: 'App language' })}
          description={t('settings:blocks.language.systemDefaultDescription', {
            defaultValue: 'System default follows your operating system language. Assistant replies depend on your request; command output may use another language.',
          })}
          status={selectedUiLocale === SYSTEM_UI_LOCALE
            ? t('settings:blocks.language.systemResolvedNotice', {
                defaultValue: 'Following your system: {{label}}.',
                label: resolvedSystemLocaleDefinition.label,
              })
            : SHOW_DEV_SETTINGS_SURFACES && selectedLocaleIsValidationOnly
              ? t('settings:blocks.language.validationOnlyNotice', {
                  defaultValue: '{{label}} is a validation locale. It stays hidden from normal release settings and should only be enabled during localization checks.',
                  label: selectedLocaleDefinition.label,
                })
              : SHOW_DEV_SETTINGS_SURFACES && selectedLocaleIsSavedOnly
                ? t('settings:blocks.language.savedOnlyNotice', {
                    defaultValue: '{{label}} is saved, but ADDOM currently ships English renderer strings only. The UI stays in English until that locale ships.',
                    label: selectedLocaleDefinition.label,
                  })
                : null}
        >
          <select
            id="settings-ui-locale"
            className={SETTINGS_SELECT}
            value={selectValue}
            onChange={(event) => onChangeUiLocale?.(event?.target?.value)}
          >
            {localeOptions.map((option) => (
              <option key={option.code} value={option.code}>
                {option.code === SYSTEM_UI_LOCALE ? t('core:systemLanguage', { defaultValue: 'System default' }) : option.label}
              </option>
            ))}
          </select>
        </FieldRow>
      </div>
    </SettingsSection>
  )
}

export function ApiKeysBlock({
  providers,
  // 'accounts', 'keys' or 'local' lists one group of the Providers page; empty lists every row.
  group = '',
  onSaveProviderKey,
  onDeleteProviderKey,
  onSetProviderAuthMethod,
  openDetailView = () => {},
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const listsLocal = !group || group === 'local'
  React.useEffect(() => {
    if (listsLocal) void useVaultStore.getState().refreshLocalProviders()
  }, [listsLocal])
  const sortedRows = React.useMemo(() => {
    const allRows = Array.isArray(providers) ? providers : []
    const rows = group ? allRows.filter((provider) => providerCredentialGroup(provider) === group) : allRows
    return [...rows].sort((a, b) => {
      const sortRankDiff = getProviderSortRank(a) - getProviderSortRank(b)
      if (sortRankDiff !== 0) return sortRankDiff

      const aName = (a.name || a.id || '').toLowerCase()
      const bName = (b.name || b.id || '').toLowerCase()
      return aName.localeCompare(bName)
    })
  }, [providers, group])

  return (
    <SettingsSection
      title={<><Icon name="key" className="text-accent" size={18} /> {t('settings:blocks.apiKeys.title', { defaultValue: 'API Keys & Identities' })}</>}
      description={t('settings:blocks.apiKeys.description', {
        defaultValue: 'Configure remote provider credentials and identities. Local providers like Ollama may not require keys.',
      })}
    >
      <div className="flex flex-col">
        {sortedRows.length === 0 ? (
          <div className="rounded-md border border-divider bg-transparent px-3 py-2 text-xs text-text-tertiary">
            {t('settings:blocks.apiKeys.noProviders', { defaultValue: 'No providers available to configure.' })}
          </div>
        ) : sortedRows.map((provider, idx) => (
          <SettingsApiKeyRow
            key={String(provider?.id || provider?.name || `provider-${idx}`)}
            provider={provider}
            onSave={(value) => onSaveProviderKey?.(provider.id, value)}
            onDelete={() => onDeleteProviderKey?.(provider.id)}
            onSetAuthMethod={(authMethod) => onSetProviderAuthMethod?.(provider.id, authMethod)}
            extraContent={String(provider?.id || '').trim().toLowerCase() === OPENROUTER_PROVIDER_ID ? (
              <OpenRouterCatalogManageAction onOpen={() => openDetailView('openrouter-catalog', 'settings-openrouter-manage')} />
            ) : null}
          />
        ))}
      </div>
    </SettingsSection>
  )
}
