/**
 * Per-project "always allow this command" rules. Rules are exact command matches; they are
 * created only by the main process from an explicit approval, and the renderer may only
 * remove them.
 */

export const MAX_APPROVAL_COMMAND_RULES_PER_PROJECT = 50
const MAX_RULE_COMMAND_CHARS = 2_000
const MAX_RULE_PROJECTS = 200

export function normalizeApprovalCommandText(command = '') {
  const text = String(command ?? '').trim()
  return text.length > MAX_RULE_COMMAND_CHARS ? '' : text
}

export function normalizeApprovalRuleProjectKey(projectFolder = '') {
  const value = String(projectFolder ?? '').trim().replaceAll('\\', '/').replace(/\/+$/, '')
  return /^[a-z]:\//i.test(value) ? value.toLowerCase() : value
}

function normalizeRuleEntry(entry) {
  const source = entry && typeof entry === 'object' ? entry : { command: entry }
  const command = normalizeApprovalCommandText(source.command)
  if (!command) return null
  const addedAt = Number(source.addedAt)
  return { command, addedAt: Number.isFinite(addedAt) && addedAt > 0 ? Math.round(addedAt) : 0 }
}

export function normalizeApprovalCommandRules(raw = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const next = {}
  for (const [rawKey, rawEntries] of Object.entries(source).slice(0, MAX_RULE_PROJECTS)) {
    const key = normalizeApprovalRuleProjectKey(rawKey)
    if (!key || !Array.isArray(rawEntries)) continue
    const seen = new Set((next[key] || []).map((entry) => entry.command))
    const entries = [...(next[key] || [])]
    for (const rawEntry of rawEntries) {
      const entry = normalizeRuleEntry(rawEntry)
      if (!entry || seen.has(entry.command)) continue
      seen.add(entry.command)
      entries.push(entry)
    }
    if (entries.length > 0) next[key] = entries.slice(-MAX_APPROVAL_COMMAND_RULES_PER_PROJECT)
  }
  return next
}

export function hasApprovalCommandRule(rules = {}, projectFolder = '', command = '') {
  const key = normalizeApprovalRuleProjectKey(projectFolder)
  const text = normalizeApprovalCommandText(command)
  if (!key || !text) return false
  const entries = normalizeApprovalCommandRules(rules)[key] || []
  return entries.some((entry) => entry.command === text)
}

export function addApprovalCommandRule(rules = {}, projectFolder = '', command = '', addedAt = Date.now()) {
  const key = normalizeApprovalRuleProjectKey(projectFolder)
  const text = normalizeApprovalCommandText(command)
  const current = normalizeApprovalCommandRules(rules)
  if (!key || !text) return current
  return normalizeApprovalCommandRules({
    ...current,
    [key]: [...(current[key] || []), { command: text, addedAt }],
  })
}

/**
 * Keeps only rules that already exist, so a settings patch can remove rules but never add them.
 */
export function restrictApprovalCommandRulesToExisting(next = {}, current = {}) {
  const existing = normalizeApprovalCommandRules(current)
  const requested = normalizeApprovalCommandRules(next)
  const result = {}
  for (const [key, entries] of Object.entries(requested)) {
    const allowed = new Map((existing[key] || []).map((entry) => [entry.command, entry]))
    const kept = entries.filter((entry) => allowed.has(entry.command)).map((entry) => allowed.get(entry.command))
    if (kept.length > 0) result[key] = kept
  }
  return result
}
