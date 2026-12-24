// Line-level LCS diff for previews; above the cell budget it falls back to delete-all/add-all.
export function buildExactUnifiedDiffRows(beforeLines = [], afterLines = []) {
  const a = Array.isArray(beforeLines) ? beforeLines : []
  const b = Array.isArray(afterLines) ? afterLines : []
  const maxCells = 1_200_000
  const cells = (a.length + 1) * (b.length + 1)

  if (cells > maxCells) {
    return [
      ...a.map((line) => ({ kind: 'delete', text: line })),
      ...b.map((line) => ({ kind: 'add', text: line })),
    ]
  }

  const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1])
      }
    }
  }

  const rows = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      rows.push({ kind: 'context', text: b[j] })
      i += 1
      j += 1
      continue
    }
    if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ kind: 'delete', text: a[i] })
      i += 1
      continue
    }
    rows.push({ kind: 'add', text: b[j] })
    j += 1
  }
  while (i < a.length) {
    rows.push({ kind: 'delete', text: a[i] })
    i += 1
  }
  while (j < b.length) {
    rows.push({ kind: 'add', text: b[j] })
    j += 1
  }
  return rows
}
