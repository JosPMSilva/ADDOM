import { defaultCompareBase } from './artifact-rollback.mjs'
import { formatDateTime, formatTime } from '../../i18n/formatters.mjs'

export const EMPTY_REVISION_ID = '__empty__'
// The exact line count compares the changed middle of two texts; past this many cells it gives none.
const MAX_LINE_COUNT_CELLS = 4_000_000

function splitLines(text) {
  const value = String(text ?? '')
  return value === '' ? [] : value.split('\n')
}

/**
 * Lines added and removed between two texts, as a line diff counts them (equal lines matched in
 * order). The shared start and end are set aside first, so a local edit to a long file stays cheap.
 * Returns null when the changed middle is too large to count exactly, so no estimate is shown.
 */
export function countLineChanges(before, after) {
  const a = splitLines(before)
  const b = splitLines(after)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1 }
  const n = endA - start
  const m = endB - start
  if (n === 0 || m === 0) return { added: m, removed: n }
  if (n * m > MAX_LINE_COUNT_CELLS) return null
  // Longest common subsequence length, one row at a time.
  let previous = new Uint32Array(m + 1)
  let current = new Uint32Array(m + 1)
  for (let i = 1; i <= n; i += 1) {
    const line = a[start + i - 1]
    for (let j = 1; j <= m; j += 1) {
      current[j] = line === b[start + j - 1] ? previous[j - 1] + 1 : Math.max(previous[j], current[j - 1])
    }
    ;[previous, current] = [current, previous]
  }
  const common = previous[m]
  return { added: m - common, removed: n - common }
}

/** The revision a revision is compared with by default (revisions run newest first). */
export function defaultBaseFor(revisions = [], headId = null) {
  const at = revisions.findIndex((revision) => revision.id === headId)
  if (at < 0) return null
  return defaultCompareBase(revisions.slice(at))
}

/**
 * The history's lines, newest first. The edits one request made in a row are one line, and so are
 * saves made in the editor one after another; any other revision is a line of its own. A line is
 * compared with the file as it was before its first edit.
 */
export function groupRevisions(revisions = []) {
  const groups = []
  let lastKey = ''
  for (const revision of revisions) {
    const key = groupKey(revision)
    if (key && key === lastKey) groups[groups.length - 1].revisions.push(revision)
    else groups.push({ id: revision.id, kind: groupKind(revision), revisions: [revision] })
    lastKey = key
  }
  for (const group of groups) group.baseId = defaultBaseFor(revisions, group.revisions[group.revisions.length - 1].id)
  if (groups.length && groups[groups.length - 1].kind === 'outside') groups[groups.length - 1].kind = 'original'
  return groups
}

function groupKind(revision) {
  // A copy taken before a restore holds what was edited elsewhere, not a save in the editor.
  if (revision.note === 'Saved before restore') return 'outside'
  if (revision.source === 'manual_edit') return 'manual'
  if (revision.source === 'manual_rollback') return 'restore'
  if (revision.source === 'ai_suggestion') return 'suggestion'
  return revision.source === 'baseline' ? 'outside' : 'request'
}

function groupKey(revision) {
  const kind = groupKind(revision)
  if (kind === 'manual') return kind
  if (kind !== 'request') return ''
  return String(revision.origin_turn_id || revision.origin_thread_id || '')
}

/** What a revision shows when it is picked: its whole line when it is the line's newest, else its own edit. */
export function comparisonFor(revisions = [], revisionId = null) {
  const group = groupRevisions(revisions).find((entry) => entry.id === revisionId)
  return { headId: revisionId, baseId: group ? group.baseId : defaultBaseFor(revisions, revisionId) }
}

/** How the comparison shown relates to the history: a whole line, one edit within it, or two chosen revisions. */
export function describeComparison(revisions = [], headId = null, baseId = null) {
  const groups = groupRevisions(revisions)
  const at = groups.findIndex((group) => group.revisions.some((revision) => revision.id === headId))
  if (at < 0) return { view: 'none', group: null, older: null, newer: null }
  const group = groups[at]
  const view = group.id === headId && group.baseId === baseId
    ? 'line'
    : defaultBaseFor(revisions, headId) === baseId ? 'edit' : 'compare'
  return { view, group, older: groups[at + 1] ?? null, newer: groups[at - 1] ?? null }
}

/**
 * The comparison after a Shift-click on a line: the clicked revision becomes the older side.
 * A line newer than the one shown swaps the two, so the older side is always on the left.
 */
export function compareFrom(revisions = [], { headId = null, clickedId = null } = {}) {
  const head = revisions.findIndex((revision) => revision.id === headId)
  const clicked = revisions.findIndex((revision) => revision.id === clickedId)
  if (head < 0 || clicked < 0 || head === clicked) return comparisonFor(revisions, headId)
  return clicked > head ? { headId, baseId: clickedId } : { headId: clickedId, baseId: headId }
}

export function sameMinute(a, b) {
  return Math.floor(Number(a) / 60_000) === Math.floor(Number(b) / 60_000)
}

export function sameLocalDay(a, b) {
  const left = new Date(Number(a) || 0)
  const right = new Date(Number(b) || 0)
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate()
}

/** A revision's time: the time alone today, the date with it before. */
export function revisionMoment(timestamp, locale, now = Date.now()) {
  return sameLocalDay(timestamp, now)
    ? formatTime(timestamp, { locale, fallback: '' })
    : formatDateTime(timestamp, { locale, fallback: '', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}
