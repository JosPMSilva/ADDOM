// Chat-only remark transform: a single line ending inside a paragraph becomes a hard break, so
// line-per-item replies (lists of numbers, poems, addresses, unfenced output) keep their lines.
// Literal nodes (code, inlineCode, html) have no children, so their text is never touched.
const LINE_ENDING_RE = /[\t ]*(?:\r\n|\r|\n)[\t ]*/

function splitTextNode(node) {
  const parts = String(node.value ?? '').split(LINE_ENDING_RE)
  if (parts.length < 2) return [node]
  const replacement = []
  parts.forEach((part, index) => {
    if (index > 0) replacement.push({ type: 'break' })
    if (part) replacement.push({ type: 'text', value: part })
  })
  return replacement
}

function transformChildren(parent) {
  if (!Array.isArray(parent?.children)) return
  const next = []
  for (const child of parent.children) {
    if (child?.type === 'text') {
      next.push(...splitTextNode(child))
      continue
    }
    transformChildren(child)
    next.push(child)
  }
  parent.children = next
}

export default function remarkSoftBreaks() {
  return (tree) => {
    transformChildren(tree)
  }
}
