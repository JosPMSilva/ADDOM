import { diffTokens } from '../../common/chat/diff-math.mjs'

// Line-level diff for previews; texts too different to compare show as delete-all/add-all.
export function buildExactUnifiedDiffRows(beforeLines = [], afterLines = []) {
  const a = Array.isArray(beforeLines) ? beforeLines : []
  const b = Array.isArray(afterLines) ? afterLines : []
  const steps = diffTokens(a, b) || [{ same: false, from: [0, a.length], to: [0, b.length] }]
  return steps.flatMap(({ same, from, to }) => same
    ? b.slice(...to).map((text) => ({ kind: 'context', text }))
    : [
        ...a.slice(...from).map((text) => ({ kind: 'delete', text })),
        ...b.slice(...to).map((text) => ({ kind: 'add', text })),
      ])
}

const PREFIX = { context: ' ', delete: '-', add: '+' }

// The changed places as unified diff lines, each with `context` unchanged lines around it.
export function buildUnifiedDiffHunks(beforeLines = [], afterLines = [], context = 3) {
  const rows = buildExactUnifiedDiffRows(beforeLines, afterLines)
  const keep = new Uint8Array(rows.length)
  rows.forEach((row, index) => {
    if (row.kind !== 'context') keep.fill(1, Math.max(0, index - context), index + context + 1)
  })
  const lines = []
  let header = null
  let oldLine = 1
  let newLine = 1
  rows.forEach((row, index) => {
    if (!keep[index]) header = null
    else {
      if (!header) lines.push(header = { oldStart: oldLine, newStart: newLine, oldCount: 0, newCount: 0 })
      if (row.kind !== 'add') header.oldCount += 1
      if (row.kind !== 'delete') header.newCount += 1
      lines.push(PREFIX[row.kind] + row.text)
    }
    if (row.kind !== 'add') oldLine += 1
    if (row.kind !== 'delete') newLine += 1
  })
  // An empty side starts at the line before it, as in `git diff`.
  const range = (start, count) => `${count ? start : start - 1},${count}`
  return lines.map((line) => typeof line === 'string'
    ? line
    : `@@ -${range(line.oldStart, line.oldCount)} +${range(line.newStart, line.newCount)} @@`)
}
