import { resolveRegistryModel } from './model-registry.mjs'

// OpenAI input caps.
// - API-key route: 272k for every model. Larger requests cost the long-context rate for the
//   whole request.
// - ChatGPT plan route: each model's `context_window` from the plan listing (GET /models, read
//   2026-11-19): 500k for the models below, 272k for the rest. The backend accepts up to the
//   listing's `max_context_window` (872k), but in tests GPT-6 Luna missed facts from the middle of the input above 272k. Sol 6.1 and 6.2 recalled all of them at 500k, so models listed at 500k get it.
// The window is that input plus the model's output; a model with a smaller window keeps its own.
export const OPENAI_INPUT_CAP_TOKENS = 272_000
const CHATGPT_PLAN_INPUT_CAP_TOKENS = Object.freeze({
  'gpt-6.1-sol': 500_000,
  'gpt-6.1-terra': 500_000,
  'gpt-6.2-sol': 500_000,
})
// OpenAI chats compact automatically at 90 % of the input limit: 244.8k under a 272k cap, 450k
// under 500k.
export const OPENAI_COMPACTION_SHARE = 0.9

export function openAIInputCapTokens(modelId = '', authMethod = 'api_key') {
  if (authMethod !== 'chatgpt_plan') return OPENAI_INPUT_CAP_TOKENS
  return CHATGPT_PLAN_INPUT_CAP_TOKENS[String(modelId || '').trim().toLowerCase()] || OPENAI_INPUT_CAP_TOKENS
}

export function openAIWindowTokens(modelId = '', maxOutputTokens = null, authMethod = 'api_key') {
  const output = Number(maxOutputTokens) > 0
    ? Number(maxOutputTokens)
    : Number(resolveRegistryModel('openai', modelId)?.model?.maxOutputTokens) || 0
  return openAIInputCapTokens(modelId, authMethod) + output
}
