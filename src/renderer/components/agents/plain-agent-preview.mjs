import { unified } from 'unified'
import remarkParse from 'remark-parse'

const previewParser = unified().use(remarkParse)

// Flatten Markdown syntax, retaining the literal contents of inline and fenced code. A leading
// heading only titles what follows ("## Result"), so with more after it the preview starts there,
// as the chat's agents group does; a heading alone is the whole answer and stays.
export function plainAgentPreview(value = '') {
  const textOf = (node) => {
    if (typeof node.value === 'string') return node.value
    if (node.type === 'image') return node.alt || ''
    if (node.type === 'break') return ' '
    const separator = ['root', 'blockquote', 'list', 'listItem'].includes(node.type) ? ' ' : ''
    return (node.children || []).map(textOf).join(separator)
  }
  const tree = previewParser.parse(String(value || ''))
  const children = tree.children || []
  const body = children.length > 1 && children[0].type === 'heading' ? { ...tree, children: children.slice(1) } : tree
  return textOf(body).replace(/\s+/g, ' ').trim()
}
