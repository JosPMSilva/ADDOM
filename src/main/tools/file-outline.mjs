import path from 'node:path'
import { extractGdscriptSymbols } from '../../common/editor/gdscript-language.mjs'
import { extractJsTsSymbols } from './file-outline-ts.mjs'
import {
  extractBraceLanguageSymbols,
  extractMarkdownSymbols,
  extractPythonSymbols,
  extractStructuredConfigSymbols,
  leadingCommentStartLine,
} from './file-outline-parsers.mjs'

const JS_TS_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'])
const MARKDOWN_EXTENSIONS = new Set(['.md', '.mdx', '.markdown'])
const PYTHON_EXTENSIONS = new Set(['.py', '.pyi'])
const GO_EXTENSIONS = new Set(['.go'])
const RUST_EXTENSIONS = new Set(['.rs'])
const C_FAMILY_EXTENSIONS = new Set(['.java', '.cs', '.kt', '.kts', '.swift', '.php', '.c', '.h', '.cc', '.cpp', '.cxx', '.hpp', '.hh'])
const JSON_EXTENSIONS = new Set(['.json', '.jsonc'])
const YAML_EXTENSIONS = new Set(['.yml', '.yaml'])
const TOML_EXTENSIONS = new Set(['.toml'])
const CSS_EXTENSIONS = new Set(['.css', '.scss', '.less'])

const DEFAULT_OUTLINE_MAX_CHARS = 16_000
const DEFAULT_ANCHOR_MAX_LINES = 160

