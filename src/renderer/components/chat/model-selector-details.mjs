import { formatNumber } from '../../i18n/formatters.mjs'
import { openAIWindowTokens } from '../../../common/api-clients/openai-input-cap.mjs'

const isPlanRoute = (provider) => provider?.id === 'openai' && provider?.authMethod === 'chatgpt_plan'

function contextWindowFor(option, provider) {
  // OpenAI's input cap for the model and route holds the window below the model's own (openai-input-cap.mjs).
  // A model without a known window shows none; the cap is a ceiling, not the model's window.
  if (provider?.id === 'openai' && Number(option?.contextWindowTokens) > 0) {
    return Math.min(Number(option.contextWindowTokens), openAIWindowTokens(String(option?.id || ''), option?.maxOutputTokens, provider?.authMethod))
  }
  return option?.contextWindowTokens
}

export function modelSelectorDetails(option, provider, t) {
  const details = []
  const context = contextWindowFor(option, provider)
  if (Number.isFinite(context) && context > 0) {
    details.push(t('core:chat.providerSelector.contextTokens', { count: context, formattedCount: formatNumber(context) }))
  }
  if (isPlanRoute(provider)) {
    details.push(t('core:chat.providerSelector.planIncluded'))
  } else {
    const input = option?.pricing?.inputUsdPer1M
    const output = option?.pricing?.outputUsdPer1M
    details.push(Number.isFinite(input) && input >= 0 && Number.isFinite(output) && output >= 0
      ? t('core:chat.providerSelector.catalogRates', { input, output })
      : t('core:chat.providerSelector.ratesUnknown'))
  }
  return details.join(' · ')
}

// Model names that repeat their provider's family, shown beside the provider already.
const PROVIDER_MODEL_FAMILY_PREFIX = Object.freeze({ anthropic: 'Claude ' })

/** The model name as the selector shows it: "Sonnet 5" under Anthropic, not "Claude Sonnet 5". */
export function shortModelLabel(providerId = '', label = '') {
  const text = String(label || '')
  const id = String(providerId || '').trim().toLowerCase()
  const prefix = Object.hasOwn(PROVIDER_MODEL_FAMILY_PREFIX, id) ? PROVIDER_MODEL_FAMILY_PREFIX[id] : ''
  return prefix && text.startsWith(prefix) && text.length > prefix.length ? text.slice(prefix.length) : text
}

// The rail names a local provider without its "(local)" note; the provider menu keeps it.
const PROVIDER_TRIGGER_NAMES = Object.freeze({ ollama: 'Ollama', lmstudio: 'LM Studio' })

/** The provider's name as the selector trigger shows it. */
export function shortProviderLabel(providerId = '', label = '') {
  const id = String(providerId || '').trim().toLowerCase()
  return Object.hasOwn(PROVIDER_TRIGGER_NAMES, id) ? PROVIDER_TRIGGER_NAMES[id] : String(label || '')
}
