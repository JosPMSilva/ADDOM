import { shortProviderLabel } from './model-selector-details.mjs'

export function formatProviderSwitchComplianceNotice(meta = {}, t) {
  const noticeType = meta?.noticeType
  if (noticeType !== 'provider_switch' && noticeType !== 'provider_model_switch') return null
  const providerLabel = (value, name, previous) => {
    const id = String(value || '').trim()
    if (id && id !== (previous ? 'previous provider' : 'new provider')) return shortProviderLabel(id, name).trim() || id
    return previous
      ? t('core:chat.compliance.previousProvider', { defaultValue: 'previous provider' })
      : t('core:chat.compliance.newProvider', { defaultValue: 'new provider' })
  }
  const routeLabel = (providerId, providerName, modelId, modelLabel, previous) => {
    const provider = providerLabel(providerId, providerName, previous)
    const model = String(modelLabel || '').trim() || String(modelId || '').trim()
    return model ? `${model} (${provider})` : provider
  }
  const options = {
    from: routeLabel(meta.fromProviderId, meta.fromProviderName, meta.fromModelId, meta.fromModelLabel, true),
    to: routeLabel(meta.toProviderId, meta.toProviderName, meta.toModelId, meta.toModelLabel, false),
  }
  return noticeType === 'provider_model_switch'
    ? t('core:chat.compliance.modelSwitch', {
        defaultValue: 'Compliance reminder: model switched from {{from}} to {{to}}. Review provider/model usage terms for this thread context.',
        ...options,
      })
    : t('core:chat.compliance.providerSwitch', {
        defaultValue: 'Compliance reminder: provider switched from {{from}} to {{to}}. Review routing and provider terms for this thread context.',
        ...options,
      })
}
