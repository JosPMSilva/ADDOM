// Front matter is the metadata block a Jekyll, Hugo or Astro page opens with:
//   ---
//   title: Release notes
//   ---
// Markdown alone reads it as a rule and a heading. Only a block that starts on the first line and
// opens with a `key:` line counts, so a document that merely begins with a rule is left alone.
const OPENING_RE = /^\uFEFF?---[ \t]*\r?\n/
const CLOSING_RE = /^(?:---|\.\.\.)[ \t]*$/
const KEY_LINE_RE = /^[A-Za-z0-9_][\w .-]*:(?:[ \t]|$)/
const FLAT_PAIR_RE = /^([A-Za-z0-9_][\w .-]*):[ \t]+(\S.*)$/
const MAX_FRONT_MATTER_LINES = 200

export function splitMarkdownFrontMatter(text = '') {
  const source = String(text || '')
  const opening = OPENING_RE.exec(source)
  if (!opening) return { frontMatter: '', body: source }
  const lines = source.slice(opening[0].length).split('\n')
  const firstContent = lines.find((line) => line.trim())
  if (!firstContent || !KEY_LINE_RE.test(firstContent.replace(/\r$/, ''))) return { frontMatter: '', body: source }
  const end = lines.slice(0, MAX_FRONT_MATTER_LINES).findIndex((line) => CLOSING_RE.test(line.replace(/\r$/, '')))
  if (end < 0) return { frontMatter: '', body: source }
  return {
    frontMatter: lines.slice(0, end).join('\n').replace(/\r/g, '').trim(),
    body: lines.slice(end + 1).join('\n'),
  }
}

// `key: value` lines only; lists, nested maps and comments return null and show as YAML.
export function flatFrontMatterPairs(frontMatter = '') {
  const lines = String(frontMatter || '').split('\n').filter((line) => line.trim())
  const pairs = []
  for (const line of lines) {
    const match = FLAT_PAIR_RE.exec(line)
    if (!match) return null
    const value = match[2].trim()
    const quoted = /^(['"]).*\1$/.test(value) && value.length >= 2
    pairs.push([match[1].trim(), quoted ? value.slice(1, -1) : value])
  }
  return pairs.length > 0 ? pairs : null
}
