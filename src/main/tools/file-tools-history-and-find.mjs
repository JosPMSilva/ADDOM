import { isUtf8TextBytes } from '../utils/text-file-bytes.mjs'
import { MAX_TEXT_INSPECTION_BYTES, scanFileRevision } from './file-revision-context.mjs'
import {
  characterSafePrefix, countCharacters, createLineMatcher, createLineRangeCollector, describeCutLine, MATCH_LINE_MAX_BYTES, STOP_LINE_SCAN,
} from './file-line-scan.mjs'
import { fileToolError } from './file-tool-errors.mjs'

export const VIEW_RANGE_MAX_LINES = 501
export const VIEW_RANGE_MAX_OUTPUT_BYTES = 131_072
// Room left in a route's result budget for a note added after the tool returns (an approval wait).
export const RESULT_BUDGET_MARGIN_CHARS = 200
export const GREP_MAX_MATCHES = 100
export const SEARCH_LINE_MAX_CHARS = 2_000
const GREP_TIME_LIMIT_MS = 30_000
// Line numbers in notes are bounded by this when a note's length is reserved ahead.
const MAX_LINE_NUMBER = 999_999_999
// A shown line's prefix and cut note: "> N: " and "[line cut at ...; first match: read_file ...]".
export const CUT_LINE_OVERHEAD_CHARS = 160
const SEARCH_TIMED_OUT = Symbol('search timed out')

