// Read semantic cells, never the surrounding buttons or a second copy of KaTeX output.
function cellText(node) {
  if (node.type === 'text') return node.value
  if (node.tagName === 'img') return node.properties.alt || ''
  if (node.tagName === 'br') return ' '
  if (node.properties?.dataFootnoteBackref != null || node.properties?.ariaHidden === 'true') return ''
  if (node.tagName === 'semantics') return cellText(node.children[0])
  return (node.children || []).map(cellText).join('')
}

function spreadsheetCell(cell) {
  const value = cellText(cell).replace(/[\t\r\n]+/g, ' ')
  const numeric = /^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value)
  // Prefix formula triggers and leading double quotes (RFC-4180 TSV quoting can unquote '"=1+1"'
  // into a live formula or swallow subsequent tabs/rows on unmatched quotes).
  return !numeric && /^\s*[=+\-@＝＋－＠"]/.test(value) ? "'" + value : value
}

export function tableToTsv(table) {
  return table.children
    .filter(group => group.tagName === 'thead' || group.tagName === 'tbody')
    .flatMap(group => group.children.filter(row => row.tagName === 'tr'))
    .map(row => row.children.filter(cell => cell.tagName === 'th' || cell.tagName === 'td')
      .map(spreadsheetCell).join('\t'))
    .join('\n')
}
