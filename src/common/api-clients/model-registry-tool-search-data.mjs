// Tool search (defer_loading + tool_reference) compatibility verified 2026-12-21:
// https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool#model-compatibility
// Opus 4.1 and earlier do not support it.
const ANTHROPIC_TOOL_SEARCH_MODELS = new Set([
  'claude-fable-5',
  'claude-fable-5-1',
  'claude-fable-5-2',
  'claude-haiku-4-5',
  'claude-haiku-5-5',
  'claude-mythos-5',
  'claude-mythos-5-1',
  'claude-opus-4-5',
  'claude-opus-4-6',
  'claude-opus-4-7',
  'claude-opus-4-8',
  'claude-opus-5',
  'claude-opus-5-5',
  'claude-opus-5-6',
  'claude-sonnet-4-5',
  'claude-sonnet-4-6',
  'claude-sonnet-5',
  'claude-sonnet-5-5',
  'claude-sonnet-5-6',
])

export function resolveAnthropicToolSearchSupport(providerId = '', modelId = '') {
  const provider = String(providerId || '').trim().toLowerCase()
  const model = String(modelId || '').trim().toLowerCase().replace(/-\d{8}$/, '')
  return provider === 'anthropic' && ANTHROPIC_TOOL_SEARCH_MODELS.has(model)
}

// OpenAI Responses tool search (hosted tool_search + defer_loading on functions and MCP servers),
// verified 2026-10-28: https://developers.openai.com/api/docs/guides/tools-tool-search
// "Only gpt-5.4 and later models support tool_search"; GPT-5.3 Codex and older load every tool.
const OPENAI_TOOL_SEARCH_MODELS = new Set([
  'gpt-5.4', 'gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-5.4-pro',
  'gpt-5.5', 'gpt-5.5-pro',
  'gpt-5.6-sol', 'gpt-5.6-terra',
  'gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.1-terra',
  'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol',
])

export function resolveOpenAIToolSearchSupport(providerId = '', modelId = '') {
  const provider = String(providerId || '').trim().toLowerCase()
  const model = String(modelId || '').trim().toLowerCase().replace(/-\d{4}-\d{2}-\d{2}$/, '')
  return provider === 'openai' && OPENAI_TOOL_SEARCH_MODELS.has(model)
}
