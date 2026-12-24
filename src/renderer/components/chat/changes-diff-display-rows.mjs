/** Expands each opened "unchanged lines" gap into its hidden context lines. */
export function buildChangesDiffDisplayRows(diffRows = [], openGaps = new Set()) {
  const out = []
  ;(Array.isArray(diffRows) ? diffRows : []).forEach((row, index) => {
    const kind = String(row?.kind || '').trim()
    const hidden = kind === 'ellipsis' && Array.isArray(row?.hiddenLines) ? row.hiddenLines : []
    if (kind === 'ellipsis') {
      if (hidden.length > 0 && openGaps.has(index)) {
        hidden.forEach((line, lineIndex) => out.push({
          key: `${index}:${lineIndex}`,
          kind: 'context',
          oldLine: line?.oldLine ?? null,
          newLine: line?.newLine ?? null,
          text: String(line?.text ?? ''),
        }))
      } else {
        out.push({ key: `gap:${index}`, kind: 'gap', gapIndex: index, hiddenCount: hidden.length, omittedCount: Number(row?.omittedCount) || 0, text: String(row?.text ?? '') })
      }
      return
    }
    out.push({
      key: `${kind}:${row?.oldLine ?? 'x'}:${row?.newLine ?? 'y'}:${index}`,
      kind: kind === 'add' || kind === 'delete' ? kind : 'context',
      oldLine: row?.oldLine ?? null,
      newLine: row?.newLine ?? null,
      text: String(row?.text ?? ''),
    })
  })
  return out
}
