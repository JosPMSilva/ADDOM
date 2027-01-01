export function splitContentLines(content = '') {
  const normalized = String(content ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (normalized === '') return []

  const lines = normalized.split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop()
  }
  return lines
}

export function countLineDelta(prevContent = '', nextContent = '') {
  const before = String(prevContent ?? '')
  const after = String(nextContent ?? '')
  if (!before && !after) return { addedLines: 0, removedLines: 0 }

  const from = splitContentLines(before)
  const to = splitContentLines(after)
  // Too different to compare: every line changed.
  const steps = diffTokens(from, to) || [{ same: false, from: [0, from.length], to: [0, to.length] }]
  let addedLines = 0
  let removedLines = 0
  for (const step of steps) {
    if (step.same) continue
    removedLines += step.from[1] - step.from[0]
    addedLines += step.to[1] - step.to[0]
  }
  return { addedLines, removedLines }
}

// Myers' greedy comparison (An O(ND) Difference Algorithm, 1986): its cost follows the number of changes,
// not the length, so a few edits in a long file stay exact and cheap. Returns the runs of equal items as
// [fromStart, toStart, length], or null past MAX_CHANGES.
const MAX_CHANGES = 2000
function equalRuns(from, to) {
  const ids = new Map()
  const idOf = (item) => { if (!ids.has(item)) ids.set(item, ids.size); return ids.get(item) }
  const a = Uint32Array.from(from, idOf)
  const b = Uint32Array.from(to, idOf)
  const limit = Math.min(MAX_CHANGES, a.length + b.length)
  const middle = limit + 1
  const reach = new Int32Array(2 * limit + 3)
  const history = []
  for (let changes = 0; changes <= limit; changes += 1) {
    history.push(reach.slice(middle - changes - 1, middle + changes + 2))
    for (let k = -changes; k <= changes; k += 2) {
      const down = k === -changes || (k !== changes && reach[middle + k - 1] < reach[middle + k + 1])
      let x = down ? reach[middle + k + 1] : reach[middle + k - 1] + 1
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x += 1
      reach[middle + k] = x
      if (x >= a.length && x - k >= b.length) return walkBack(history, a.length, b.length)
    }
  }
  return null
}

function walkBack(history, endX, endY) {
  const runs = []
  let x = endX
  let y = endY
  for (let changes = history.length - 1; changes >= 0; changes -= 1) {
    const at = (k) => history[changes][k + changes + 1]
    const k = x - y
    const down = k === -changes || (k !== changes && at(k - 1) < at(k + 1))
    const beforeX = changes === 0 ? 0 : (down ? at(k + 1) : at(k - 1))
    const beforeY = changes === 0 ? 0 : beforeX - (down ? k + 1 : k - 1)
    const start = changes === 0 ? 0 : (down ? beforeX : beforeX + 1)
    if (x > start) runs.unshift([start, start - k, x - start])
    x = beforeX
    y = beforeY
  }
  return runs
}

function stepsFromRuns(runs, fromLength, toLength) {
  const steps = []
  let i = 0
  let j = 0
  for (const [x, y, length] of [...runs, [fromLength, toLength, 0]]) {
    if (x > i || y > j) steps.push({ same: false, from: [i, x], to: [j, y] })
    const last = steps.at(-1)
    if (length > 0 && last?.same) { last.from[1] += length; last.to[1] += length }
    else if (length > 0) steps.push({ same: true, from: [x, x + length], to: [y, y + length] })
    i = x + length
    j = y + length
  }
  return steps
}

/**
 * The steps from one list to another, runs of equal items and runs of changed ones in order, each with its
 * [start, end) in both. Null when long lists differ too much to compare.
 */
export function diffTokens(from = [], to = []) {
  if ((from.length + 1) * (to.length + 1) > 1_200_000) {
    const runs = equalRuns(from, to)
    return runs && stepsFromRuns(runs, from.length, to.length)
  }
  const lcs = Array.from({ length: from.length + 1 }, () => new Uint16Array(to.length + 1))
  for (let i = from.length - 1; i >= 0; i -= 1) {
    for (let j = to.length - 1; j >= 0; j -= 1) {
      lcs[i][j] = from[i] === to[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }
  const steps = []
  let i = 0
  let j = 0
  while (i < from.length || j < to.length) {
    const start = [i, j]
    const same = i < from.length && j < to.length && from[i] === to[j]
    while ((i < from.length || j < to.length) && (i < from.length && j < to.length && from[i] === to[j]) === same) {
      if (same) { i += 1; j += 1 } else if (j >= to.length || (i < from.length && lcs[i + 1][j] >= lcs[i][j + 1])) i += 1
      else j += 1
    }
    steps.push({ same, from: [start[0], i], to: [start[1], j] })
  }
  return steps
}

/**
 * Where `nextContent` differs from `prevContent`, as 1-based inclusive line ranges of the new text with the
 * old text each replaces. A place that only lost text ends before it starts. Blank lines alone are no change.
 */
export function changedLinePlaces(prevContent = '', nextContent = '') {
  const a = splitContentLines(String(prevContent ?? ''))
  const b = splitContentLines(String(nextContent ?? ''))
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1
  const from = a.slice(head, a.length - tail)
  const to = b.slice(head, b.length - tail)
  const steps = diffTokens(from, to) || [{ same: false, from: [0, from.length], to: [0, to.length] }]
  const places = []
  for (const step of steps) {
    if (step.same) continue
    let [start, end] = step.to
    while (start < end && !to[start].trim()) start += 1
    while (end > start && !to[end - 1].trim()) end -= 1
    const before = from.slice(...step.from).join('\n').trim()
    if (start < end || before) places.push({ start: head + start + 1, end: head + end, before })
  }
  return places
}
