import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'

// Finds the math a model writes in Markdown and hands it to remark-math in the one spelling that
// parser is set to read, `$$…$$` (single-dollar parsing stays off so prices stay text).
//   $$…$$  kept as written (display when the fences sit on their own lines, inline otherwise)
//   \[…\]  and \(…\)  rewritten to `$$…$$`
//   $…$    rewritten to `$$…$$` only when it reads as math (isInlineMathSpan), so "$5 and $10",
//          "$5-$10" and template text like `${id}-${n}` stay text.
// Text the reader must get byte for byte is never touched: the Markdown parser marks every code
// block (fenced, indented or nested), inline code, HTML, link destination, autolink, reference
// definition and image, and math neither starts inside one nor runs across one.

const parser = unified().use(remarkParse).use(remarkGfm)
const WHOLE_NODE_TYPES = new Set(['code', 'inlineCode', 'html', 'definition', 'image', 'imageReference'])
const BLOCK_PREFIX_RE = /^(?:[ \t]{0,3}>[ \t]?)*[ \t]*$/
const FENCED_CODE_START_RE = /^[ \t]{0,3}(?:`{3,}|~{3,})/

function isEscaped(text, index) {
  let count = 0
  for (let at = index - 1; at >= 0 && text[at] === '\\'; at -= 1) count += 1
  return count % 2 === 1
}

function lineBoundsAt(text, index) {
  const start = text.lastIndexOf('\n', index - 1) + 1
  const nl = text.indexOf('\n', index)
  const end = nl < 0 ? text.length : nl
  return { start, end }
}

function isOwnLineDelimiter(text, index, length = 2) {
  const { start, end } = lineBoundsAt(text, index)
  const before = text.slice(start, index)
  const after = text.slice(index + length, end).replace(/\r$/, '')
  return BLOCK_PREFIX_RE.test(before) && !after.trim()
}

function inRanges(ranges, index) {
  for (const [start, end] of ranges) {
    if (index < start) return false
    if (index < end) return true
  }
  return false
}

function findDisplayBracketCloser(text, from, fencedRanges) {
  let at = from
  while (at < text.length) {
    const next = text.indexOf('\\]', at)
    if (next < 0) return -1
    if (!isEscaped(text, next) && !inRanges(fencedRanges, next)) return next
    at = next + 2
  }
  return -1
}

function isSpace(char) {
  return char === undefined || /\s/.test(char)
}

function isDigit(char) {
  return char !== undefined && char >= '0' && char <= '9'
}

// `$…$` reads as math only with no space just inside either dollar and no digit after the closing
// one (prices), no `{` after it (a `${name}` template, as in `${id}-${n}`), no straight double
// quote just inside (shell text such as `"$(cmd)" … "$x"`; TeX never needs one there), and no
// `\(`, `\)`, `\[` or `\]` inside, which math cannot hold (a regex such as `^\((.*)\)$`).
const NESTED_DELIMITER_RE = /\\[()[\]]/

function isInlineMathSpan(inner, after) {
  const first = inner[0]
  const last = inner[inner.length - 1]
  return !isSpace(first) && !isSpace(last) && first !== '"' && last !== '"' && !isDigit(after) && after !== '{'
    && !NESTED_DELIMITER_RE.test(inner)
}

// A link keeps its visible label as prose; what follows the label (`](url "title")` or `][ref]`)
// is protected. An autolink (`<url>` or a bare URL) has no separate label, so all of it is.
function linkTailStart(node, text) {
  const start = node.position.start.offset
  if (text[start] !== '[') return start
  const last = node.children?.[node.children.length - 1]
  if (last?.position) return last.position.end.offset
  const close = text.indexOf(']', start + 1)
  return close < 0 ? start : close
}

function protectedRanges(text) {
  const ranges = []
  const fencedCode = []
  const visit = (node) => {
    const position = node.position
    if (position && WHOLE_NODE_TYPES.has(node.type)) {
      const span = [position.start.offset, position.end.offset]
      ranges.push(span)
      if (node.type === 'code' && FENCED_CODE_START_RE.test(text.slice(span[0], span[1]))) {
        fencedCode.push(span)
      }
      return
    }
    if (position && (node.type === 'link' || node.type === 'linkReference')) {
      ranges.push([linkTailStart(node, text), position.end.offset])
    }
    for (const child of node.children || []) visit(child)
  }
  visit(parser.parse(text))
  ranges.sort((a, b) => a[0] - b[0])
  fencedCode.sort((a, b) => a[0] - b[0])
  return { ranges, fencedCode }
}

/**
 * Offsets where each top-level paragraph starts and ends (trailing whitespace excluded). Tables,
 * list items with their continuation lines, headings (setext too), quotes, code and HTML are other
 * blocks and are not listed.
 */
export function topLevelParagraphBounds(value = '') {
  const text = String(value ?? '')
  const starts = new Set()
  const ends = new Set()
  for (const node of parser.parse(text).children || []) {
    if (node.type !== 'paragraph' || !node.position) continue
    const start = node.position.start.offset
    starts.add(start)
    ends.add(start + text.slice(start, node.position.end.offset).trimEnd().length)
  }
  return { starts, ends }
}

/**
 * Splits text into pieces, each `{ text, math }`. Math pieces hold the source with its delimiters
 * already rewritten to `$$`.
 */
export function splitMarkdownMath(value = '') {
  const text = String(value ?? '')
  const pieces = []
  if (!text.includes('$') && !text.includes('\\[') && !text.includes('\\(')) return [{ text, math: false }]
  // Sorted and disjoint, and the scan only moves forward, so one cursor serves both lookups.
  const { ranges, fencedCode } = protectedRanges(text)
  let cursor = 0
  const seek = (index) => {
    while (cursor < ranges.length && ranges[cursor][1] <= index) cursor += 1
    return ranges[cursor]
  }
  const rangeAt = (index) => {
    const range = seek(index)
    return range && range[0] <= index ? range : null
  }
  const nextRangeStart = (index) => seek(index)?.[0] ?? text.length
  // The end of a paragraph-bounded span: math never crosses a blank line or protected text.
  const findCloser = (closer, from, { sameLine = false } = {}) => {
    const limit = nextRangeStart(from)
    let at = from
    while (at < limit) {
      const next = text.indexOf(closer, at)
      if (next < 0 || next + closer.length > limit) return -1
      const between = text.slice(from, next)
      if (sameLine ? between.includes('\n') : /\n[ \t]*\n/.test(between)) return -1
      if (!isEscaped(text, next)) return next
      at = next + 1
    }
    return -1
  }
  let plainStart = 0
  let index = 0
  // A rewritten span next to another dollar would fuse into a longer fence (`$$…$$$`).
  const pushMath = (start, end, inner, { wrapped = `$$${inner}$$` } = {}) => {
    if (text[start - 1] === '$' || text[end] === '$') return false
    if (start > plainStart) pieces.push({ text: text.slice(plainStart, start), math: false })
    pieces.push({ text: wrapped, math: true })
    plainStart = end
    index = end
    return true
  }
  while (index < text.length) {
    const range = rangeAt(index)
    if (range) { index = range[1]; continue }
    const char = text[index]
    if (char === '\\' && !isEscaped(text, index) && text[index + 1] === '[') {
      const ownLineOpen = isOwnLineDelimiter(text, index, 2)
      const end = ownLineOpen
        ? findDisplayBracketCloser(text, index + 2, fencedCode)
        : findCloser('\\]', index + 2)
      const inner = end > index + 2 ? text.slice(index + 2, end) : ''
      if (end > index + 2 && inner.trim()) {
        let wrapped = `$$${inner}$$`
        if (ownLineOpen && !isOwnLineDelimiter(text, end, 2)) {
          const openPrefix = text.slice(lineBoundsAt(text, index).start, index)
          wrapped = `$$${inner}\n${openPrefix}$$`
        } else if (!ownLineOpen && inner.includes('\n')) {
          const openBefore = text.slice(lineBoundsAt(text, index).start, index)
          wrapped = BLOCK_PREFIX_RE.test(openBefore)
            ? `$$\n${openBefore}${inner.trim()}\n${openBefore}$$`
            : `\n$$\n${inner.trim()}\n$$`
        }
        if (pushMath(index, end + 2, inner, { wrapped })) continue
      }
      index += 2
      continue
    }
    if (char === '\\' && !isEscaped(text, index) && text[index + 1] === '(') {
      const end = findCloser('\\)', index + 2)
      const inner = end > index + 2 ? text.slice(index + 2, end) : ''
      if (end > index + 2 && inner.trim()) {
        const safeInner = inner.includes('\n') && /\n[ \t]{0,3}(?:=+|-+)[ \t]*(?:\n|$)/.test(inner)
          ? inner.replace(/\r?\n/g, ' ')
          : inner
        if (pushMath(index, end + 2, safeInner)) continue
      }
      index += 2
      continue
    }
    if (char === '$' && !isEscaped(text, index)) {
      if (text[index + 1] === '$') {
        // A block opened on its own line runs to its closing fence, blank lines included, and an
        // open one runs to the end, as remark-math reads it (a reply still streaming).
        const lineStart = !text.slice(text.lastIndexOf('\n', index - 1) + 1, index).trim()
        const found = lineStart ? text.indexOf('$$', index + 2) : findCloser('$$', index + 2)
        if (found < 0 && !lineStart) { index += 2; continue }
        const end = found < 0 ? text.length : found + 2
        if (index > plainStart) pieces.push({ text: text.slice(plainStart, index), math: false })
        pieces.push({ text: text.slice(index, end), math: true })
        plainStart = end
        index = end
        continue
      }
      const end = findCloser('$', index + 1, { sameLine: true })
      const inner = end < 0 ? '' : text.slice(index + 1, end)
      if (end > index + 1 && isInlineMathSpan(inner, text[end + 1]) && pushMath(index, end + 1, inner)) continue
      // Not math here; the next dollar may still open some.
      index = end < 0 ? index + 1 : end
      continue
    }
    index += 1
  }
  if (plainStart < text.length) pieces.push({ text: text.slice(plainStart), math: false })
  return pieces
}

const PREPARE_MATH_CACHE_MAX_ENTRIES = 128
const PREPARE_MATH_CACHE_MAX_CHARS = 2_000_000
const PREPARE_MATH_CACHE_MAX_ITEM_CHARS = 500_000
const prepareMathCache = new Map()
let prepareMathCacheChars = 0

function hashMarkdownText(text) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

export function prepareMarkdownMath(value = '') {
  const text = String(value ?? '')
  if (!text.includes('$') && !text.includes('\\[') && !text.includes('\\(')) {
    return { text, hasMath: false }
  }
  const cacheable = text.length <= PREPARE_MATH_CACHE_MAX_ITEM_CHARS
  const cacheKey = cacheable ? `${text.length}:${hashMarkdownText(text)}` : ''
  if (cacheable) {
    const cached = prepareMathCache.get(cacheKey)
    if (cached && cached.source === text) {
      prepareMathCache.delete(cacheKey)
      prepareMathCache.set(cacheKey, cached)
      return cached.result
    }
  }
  const pieces = splitMarkdownMath(text)
  const result = Object.freeze({
    text: pieces.map((piece) => piece.text).join(''),
    hasMath: pieces.some((piece) => piece.math),
  })
  if (cacheable) {
    const existing = prepareMathCache.get(cacheKey)
    if (existing) {
      prepareMathCacheChars -= existing.source.length
      prepareMathCache.delete(cacheKey)
    }
    prepareMathCache.set(cacheKey, { source: text, result })
    prepareMathCacheChars += text.length
    while (
      prepareMathCache.size > PREPARE_MATH_CACHE_MAX_ENTRIES
      || prepareMathCacheChars > PREPARE_MATH_CACHE_MAX_CHARS
    ) {
      const oldestKey = prepareMathCache.keys().next().value
      if (oldestKey === undefined) break
      const oldest = prepareMathCache.get(oldestKey)
      prepareMathCache.delete(oldestKey)
      prepareMathCacheChars -= oldest?.source?.length || 0
    }
  }
  return result
}

/**
 * Length-preserving view of Markdown for block-boundary parsing: own-line `\[…\]` blocks become
 * `$$…$$` (and while streaming, an open own-line `\[` becomes `$$` to EOF), while multiline or
 * bracket-containing inline `\[…\]` / `\(…\)` spans are masked to equal-length inert characters so
 * block parsing never splits a formula on `=`, `-`, lists or blank lines and keeps exact offsets.
 */
export function prepareMarkdownMathForBlockParse(value = '', { allowUnclosedDisplay = false } = {}) {
  const text = String(value ?? '')
  if (!text.includes('\\[') && !text.includes('\\(')) return text
  const { ranges, fencedCode } = protectedRanges(text)
  let cursor = 0
  const seek = (index) => {
    while (cursor < ranges.length && ranges[cursor][1] <= index) cursor += 1
    return ranges[cursor]
  }
  const rangeAt = (index) => {
    const range = seek(index)
    return range && range[0] <= index ? range : null
  }
  const nextRangeStart = (index) => seek(index)?.[0] ?? text.length
  const findCloser = (closer, from) => {
    const limit = nextRangeStart(from)
    let at = from
    while (at < limit) {
      const next = text.indexOf(closer, at)
      if (next < 0 || next + closer.length > limit) return -1
      const between = text.slice(from, next)
      if (/\n[ \t]*\n/.test(between)) return -1
      if (!isEscaped(text, next)) return next
      at = next + 1
    }
    return -1
  }
  let out = ''
  let plainStart = 0
  let index = 0
  let changed = false
  const emit = (start, end, replacement) => {
    if (start > plainStart) out += text.slice(plainStart, start)
    out += replacement
    plainStart = end
    index = end
    changed = true
  }
  while (index < text.length) {
    const range = rangeAt(index)
    if (range) { index = range[1]; continue }
    const char = text[index]
    if (char === '$' && !isEscaped(text, index) && text[index + 1] === '$') {
      const lineStart = !text.slice(text.lastIndexOf('\n', index - 1) + 1, index).trim()
      const found = lineStart ? text.indexOf('$$', index + 2) : findCloser('$$', index + 2)
      if (found < 0 && !lineStart) { index += 2; continue }
      index = found < 0 ? text.length : found + 2
      continue
    }
    if (char === '\\' && !isEscaped(text, index) && text[index + 1] === '[') {
      const ownLineOpen = isOwnLineDelimiter(text, index, 2)
      if (ownLineOpen) {
        const end = findDisplayBracketCloser(text, index + 2, fencedCode)
        if (end > index + 2) {
          const inner = text.slice(index + 2, end)
          if (inner.trim()) {
            if (isOwnLineDelimiter(text, end, 2) && text[index - 1] !== '$' && text[end + 2] !== '$') {
              emit(index, end + 2, `$$${inner}$$`)
            } else {
              emit(index, end + 2, 'x'.repeat(end + 2 - index))
            }
            continue
          }
        } else if (allowUnclosedDisplay && text[index - 1] !== '$') {
          emit(index, text.length, `$$${text.slice(index + 2)}`)
          break
        }
        index += 2
        continue
      }
      const end = findCloser('\\]', index + 2)
      if (end > index + 2) {
        const inner = text.slice(index + 2, end)
        if (inner.trim() && (inner.includes('\n') || inner.includes('['))) {
          emit(index, end + 2, 'x'.repeat(end + 2 - index))
          continue
        }
      }
      index += 2
      continue
    }
    if (char === '\\' && !isEscaped(text, index) && text[index + 1] === '(') {
      const end = findCloser('\\)', index + 2)
      if (end > index + 2) {
        const inner = text.slice(index + 2, end)
        if (inner.trim() && (inner.includes('\n') || inner.includes('['))) {
          emit(index, end + 2, 'x'.repeat(end + 2 - index))
          continue
        }
      }
      index += 2
      continue
    }
    index += 1
  }
  if (!changed) return text
  if (plainStart < text.length) out += text.slice(plainStart)
  return out
}

// Applies a prose clean-up to the text outside math, so it never rewrites a formula.
export function mapOutsideMarkdownMath(value = '', transform = (text) => text) {
  return splitMarkdownMath(value).map((piece) => (piece.math ? piece.text : transform(piece.text))).join('')
}
