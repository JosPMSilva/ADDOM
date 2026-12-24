/**
 * Turn-net counts a restore or rollback row carries: the turn's change measured from the file's
 * content before the turn. Live events, hydrated events and normalized rows keep them alike.
 */
export function pickTurnNetFields(source = {}) {
  if (source?.turnNetFromBaseline !== true) return {}
  return {
    turnNetFromBaseline: true,
    turnNetAddedLines: Math.max(0, Number(source.turnNetAddedLines || 0) || 0),
    turnNetRemovedLines: Math.max(0, Number(source.turnNetRemovedLines || 0) || 0),
    ...(typeof source.turnNetUnchanged === 'boolean' ? { turnNetUnchanged: source.turnNetUnchanged } : {}),
  }
}
