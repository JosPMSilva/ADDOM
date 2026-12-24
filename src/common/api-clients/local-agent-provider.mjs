const LOCAL_PROVIDERS = Object.freeze({
  lmstudio: {name:'LM Studio',endpoint:'http://localhost:1234/v1'},
  ollama: {name:'Ollama',endpoint:'http://localhost:11434/v1'},
})
export function localAgentProvider(providerId) {
  return LOCAL_PROVIDERS[String(providerId || '').toLowerCase()] || null
}
export function localAgentConnectionError(providerId, error) {
  const provider=localAgentProvider(providerId)
  if (!provider || !/fetch failed|ECONNREFUSED|connection refused|failed to fetch/i.test(String(error || ''))) return ''
  return `${provider.name} is not reachable at ${provider.endpoint}. Start it or change the role's provider.`
}
