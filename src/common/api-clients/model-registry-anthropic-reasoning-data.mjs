export const ANTHROPIC_ADAPTIVE_REASONING_CAPABILITY = Object.freeze({
  supported: true,
  providerControls: ['anthropic:effort'],
  notes: 'Adaptive thinking is enabled explicitly; effort is the supported reasoning control.',
})
// Claude 5.1 and later models tie each thinking block to what preceded it. When it comes back after
// an edit to that, Fable 5.2, Opus 5.6 and Sonnet 5.6 answer 400 on every account, and the others
// may. A compaction summary makes such an edit, so the affected blocks are dropped instead, as the
// page advises after your own summary. platform.claude.com/docs/en/build-with-claude/
// preserved-thinking/prefix-checks and .../fix-bound-to-a-different-conversation, read 2026-12-21.
function withDroppedThinkingOnEdit(options) {
  return Object.freeze({
    anthropic: {
      ...options.anthropic,
      thinking: { ...options.anthropic.thinking, blockBinding: { prefixMismatchBehavior: 'drop_block' } },
    },
  })
}
export const ANTHROPIC_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS = withDroppedThinkingOnEdit(
  anthropicAdaptiveOptions('high'),
)
export const ANTHROPIC_ADAPTIVE_REASONING_VARIANTS = Object.freeze([
  {
    id: 'fast',
    label: 'Fast',
    providerOptions: {
      anthropic: { thinking: { type: 'adaptive' }, effort: 'low' },
    },
  },
  {
    id: 'medium',
    label: 'Medium',
    providerOptions: {
      anthropic: { thinking: { type: 'adaptive' }, effort: 'medium' },
    },
  },
  {
    id: 'balanced',
    label: 'Balanced',
    default: true,
    providerOptions: {
      anthropic: { thinking: { type: 'adaptive' }, effort: 'high' },
    },
  },
  {
    id: 'xhigh',
    label: 'XHigh',
    providerOptions: {
      anthropic: { thinking: { type: 'adaptive' }, effort: 'xhigh' },
    },
  },
  {
    id: 'deep',
    label: 'Deep',
    providerOptions: {
      anthropic: { thinking: { type: 'adaptive' }, effort: 'max' },
    },
  },
])
function anthropicAdaptiveOptions(effort, display = '') {
  return {
    anthropic: {
      thinking: display ? { type: 'adaptive', display } : { type: 'adaptive' },
      effort,
    },
  }
}
// Medium-default ladder for models whose API default effort is medium.
function anthropicMediumDefaultVariants(display = '') {
  return [
    { id: 'fast', label: 'Fast', providerOptions: anthropicAdaptiveOptions('low', display) },
    { id: 'balanced', label: 'Balanced', default: true, providerOptions: anthropicAdaptiveOptions('medium', display) },
    { id: 'high', label: 'High', providerOptions: anthropicAdaptiveOptions('high', display) },
    { id: 'xhigh', label: 'XHigh', providerOptions: anthropicAdaptiveOptions('xhigh', display) },
    { id: 'deep', label: 'Deep', providerOptions: anthropicAdaptiveOptions('max', display) },
  ]
}
export const ANTHROPIC_PROGRESS_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS = withDroppedThinkingOnEdit(
  anthropicAdaptiveOptions('medium', 'updates'),
)
export const ANTHROPIC_PROGRESS_ADAPTIVE_REASONING_VARIANTS = Object.freeze(
  anthropicMediumDefaultVariants('updates'),
)
// Haiku 5.5 does not accept progress display, so its ladder omits it.
export const ANTHROPIC_MEDIUM_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS = withDroppedThinkingOnEdit(
  anthropicAdaptiveOptions('medium'),
)
export const ANTHROPIC_MEDIUM_ADAPTIVE_REASONING_VARIANTS = Object.freeze(
  anthropicMediumDefaultVariants(),
)
