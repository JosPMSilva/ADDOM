import { createOpenAICompatibleProviderAdapter } from './ai-provider-openai-compatible-core.mjs'

// Ollama unloads a model after 5 idle minutes by default, so a turn waiting on an approval or a
// long command reloads it and evaluates the whole prompt again. Ollama's /v1 endpoint honours a
// top-level keep_alive (checked live on Ollama 0.40.21; its docs list it only for /api/chat).
export const OLLAMA_KEEP_ALIVE = '30m'

export function addOllamaKeepAlive(body) {
  return { ...body, keep_alive: OLLAMA_KEEP_ALIVE }
}

const ollamaProviderAdapter = createOpenAICompatibleProviderAdapter({
  providerId: 'ollama',
  providerName: 'ollama',
  includeUsage: true,
  resolveBaseUrl: () => 'http://localhost:11434/v1',
  resolveApiKey: () => 'ollama',
  transformRequestBody: addOllamaKeepAlive,
})

export default ollamaProviderAdapter
