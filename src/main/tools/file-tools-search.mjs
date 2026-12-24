import { promises as fs } from 'node:fs'
import path from 'node:path'
import {
  CUT_LINE_OVERHEAD_CHARS,
  RESULT_BUDGET_MARGIN_CHARS,
  scanFileMatches,
  scanFileMatchesWithContext,
  SEARCH_LINE_MAX_CHARS,
} from './file-tools-history-and-find.mjs'
import { describeCutLine, MATCH_LINE_MAX_BYTES, STOP_LINE_SCAN } from './file-line-scan.mjs'
import {
  clampInt,
  ensureNoSymlinkSegments,
  formatDisplayPath,
  isSymbolicLinkEntry,
  resolveToolPath,
  sortDirEntries,
  statIfExists,
  toPosixRel,
} from './file-tools-path-utils.mjs'
import {
  buildSafeSearchRegex,
  createPathFilter,
} from './file-tools-search-utils.mjs'
import {
  isCapabilityCatalogVirtualPath,
  searchCapabilityCatalogVirtualFiles,
} from './capability-catalog-virtual-fs.mjs'
import { recordDevCapabilityCatalogOperation } from '../chat/dev-tool-surface-diagnostics.mjs'
import { MAX_TEXT_INSPECTION_BYTES } from './file-revision-context.mjs'
import { NOT_TEXT_FILE_CODE } from '../utils/text-file-bytes.mjs'
import { fileToolError } from './file-tool-errors.mjs'

const MAX_SEARCH_CODE_LIMIT = 200
const DEFAULT_SEARCH_CODE_LIMIT = 50
// Below the worker's own timeout, so a long search returns its matches with a note instead of failing.
const SEARCH_CODE_TIME_LIMIT_MS = 15_000

const SEARCH_CODE_TEXT_EXTENSIONS = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts',
  '.py', '.pyi', '.java', '.c', '.cc', '.cpp', '.cxx', '.cs', '.h', '.hh', '.hpp', '.m', '.mm',
  '.go', '.rs', '.rb', '.php', '.swift', '.kt', '.kts', '.scala', '.groovy', '.gradle', '.dart', '.lua',
  '.ex', '.exs', '.erl', '.hs', '.clj', '.fs', '.vb', '.r', '.jl', '.zig', '.pl', '.pm',
  '.html', '.htm', '.css', '.scss', '.sass', '.less',
  '.json', '.jsonc', '.json5', '.yaml', '.yml', '.toml', '.md', '.mdx', '.txt', '.rst',
  '.sh', '.bash', '.zsh', '.ps1', '.psm1', '.bat', '.cmd', '.sql',
  '.vue', '.svelte', '.astro', '.xml', '.env', '.ini', '.cfg', '.conf', '.properties',
  '.tf', '.tfvars', '.proto', '.graphql', '.gql', '.cshtml', '.razor',
])

// Build and config files that conventionally have no extension.
const SEARCH_CODE_TEXT_FILE_NAMES = new Set([
  'dockerfile', 'containerfile', 'makefile', 'gnumakefile', 'justfile', 'jenkinsfile', 'procfile',
  'gemfile', 'rakefile', 'podfile', 'brewfile', 'vagrantfile', 'build', 'workspace',
])

function normalizeSearchExtension(value) {
  const text = String(value || '').trim().toLowerCase()
  if (!text) return ''
  return text.startsWith('.') ? text : `.${text}`
}

// A filter entry such as "Dockerfile" selects files of that name as well as that extension.
function isSearchableFileName(fileName, extensionFilter) {
  const name = fileName.toLowerCase()
  const ext = path.extname(name)
  if (extensionFilter) return extensionFilter.has(ext) || extensionFilter.has(`.${name}`)
  if (SEARCH_CODE_TEXT_EXTENSIONS.has(ext)) return true
  return SEARCH_CODE_TEXT_FILE_NAMES.has(name) || name.startsWith('dockerfile.')
}

function escapeGlobLiteral(ch) {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function globToRegexSource(glob = '') {
  let out = ''
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i]
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          out += '(?:[^/]+/)*'
          i += 2
        } else {
          out += '.*'
          i += 1
        }
      } else {
        out += '[^/]*'
      }
      continue
    }
    if (ch === '?') {
      out += '[^/]'
      continue
    }
    if (ch === '{') {
      const close = glob.indexOf('}', i + 1)
      if (close > i + 1) {
        const inner = glob.slice(i + 1, close)
        if (!inner.includes('{')) {
          const alts = inner.split(',').slice(0, 24).map(part => globToRegexSource(part))
          out += `(?:${alts.join('|')})`
          i = close
          continue
        }
      }
    }
    out += escapeGlobLiteral(ch)
  }
  return out
}

