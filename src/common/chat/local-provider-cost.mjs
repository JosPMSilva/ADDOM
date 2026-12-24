export function isLocalNoChargeRoute(providerId = '', modelId = '') {
  const provider = String(providerId).trim().toLowerCase()
  return provider === 'lmstudio' || (provider === 'ollama' && !/(?:^|[-_:])cloud(?:$|[-_:])/.test(String(modelId).trim().toLowerCase()))
}
