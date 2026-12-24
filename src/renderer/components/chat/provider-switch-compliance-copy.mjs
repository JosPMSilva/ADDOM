export function formatProviderSwitchComplianceNotice(meta = {}, t) {
  const noticeType = meta?.noticeType
  if (noticeType !== 'provider_switch' && noticeType !== 'provider_model_switch') return null
  const providerLabel = (value, previous) => {
    const id = String(value || '').trim()
    if (id && id !== (previous ? 'previous provider' : 'new provider')) return id
    return previous
      ? t('core:chat.compliance.previousProvider', { defaultValue: 'previous provider' })
      : t('core:chat.compliance.newProvider', { defaultValue: 'new provider' })
  }
  const routeLabel = (providerId, modelId, previous) => {
    const provider = providerLabel(providerId, previous)
    const model = String(modelId || '').trim()
    return model ? `${provider}/${model}` : provider
  }
  const options = {
    from: routeLabel(meta.fromProviderId, meta.fromModelId, true),
    to: routeLabel(meta.toProviderId, meta.toModelId, false),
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
