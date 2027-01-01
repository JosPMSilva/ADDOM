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
