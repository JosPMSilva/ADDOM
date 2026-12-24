// Conflicted files in the Git panel: which ones are ready to mark resolved, what part of a long file
// the card shows, and the words for the operation in progress and for the agent request.

// Conflicts Git writes markers into. The others are a choice of file: delete/change, and a name only
// one side has (a rename), whose contents may hold markers of their own.
const MARKER_KINDS = new Set(['both_modified', 'both_added'])
const DELETE_KINDS = new Set(['deleted_by_us', 'deleted_by_them'])
export const ONE_SIDE_KINDS = new Set(['added_by_us', 'added_by_them'])

// Yours green, incoming blue, in the Keep… menu's bars and the conflict blocks.
export const SIDE_COLORS = Object.freeze({ ours: 'rgb(var(--theme-success-rgb))', theirs: 'var(--file-icon-blue)' })

export const CONFLICT_CONTEXT_LINES = 3
// A file up to this many lines shows whole; a longer one shows its conflicts with some context.
export const CONFLICT_WHOLE_FILE_LINES = 80

export function conflictHasMarkers(entry) {
  const kind = String(entry?.conflictKind || '')
  return MARKER_KINDS.has(kind) || (ONE_SIDE_KINDS.has(kind) && entry?.conflictMarkerLines?.length > 0)
}

/** A conflict resolved by keeping or deleting the file. */
export function isFileChoice(entry) {
  const kind = String(entry?.conflictKind || '')
  return DELETE_KINDS.has(kind) || (ONE_SIDE_KINDS.has(kind) && !conflictHasMarkers(entry))
}

/** A marker conflict with no leftover markers: it only needs marking resolved. */
export function isConflictReady(entry) {
  return conflictHasMarkers(entry)
    && entry?.conflictBinary !== true
    && Array.isArray(entry?.conflictMarkerLines)
    && entry.conflictMarkerLines.length === 0
}

export function splitConflictLines(text = '') {
  const normalized = String(text || '').replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/**
 * The rows a card shows: every line of a short file; for a long one, each region around a marker
 * line with a few lines of context, and a gap row for each run of lines left out.
 * `markerLines` and the `start`/`end` of `blocks` are 1-based, as main reads them.
 */
export function buildConflictRows(lines = [], markerLines = [], {
  context = CONFLICT_CONTEXT_LINES,
  wholeFileLines = CONFLICT_WHOLE_FILE_LINES,
  blocks = [],
  openGaps = new Set(),
} = {}) {
  const markers = new Set(markerLines)
  const line = (index) => ({ kind: markers.has(index + 1) ? 'marker' : 'line', number: index + 1, text: lines[index], key: `l${index + 1}` })
  if (lines.length <= wholeFileLines || markers.size === 0) return lines.map((_, index) => line(index))
  const shown = new Array(lines.length).fill(false)
  for (const number of markers) {
    const index = number - 1
    for (let i = Math.max(0, index - context); i <= Math.min(lines.length - 1, index + context); i += 1) shown[i] = true
  }
  // The lines between a conflict's markers are the conflict itself: show them all.
  for (const block of blocks) shown.fill(true, block.start - 1, block.end)
  const rows = []
  for (let index = 0; index < lines.length;) {
    if (shown[index]) {
      rows.push(line(index))
      index += 1
      continue
    }
    const start = index
    while (index < lines.length && !shown[index]) index += 1
    const key = `g${start + 1}`
    if (openGaps.has(key)) {
      for (let i = start; i < index; i += 1) rows.push(line(i))
    } else {
      rows.push({ kind: 'gap', key, count: index - start })
    }
  }
  return rows
}

/**
 * The sentence for the operation in progress: a translation key and its values. A stash pop leaves
 * no state file, so conflicts with no operation read as applying stashed changes.
 */
export function describeGitOperation(operation, conflictCount = 0) {
  const kind = String(operation?.kind || 'none')
  const incoming = String(operation?.incoming || '')
  const current = String(operation?.current || '')
  const commit = String(operation?.commit || '')
  // Between two commits of a longer cherry-pick or revert.
  if (operation?.paused) {
    return conflictCount > 0 ? { key: 'conflicts', values: {} }
      : { key: kind === 'revert' ? 'pausedRevert' : 'pausedCherryPick', values: {}, count: Number(operation.remaining) || 0 }
  }
  if (kind === 'merge') return { key: 'merge', values: { incoming, current } }
  if (kind === 'rebase') return { key: 'rebase', values: { incoming, current } }
  if (kind === 'cherry_pick') {
    return operation?.incomingIsBranch && incoming !== commit
      ? { key: 'cherryPickFrom', values: { commit, incoming } }
      : { key: 'cherryPick', values: { commit } }
  }
  if (kind === 'revert') return { key: 'revert', values: { commit } }
  if (conflictCount === 0) return null
  // Without a state file, only a stash pop's own marker labels say what stopped.
  return operation?.stashPop ? { key: 'stash', values: {} } : { key: 'conflicts', values: {} }
}

/** Whether Git's `ours`/`theirs` side is yours or incoming (a rebase swaps them). */
export function sideRole(operation, gitSide) {
  const role = operation?.sides?.[gitSide]
  if (role === 'yours' || role === 'incoming') return role
  return gitSide === 'ours' ? 'yours' : 'incoming'
}

/** A Git side's colour: yours green, incoming blue, whichever of `ours`/`theirs` it is. */
export function sideColor(operation, gitSide) {
  return sideRole(operation, gitSide) === 'yours' ? SIDE_COLORS.ours : SIDE_COLORS.theirs
}

/**
 * The Keep… choices for one conflict region, yours first: Git's side ids, the name to show, and the
 * colour bars. Keeping both puts yours first, so in a rebase (theirs is yours) the order flips.
 */
export function keepBlockChoices(operation, names) {
  const yoursSide = sideRole(operation, 'ours') === 'yours' ? 'ours' : 'theirs'
  const incomingSide = yoursSide === 'ours' ? 'theirs' : 'ours'
  return [
    { id: yoursSide, name: names[yoursSide], colors: [SIDE_COLORS.ours] },
    { id: incomingSide, name: names[incomingSide], colors: [SIDE_COLORS.theirs] },
    { id: yoursSide === 'ours' ? 'both' : 'both_theirs_first', name: '', colors: [SIDE_COLORS.ours, SIDE_COLORS.theirs] },
  ]
}

/** Each line inside a conflict region by number: which side it belongs to, for tinting. */
export function conflictLineSides(blocks = []) {
  const sides = new Map()
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const topEnd = block.base > 0 ? block.base : block.middle
    for (let line = block.start + 1; line < topEnd; line += 1) sides.set(line, 'ours')
    if (block.base > 0) for (let line = block.base + 1; line < block.middle; line += 1) sides.set(line, 'base')
    for (let line = block.middle + 1; line < block.end; line += 1) sides.set(line, 'theirs')
  }
  return sides
}