export async function runRollbackFile({
  fs,
  path,
  projectRoot,
  filePath,
  revisionId,
  threadId = '',
  turnId = '',
  helpers,
}) {
  const {
    validatePathShape,
    safePath,
    ensureNoSymlinkSegments,
    statIfExists,
    writeFileAtomic,
    maxWriteFileBytes,
    loadArtifactStore,
  } = helpers

  if (!filePath) throw new Error('rollback_file requires a path.')
  validatePathShape(filePath, 'path')
  const normPath = filePath.replace(/\\/g, '/')
  const { listRevisions, getRevisionFor, recordWrite } = await loadArtifactStore()

  if (!revisionId) {
    const revisions = listRevisions(projectRoot, normPath)
    if (!revisions || revisions.length === 0) {
      return `No artifact revisions found for: ${filePath}`
    }
    const lines = [`Revisions for ${filePath} (newest first):`]
    for (const rev of revisions.slice(0, 20)) {
      const date = new Date(rev.created_at).toISOString()
      const size = Number(rev.content_length || 0)
      const note = rev.note ? ` - ${String(rev.note).slice(0, 120)}` : ''
      lines.push(`  rev ${rev.rev} | id: ${rev.id} | ${rev.source} | ${date} | ${size} bytes${note}`)
    }
    if (revisions.length > 20) {
      lines.push(`  ... and ${revisions.length - 20} more revision(s).`)
    }
    return lines.join('\n')
  }

  const revision = getRevisionFor(String(revisionId).trim(), projectRoot, normPath)
  if (!revision) throw new Error(`Artifact revision not found: ${revisionId}`)

  const abs = safePath(projectRoot, filePath)
  await ensureNoSymlinkSegments(projectRoot, filePath, 'rollback')
  let prevContent = null
  const stat = await statIfExists(abs)
  if (!stat) prevContent = ''
  if (stat) {
    if (stat.isDirectory()) throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory for this path.`)
    if (stat.size <= 1_048_576) {
      const raw = await fs.readFile(abs)
      // Unknown (null) rather than a lossy decoding of bytes that are not text.
      prevContent = isUtf8TextBytes(raw) ? raw.toString('utf8') : null
    }
  }

  const nextContent = String(revision.content ?? '')
  const bytes = Buffer.byteLength(nextContent, 'utf8')
  if (bytes > maxWriteFileBytes) {
    throw fileToolError('file_too_large',
      `Refusing oversized rollback_file result (> ${Math.round(maxWriteFileBytes / 1024)} KB): ${filePath}`,
    )
  }
  await fs.mkdir(path.dirname(abs), { recursive: true })
  await ensureNoSymlinkSegments(projectRoot, filePath, 'rollback')
  await writeFileAtomic(abs, nextContent)

  recordWrite({
    project: projectRoot,
    filePath: normPath,
    newContent: nextContent,
    prevContent,
    source: 'ai_write',
    note: `Rolled back to revision ${revisionId} (rev ${revision.rev}).`,
    threadId,
    turnId,
  })

  return {
    message: `File rolled back to revision ${revision.rev}: ${filePath}`,
    prevContent,
  }
}

export async function runFindFiles({
  fs,
  path,
  projectRoot,
  pattern,
  searchDir = '.',
  entryType = 'file',
  limit = 50,
  helpers,
}) {
  const {
    safePath,
    ensureNoSymlinkSegments,
    statIfExists,
    clampInt,
    createPathFilter,
    sortDirEntries,
    isSymbolicLinkEntry,
    wildcardToRegexSource,
    toPosixRel,
    formatDisplayPath,
  } = helpers

  if (!pattern) throw Object.assign(new Error('find_files requires a pattern.'), { code: 'search_pattern_invalid' })
  const abs = safePath(projectRoot, searchDir)
  await ensureNoSymlinkSegments(projectRoot, searchDir, 'find')
  const stat = await statIfExists(abs)
  if (!stat) {
    const error = new Error(`Search directory not found: ${searchDir}`)
    error.code = 'search_directory_not_found'
    throw error
  }
  if (!stat.isDirectory()) throw fileToolError('path_not_directory', `"${searchDir}" is not a directory. Use grep_file or read_file for a file.`)

  const pageLimit = clampInt(limit, 50, 1, 200)
  const shouldIgnore = await createPathFilter(projectRoot, { rootPath: abs })
  const typeFilter = String(entryType || 'file').trim().toLowerCase()
  const results = []

  const hasGlob = /[*?]/.test(pattern)
  let matcher
  if (hasGlob) {
    const regexSrc = wildcardToRegexSource(pattern, { allowSlash: pattern.includes('/') || pattern.includes('**') })
    const regex = new RegExp(`^${regexSrc}$`, 'i')
    matcher = (relPath, baseName) => {
      if (pattern.includes('/') || pattern.includes('**')) return regex.test(relPath)
      return regex.test(baseName)
    }
  } else {
    const lower = pattern.toLowerCase()
    matcher = (_relPath, baseName) => baseName.toLowerCase().includes(lower)
  }

  async function walk(dir) {
    if (results.length >= pageLimit) return
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of sortDirEntries(entries)) {
      if (results.length >= pageLimit) return
      if (isSymbolicLinkEntry(entry)) continue
      const fullPath = path.join(dir, entry.name)
      const isDir = entry.isDirectory()
      if (shouldIgnore(fullPath, entry.name, isDir)) continue
      const relPath = toPosixRel(path.relative(abs, fullPath))

      const matchesType = typeFilter === 'any'
        || (typeFilter === 'file' && !isDir)
        || (typeFilter === 'directory' && isDir)

      if (matchesType && matcher(relPath, entry.name)) {
        const displayPath = typeof formatDisplayPath === 'function'
          ? formatDisplayPath(projectRoot, fullPath)
          : toPosixRel(path.relative(projectRoot, fullPath))
        results.push(`${isDir ? '[dir]' : '[file]'} ${displayPath}`)
      }

      if (isDir) await walk(fullPath)
    }
  }

  await walk(abs)

  if (results.length === 0) {
    // A miss says what was searched and how the pattern matched, as search_code's does: by default only files
    // are listed, and a glob must match a whole name.
    const where = !searchDir || searchDir === '.' ? 'the project' : `"${searchDir}"`
    const what = typeFilter === 'directory' ? 'folders' : typeFilter === 'any' ? 'files and folders'
      : 'files only (type "directory" or "any" lists folders)'
    const how = !hasGlob ? 'names that contain it'
      : pattern.includes('/') || pattern.includes('**') ? 'whole paths below that folder' : 'whole names'
    return `No matches found for pattern: ${pattern}\nSearched ${what} in ${where}, matching ${how}, in any case; ignored paths are skipped.`
  }
  const limitHint = results.length >= pageLimit
    ? ' (limit reached - refine your pattern or search a subdirectory)'
    : ''
  return `Found ${results.length} result(s) matching "${pattern}"${limitHint}:\n${results.join('\n')}`
}

export async function runViewFileRange({
  fs,
  projectRoot,
  filePath,
  startLineInput,
  endLineInput,
  startColumnInput,
  defaultedEnd = false,
  extraNote = '',
  budgetChars = 0,
  signal,
  onRead = () => {},
  helpers,
}) {
  const {
    safePath,
    ensureNoSymlinkSegments,
    statIfExists,
  } = helpers

  const abs = safePath(projectRoot, filePath)
  await ensureNoSymlinkSegments(projectRoot, filePath, 'view')
  const stat = await statIfExists(abs)
  if (!stat) throw fileToolError('file_not_found', `File not found: ${filePath}`)
  if (stat.isDirectory()) throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory for this path.`)
  if (stat.size > MAX_TEXT_INSPECTION_BYTES) throw fileToolError('file_too_large', `File too large to read (> ${MAX_TEXT_INSPECTION_BYTES / 1_048_576} MB): ${filePath}`)

  const startLine = Math.max(1, Math.round(Number(startLineInput) || 1))
  const startColumn = Math.max(1, Math.round(Number(startColumnInput) || 1))
  const requestedEnd = Math.max(startLine, Math.round(Number(endLineInput) || startLine))
  const lastWanted = Math.min(startLine + VIEW_RANGE_MAX_LINES - 1, requestedEnd)
  // A file rewritten during the scan is scanned once more; a file that keeps changing (a live log)
  // is shown with a note and no recorded revision.
  let view
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const collector = createLineRangeCollector({ startLine, lastWanted, startColumn, maxBytes: VIEW_RANGE_MAX_OUTPUT_BYTES })
    const handle = await fs.open(abs, 'r')
    try {
      const scan = await scanFileRevision(handle, { displayPath: filePath, toolName: 'read_file', signal, onChunk: collector.push })
      view = { ...collector.finish(), scan }
    } finally {
      await handle.close()
    }
    if (!view.scan.changed) break
  }
  const { lines, totalLines, scan } = view
  const changedNote = scan.changed
    ? '[The file changed while it was read, so this view may be inconsistent and no revision was recorded. Read it again before editing it.]'
    : ''
  if (lines.length === 0) {
    if (!scan.changed) onRead(abs, { ...scan, fullFile: false })
    return [`${filePath} has ${totalLines} line(s); start_line ${startLine} is past the end.`, changedNote].filter(Boolean).join('\n')
  }
  if (lines[0].columnPastEnd) {
    if (!scan.changed) onRead(abs, { ...scan, fullFile: false })
    return [`${filePath} line ${startLine} has ${lines[0].characters} character(s); start_column ${startColumn} is past its end.`, changedNote]
      .filter(Boolean).join('\n')
  }
  // The route's result budget keeps a margin for a note added after the tool returns (an approval wait).
  const limitChars = budgetChars > 0 ? Math.max(0, budgetChars - RESULT_BUDGET_MARGIN_CHARS) : VIEW_RANGE_MAX_OUTPUT_BYTES
  const formatted = formatRangeView({ filePath, lines, totalLines, startLine, startColumn, requestedEnd, defaultedEnd, extraNote, limitChars, changedNote })
  if (!scan.changed) {
    onRead(abs, {
      ...scan,
      fullFile: startLine === 1 && startColumn === 1 && formatted.endLine >= totalLines && !formatted.cutShort,
    })
  }
  return formatted.text
}

