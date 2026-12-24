import { resolveRegistryModel } from '../../src/common/api-clients/model-registry.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'

// The tool schema budget per route: a test guard only, runtime pruning does not read it.
// Hosted routes with a registry window of 128k or more get the hosted cap; local routes, and
// any window under 128k or unknown to the registry, get the local cap.
export const HOSTED_SCHEMA_BUDGET_TOKENS = 14_000
// The most the tool list may cost, in tokens, with the Git and Files families behind tool_search.
export const LOCAL_SCHEMA_BUDGET_TOKENS = 9_250
const HOSTED_WINDOW_TOKENS = 128_000
const LOCAL_PROVIDERS = new Set(['ollama', 'lmstudio'])
// Growth above a route's record fails until the record is updated in the same change.
const RECORD_HEADROOM = 1.05

const ACCOUNT_CATALOG_ROUTE = 'openai-account/catalog'

// Execute, terminal sessions listed (supported health, as Windows ships). Rough tokens are
// JSON characters / 4 of the wire shape; the account catalog is its flat dynamic-tool list.
export const RECORDED_SCHEMA_TOKENS = Object.freeze({
  'openai/gpt-5.4': 13_885,
  'openai/gpt-5.6-sol': 13_885,
  'anthropic/claude-sonnet-4-6': 13_856,
  'gemini/gemini-4-carbon': 9_760,
  'ollama/qwen2.5-coder:latest': 9_237,
  'openrouter/openai/gpt-5.1-codex-max': 9_237,
  'groq/llama-4-maverick': 9_237,
  [ACCOUNT_CATALOG_ROUTE]: 12_294,
})

export const SUPPORTED_TERMINAL_HEALTH = Object.freeze({ status: 'supported' })

export const roughTokens = (value) => Math.ceil(JSON.stringify(value).length / 4)

// What a provider receives per tool: name, description and the parameter schema.
export function wireShape(tools = {}) {
  return Object.entries(tools).map(([name, definition]) => ({
    name,
    description: definition?.description,
    parameters: definition?.inputSchema?.jsonSchema,
  }))
}

export function routeSchemaTokens(providerId, modelId, tools = {}) {
  return roughTokens(wireShape(resolveProviderModelTransform({ providerId, modelId }).normalizeTools({ tools })))
}

export function schemaBudgetClass(providerId, modelId) {
  if (LOCAL_PROVIDERS.has(providerId)) return 'local'
  const windowTokens = Number(resolveRegistryModel(providerId, modelId)?.model?.contextWindowTokens)
  return Number.isFinite(windowTokens) && windowTokens >= HOSTED_WINDOW_TOKENS ? 'hosted' : 'local'
}

// Every route over its class cap or grown past its record, so one run names them all.
export function schemaBudgetFailures(measurements = []) {
  const failures = []
  for (const { route, tokens, budgetClass } of measurements) {
    const cap = budgetClass === 'hosted' ? HOSTED_SCHEMA_BUDGET_TOKENS : LOCAL_SCHEMA_BUDGET_TOKENS
    if (tokens > cap) failures.push(`${route} (${budgetClass}) sends ${tokens} rough schema tokens, over its ${cap} cap`)
    const recorded = RECORDED_SCHEMA_TOKENS[route]
    if (!Number.isFinite(recorded)) failures.push(`${route} has no recorded schema size; record ${tokens}`)
    else if (tokens > Math.floor(recorded * RECORD_HEADROOM)) {
      failures.push(`${route} grew to ${tokens} rough schema tokens from its record ${recorded}; update the record in the same change`)
    }
  }
  return failures
}

export function routeSchemaMeasurement(providerId, modelId, tools = {}) {
  return { route: `${providerId}/${modelId}`, tokens: routeSchemaTokens(providerId, modelId, tools), budgetClass: schemaBudgetClass(providerId, modelId) }
}
