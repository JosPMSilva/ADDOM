export const GITHUB_ALERT_TYPES = Object.freeze(['note', 'tip', 'important', 'warning', 'caution'])

// GitHub's form: the marker alone on the first line of a top-level quote, the text below it.
// Anything else (text on the marker line, an unknown word, a quote inside a list) stays a quote.
const MARKER_RE = /^\[!([A-Za-z]+)\][ \t]*(?:\n|$)/

function alertTypeOf(node) {
  const paragraph = node.children?.[0]
  const first = paragraph?.type === 'paragraph' ? paragraph.children?.[0] : null
  if (first?.type !== 'text') return null
  const match = MARKER_RE.exec(first.value)
  const type = match?.[1].toLowerCase()
  if (!GITHUB_ALERT_TYPES.includes(type)) return null
  // A text node can end before its line does: `[!NOTE] **bold**` puts the bold span on the marker
  // line. Without a newline after the marker, only a line break (or nothing) may follow it.
  const next = paragraph.children[1]
  if (!match[0].endsWith('\n') && next && next.type !== 'break') return null
  return { type, paragraph, first, markerLength: match[0].length }
}

function stripMarker(node, { paragraph, first, markerLength }) {
  first.value = first.value.slice(markerLength)
  if (!first.value) paragraph.children.shift()
  // `[!NOTE]` followed by two spaces ends in a hard break that would open the body with a blank line.
  if (paragraph.children[0]?.type === 'break') paragraph.children.shift()
  if (paragraph.children.length === 0) node.children.shift()
}

export default function remarkGithubAlerts() {
  return (tree) => {
    for (const node of tree.children || []) {
      if (node.type !== 'blockquote') continue
      const alert = alertTypeOf(node)
      if (!alert) continue
      const rest = alert.first.value.slice(alert.markerLength)
      const hasBody = rest.trim() || alert.paragraph.children.length > 1 || node.children.length > 1
      if (!hasBody) continue
      stripMarker(node, alert)
      node.data = {
        ...node.data,
        hProperties: { ...node.data?.hProperties, dataMarkdownAlert: alert.type },
      }
    }
  }
}

export function markdownAlertTypeOf(node) {
  const type = node?.properties?.dataMarkdownAlert
  return GITHUB_ALERT_TYPES.includes(type) ? type : null
}
