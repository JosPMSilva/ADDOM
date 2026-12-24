// Counts of requested calls that did not run in a turn: declined by the user, blocked by ADDOM,
// or rejected for invalid arguments.
function asCount(value) {
  const count = Number(value)
  return Number.isInteger(count) && count > 0 ? count : 0
}

export function normalizeDeclinedActions(value = null) {
  if (!value || typeof value !== 'object') return null
  const declined = asCount(value.declined)
  const blocked = asCount(value.blocked)
  const invalid = asCount(value.invalid)
  if (declined + blocked + invalid === 0) return null
  return invalid > 0 ? { declined, blocked, invalid } : { declined, blocked }
}
