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

  const a = splitContentLines(before)
  const b = splitContentLines(after)
  const maxCells = 1_200_000
  const cells = (a.length + 1) * (b.length + 1)

  if (cells > maxCells) {
    const rawDelta = b.length - a.length
    return {
      addedLines: rawDelta > 0 ? rawDelta : 0,
      removedLines: rawDelta < 0 ? Math.abs(rawDelta) : 0,
    }
  }

  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1])
      }
    }
  }
  const lcs = Number(dp[0][0] || 0)
  return {
    addedLines: Math.max(0, b.length - lcs),
    removedLines: Math.max(0, a.length - lcs),
  }
}

/**
 * The steps from one list to another, runs of equal items and runs of changed ones in order, each with its
 * [start, end) in both. Null when the lists are too long to compare.
 */
export function diffTokens(from = [], to = []) {
  if ((from.length + 1) * (to.length + 1) > 1_200_000) return null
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
