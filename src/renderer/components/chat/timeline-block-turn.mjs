/** The turn a timeline block belongs to: a runbook's own turn, or a message's stream turn; '' otherwise. */
export function getTimelineBlockTurnId(block = null) {
  if (block?.kind === 'runbook') return String(block?.turnId || '').trim()
  if (block?.kind !== 'entry' || block?.entry?.kind !== 'message') return ''
  return String(block?.entry?.message?.streamMeta?.turnId || '').trim()
}

/**
 * Whether a settled execution line tucks the row below it up close. It does only for its own
 * turn's rows (its runbook, its changed-files link, its answer); before another turn's message or
 * the composer it keeps a turn's bottom space.
 */
export function runbookTucksBelow({ turnId = '', nextBlock = null, rendersRunbook = false, rendersFilesLink = false } = {}) {
  if (rendersRunbook || rendersFilesLink) return true
  const ownTurn = String(turnId || '').trim()
  return !!ownTurn && getTimelineBlockTurnId(nextBlock) === ownTurn
}
