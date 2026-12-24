import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'

// Math is read only as `$$…$$`; markdown-math.mjs rewrites the other spellings first.
export const REMARK_MATH_OPTIONS = Object.freeze({ singleDollarTextMath: false })

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath, REMARK_MATH_OPTIONS)

function textHash(text) {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

export function createMarkdownParseCache({
  parse = (text) => parser.parse(text),
  maxEntries = 512,
  maxSourceChars = 2_000_000,
} = {}) {
  const entries = new Map()
  let sourceChars = 0
  let parseCount = 0
  return Object.freeze({
    get size() {
      return entries.size
    },
    get parseCount() {
      return parseCount
    },
    parse(messageId, value, { retain = true } = {}) {
      const text = String(value ?? '')
      if (!retain) { parseCount += 1; return parse(text) }
      const key = JSON.stringify([String(messageId || ''), text.length, textHash(text)])
      const cached = entries.get(key)
      if (cached?.text === text) {
        entries.delete(key)
        entries.set(key, cached)
        return structuredClone(cached.tree)
      }
      const tree = parse(text)
      parseCount += 1
      if (text.length <= maxSourceChars && maxEntries > 0) {
        if (cached) sourceChars -= cached.text.length
        entries.delete(key)
        entries.set(key, { text, tree: structuredClone(tree) })
        sourceChars += text.length
        while (entries.size > maxEntries || sourceChars > maxSourceChars) {
          const oldestKey = entries.keys().next().value
          sourceChars -= entries.get(oldestKey).text.length
          entries.delete(oldestKey)
        }
      }
      return tree
    },
  })
}

// Bounded in-memory cache; cloned trees prevent remark/rehype transforms from changing later renders.
export const markdownParseCache = createMarkdownParseCache()

export function createCachedMarkdownRemarkPlugin(messageId) {
  return function cachedMarkdownParser() {
    this.parser = (text) => markdownParseCache.parse(messageId, text)
  }
}
