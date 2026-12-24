// Ownership is structural: never infer a segment or snapshot from its prose.
export function normalizeReasoningEventMetadata(value = {}) {
  const result = {}
  if (Object.hasOwn(value, 'snapshot') && typeof value.snapshot === 'boolean') result.snapshot = value.snapshot
  for (const field of ['reasoningScopeId', 'reasoningSegmentId']) {
    if (Object.hasOwn(value, field) && typeof value[field] === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value[field])) result[field] = value[field]
  }
  if (Object.hasOwn(value, 'snapshotScope') && ['segment', 'request'].includes(value.snapshotScope)) result.snapshotScope = value.snapshotScope
  return result
}
