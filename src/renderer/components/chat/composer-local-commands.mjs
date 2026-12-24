import { openAIWindowTokens } from '../../../common/api-clients/openai-input-cap.mjs'
import { SLASH_COMMANDS } from './slash-command-registry.mjs'
import { parseCompactionCommand } from './compaction-command-parser.mjs'
import { parseDirectAgentCommand } from './direct-agent-command-parser.mjs'
import { resolveRouteCompactionPoint, resolveRouteMaxCompactAtTokens } from '../../../common/chat/compaction-thresholds.mjs'
import { floorCompactTokenLimit, isAutoCompactProvider, parseAutoCompactValue } from '../../../common/chat/auto-compact-setting.mjs'

// Saved agents a command needs before the menu offers it. /pipeline and /review run their steps on
// built-in templates when no saved agent matches, so they need none.
const SAVED_AGENTS_NEEDED = Object.freeze({ agent: 1, agents: 2, council: 2 })

export function getAvailableSlashCommands({ providerId = '', roles = [] } = {}) {
  const saved = Array.isArray(roles) ? roles.length : 0
  return SLASH_COMMANDS.filter((command) => (command.id !== 'auto-compact' || isAutoCompactProvider(providerId))
    && saved >= (SAVED_AGENTS_NEEDED[command.id] || 0))
}

export function validateComposerCommand(text, { roles, t }) {
  const compaction = parseCompactionCommand(text)
  if (compaction && !compaction.ok) return t('core:slashCommands.invalidCompact')
  const agent = parseDirectAgentCommand(text, roles)
  return agent && !agent.ok ? agent.message : ''
}

export function isAutoCompactCommandText(text = '') {
  return /^\/auto-compact(?:\s|$)/i.test(String(text || '').trim())
}

// The window the value is checked against: OpenAI's input cap holds it below the model's own.
export function autoCompactModelLimit({ providerId = '', modelId = '', manifest = null } = {}) {
  const model = Array.isArray(manifest?.models) ? manifest.models.find((entry) => entry?.id === modelId) : null
  // A model without a known window has nothing to check against; the cap is a ceiling only.
  if (providerId === 'openai' && Number(model?.contextWindowTokens) > 0) {
    return Math.min(Number(model.contextWindowTokens), openAIWindowTokens(modelId, model.maxOutputTokens, manifest?.authMethod))
  }
  return Number(model?.contextWindowTokens) || 0
}

// The most a "compact at" value can be: the model's window, held to the route's exact input cap
// where it has one (OpenAI), the same cap the meter and the settings slider measure against.
export function autoCompactInputLimit({ providerId = '', modelId = '', manifest = null } = {}) {
  const window = autoCompactModelLimit({ providerId, modelId, manifest })
  if (window <= 0) return 0
  const cap = resolveRouteCompactionPoint({ providerId, model: modelId, authMethod: String(manifest?.authMethod || ''), windowTokens: window }).inputCapTokens
  return cap > 0 ? Math.min(window, cap) : window
}

// The most a "compact at" value can be on this model: the latest point its route can compact at,
// measured from the model's own window as the context meter does. 0 while the window is unknown.
export function autoCompactMaxTokens({ providerId = '', modelId = '', manifest = null } = {}) {
  const model = Array.isArray(manifest?.models) ? manifest.models.find((entry) => entry?.id === modelId) : null
  const windowTokens = Number(model?.contextWindowTokens) || 0
  if (windowTokens <= 0) return 0
  return resolveRouteMaxCompactAtTokens({ providerId, model: modelId, authMethod: String(manifest?.authMethod || ''),
    windowTokens, maxOutputTokens: Number(model?.maxOutputTokens) || null })
}

function formatTokens(value, locale) {
  try {
    return new Intl.NumberFormat(locale || undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
  } catch {
    return String(value)
  }
}

// /auto-compact [<tokens>|off]: shows or saves the provider-wide "compact at" value.
export async function runAutoCompactCommandLocally({
  text = '',
  providerId = '',
  providerName = '',
  maxTokens = 0,
  settings = {},
  save = async () => {},
  t,
  locale = '',
}) {
  const provider = String(providerId || '').trim().toLowerCase()
  const name = String(providerName || provider)
  if (!isAutoCompactProvider(provider)) return { text: t('core:slashCommands.autoCompact.unsupported'), error: true }
  const parsed = parseAutoCompactValue(String(text || '').trim().replace(/^\/auto-compact/i, ''))
  if (!parsed.ok) return { text: t('core:slashCommands.autoCompact.invalid'), error: true }
  const max = Math.max(0, Number(maxTokens) || 0)
  if (parsed.kind === 'show') {
    const current = Number(settings?.providerRuntimeSettings?.[provider]?.autoCompactTokenLimit) || 0
    if (!current) return { text: t('core:slashCommands.autoCompact.showDefault', { provider: name }), error: false }
    return {
      text: t(max === 0 ? 'core:slashCommands.autoCompact.showPending' : current <= max ? 'core:slashCommands.autoCompact.show' : 'core:slashCommands.autoCompact.showAboveWindow', {
        provider: name, tokens: formatTokens(current, locale), max: formatTokens(floorCompactTokenLimit(max), locale),
      }),
      error: false,
    }
  }
  if (parsed.kind === 'set' && max > 0 && parsed.tokens > max) {
    return {
      text: t('core:slashCommands.autoCompact.aboveWindow', { tokens: formatTokens(parsed.tokens, locale), max: formatTokens(floorCompactTokenLimit(max), locale) }),
      error: true,
    }
  }
  try {
    await save(provider, { autoCompactTokenLimit: parsed.tokens })
  } catch {
    return { text: t('core:slashCommands.autoCompact.saveFailed'), error: true }
  }
  return {
    text: parsed.kind === 'clear'
      ? t('core:slashCommands.autoCompact.cleared', { provider: name })
      : t(max === 0 ? 'core:slashCommands.autoCompact.savedPending' : 'core:slashCommands.autoCompact.saved', { provider: name, tokens: formatTokens(parsed.tokens, locale) }),
    error: false,
  }
}