/** Names for the two sides, after the operation (a rebase swaps them). */
export function conflictSideNames(operation, t) {
  const yours = t('core:sourceControl.conflict.yours', { defaultValue: 'yours' })
  const incoming = t('core:sourceControl.conflict.incoming', { defaultValue: 'incoming' })
  const kind = String(operation?.kind || 'none')
  if (kind === 'none') return { ours: yours, theirs: incoming }
  const ours = String(operation?.oursName || '').trim()
  const theirs = String(operation?.theirsName || '').trim()
  return { ours: ours || yours, theirs: theirs || incoming }
}

/** The request the chat box receives: it names the file, the operation and both sides. */
export function buildConflictAgentRequest({ filePath = '', operation = null, t }) {
  const described = describeGitOperation(operation, 1)
  const from = described
    ? t(`core:sourceControl.conflict.agentFrom.${described.key}`, {
      defaultValue: {
        merge: 'from merging {{incoming}} into {{current}}',
        rebase: 'from rebasing {{current}} onto {{incoming}}',
        cherryPickFrom: 'from applying commit {{commit}} from {{incoming}}',
        cherryPick: 'from applying commit {{commit}}',
        revert: 'from reverting commit {{commit}}',
        stash: 'from applying stashed changes',
        conflicts: 'left by a Git command',
      }[described.key],
      ...described.values,
    })
    : ''
  return t('core:sourceControl.conflict.agentRequest', {
    defaultValue: 'Resolve the merge conflict in {{path}} ({{from}}). Combine both sides where they fit, remove the conflict markers, and tell me what you kept from each side. Leave the file unstaged so I can review it and mark it resolved.',
    path: filePath,
    from,
  })
}

/** The abort label's key per operation; a stash pop has no abort. */
export const ABORT_KEYS = Object.freeze({ merge: 'merge', rebase: 'rebase', cherry_pick: 'cherryPick', revert: 'revert' })