function normalizeLines(text = '') {
  const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

function detectLanguage(filePath = '') {
  const ext = path.extname(String(filePath || '')).toLowerCase()
  if (ext === '.tsx') return 'tsx'
  if (ext === '.ts' || ext === '.mts' || ext === '.cts') return 'typescript'
  if (ext === '.jsx') return 'jsx'
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return 'javascript'
  if (MARKDOWN_EXTENSIONS.has(ext)) return 'markdown'
  if (PYTHON_EXTENSIONS.has(ext)) return 'python'
  if (ext === '.gd') return 'gdscript'
  if (GO_EXTENSIONS.has(ext)) return 'go'
  if (RUST_EXTENSIONS.has(ext)) return 'rust'
  if (C_FAMILY_EXTENSIONS.has(ext)) return ext.slice(1)
  if (JSON_EXTENSIONS.has(ext)) return 'json'
  if (YAML_EXTENSIONS.has(ext)) return 'yaml'
  if (TOML_EXTENSIONS.has(ext)) return 'toml'
  if (CSS_EXTENSIONS.has(ext)) return ext.slice(1)
  return ext ? ext.slice(1) : 'text'
}

export function extractFileOutline(text = '', filePath = '', { exportedOnly = false, symbol = '', maxEntries = Infinity } = {}) {
  const source = String(text || '')
  const lines = normalizeLines(source)
  const ext = path.extname(String(filePath || '')).toLowerCase()
  const language = detectLanguage(filePath)
  let symbols = []

  try {
    if (JS_TS_EXTENSIONS.has(ext)) symbols = extractJsTsSymbols(source, filePath)
    else if (MARKDOWN_EXTENSIONS.has(ext)) symbols = extractMarkdownSymbols(lines)
    else if (PYTHON_EXTENSIONS.has(ext)) symbols = extractPythonSymbols(lines)
    else if (ext === '.gd') {
      symbols = extractGdscriptSymbols(lines).map((symbol) => ({ ...symbol, docStartLine: leadingCommentStartLine(lines, symbol.startLine, 'gdscript') }))
    } else if (GO_EXTENSIONS.has(ext) || RUST_EXTENSIONS.has(ext) || C_FAMILY_EXTENSIONS.has(ext) || CSS_EXTENSIONS.has(ext)) {
      symbols = extractBraceLanguageSymbols(lines, language)
    } else if (JSON_EXTENSIONS.has(ext) || YAML_EXTENSIONS.has(ext) || TOML_EXTENSIONS.has(ext)) {
      symbols = extractStructuredConfigSymbols(lines, language, source)
    }
  } catch (error) {
    console.warn(`[file-outline] failed to parse ${filePath || 'file'}:`, error?.message || error)
    symbols = []
  }

  let filtered = exportedOnly ? symbols.filter(item => item.exported) : symbols
  const query = String(symbol || '').trim().toLowerCase()
  if (query) {
    filtered = filtered.filter(item =>
      item.name.toLowerCase().includes(query)
      || item.qualifiedName.toLowerCase().includes(query)
      || item.signature.toLowerCase().includes(query))
  }
  const limit = Number.isFinite(maxEntries) && maxEntries > 0 ? Math.floor(maxEntries) : Infinity
  const truncated = filtered.length > limit
  return {
    language,
    totalLines: lines.length,
    totalChars: source.length,
    totalSymbols: filtered.length,
    symbols: truncated ? filtered.slice(0, limit) : filtered,
    truncated,
  }
}

export function formatFileOutline(text = '', filePath = '', { exportedOnly = false, symbol = '', maxChars = DEFAULT_OUTLINE_MAX_CHARS } = {}) {
  const outline = extractFileOutline(text, filePath, { exportedOnly, symbol })
  const header = `File: ${filePath || '(untitled)'} (${outline.totalLines} lines, ${outline.language})`
  if (outline.symbols.length === 0) {
    const qualifier = symbol ? ` matching "${symbol}"` : exportedOnly ? ' (exported)' : ''
    return `${header}\nNo structural symbols found${qualifier}. Use read_file with start_line/end_line or grep_file to inspect this file.`
  }

  const formatRow = item => {
    const indent = '  '.repeat(Math.min(3, item.depth || 0))
    const span = item.startLine === item.endLine ? `L${item.startLine}` : `L${item.startLine}-${item.endLine}`
    return `${indent}- ${span} ${item.signature}`
  }

  const renderRows = rows => {
    const out = [header]
    let used = header.length
    let shown = 0
    for (const item of rows) {
      const line = formatRow(item)
      if (used + line.length + 1 > maxChars - 120) break
      out.push(line)
      used += line.length + 1
      shown += 1
    }
    const omitted = outline.totalSymbols - shown
    if (omitted > 0) {
      out.push(`... (${omitted} more symbol${omitted === 1 ? '' : 's'} omitted; narrow with exported_only=true or symbol="...")`)
    }
    return { text: out.join('\n'), shown }
  }

  const rendered = renderRows(outline.symbols)
  if (rendered.shown < outline.symbols.length) {
    const topLevel = outline.symbols.filter(item => (item.depth || 0) === 0)
    if (topLevel.length > 0 && topLevel.length < outline.symbols.length) {
      const topRendered = renderRows(topLevel)
      if (topRendered.shown >= topLevel.length) return topRendered.text
    }
  }
  return rendered.text
}

export function locateSymbolRange(text = '', filePath = '', symbolName = '') {
  const rawQuery = String(symbolName || '').trim()
  if (!rawQuery) return { found: false, matches: [], reason: 'Symbol name is required.' }
  const cleaned = rawQuery.replace(/^#+\s*/, '').trim()
  const lower = cleaned.toLowerCase()
  const outline = extractFileOutline(text, filePath)
  const symbols = outline.symbols
  if (!symbols.length) {
    return { found: false, matches: [], reason: `No structural symbols found in ${filePath || 'file'}.` }
  }

  const pick = (list) => {
    if (list.length === 1) {
      const match = list[0]
      return { found: true, symbol: match, startLine: match.docStartLine || match.startLine, endLine: match.endLine, matches: list }
    }
    if (list.length > 1) {
      return { found: false, ambiguous: true, matches: list.slice(0, 10), reason: `Multiple symbols matched "${rawQuery}".` }
    }
    return null
  }

  // 1. Exact qualifiedName match, then exact name match (case-sensitive)
  const exactQualified = pick(symbols.filter(s => s.qualifiedName === cleaned))
  if (exactQualified) return exactQualified
  const exactName = pick(symbols.filter(s => s.name === cleaned))
  if (exactName) return exactName

  // 2. Case-insensitive exact match on qualifiedName or name
  const ciQualified = pick(symbols.filter(s => s.qualifiedName.toLowerCase() === lower))
  if (ciQualified) return ciQualified
  const ciName = pick(symbols.filter(s => s.name.toLowerCase() === lower))
  if (ciName) return ciName

  // 3. Unique member suffix match (e.g. "append" -> "SqliteEventStore.append")
  const suffixMatches = symbols.filter(s => s.qualifiedName.toLowerCase().endsWith(`.${lower}`))
  if (suffixMatches.length > 0) return pick(suffixMatches)

  // 4. Fuzzy prefix/substring matching only for Markdown headings (or prefix >= 3 chars),
  // never silently matching a short code query like "id" to "validatePid".
  if (outline.language === 'markdown') {
    const prefixMatches = symbols.filter(s => s.name.toLowerCase().startsWith(lower))
    if (prefixMatches.length > 0) return pick(prefixMatches)
    const substringMatches = symbols.filter(s => s.name.toLowerCase().includes(lower))
    if (substringMatches.length > 0) return pick(substringMatches)
  }

  return {
    found: false,
    matches: symbols.slice(0, 8),
    reason: `Symbol "${rawQuery}" was not found in ${filePath || 'file'}.`,
  }
}

export function locateAnchorBlockRange(text = '', filePath = '', anchorLine = 1, { maxLines = DEFAULT_ANCHOR_MAX_LINES, padBefore = 20, padAfter = 45 } = {}) {
  const lines = normalizeLines(text)
  const totalLines = Math.max(1, lines.length)
  const requested = Math.floor(Number(anchorLine) || 1)
  if (requested > totalLines) {
    return { pastEnd: true, requestedLine: requested, totalLines, startLine: totalLines, endLine: totalLines, symbol: null, windowed: false }
  }
  const target = Math.max(1, requested)
  const outline = extractFileOutline(text, filePath)

  const enclosing = outline.symbols
    .filter(s => (s.docStartLine || s.startLine) <= target && s.endLine >= target)
    .sort((a, b) => (a.endLine - a.startLine) - (b.endLine - b.startLine))

  for (const sym of enclosing) {
    const startLine = sym.docStartLine || sym.startLine
    const endLine = sym.endLine
    if (endLine - startLine + 1 <= maxLines) {
      return { startLine, endLine, symbol: sym, totalLines, windowed: false, targetLine: target }
    }
  }

  if (enclosing.length > 0) {
    const inner = enclosing[0]
    const boundStart = inner.docStartLine || inner.startLine
    const boundEnd = inner.endLine
    const startLine = Math.max(boundStart, target - padBefore)
    const endLine = Math.min(boundEnd, Math.max(target + padAfter, startLine + Math.min(maxLines - 1, padBefore + padAfter)))
    return { startLine, endLine, symbol: inner, totalLines, windowed: true, targetLine: target }
  }

  let startLine = Math.max(1, target - padBefore)
  while (startLine < target && lines[startLine - 1]?.trim() === '') startLine += 1
  let endLine = Math.min(totalLines, target + padAfter)
  while (endLine > target && lines[endLine - 1]?.trim() === '') endLine -= 1
  return { startLine, endLine, symbol: null, totalLines, windowed: false, targetLine: target }
}

const SUMMARY_HEADING_MAX_CHARS = 40
const clipHeading = (name = '') => (name.length > SUMMARY_HEADING_MAX_CHARS
  ? `${name.slice(0, SUMMARY_HEADING_MAX_CHARS - 1).trimEnd()}…`
  : name)

export function buildCompactFileSummaryLine(text = '', filePath = '', { tag = '', maxChars = 320 } = {}) {
  const outline = extractFileOutline(text, filePath)
  const meta = `${outline.totalLines}L${tag ? `, ${tag}` : ''}`
  const prefix = `- \`${filePath}\` (${meta})`
  if (outline.symbols.length === 0) return prefix

  const topLevel = outline.symbols.filter(s => (s.depth || 0) === 0)
  let primary
  if (outline.language === 'markdown') {
    const sections = outline.symbols.filter(s => (s.depth || 0) === 1)
    primary = topLevel.length > 1 ? topLevel : (sections.length > 0 ? sections : outline.symbols)
  } else {
    const exportedTop = topLevel.filter(s => s.exported)
    primary = exportedTop.length > 0
      ? exportedTop
      : topLevel.length > 0 ? topLevel : outline.symbols
  }

  const childrenByParent = new Map()
  for (const sym of outline.symbols) {
    if ((sym.depth || 0) !== 1 || !sym.qualifiedName.includes('.')) continue
    const parent = sym.qualifiedName.split('.')[0]
    const list = childrenByParent.get(parent) || []
    if (list.length < 5) list.push(sym.name)
    childrenByParent.set(parent, list)
  }

  const kindLabel = kind => (kind === 'function' ? 'fn' : kind === 'variable' ? 'const' : kind)
  const parts = []
  let used = prefix.length + 2
  for (const sym of primary) {
    const span = sym.startLine === sym.endLine ? `L${sym.startLine}` : `L${sym.startLine}-${sym.endLine}`
    const kids = childrenByParent.get(sym.name)
    const kidText = kids?.length ? ` {${kids.join(', ')}}` : ''
    // A long heading keeps its start, so more sections fit on the line.
    const label = sym.kind.startsWith('h')
      ? `${clipHeading(sym.name)} [${span}]`
      : `${kindLabel(sym.kind)} ${sym.name} [${span}]${kidText}`
    const sep = parts.length > 0 ? ', ' : ''
    if (used + sep.length + label.length > maxChars) {
      const remaining = primary.length - parts.length
      if (remaining > 0 && used + 12 <= maxChars) parts.push(`+${remaining} more`)
      break
    }
    parts.push(label)
    used += sep.length + label.length
  }
  return parts.length > 0 ? `${prefix}: ${parts.join(', ')}` : prefix
}
