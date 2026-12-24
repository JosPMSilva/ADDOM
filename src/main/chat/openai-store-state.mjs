import { normalizeOpenAIProviderRuntimeSettings } from '../../common/api-clients/openai-runtime-types.mjs'

// Whether an OpenAI request keeps its response on the server for the next round to chain from.
// The ChatGPT plan route keeps nothing there (store must be false), so ADDOM replays the whole
// history with encrypted reasoning, and no response chain is kept.
export function resolveOpenAIStoreState({ providerId = '', providerRuntimeSettings = null, openAIExecutionAuthContext = null } = {}) {
  if (String(providerId || '').trim().toLowerCase() !== 'openai') {
    return { effectiveOpenAIRuntimeSettings: {}, shouldStoreOpenAIState: false }
  }
  const effectiveOpenAIRuntimeSettings = normalizeOpenAIProviderRuntimeSettings(providerRuntimeSettings?.openai || {})
  const planRoute = String(openAIExecutionAuthContext?.authMethod || '').trim().toLowerCase() === 'chatgpt_plan'
  const shouldStoreOpenAIState = !planRoute && (
    effectiveOpenAIRuntimeSettings.usePreviousResponseId !== false
    || effectiveOpenAIRuntimeSettings.useConversationState === true
    || effectiveOpenAIRuntimeSettings.enableBackgroundMode === true
  )
  return { effectiveOpenAIRuntimeSettings, shouldStoreOpenAIState }
}