// The range a ranged read_file result shows, read back from the header formatRangeView writes. Lines
// are 1-based and inclusive; a first line cut by the budget counts as not read (its note names the
// next column). Used to track files read in part across a compaction (turn-read-progress.mjs).
export function parseRangeViewHeader(text = '') {
  const value = String(text || '')
  const allLines = value.split('\n')
  const match = allLines[0]
    .match(/^(.+) \(lines (\d+)-(\d+) of (\d+)(?:, line \d+ from column \d+)?\)$/)
  if (!match) return null
  const [, path, start, end, total] = match
  // Inspect only trailing bracketed footer lines (never file content lines).
  const tailLines = []
  for (let i = allLines.length - 1; i >= 1 && tailLines.length < 4; i -= 1) {
    const line = allLines[i].trim()
    if (!line) continue
    if (!line.startsWith('[') || !line.endsWith(']')) break
    tailLines.push(line)
  }
  const lineCut = tailLines.some(line => /^\[Line \d+ continues: start_line=\d+ start_column=\d+\./.test(line))
  const stoppedShort = lineCut || tailLines.some(line =>
    /^\[(?:Stopped at line \d+:|Showing lines \d+-\d+ of \d+\. Continue with start_line=\d+\.)/.test(line),
  )
  return { path, startLine: Number(start), endLine: Number(end) - (lineCut ? 1 : 0), totalLines: Number(total), cutShort: stoppedShort }
}

// Fits the whole view, header and notes included, within limitChars, so the result budget never cuts
// it. Whole lines are shown; only the first line may be cut, and its note names the next column.
function formatRangeView({ filePath, lines, totalLines, startLine, startColumn, requestedEnd, defaultedEnd = false, extraNote = '', limitChars, changedNote }) {
  const startLineCharacters = lines[0].characters
  const header = end => `${filePath} (lines ${startLine}-${end} of ${totalLines}${startColumn > 1 ? `, line ${startLine} from column ${startColumn}` : ''})`
  const stopNote = end => `[Stopped at line ${end}: a range returns at most ${VIEW_RANGE_MAX_LINES} lines and ${limitChars} characters here. Continue with start_line=${end + 1}.]`
  const defaultRangeNote = end => `[Showing lines ${startLine}-${end} of ${totalLines}. Continue with start_line=${end + 1}.]`
  const continueNote = column => `[Line ${startLine} continues: start_line=${startLine} start_column=${column}. The line has ${startLineCharacters} characters.]`
  // Every number in a note is at most the one used here, so the reserve covers the note actually sent.
  const reserve = header(lines.at(-1).number).length + 1
    + Math.max(stopNote(totalLines).length, defaultRangeNote(totalLines).length, continueNote(startLineCharacters + 1).length)
    + (extraNote ? extraNote.length + 1 : 0)
    + (changedNote ? changedNote.length + 1 : 0)
  const room = limitChars - reserve
  const shown = []
  let used = 0
  let column = 0
  for (const [index, line] of lines.entries()) {
    const prefix = `\n${line.number}\t`
    const text = line.bytes.toString('utf8')
    if (!line.truncated && used + prefix.length + text.length <= room) {
      shown.push(prefix + text)
      used += prefix.length + text.length
      continue
    }
    if (index > 0) break
    const part = characterSafePrefix(text, Math.max(1, room - prefix.length))
    shown.push(prefix + part)
    column = startColumn + countCharacters(part)
    break
  }
  const endLine = startLine + shown.length - 1
  const notes = []
  let cutShort = false
  if (column) {
    notes.push(continueNote(column))
    cutShort = true
  } else if (endLine < Math.min(requestedEnd, totalLines)) {
    notes.push(stopNote(endLine))
    cutShort = true
  } else if (defaultedEnd && endLine < totalLines) {
    notes.push(defaultRangeNote(endLine))
    cutShort = true
  }
  if (extraNote) notes.push(extraNote)
  if (changedNote) notes.push(changedNote)
  return {
    text: [header(endLine) + shown.join(''), ...notes].join('\n'),
    endLine,
    cutShort,
  }
}

export async function runGrepFile({
  fs,
  projectRoot,
  filePath,
  pattern,
  literal = false,
  contextLines = 0,
  budgetChars = 0,
  signal,
  helpers,
}) {
  const {
    safePath,
    ensureNoSymlinkSegments,
    statIfExists,
    clampInt,
    buildSafeSearchRegex,
  } = helpers

  const abs = safePath(projectRoot, filePath)
  await ensureNoSymlinkSegments(projectRoot, filePath, 'grep')
  const stat = await statIfExists(abs)
  if (!stat) throw fileToolError('file_not_found', `File not found: ${filePath}`)
  if (stat.isDirectory()) throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory, or search_code with this path.`)
  if (stat.size > MAX_TEXT_INSPECTION_BYTES) throw fileToolError('file_too_large', `File too large to search (> ${MAX_TEXT_INSPECTION_BYTES / 1_048_576} MB): ${filePath}`)
  if (!pattern) throw new Error('grep_file requires a pattern.')

  const ctx = clampInt(contextLines, 0, 0, 15)
  const regex = buildSafeSearchRegex(pattern, 'pattern', { literal })
  const deadline = Date.now() + GREP_TIME_LIMIT_MS
  const header = count => `${count} match(es) for "${pattern}" in ${filePath}:`
  const stopNote = (stop, count) => (stop.reason === 'context'
    ? `[Stopped at line ${stop.line} to fit the result limit; later lines were not searched. Narrow the pattern, or read on with read_file start_line=${stop.line}.]`
    : `[Stopped at ${count} ${count === 1 ? 'match' : 'matches'}${stop.reason === 'fit' ? ' to fit the result limit' : ''}; more follow from line ${stop.line}. Narrow the pattern, or read on with read_file start_line=${stop.line}.]`)
  const timeoutNote = lineNumber => `[Search stopped after ${GREP_TIME_LIMIT_MS / 1000} s at line ${lineNumber}; later lines were not searched. Narrow the pattern.]`
  const longLineNote = (count, first) => `[${count} ${count === 1 ? 'line' : 'lines'} over ${MATCH_LINE_MAX_BYTES / 1_048_576} MB not searched, `
    + `the first at line ${first}; read ${count === 1 ? 'it' : 'them'} with read_file start_line=${first}.]`
  // As for range reads, the whole result fits the route's budget, so the budget never cuts it.
  // Every number in a note is at most the one used here, so the reserve covers the note sent.
  const limitChars = budgetChars > 0 ? Math.max(0, budgetChars - RESULT_BUDGET_MARGIN_CHARS) : Infinity
  const room = limitChars - header(GREP_MAX_MATCHES).length - 1 - Math.max(
    stopNote({ reason: 'context', line: MAX_LINE_NUMBER }, GREP_MAX_MATCHES).length,
    stopNote({ reason: 'fit', line: MAX_LINE_NUMBER }, GREP_MAX_MATCHES).length,
    timeoutNote(MAX_LINE_NUMBER).length,
  ) - longLineNote(MAX_LINE_NUMBER, MAX_LINE_NUMBER).length - 1
  // A single match line, with its prefix and cut note, always fits.
  const maxDisplayChars = Math.min(SEARCH_LINE_MAX_CHARS, Math.max(100, room - CUT_LINE_OVERHEAD_CHARS))
  const output = []
  const before = []
  let used = 0
  let matches = 0
  let lastShown = 0
  let afterLeft = 0
  let stop = null
  let timedOut = false
  const longLines = { count: 0, first: 0 }
  // Shows the lines as one block when it fits (or when forced), else nothing.
  const show = (entries, force = false) => {
    const texts = []
    let last = lastShown
    for (const [line, isMatch] of entries) {
      if (last && line.number > last + 1) texts.push('---')
      texts.push(`${isMatch ? '>' : ' '} ${line.number}\t${describeCutLine(line)}`)
      last = line.number
    }
    const cost = texts.reduce((sum, text) => sum + text.length + 1, 0)
    if (!force && used + cost > room) return false
    output.push(...texts)
    used += cost
    lastShown = last
    return true
  }
  // Lines stream through; only the context lines before the next match are held.
  const matcher = createLineMatcher({
    regex,
    maxDisplayChars,
    onLine(line) {
      if (line.unsearched) {
        longLines.count += 1
        longLines.first ||= line.number
      }
      if (line.matchColumn) {
        if (matches === GREP_MAX_MATCHES) {
          stop = { reason: 'cap', line: line.number }
          throw STOP_LINE_SCAN
        }
        const held = before.splice(0).map(entry => [entry, false])
        // The first match is shown even without its leading context.
        if (!show([...held, [line, true]]) && !(matches === 0 && show([[line, true]], true))) {
          stop = { reason: 'fit', line: line.number }
          throw STOP_LINE_SCAN
        }
        matches += 1
        afterLeft = ctx
      } else if (afterLeft > 0) {
        if (!show([[line, false]])) {
          stop = { reason: 'context', line: line.number }
          throw STOP_LINE_SCAN
        }
        afterLeft -= 1
      } else if (ctx > 0) {
        before.push(line)
        if (before.length > ctx) before.shift()
      }
    },
  })
  const handle = await fs.open(abs, 'r')
  try {
    await scanFileRevision(handle, {
      displayPath: filePath,
      toolName: 'grep_file',
      signal,
      hash: false,
      onChunk(chunk) {
        if (Date.now() > deadline) {
          timedOut = true
          throw STOP_LINE_SCAN
        }
        matcher.push(chunk)
      },
    })
    matcher.finish()
  } catch (error) {
    if (error !== STOP_LINE_SCAN) throw error
  } finally {
    await handle.close()
  }

  const notes = []
  if (stop) notes.push(stopNote(stop, matches))
  if (timedOut) notes.push(timeoutNote(matcher.lineNumber))
  // A line too long to match whole is named, so a missing match is never reported as absence.
  if (longLines.count) notes.push(longLineNote(longLines.count, longLines.first))
  // Text such as "fn(a)" or "a+b" does not match itself as a regular expression, so a miss says how the pattern
  // was read. A dot is left out: it still matches a dot.
  if (matches === 0 && !literal && /[\\^$*+?()[\]{}|]/.test(pattern)) {
    notes.push('The pattern was read as a regular expression; set literal=true to match it as plain text.')
  }
  if (matches === 0) return [`No matches for "${pattern}" in ${filePath}`, ...notes].join('\n')
  return [header(matches), ...output, ...notes].join('\n')
}

// Streams one file for search_code and calls onMatch for each matching line, cut for display like
// grep_file, and onUnsearchedLine for each line too long to match whole. onMatch may throw
// STOP_LINE_SCAN once the page is full. Returns 'stopped', 'timeout' (the deadline passed mid-file)
// or ''. A file that is not UTF-8 text throws file_not_text.
export async function scanFileMatches({ fs, absPath, displayPath, regex, deadline, signal, maxDisplayChars = SEARCH_LINE_MAX_CHARS, onMatch,
  onUnsearchedLine = () => {} }) {
  const matcher = createLineMatcher({
    regex,
    maxDisplayChars,
    onLine(line) {
      if (line.unsearched) onUnsearchedLine(line)
      else if (line.matchColumn) onMatch(line)
    },
  })
  const handle = await fs.open(absPath, 'r')
  try {
    await scanFileRevision(handle, {
      displayPath,
      toolName: 'search_code',
      signal,
      hash: false,
      onChunk(chunk) {
        if (Date.now() > deadline) throw SEARCH_TIMED_OUT
        matcher.push(chunk)
      },
    })
    matcher.finish()
    return ''
  } catch (error) {
    if (error === STOP_LINE_SCAN) return 'stopped'
    if (error === SEARCH_TIMED_OUT) return 'timeout'
    throw error
  } finally {
    await handle.close()
  }
}

const MAX_CONTEXT_GROUP_LINES = 80

// Streams one file for search_code with surrounding context lines (contextLines > 0).
// Returns { groups, outcome }, where each group has { firstMatchLine, lastLine, matchCount, entries }.
export async function scanFileMatchesWithContext({
  fs,
  absPath,
  displayPath,
  regex,
  contextLines = 0,
  deadline,
  signal,
  maxDisplayChars = SEARCH_LINE_MAX_CHARS,
  maxMatches = Infinity,
  onUnsearchedLine = () => {},
}) {
  const ctx = Math.max(0, Math.min(15, Math.floor(Number(contextLines) || 0)))
  const groups = []
  const before = []
  let activeGroup = null
  let afterLeft = 0
  let lastBreakLine = 0
  const pushBefore = (line) => {
    if (ctx <= 0) return
    before.push(line)
    if (before.length > ctx) before.shift()
  }
  const matcher = createLineMatcher({
    regex,
    maxDisplayChars,
    onLine(line) {
      if (line.unsearched) {
        activeGroup = null
        afterLeft = 0
        before.length = 0
        lastBreakLine = line.number
        onUnsearchedLine(line)
        return
      }
      if (line.matchColumn) {
        const held = before.splice(0)
        const lastGroup = groups.length > 0 ? groups[groups.length - 1] : null
        const firstNewLine = held.length > 0 ? held[0].number : line.number
        const canMerge = Boolean(
          lastGroup
          && lastGroup.lastLine > lastBreakLine
          && firstNewLine <= lastGroup.lastLine + 1
          && lastGroup.entries.length + 1 <= MAX_CONTEXT_GROUP_LINES,
        )
        if (canMerge) {
          for (const entry of held) {
            if (entry.number > lastGroup.lastLine && lastGroup.entries.length + 1 < MAX_CONTEXT_GROUP_LINES) {
              lastGroup.entries.push([entry, false])
              lastGroup.lastLine = entry.number
            }
          }
          lastGroup.entries.push([line, true])
          lastGroup.lastLine = line.number
          lastGroup.matchCount += 1
          activeGroup = lastGroup
          afterLeft = ctx
          return
        }
        if (groups.length >= maxMatches) throw STOP_LINE_SCAN
        const minLine = lastGroup && lastGroup.lastLine > lastBreakLine ? lastGroup.lastLine : 0
        const filteredHeld = held.filter(entry => entry.number > minLine).map(entry => [entry, false])
        activeGroup = {
          firstMatchLine: line.number,
          lastLine: line.number,
          matchCount: 1,
          entries: [...filteredHeld, [line, true]],
        }
        groups.push(activeGroup)
        afterLeft = ctx
        return
      }
      if (afterLeft > 0 && activeGroup) {
        if (activeGroup.entries.length < MAX_CONTEXT_GROUP_LINES) {
          activeGroup.entries.push([line, false])
          activeGroup.lastLine = line.number
          afterLeft -= 1
          if (afterLeft === 0) activeGroup = null
        } else {
          activeGroup = null
          afterLeft = 0
        }
      }
      pushBefore(line)
    },
  })
  const handle = await fs.open(absPath, 'r')
  try {
    await scanFileRevision(handle, {
      displayPath,
      toolName: 'search_code',
      signal,
      hash: false,
      onChunk(chunk) {
        if (Date.now() > deadline) throw SEARCH_TIMED_OUT
        matcher.push(chunk)
      },
    })
    matcher.finish()
    return { groups, outcome: '' }
  } catch (error) {
    if (error === STOP_LINE_SCAN) return { groups, outcome: 'stopped' }
    if (error === SEARCH_TIMED_OUT) return { groups, outcome: 'timeout' }
    throw error
  } finally {
    await handle.close()
  }
}
