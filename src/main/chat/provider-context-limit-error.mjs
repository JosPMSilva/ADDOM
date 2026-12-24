function providerErrorText(error) {
  const visited = new Set()
  const texts = []
  function collect(value, depth = 0) {
    if (value == null || depth > 5) return
    if (typeof value === 'string') {
      texts.push(value)
      try {
        collect(JSON.parse(value), depth + 1)
      } catch {
        /* Plain provider text. */
      }
      return
    }
    if (typeof value !== 'object' || visited.has(value)) return
    visited.add(value)
    for (const key of ['message', 'code', 'responseBody', 'data', 'error', 'cause', 'lastError']) {
      collect(value[key], depth + 1)
    }
    for (const nested of Array.isArray(value.errors) ? value.errors.slice(0, 6) : []) collect(nested, depth + 1)
  }
  collect(error)
  return texts.join('\n')
}

const tokenCount = match => {
  const tokens = match ? Number(match[1].replaceAll(',', '')) : 0
  return Number.isSafeInteger(tokens) && tokens > 0 ? tokens : 0
}

// Anthropic: "prompt is too long: 208000 tokens > 200000 maximum". Gemini: "The input token count
// (1048577) exceeds the maximum number of tokens allowed (1048576)". HTTP 413 is a request too
// large for the route whatever its wording.
const CONTEXT_LIMIT_PATTERN = /context[_ -]length[_ -]exceeded|maximum context (?:length|window)|input too long|prompt is too long|input token count[^\n]*exceeds the maximum|exceeds? (?:the )?(?:model.?s? )?context|model is loaded with context length of only/i

export function resolveProviderContextLimitError(error) {
  const text = providerErrorText(error)
  const status = Number(error?.statusCode || error?.status || error?.response?.status || 0)
  if (!CONTEXT_LIMIT_PATTERN.test(text) && status !== 413) return null
  return { limitTokens: tokenCount(
    text.match(/maximum context (?:length|window)(?:\s+is|\s+of|:)?\s*([\d,]+)/i) ||
    text.match(/\bcontext (?:window|length)(?: token)? limit(?:\s+is|\s+of|:)?\s*([\d,]+)/i) ||
    text.match(/\binput too long:[^\n]*?\binput tokens,\s*limit(?:\s+is|:)?\s*([\d,]+)/i) ||
    text.match(/model is loaded with context length of only\s*([\d,]+)\s*tokens/i) ||
    text.match(/prompt is too long:\s*[\d,]+\s*tokens\s*>\s*([\d,]+)/i) ||
    text.match(/maximum number of tokens allowed\s*\(([\d,]+)\)/i)) }
}

// The size the provider counted for the rejected request, when its reply says so. Used only to
// learn how far ADDOM's estimate ran under the provider's count, never as a limit.
export function resolveProviderContextLimitRequestedTokens(error) {
  const text = providerErrorText(error)
  return tokenCount(
    text.match(/prompt is too long:\s*([\d,]+)\s*tokens/i) ||
    text.match(/input token count\s*\(([\d,]+)\)/i) ||
    text.match(/(?:your messages|your request|the messages) resulted in\s*([\d,]+)\s*tokens/i))
}

// One automatic retry after a provider "context too long" reply: the window for the rest of
// the turn is 85 % of the rejected request's estimate, so the next precall compacts below it.
// A second rejection is the turn's error.
const OVERFLOW_SHRINK = 0.85
export function planProviderContextLimitRetry({ error, modelContext = {}, rejectedEstimateTokens = 0 } = {}) {
  const reported = resolveProviderContextLimitError(error)
  if (!reported) return null
  const window = Number(modelContext?.limitTokens) || 0
  const estimate = Math.max(0, Math.floor(Number(rejectedEstimateTokens) || 0))
  const requested = resolveProviderContextLimitRequestedTokens(error)
  // Without the rejected request's size there is no smaller window that is known to compact.
  if (!(estimate > 0)) return null
  const limitTokens = Math.min(...[window, Math.floor(estimate * OVERFLOW_SHRINK)].filter(n => Number.isSafeInteger(n) && n > 0))
  const outputCap = Math.max(1, Math.floor(limitTokens * 0.25))
  const maxOutput = Number(modelContext?.maxOutputTokens)
  return {
    modelContext: { ...modelContext, limitTokens, source: 'provider_reported_retry',
      maxOutputTokens: Number.isFinite(maxOutput) && maxOutput > 0 ? Math.min(maxOutput, outputCap) : outputCap },
    reportedLimitTokens: reported.limitTokens, requestedTokens: requested, rejectedEstimateTokens: estimate,
    previousLimitTokens: window,
  }
}
