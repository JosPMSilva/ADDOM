// Strip CSS `:has(...)` rule blocks from third-party Monaco stylesheets.
// Once Monaco lazy-loads, any `:has(...)` selector (especially attribute selectors like
// `&:has(.detail:not([style*="display: none"]))`) registers document-wide style-invalidation
// overhead in Chromium during live streaming updates and composer typing.
function findNextUncommentedHas(source, fromIndex) {
  let cursor = fromIndex
  let inString = ''
  while (cursor < source.length) {
    const ch = source[cursor]
    if (inString) {
      if (ch === '\\') {
        cursor += 2
        continue
      }
      if (ch === inString) inString = ''
      cursor += 1
      continue
    }
    if (ch === '/' && source[cursor + 1] === '*') {
      const endComment = source.indexOf('*/', cursor + 2)
      if (endComment === -1) return -1
      cursor = endComment + 2
      continue
    }
    if (ch === '"' || ch === "'") {
      inString = ch
      cursor += 1
      continue
    }
    if (source.startsWith(':has(', cursor)) return cursor
    cursor += 1
  }
  return -1
}

export function stripCssHasRuleBlocks(css) {
  const source = String(css || '')
  if (!source.includes(':has(')) return source
  let output = source
  let searchFrom = 0
  while (true) {
    const matchIndex = findNextUncommentedHas(output, searchFrom)
    if (matchIndex === -1) break
    let ruleStart = matchIndex
    while (ruleStart > 0) {
      const ch = output[ruleStart - 1]
      if (ch === '}' || ch === '{' || ch === ';') break
      if (ch === '/' && ruleStart >= 2 && output[ruleStart - 2] === '*') break
      ruleStart -= 1
    }
    const openBrace = output.indexOf('{', matchIndex)
    if (openBrace === -1) break
    let depth = 0
    let cursor = openBrace
    let inString = ''
    while (cursor < output.length) {
      const ch = output[cursor]
      if (inString) {
        if (ch === '\\') {
          cursor += 2
          continue
        }
        if (ch === inString) inString = ''
      } else if (ch === '/' && output[cursor + 1] === '*') {
        const endComment = output.indexOf('*/', cursor + 2)
        if (endComment === -1) break
        cursor = endComment + 2
        continue
      } else if (ch === '"' || ch === "'") {
        inString = ch
      } else if (ch === '{') {
        depth += 1
      } else if (ch === '}') {
        depth -= 1
        if (depth === 0) {
          cursor += 1
          break
        }
      }
      cursor += 1
    }
    if (depth !== 0) break
    output = `${output.slice(0, ruleStart)}\n${output.slice(cursor)}`
    searchFrom = ruleStart
  }
  return output
}

export function stripMonacoHasCssPlugin() {
  return {
    name: 'addom-strip-monaco-has-css',
    enforce: 'pre',
    transform(code, id) {
      const normalizedId = String(id || '').replace(/\\/g, '/')
      if (!normalizedId.includes('/node_modules/monaco-editor/')) return null
      if (!/\.css(?:$|\?)/.test(normalizedId)) return null
      if (!code.includes(':has(')) return null
      const stripped = stripCssHasRuleBlocks(code)
      if (stripped === code) return null
      return { code: stripped, map: null }
    },
  }
}