function compileSearchGlob(pattern = '') {
  if (!pattern) return null
  const normalized = toPosixRel(pattern).replace(/^\.\//, '')
  if (!normalized) return null
  const hasSlash = normalized.includes('/') || normalized.includes('**')
  const regex = new RegExp(`^${globToRegexSource(normalized)}$`, 'i')
  const segments = normalized.split('/')
  const dotSegmentRegexes = segments
    .filter(seg => (seg.startsWith('.') || /\{\.[^}]*\}/.test(seg)) && seg !== '.' && seg !== '..')
    .map(seg => new RegExp(`^${globToRegexSource(seg)}$`, 'i'))
  const allowHidden = dotSegmentRegexes.length > 0
  const allowHiddenDir = (dirName) => {
    if (!allowHidden) return false
    if (normalized.includes('**/.')) return true
    return dotSegmentRegexes.some(rx => rx.test(dirName))
  }
  return {
    match: (relPath, baseName) => (hasSlash ? regex.test(relPath) : regex.test(baseName)),
    allowHidden,
    allowHiddenDir,
  }
}

function describeSearchScope(searchPath, extensionFilter, globPattern = '', { allowHidden = false } = {}) {
  const where = !searchPath || searchPath === '.' ? 'the project' : `"${searchPath}"`
  const which = extensionFilter
    ? `files matching ${[...extensionFilter].join(', ')}`
    : globPattern
      ? `files matching glob "${globPattern}"`
      : 'recognized source, config and build files'
  const globText = extensionFilter && globPattern ? ` filtered by glob "${globPattern}"` : ''
  const skipNote = allowHidden ? 'ignored paths are not searched' : 'ignored paths and hidden (dot) entries are not searched'
  return `${which}${globText} in ${where}; ${skipNote}`
}

function formatSearchSkips({ oversized, notText, unreadable, longLines = 0 }) {
  const parts = []
  if (oversized) parts.push(`${oversized} ${oversized === 1 ? 'file' : 'files'} over ${MAX_TEXT_INSPECTION_BYTES / 1_048_576} MB`)
  if (notText) parts.push(`${notText} ${notText === 1 ? 'file' : 'files'} not UTF-8 text`)
  if (unreadable) parts.push(`${unreadable} unreadable ${unreadable === 1 ? 'entry' : 'entries'}`)
  // A line too long to match whole is not searched; grep_file on its file names it.
  if (longLines) parts.push(`${longLines} ${longLines === 1 ? 'line' : 'lines'} over ${MATCH_LINE_MAX_BYTES / 1_048_576} MB (grep_file names them)`)
  return parts.length ? `Skipped: ${parts.join(', ')}.` : ''
}

