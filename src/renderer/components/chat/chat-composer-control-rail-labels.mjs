export const ANTHROPIC_REASONING_EFFORT_OPTIONS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max'])

const EFFORT_LEVEL_LABELS = {
  none: 'None',
  default: 'On',
  minimal: 'Minimal',
  low: 'Light',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  max: 'Max',
  on: 'On',
  off: 'Off',
  ultra: 'Ultra',
}

export function formatEffortLabel(value, t) {
  const normalized = String(value || '').trim().toLowerCase()
  if (!normalized || normalized === 'provider_default') {
    return t?.('core:chat.controlRail.reasoningEffort.providerDefault', {
      defaultValue: 'Provider default',
    }) || 'Provider default'
  }
  const knownLabel = EFFORT_LEVEL_LABELS[normalized]
  if (knownLabel) {
    return t?.(`core:chat.controlRail.reasoningEffort.${normalized}`, {
      defaultValue: knownLabel,
    }) || knownLabel
  }
  return normalized.charAt(0).toUpperCase() + normalized.slice(1)
}

export function formatAnthropicThinkingLabel(value, t) {
  const normalized = String(value || '').trim().toLowerCase()
  if (!normalized || normalized === 'provider_default') {
    return t?.('core:chat.controlRail.extendedThinking.providerDefault', {
      defaultValue: 'Provider default',
    }) || 'Provider default'
  }
  if (normalized === 'enabled') {
    return t?.('core:chat.controlRail.extendedThinking.enabled', {
      defaultValue: 'On',
    }) || 'On'
  }
  if (normalized === 'disabled') {
    return t?.('core:chat.controlRail.extendedThinking.disabled', {
      defaultValue: 'Off',
    }) || 'Off'
  }
  return normalized.charAt(0).toUpperCase() + normalized.slice(1)
}
