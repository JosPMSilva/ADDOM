// ChatGPT plan exhaustion is separate from API credit and per-request limits.
// Prefer the plan's typed error; otherwise read its message. A limit that arrives inside the
// response stream has only the plan's own code, which no other route sends.
const PLAN_LIMIT_CODES = new Set(['subscription_sharing_usage_limit_exceeded', 'subscription_sharing_workplace_individual_usage_limit_exceeded'])

export function resolveOpenAIPlanLimitError(error) {
  for (let current = error, depth = 0; current && depth < 5; current = current.cause || current.lastError, depth += 1) {
    const detail = current.data?.error || {}
    const hasPlanLimitCode = PLAN_LIMIT_CODES.has(String(current.code || '')) || PLAN_LIMIT_CODES.has(String(detail.code || ''))
    if (current.authMethod !== 'chatgpt_plan' && !hasPlanLimitCode) continue
    const message = String(detail.message || current.message || '').trim()
    const code = String(detail.openaiErrorInfo || detail.code || current.reason || '').replace(/[_-]/g, '').toLowerCase()
    if (!hasPlanLimitCode && code !== 'usagelimitexceeded' && code !== 'usagelimitreached' && !/\busage limit\b/i.test(message)) continue
    const resetMessage = message.match(/\b(?:try again|retry|resets?|resets? at|available again)\s+(?:at|after|in|on)\s+[^\n]+/i)?.[0]
    // Only a stated time is worth repeating; the default next step covers "after it resets".
    if (/\d/.test(resetMessage || '')) return { resetHint: resetMessage.replace(/\s+/g, ' ').trim() }
    const resetAt = detail.resetsAt
    const timestamp = typeof resetAt === 'number' ? resetAt * (resetAt < 1e12 ? 1000 : 1) : Date.parse(resetAt)
    return { resetHint: Number.isFinite(timestamp) ? `Try again at ${new Date(timestamp).toISOString()}.` : '' }
  }
  return null
}
