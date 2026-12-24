import { useCallback, useMemo } from 'react'
import useSettingsStore from '../../store/useSettingsStore.js'
import useVaultStore from '../../store/useVaultStore.js'
import { providerIsUsable } from '../../../common/api-clients/provider-readiness.mjs'
import { normalizeComposerAgentRoles } from './chat-panel-helpers.mjs'

export function useChatPanelAgentRoles() {
  const coreSettings = useSettingsStore((s) => s.coreSettings)
  const providers = useVaultStore((s) => s.providers)
  const coreSettingsLoading = useSettingsStore((s) => s.coreSettingsLoading)
  const ensureCoreSettingsHydrated = useSettingsStore((s) => s.ensureCoreSettingsHydrated)

  const loadComposerAgentRoles = useCallback(async () => {
    await Promise.all([ensureCoreSettingsHydrated(),useVaultStore.getState().loadProviders(true)])
  }, [ensureCoreSettingsHydrated])

  const composerAgentRoles = useMemo(() => {
    return normalizeComposerAgentRoles(coreSettings?.moaRoles || []).map((role) => ({
      ...role, available: providerIsUsable(providers.find((provider) => provider.id === role.providerId)),
      providerName: providers.find((provider) => provider.id === role.providerId)?.name || role.providerId,
      modelLabel: providers.find((provider) => provider.id === role.providerId)?.models?.find((model) => model.id === role.model)?.label || role.model,
    }))
  }, [coreSettings?.moaRoles, providers])

  const composerAgentRolesLoading = !coreSettings && coreSettingsLoading

  return {
    composerAgentRoles,
    composerAgentRolesLoading,
    loadComposerAgentRoles,
  }
}
