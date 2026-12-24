import React from 'react'
import { DEFAULT_UI_LOCALE } from '../../../common/i18n/locale-config.mjs'
import { resolveActiveRendererUiLocale } from '../../i18n/init.mjs'
import { createRendererTranslator } from '../../i18n/index.mjs'
import useSettingsStore from '../../store/useSettingsStore.js'

export const SETTINGS_NAV_GROUPS = Object.freeze([
  { id: 'general', labelKey: 'settings:categories.general.label', defaultLabel: 'General', categoryIds: ['general'] },
  { id: 'appearance', labelKey: 'settings:categories.appearance.label', defaultLabel: 'Appearance', categoryIds: ['appearance'] },
  { id: 'providers', labelKey: 'settings:categories.providers.label', defaultLabel: 'Providers', categoryIds: ['providers'] },
  { id: 'agents', labelKey: 'settings:categories.agents.label', defaultLabel: 'Agents', categoryIds: ['agents'] },
  { id: 'terminal', labelKey: 'settings:categories.terminal.label', defaultLabel: 'Terminal', categoryIds: ['terminal'] },
  { id: 'browser', labelKey: 'settings:categories.browser.label', defaultLabel: 'Browser', categoryIds: ['browser'] },
  { id: 'safety', labelKey: 'settings:categories.toolsSafety.label', defaultLabel: 'Safety', categoryIds: ['tools_safety'] },
  { id: 'data', labelKey: 'settings:categories.dataPrivacy.label', defaultLabel: 'Data', categoryIds: ['data_privacy'] },
])

const DEFAULT_SETTINGS_TRANSLATOR = createRendererTranslator({
  locale: DEFAULT_UI_LOCALE,
  namespaces: ['settings', 'core'],
})

export function useSettingsTranslator(namespaces = ['settings', 'core']) {
  const uiLocale = useSettingsStore((state) => state.uiLocale)
  const normalizedNamespaces = React.useMemo(
    () => (
      Array.isArray(namespaces) && namespaces.length > 0
        ? namespaces.map((namespace) => String(namespace || '').trim()).filter(Boolean)
        : ['settings', 'core']
    ),
    [namespaces],
  )
  const resolvedLocale = resolveActiveRendererUiLocale(uiLocale)

  return React.useMemo(() => createRendererTranslator({
    locale: resolvedLocale,
    namespaces: normalizedNamespaces,
  }), [resolvedLocale, normalizedNamespaces])
}

export function getDefaultSettingsTranslator() {
  return DEFAULT_SETTINGS_TRANSLATOR
}

export function localizeSettingsNavGroups(t, groups = SETTINGS_NAV_GROUPS) {
  const translate = typeof t === 'function' ? t : DEFAULT_SETTINGS_TRANSLATOR
  return groups.map((group) => ({
    ...group,
    label: translate(group.labelKey, { defaultValue: group.defaultLabel }),
  }))
}

function normalizeStringListForUi(value, maxItems = 50) {
  return Array.isArray(value)
    ? Array.from(new Set(value.map((v) => String(v || '').trim()).filter(Boolean))).slice(0, maxItems)
    : []
}

export function normalizeCommandSafetyForUi(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const backend = String(source.preferredBackend || 'auto').trim().toLowerCase()
  const networkEnforcementMode = String(
    source.sandboxNetworkEnforcementMode || 'strict',
  ).trim().toLowerCase()
  return {
    showDeveloperOptions: typeof source.showDeveloperOptions === 'boolean'
      ? source.showDeveloperOptions
      : false,
    installSandboxEnabled: !!source.installSandboxEnabled,
    installSandboxIgnoreScriptsFirstPass: !!source.installSandboxIgnoreScriptsFirstPass,
    preferredBackend: (backend === 'docker' || backend === 'wsl' || backend === 'none') ? backend : 'auto',
    sandboxNetworkEnforcementMode: networkEnforcementMode === 'strict' ? 'strict' : 'best_effort',
    registryAllowlist: normalizeStringListForUi(source.registryAllowlist, 50),
    cacheDirs: normalizeStringListForUi(source.cacheDirs, 20),
    allowGlobalSystemInstalls: !!source.allowGlobalSystemInstalls,
    allowOutsideWorkspaceMutation: !!source.allowOutsideWorkspaceMutation,
    allowPrivilegedHostOps: !!source.allowPrivilegedHostOps,
    allowPrivateNetworkTargets: !!source.allowPrivateNetworkTargets,
  }
}

