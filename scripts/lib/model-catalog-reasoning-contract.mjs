export const REASONING_CONTRACT_FIELDS = Object.freeze([
  'reasoningProviderControls', 'reasoningSupportedValues', 'defaultProviderOptions', 'variants', 'reasoningReplayMode',
])

// models.dev does not publish ADDOM's control contract. Only a source that
// declares one can be compared; an empty side is "not published", not drift.
export function declaresReasoningContract(contract = {}) {
  return (contract.reasoningProviderControls || []).length > 0
    || Object.keys(contract.defaultProviderOptions || {}).length > 0
    || (contract.variants || []).length > 0
    || contract.reasoningReplayMode?.supported === true
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort()
    .map((key) => [key, canonical(value[key])]))
  return value
}

function controlValue(options, control) {
  const [namespace, path] = control.split(':')
  if (!namespace || !path) return undefined
  return [namespace, ...path.split('.')].reduce((object, key) => {
    const actual = Object.keys(object || {}).find((candidate) => candidate.toLowerCase() === key)
    return actual ? object[actual] : undefined
  }, options)
}

export function normalizeModelReasoningContract(model = {}) {
  const controls = [...new Set((model.capabilities?.reasoning?.providerControls || [])
    .map((control) => String(control).trim().toLowerCase()).filter(Boolean))].sort()
  const defaults = model.defaultProviderOptions || {}
  const variants = (Array.isArray(model.variants) ? model.variants : []).map((variant) => ({
    id: variant.id, label: variant.label || variant.id, default: variant.default === true,
    providerOptions: variant.providerOptions || {},
  })).sort((left, right) => String(left.id).localeCompare(String(right.id)))
  const options = [defaults, ...variants.map((variant) => variant.providerOptions)]
  const supported = Object.fromEntries(controls.map((control) => [control,
    [...new Set(options.map((option) => controlValue(option, control)).filter((value) => value !== undefined)
      .map((value) => JSON.stringify(canonical(value))))].sort().map((value) => JSON.parse(value)),
  ]))
  return canonical({
    reasoningProviderControls: controls,
    reasoningSupportedValues: supported,
    defaultProviderOptions: defaults,
    variants,
    reasoningReplayMode: {
      supported: model.capabilities?.interleavedReasoning?.supported === true,
      mode: model.capabilities?.interleavedReasoning?.mode || null,
      providerControls: [...(model.capabilities?.interleavedReasoning?.providerControls || [])].sort(),
    },
  })
}
