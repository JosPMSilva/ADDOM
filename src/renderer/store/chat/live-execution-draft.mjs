// Rebuilding a saved thread starts from an empty state that nothing else can see, so its turns can
// reuse their lists and maps from one event to the next instead of copying them every time.
let draftActive = false

export function withLiveExecutionDraft(build) {
  const previous = draftActive
  draftActive = true
  try {
    return build()
  } finally {
    draftActive = previous
  }
}

export function turnList(value) {
  if (!Array.isArray(value)) return []
  return draftActive ? value : [...value]
}

export function turnMap(value) {
  if (!value || typeof value !== 'object') return {}
  return draftActive ? value : { ...value }
}