export async function runSearchCode(projectRoot, {
  query,
  path: searchPath = '.',
  file_extensions = null,
  glob = '',
  literal = false,
  context_lines = 0,
  output_mode = 'content',
  limit = DEFAULT_SEARCH_CODE_LIMIT,
  offset = 0,
} = {}, options = {}) {
  if (isCapabilityCatalogVirtualPath(searchPath)) {
    const result = await searchCapabilityCatalogVirtualFiles({ query, path: searchPath, projectRoot, literal, limit, offset })
    const match = String(result || '').match(/^Showing\s+(\d+)\s+match/i)
    recordDevCapabilityCatalogOperation(options?.errorDiagnostics, {
      operation: 'search',
      path: searchPath,
      query,
      matchCount: match ? Number(match[1] || 0) || 0 : 0,
    })
    return result
  }
  const abs = resolveToolPath(projectRoot, searchPath, options)
  await ensureNoSymlinkSegments(fs, projectRoot, searchPath, 'search', options)
  const searchStat = await statIfExists(fs, abs)
  if (!searchStat) throw fileToolError('directory_not_found', `Search path not found: ${searchPath}`)
  if (!searchStat.isDirectory()) {
    throw fileToolError('path_not_directory', `search_code needs a directory; "${searchPath}" is a file. Use grep_file with path=${JSON.stringify(String(searchPath))}.`)
  }
  const results = []
  const pageLimit = clampInt(limit, DEFAULT_SEARCH_CODE_LIMIT, 1, MAX_SEARCH_CODE_LIMIT)
  const pageOffset = clampInt(offset, 0, 0, 1_000_000)
  const normalizedMode = ['files_with_matches', 'count'].includes(String(output_mode || '').trim())
    ? String(output_mode).trim()
    : 'content'
  const ctxLines = normalizedMode === 'content' ? clampInt(context_lines, 0, 0, 15) : 0
  const globPattern = String(glob || '').trim()
  const globMatcher = compileSearchGlob(globPattern)
  const shouldIgnore = await createPathFilter(fs, projectRoot, { ...options, rootPath: abs })
  let totalMatchesSeen = 0
  let hasMore = false
  let stoppedAfter = ''
  const deadline = Date.now() + SEARCH_CODE_TIME_LIMIT_MS
  const skipped = { oversized: 0, notText: 0, unreadable: 0, longLines: 0 }

  const extensionFilter = Array.isArray(file_extensions) && file_extensions.length > 0
    ? new Set(file_extensions.map(normalizeSearchExtension).filter(Boolean))
    : null
  const regex = buildSafeSearchRegex(query, 'query', { literal })

  const stopNote = displayPath => `[Search stopped after ${SEARCH_CODE_TIME_LIMIT_MS / 1000} s at ${displayPath}; later files were not searched. Narrow path, glob or file_extensions.]`
  const render = (shown, more, notes) => {
    const nextHint = more
      ? `\n[More matches available. Re-run search_code with ${JSON.stringify({
        query: String(query ?? ''),
        path: searchPath,
        ...(extensionFilter ? { file_extensions } : {}),
        ...(globPattern ? { glob: globPattern } : {}),
        ...(literal === true ? { literal: true } : {}),
        ...(normalizedMode !== 'content' ? { output_mode: normalizedMode } : {}),
        ...(ctxLines > 0 ? { context_lines: ctxLines } : {}),
        offset: pageOffset + shown.length,
        limit: pageLimit,
      })}]`
      : ''
    const unit = normalizedMode === 'files_with_matches'
      ? 'matching file(s)'
      : normalizedMode === 'count'
        ? 'file match count(s)'
        : ctxLines > 0 ? 'match group(s)' : 'match(es)'
    return `Showing ${shown.length} ${unit} for "${query}" from offset ${pageOffset} (limit=${pageLimit}).\n`
      + shown.join(ctxLines > 0 ? '\n---\n' : '\n') + (notes ? `\n${notes}` : '') + nextHint
  }
  const limitChars = options.toolResultBudgetChars > 0
    ? Math.max(0, options.toolResultBudgetChars - RESULT_BUDGET_MARGIN_CHARS)
    : Infinity
  const reservedChars = render([], true, [formatSearchSkips({ oversized: 999_999, notText: 999_999, unreadable: 999_999, longLines: 999_999 }), stopNote('')].join('\n')).length

  async function walk(dir) {
    if (hasMore) return
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      skipped.unreadable += 1
      return
    }

    for (const entry of sortDirEntries(entries)) {
      if (hasMore || stoppedAfter) return
      if (isSymbolicLinkEntry(entry)) continue
      const isDir = entry.isDirectory()
      if (entry.name.startsWith('.')) {
        if (!globMatcher?.allowHidden) continue
        if (isDir && !globMatcher.allowHiddenDir(entry.name)) continue
      }

      const fullPath = path.join(dir, entry.name)
      if (shouldIgnore(fullPath, entry.name, isDir)) continue
      if (isDir) {
        await walk(fullPath)
      } else {
        if (extensionFilter) {
          if (!isSearchableFileName(entry.name, extensionFilter)) continue
        } else if (!globMatcher) {
          if (!isSearchableFileName(entry.name, null)) continue
        }
        const relFromSearch = toPosixRel(path.relative(abs, fullPath))
        if (globMatcher && !globMatcher.match(relFromSearch, entry.name)) continue
        const stat = await statIfExists(fs, fullPath)
        if (!stat) continue
        if (stat.size > MAX_TEXT_INSPECTION_BYTES) {
          skipped.oversized += 1
          continue
        }
        const displayPath = formatDisplayPath(projectRoot, fullPath)
        if (Date.now() > deadline) {
          stoppedAfter = displayPath
          return
        }
        const linesPerResult = ctxLines > 0 ? (1 + 2 * ctxLines) : 1
        const maxDisplayChars = Math.min(SEARCH_LINE_MAX_CHARS,
          Math.max(100, Math.floor((limitChars - reservedChars - displayPath.length * 2 - linesPerResult * CUT_LINE_OVERHEAD_CHARS) / linesPerResult)))
        const room = pageOffset + pageLimit + 1 - totalMatchesSeen
        if (normalizedMode !== 'content') {
          let fileMatchCount = 0
          let outcome
          try {
            outcome = await scanFileMatches({
              fs, absPath: fullPath, displayPath, regex, deadline, signal: options.signal, maxDisplayChars,
              onMatch() {
                fileMatchCount += 1
                if (normalizedMode === 'files_with_matches') throw STOP_LINE_SCAN
              },
              onUnsearchedLine() { skipped.longLines += 1 },
            })
          } catch (error) {
            if (error?.code === NOT_TEXT_FILE_CODE) skipped.notText += 1
            else skipped.unreadable += 1
            continue
          }
          if (fileMatchCount > 0) {
            totalMatchesSeen += 1
            if (totalMatchesSeen > pageOffset) {
              if (results.length >= pageLimit) hasMore = true
              else results.push(normalizedMode === 'count' ? `${displayPath}: ${fileMatchCount}` : displayPath)
            }
          }
          if (outcome === 'timeout') stoppedAfter = displayPath
          continue
        }

        if (ctxLines > 0) {
          let scanned
          try {
            scanned = await scanFileMatchesWithContext({
              fs, absPath: fullPath, displayPath, regex, contextLines: ctxLines, deadline, signal: options.signal,
              maxDisplayChars, maxMatches: room,
              onUnsearchedLine() { skipped.longLines += 1 },
            })
          } catch (error) {
            if (error?.code === NOT_TEXT_FILE_CODE) skipped.notText += 1
            else skipped.unreadable += 1
            continue
          }
          for (const group of scanned.groups) {
            totalMatchesSeen += 1
            if (totalMatchesSeen <= pageOffset) continue
            if (results.length >= pageLimit) {
              hasMore = true
              break
            }
            const formatted = [
              `${displayPath}:${group.firstMatchLine}:`,
              ...group.entries.map(([line, isMatch]) => `${isMatch ? '>' : ' '} ${line.number}\t${describeCutLine(line)}`),
            ].join('\n')
            results.push(formatted)
          }
          if (scanned.outcome === 'timeout') stoppedAfter = displayPath
          continue
        }

        const found = []
        let outcome
        try {
          outcome = await scanFileMatches({
            fs,
            absPath: fullPath,
            displayPath,
            regex,
            deadline,
            signal: options.signal,
            maxDisplayChars,
            onMatch(line) {
              found.push(line)
              if (found.length >= room) throw STOP_LINE_SCAN
            },
            onUnsearchedLine() { skipped.longLines += 1 },
          })
        } catch (error) {
          if (error?.code === NOT_TEXT_FILE_CODE) skipped.notText += 1
          else skipped.unreadable += 1
          continue
        }
        for (const line of found) {
          totalMatchesSeen += 1
          if (totalMatchesSeen <= pageOffset) continue
          if (results.length >= pageLimit) {
            hasMore = true
            break
          }
          results.push(`${displayPath}:${line.number}: ${describeCutLine(line, line.display.trim())}`)
        }
        if (outcome === 'timeout') stoppedAfter = displayPath
      }
    }
  }

  await walk(abs)

  const skippedLine = [formatSearchSkips(skipped), stoppedAfter ? stopNote(stoppedAfter) : '']
    .filter(Boolean).join('\n')
  if (results.length === 0) {
    return [
      `No matches found for: ${query}`,
      `Searched: ${describeSearchScope(searchPath, extensionFilter, globPattern, { allowHidden: Boolean(globMatcher?.allowHidden) })}.`,
      skippedLine,
    ].filter(Boolean).join('\n')
  }
  let output = render(results, hasMore, skippedLine)
  while (output.length > limitChars && results.length > 1) {
    results.pop()
    hasMore = true
    output = render(results, hasMore, skippedLine)
  }
  if (output.length > limitChars && results.length === 1 && ctxLines > 0) {
    const groupLines = results[0].split('\n')
    while (output.length > limitChars && groupLines.length > 2) {
      const matchIdx = groupLines.findIndex((line, idx) => idx > 0 && line.startsWith('> '))
      if (matchIdx > 1 && groupLines.length - 1 > matchIdx) {
        groupLines.pop()
      } else if (matchIdx > 1) {
        groupLines.splice(1, 1)
      } else {
        groupLines.pop()
      }
      results[0] = groupLines.join('\n')
      hasMore = true
      output = render(results, hasMore, skippedLine)
    }
    if (output.length > limitChars && Number.isFinite(limitChars)) {
      const overflow = output.length - limitChars + 32
      results[0] = `${results[0].slice(0, Math.max(80, results[0].length - overflow))}\n[context clipped to budget]`
      hasMore = true
      output = render(results, hasMore, skippedLine)
    }
  }
  return output
}
