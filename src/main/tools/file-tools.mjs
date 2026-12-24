import { resolveExactFileEdit } from './file-exact-edit.mjs'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import {
  RESULT_BUDGET_MARGIN_CHARS,
  runFindFiles,
  runGrepFile,
  runRollbackFile,
  runViewFileRange,
  VIEW_RANGE_MAX_LINES,
} from './file-tools-history-and-find.mjs'
import { runSearchCode } from './file-tools-search.mjs'
import {
  formatFileOutline,
  locateAnchorBlockRange,
  locateSymbolRange,
} from './file-outline.mjs'
import {
  clampInt,
  ensureNoSymlinkSegments,
  ensureNotSymlink,
  formatDisplayPath,
  isSymbolicLinkEntry,
  resolveToolPath,
  sortDirEntries,
  statIfExists,
  toPosixRel,
  validatePathShape,
  validateWritablePath,
  writeFileAtomic,
  lstatIfExists,
} from './file-tools-path-utils.mjs'
import {
  buildSafeSearchRegex,
  createPathFilter,
  wildcardToRegexSource,
} from './file-tools-search-utils.mjs'
import { pdfTextPages } from '../attachments/pdf-text.mjs'
import {
  isCapabilityCatalogVirtualPath,
  readCapabilityCatalogVirtualFile,
} from './capability-catalog-virtual-fs.mjs'
import { recordDevCapabilityCatalogOperation } from '../chat/dev-tool-surface-diagnostics.mjs'
import { matchLineEndings } from './line-endings.mjs'
import { assertDiskInspection, assertFileInspection, MAX_TEXT_INSPECTION_BYTES, moveFileRevision, recordFileInspection, recordFileRevision } from './file-revision-context.mjs'
import { assertUtf8TextBytes, isUtf8TextBytes } from '../utils/text-file-bytes.mjs'
import { createHash } from 'node:crypto'
import { decodeImage, MAX_TOOL_IMAGE_BYTES } from '../attachments/request-image-limits.mjs'
import { fileToolError } from './file-tool-errors.mjs'
import { renameWithRetryAsync } from './rename-with-retry.mjs'

function recordReadSource(options, projectRoot, absolutePath, { sha256, sizeBytes }) {
  options.onExecutionFact?.({ version: 1, type: 'source_archive', payload: {
    kind: 'project_file', path: path.relative(projectRoot, absolutePath).replace(/\\/g, '/'),
    contentHash: sha256, sizeBytes,
  } })
}

export const MAX_WRITE_FILE_BYTES = 1_048_576
const MAX_LIST_DIRECTORY_DEPTH = 6
const MAX_LIST_DIRECTORY_LIMIT = 500
const DEFAULT_LIST_DIRECTORY_LIMIT = 200

const TEXT_CHECK_HEAD_BYTES = 65_536

// History keeps null (unknown) rather than a lossy decoding that a rollback would write back.
function textOrNull(bytes) {
  return isUtf8TextBytes(bytes) ? bytes.toString('utf8') : null
}

// Whole file up to the text-content limit; beyond it, only a leading chunk for the text check.
async function readTextCheckBytes(abs, size) {
  if (size <= 1_048_576) return { bytes: await fs.readFile(abs), truncated: false }
  const handle = await fs.open(abs, 'r')
  try {
    const buffer = Buffer.alloc(TEXT_CHECK_HEAD_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    return { bytes: buffer.subarray(0, bytesRead), truncated: true }
  } finally {
    await handle.close()
  }
}

/**
 * file_outline - return structural symbols (functions, classes, types, headings) and line ranges.
 */
export async function fileOutline(projectRoot, { path: filePath, exported_only = false, symbol = '' } = {}, options = {}) {
  const maxChars = options.toolResultBudgetChars > 0
    ? Math.max(800, options.toolResultBudgetChars - RESULT_BUDGET_MARGIN_CHARS)
    : 16_000
  if (isCapabilityCatalogVirtualPath(filePath)) {
    const text = await readCapabilityCatalogVirtualFile({ path: filePath, projectRoot })
    recordDevCapabilityCatalogOperation(options?.errorDiagnostics, { operation: 'read', path: filePath })
    return formatFileOutline(text, filePath, { exportedOnly: exported_only === true, symbol: String(symbol || ''), maxChars })
  }
  const abs = resolveToolPath(projectRoot, filePath, options)
  await ensureNoSymlinkSegments(fs, projectRoot, filePath, 'read', options)
  const stat = await statIfExists(fs, abs)
  if (!stat) throw fileToolError('file_not_found', `File not found: ${filePath}`)
  if (stat.isDirectory()) throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory for this path.`)
  if (stat.size > 1_048_576) {
    throw fileToolError('file_too_large', `File too large to outline (> 1 MB): ${filePath}. Use grep_file or read_file with start_line/end_line.`)
  }
  const raw = await fs.readFile(abs)
  assertUtf8TextBytes(raw, filePath, 'file_outline')
  if (raw.length === 0) return `[${filePath} is empty (0 bytes).]`
  return formatFileOutline(raw.toString('utf8'), filePath, { exportedOnly: exported_only === true, symbol: String(symbol || ''), maxChars })
}

function sliceVirtualFileText(text, filePath, { start_line, end_line, symbol, anchor_line, start_column }) {
  const value = String(text ?? '')
  if (value.length === 0) return `[${filePath} is empty (0 bytes).]`
  const allLines = value.replace(/\r\n?/g, '\n').split('\n')
  if (allLines.length > 1 && allLines[allLines.length - 1] === '') allLines.pop()
  const totalLines = allLines.length
  const col = Math.max(1, Math.round(Number(start_column) || 1))
  const renderSlice = (start, requestedEnd, { defaultedEnd = false, extraNote = '' } = {}) => {
    const clampedStart = Math.max(1, Math.round(Number(start) || 1))
    if (clampedStart > totalLines) {
      return `${filePath} has ${totalLines} line(s); start_line ${clampedStart} is past the end.`
    }
    const clampedEnd = Math.min(totalLines, clampedStart + VIEW_RANGE_MAX_LINES - 1, Math.max(clampedStart, Math.round(Number(requestedEnd) || clampedStart)))
    const header = `${filePath} (lines ${clampedStart}-${clampedEnd} of ${totalLines}${col > 1 ? `, line ${clampedStart} from column ${col}` : ''})`
    const body = []
    for (let i = clampedStart; i <= clampedEnd; i += 1) {
      const lineText = i === clampedStart && col > 1 ? [...allLines[i - 1]].slice(col - 1).join('') : allLines[i - 1]
      body.push(`${i}\t${lineText}`)
    }
    const notes = []
    if (clampedEnd < Math.min(Math.max(clampedStart, Math.round(Number(requestedEnd) || clampedStart)), totalLines)) {
      notes.push(`[Stopped at line ${clampedEnd}: a range returns at most ${VIEW_RANGE_MAX_LINES} lines here. Continue with start_line=${clampedEnd + 1}.]`)
    } else if (defaultedEnd && clampedEnd < totalLines) {
      notes.push(`[Showing lines ${clampedStart}-${clampedEnd} of ${totalLines}. Continue with start_line=${clampedEnd + 1}.]`)
    }
    if (extraNote) notes.push(extraNote)
    return [header, ...body, ...notes].join('\n')
  }
  const trimmedSymbol = typeof symbol === 'string' ? symbol.trim() : ''
  if (trimmedSymbol) {
    const located = locateSymbolRange(value, filePath, trimmedSymbol)
    if (!located.found) {
      const candidates = located.matches.map(m => `  - L${m.startLine}-${m.endLine} ${m.qualifiedName} (${m.kind})`).join('\n')
      const hint = candidates ? `\nCandidates:\n${candidates}\nCall file_outline or read_file with an exact symbol or start_line/end_line.` : '\nUse file_outline or grep_file to inspect this file.'
      throw fileToolError(located.ambiguous ? 'symbol_ambiguous' : 'symbol_not_found', `${located.reason}${hint}`)
    }
    return renderSlice(located.startLine, located.endLine)
  }
  if (anchor_line != null) {
    const block = locateAnchorBlockRange(value, filePath, anchor_line)
    if (block.pastEnd) {
      return `${filePath} has ${block.totalLines} line(s); anchor_line ${block.requestedLine} is past the end.`
    }
    const windowNote = block.windowed && block.symbol
      ? `[Windowed around line ${block.targetLine} inside ${block.symbol.qualifiedName} (lines ${block.symbol.docStartLine || block.symbol.startLine}-${block.symbol.endLine} of ${block.totalLines}). Use read_file with start_line/end_line or symbol="${block.symbol.qualifiedName}" for more.]`
      : ''
    return renderSlice(block.startLine, block.endLine, { extraNote: windowNote })
  }
  const resolvedStart = Math.max(1, Math.round(Number(start_line) || 1))
  const defaultedEnd = end_line == null
  const resolvedEnd = !defaultedEnd ? Math.max(resolvedStart, Math.round(Number(end_line) || resolvedStart)) : resolvedStart + 249
  return renderSlice(resolvedStart, resolvedEnd, { defaultedEnd })
}

const IMAGE_FORMATS = new Map([['.png', 'png'], ['.jpg', 'jpeg'], ['.jpeg', 'jpeg'], ['.gif', 'gif'], ['.webp', 'webp']])

async function readProjectImage(abs, filePath, stat, format, options) {
  if (!stat.isFile()) throw fileToolError('invalid_path', 'Only regular image files can be viewed.')
  if (!options.supportsVision) return 'This model cannot view images.'
  const tooLarge = () => fileToolError('file_too_large', `Image exceeds the ${MAX_TOOL_IMAGE_BYTES} byte tool limit: ${filePath}. Use a smaller image.`)
  if (stat.size > MAX_TOOL_IMAGE_BYTES) throw tooLarge()
  const bytes = await fs.readFile(abs, { signal: options.signal })
  if (bytes.length > MAX_TOOL_IMAGE_BYTES) throw tooLarge()
  try {
    await decodeImage({ image: bytes }, format)
  } catch {
    throw fileToolError('invalid_input', `Invalid or corrupt image, or format does not match the extension: ${filePath}.`)
  }
  return { result: `Read image "${filePath}".`, fileName: filePath,
    toolResultMedia: { type: 'image', data: bytes.toString('base64'), mediaType: 'image/' + format } }
}

const MAX_PDF_BYTES = 50 * 1024 * 1024

async function readProjectPdf(abs, filePath, stat, options) {
  if (stat.size > MAX_PDF_BYTES) throw fileToolError('file_too_large', `PDF too large to read (> 50 MB): ${filePath}.`)
  const pages = await pdfTextPages(await fs.readFile(abs, { signal: options.signal }), options.signal)
    .catch((error) => { options.signal?.throwIfAborted(); throw fileToolError('invalid_input', `${filePath}: ${error.message}`) })
  const empty = pages.flatMap((text, index) => (text ? [] : [index + 1]))
  const note = empty.length ? `[No text on page ${empty.slice(0, 40).join(', ')}: a scan or a drawing. Open the PDF in the browser to see it.]` : ''
  return { text: pages.map((text, index) => `=== Page ${index + 1} of ${pages.length} ===\n${text}`).join('\n'), note }
}

/**
 * read_file - read a file whole or by targeted line range, symbol name, or enclosing anchor line.
 * Falls back to a staged (not yet written) artifact revision when the file is missing on disk.
 */
export async function readFile(projectRoot, {
  path: filePath,
  start_line = null,
  end_line = null,
  symbol = '',
  anchor_line = null,
  start_column = null,
}, options = {}) {
  const hasExplicitLineBounds = start_line != null || end_line != null
  const hasRange = hasExplicitLineBounds || start_column != null
  let trimmedSymbol = typeof symbol === 'string' ? symbol.trim() : ''
  let effectiveAnchor = anchor_line

  if (start_line != null && end_line != null) {
    const parsedStart = Math.round(Number(start_line))
    const parsedEnd = Math.round(Number(end_line))
    if (Number.isFinite(parsedStart) && Number.isFinite(parsedEnd) && parsedEnd < parsedStart) {
      throw fileToolError('invalid_input', 'end_line must be >= start_line.')
    }
  }
  // OpenAI strict tools send every field, so models fill the read modes they did not mean to use.
  // One fixed order settles it instead of a refusal: start_line/end_line, then symbol, then
  // anchor_line. The result names what was set aside.
  const ignored = []
  if (hasExplicitLineBounds) {
    if (trimmedSymbol) ignored.push('symbol')
    if (effectiveAnchor != null) ignored.push('anchor_line')
    trimmedSymbol = ''
    effectiveAnchor = null
  } else if (trimmedSymbol && effectiveAnchor != null) {
    ignored.push('anchor_line')
    effectiveAnchor = null
  }
  const hasSymbol = trimmedSymbol.length > 0
  const hasAnchor = effectiveAnchor != null
  const ignoredNote = ignored.length
    ? `[Ignored ${ignored.join(' and ')}: read_file uses one mode per call (start_line/end_line, then symbol, then anchor_line). Send null for the fields you do not use.]`
    : ''
  if (ignoredNote) options = { ...options, extraNote: ignoredNote }

  if (isCapabilityCatalogVirtualPath(filePath)) {
    const result = await readCapabilityCatalogVirtualFile({ path: filePath, projectRoot })
    recordDevCapabilityCatalogOperation(options?.errorDiagnostics, {
      operation: 'read',
      path: filePath,
    })
    if (hasSymbol || hasAnchor || hasRange) {
      return sliceVirtualFileText(result, filePath, { start_line, end_line, symbol: trimmedSymbol, anchor_line: effectiveAnchor, start_column })
    }
    return result
  }

  const format = IMAGE_FORMATS.get(path.extname(filePath).toLowerCase())
  if (format) {
    // Project images stay inside the project even on a turn approved for host text reads.
    const abs = resolveToolPath(projectRoot, filePath, {})
    await ensureNoSymlinkSegments(fs, projectRoot, filePath, 'read', {})
    const stat = await statIfExists(fs, abs)
    if (!stat) {
      recordFileInspection(options.fileRevisionContext, abs, null)
      throw fileToolError('file_not_found', `File not found: ${filePath}`)
    }
    if (stat.isDirectory()) throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory for this path.`)
    return readProjectImage(abs, toPosixRel(path.relative(projectRoot, abs)), stat, format, options)
  }

  if (path.extname(filePath).toLowerCase() === '.pdf') {
    const abs = resolveToolPath(projectRoot, filePath, options)
    await ensureNoSymlinkSegments(fs, projectRoot, filePath, 'read', options)
    const stat = await statIfExists(fs, abs)
    if (!stat) throw fileToolError('file_not_found', `File not found: ${filePath}`)
    if (!stat.isFile()) throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory for this path.`)
    const { text, note } = await readProjectPdf(abs, filePath, stat, options)
    const slice = sliceVirtualFileText(text, filePath, { start_line, end_line, start_column })
    return [slice, note, options.extraNote].filter(Boolean).join('\n')
  }

  if (hasSymbol || hasAnchor) {
    const abs = resolveToolPath(projectRoot, filePath, options)
    await ensureNoSymlinkSegments(fs, projectRoot, filePath, 'read', options)
    const stat = await statIfExists(fs, abs)
    if (!stat) {
      recordFileInspection(options.fileRevisionContext, abs, null)
      throw fileToolError('file_not_found', `File not found: ${filePath}`)
    }
    if (stat.isDirectory()) throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory for this path.`)
    if (stat.size > 1_048_576) {
      throw fileToolError('file_too_large', `File too large for symbol/anchor lookup (> 1 MB): ${filePath}. Use start_line and end_line instead.`)
    }
    const raw = await fs.readFile(abs)
    assertUtf8TextBytes(raw, filePath, 'read_file')
    if (raw.length === 0) {
      recordFileInspection(options.fileRevisionContext, abs, raw)
      recordReadSource(options, projectRoot, abs, { sha256: createHash('sha256').update(raw).digest('hex'), sizeBytes: 0 })
      return `[${filePath} is empty (0 bytes).]`
    }
    const text = raw.toString('utf8')
    if (hasSymbol) {
      const located = locateSymbolRange(text, filePath, trimmedSymbol)
      if (!located.found) {
        const candidates = located.matches.map(m => `  - L${m.startLine}-${m.endLine} ${m.qualifiedName} (${m.kind})`).join('\n')
        const hint = candidates ? `\nCandidates:\n${candidates}\nCall file_outline or read_file with an exact symbol or start_line/end_line.` : '\nUse file_outline or grep_file to inspect this file.'
        throw fileToolError(located.ambiguous ? 'symbol_ambiguous' : 'symbol_not_found', `${located.reason}${hint}`)
      }
      return readFileRange(projectRoot, {
        path: filePath,
        start_line: located.startLine,
        end_line: located.endLine,
        ...(start_column != null ? { start_column } : {}),
      }, options)
    }
    const block = locateAnchorBlockRange(text, filePath, effectiveAnchor)
    if (block.pastEnd) {
      recordFileInspection(options.fileRevisionContext, abs, raw, { scope: 'partial' })
      return `${filePath} has ${block.totalLines} line(s); anchor_line ${block.requestedLine} is past the end.`
    }
    const windowNote = block.windowed && block.symbol
      ? `[Windowed around line ${block.targetLine} inside ${block.symbol.qualifiedName} (lines ${block.symbol.docStartLine || block.symbol.startLine}-${block.symbol.endLine} of ${block.totalLines}). Use read_file with start_line/end_line or symbol="${block.symbol.qualifiedName}" for more.]`
      : ''
    return readFileRange(projectRoot, {
      path: filePath,
      start_line: block.startLine,
      end_line: block.endLine,
      ...(start_column != null ? { start_column } : {}),
    }, { ...options, extraNote: [options.extraNote, windowNote].filter(Boolean).join('\n') })
  }

  if (hasRange) {
    const resolvedStart = Math.max(1, Math.round(Number(start_line) || 1))
    const defaultedEnd = end_line == null
    const resolvedEnd = !defaultedEnd
      ? Math.max(resolvedStart, Math.round(Number(end_line) || resolvedStart))
      : resolvedStart + 249
    return readFileRange(projectRoot, {
      path: filePath,
      start_line: resolvedStart,
      end_line: resolvedEnd,
      ...(start_column != null ? { start_column } : {}),
    }, { ...options, defaultedEnd })
  }

  const abs = resolveToolPath(projectRoot, filePath, options)
  await ensureNoSymlinkSegments(fs, projectRoot, filePath, 'read', options)
  const stat = await statIfExists(fs, abs)

  if (stat) {
    if (stat.isDirectory()) throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory for this path.`)
    if (stat.size > 1_048_576) {
      // Ranged read_file streams files up to its inspection limit; above that no bounded read exists, so none is offered.
      const rangeHint = stat.size <= MAX_TEXT_INSPECTION_BYTES ? ' Use read_file with start_line and end_line to read it in line ranges.' : ''
      throw fileToolError('file_too_large', `File too large to read (> 1 MB): ${filePath}.${rangeHint}`)
    }
    const raw = await fs.readFile(abs)
    // Returning lossy text would invite an edit that writes replacement characters over the original bytes.
    assertUtf8TextBytes(raw, filePath, 'read_file')
    recordFileInspection(options.fileRevisionContext, abs, raw)
    recordReadSource(options, projectRoot, abs, { sha256: createHash('sha256').update(raw).digest('hex'), sizeBytes: raw.length })
    // An empty result reads as a failed or lost read, so an empty file says what it is.
    if (raw.length === 0) return `[${filePath} is empty (0 bytes).]`
    return raw.toString('utf8')
  }

  let hadRecordedVersion = false
  try {
    const normPath = filePath.replace(/\\/g, '/')
    const { getLatestRevision } = await import('../memory/artifact-store.mjs')
    const rev = getLatestRevision(projectRoot, normPath)
    // Only a staged change that was never written is served from the store; an applied
    // revision of a file that is gone from disk is history, not the file's current content.
    if (rev?.source === 'ai_suggestion' && rev.content?.trim().length > 0) {
      return rev.content + '\n\n[Note: read from artifact store (artifact - not yet on disk)]'
    }
    hadRecordedVersion = Boolean(rev)
  } catch {
    // Non-fatal fallback miss.
  }

  recordFileInspection(options.fileRevisionContext, abs, null)
  throw Object.assign(new Error(hadRecordedVersion
    ? `File not found: ${filePath}. It existed earlier (an older version is in the change history), but it is no longer on disk.`
    : `File not found: ${filePath}`), { code: 'file_not_found' })
}

/**
 * write_file - write (create or overwrite) a file and return previous content when available.
 */
export async function writeFile(projectRoot, { path: filePath, content }, options = {}) {
  validateWritablePath(filePath)
  validatePathShape(filePath, 'path')
  const abs = resolveToolPath(projectRoot, filePath, options)
  const requestedContent = String(content ?? '')
  const bytes = Buffer.byteLength(requestedContent, 'utf8')
  if (bytes > MAX_WRITE_FILE_BYTES) {
    throw fileToolError('file_too_large',
      `Refusing oversized write_file payload (> ${Math.round(MAX_WRITE_FILE_BYTES / 1024)} KB): ${filePath}. ` +
      'Split the file into smaller edits or write only the relevant section.',
    )
  }

  let prevContent = null
  const existingStat = await statIfExists(fs, abs)
  if (!existingStat) prevContent = '' // Proven absence, unlike unreadable or oversized content.
  if (existingStat?.isDirectory()) {
    throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory for this path.`)
  }
  if (existingStat) {
    await ensureNotSymlink(fs, abs, 'write')
    let raw = null
    try {
      raw = await readTextCheckBytes(abs, existingStat.size)
    } catch {
      // Ignore, prevContent remains null.
    }
    if (raw) {
      assertUtf8TextBytes(raw.bytes, filePath, 'write_file', { truncated: raw.truncated })
      if (!raw.truncated) prevContent = raw.bytes.toString('utf8')
    }
  }
  const requireFullRead = options.requireFullRead !== false
  const revisionScope = options.revisionScope || 'full'
  await assertDiskInspection(options.fileRevisionContext, abs, filePath, { requireFullRead })

  const nextContent = matchLineEndings(prevContent, requestedContent)
  if (Buffer.byteLength(nextContent, 'utf8') > MAX_WRITE_FILE_BYTES) {
    throw fileToolError('file_too_large',
      `Refusing oversized write_file payload (> ${Math.round(MAX_WRITE_FILE_BYTES / 1024)} KB): ${filePath}. ` +
      'Split the file into smaller edits or write only the relevant section.',
    )
  }
  await fs.mkdir(path.dirname(abs), { recursive: true })
  await ensureNotSymlink(fs, abs, 'write')
  await writeFileAtomic(fs, abs, nextContent, {
    beforeCommit: () => assertDiskInspection(options.fileRevisionContext, abs, filePath, { requireFullRead }),
  })
  recordFileInspection(options.fileRevisionContext, abs, Buffer.from(nextContent, 'utf8'), { scope: revisionScope })
  // An empty prevContent is either a new file or an empty one; prevExisted tells them apart for undo.
  return { message: `File written successfully: ${filePath}`, prevContent, prevExisted: Boolean(existingStat) }
}

/**
 * list_directory - list files and subdirectories with optional depth/pagination.
 */
export async function listDirectory(projectRoot, {
  path: dirPath = '.',
  depth = 1,
  limit = DEFAULT_LIST_DIRECTORY_LIMIT,
  offset = 0,
} = {}, options = {}) {
  const abs = resolveToolPath(projectRoot, dirPath, options)
  await ensureNoSymlinkSegments(fs, projectRoot, dirPath, 'list', options)
  const stat = await statIfExists(fs, abs)
  if (!stat) throw fileToolError('directory_not_found', `Directory not found: ${dirPath}`)
  if (!stat.isDirectory()) throw fileToolError('path_not_directory', `"${dirPath}" is not a directory. Use read_file for a file.`)

  const maxDepth = clampInt(depth, 1, 1, MAX_LIST_DIRECTORY_DEPTH)
  const pageLimit = clampInt(limit, DEFAULT_LIST_DIRECTORY_LIMIT, 1, MAX_LIST_DIRECTORY_LIMIT)
  const pageOffset = clampInt(offset, 0, 0, 1_000_000)
  const shouldIgnore = await createPathFilter(fs, projectRoot, { ...options, rootPath: abs })
  const rendered = []
  let seen = 0
  let hasMore = false

  function pushLine(line) {
    if (hasMore) return
    if (seen >= pageOffset && rendered.length < pageLimit) {
      rendered.push(line)
    }
    seen += 1
    if (seen > (pageOffset + pageLimit)) {
      hasMore = true
    }
  }

  async function walk(dir, currentDepth) {
    if (hasMore) return
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of sortDirEntries(entries)) {
      if (hasMore) return
      if (isSymbolicLinkEntry(entry)) continue
      const fullPath = path.join(dir, entry.name)
      const isDir = entry.isDirectory()
      if (shouldIgnore(fullPath, entry.name, isDir)) continue
      const relFromStart = toPosixRel(path.relative(abs, fullPath))
      pushLine(`${isDir ? '[dir]' : '[file]'} ${relFromStart || entry.name}`)
      if (isDir && currentDepth < maxDepth) {
        await walk(fullPath, currentDepth + 1)
      }
    }
  }

  await walk(abs, 1)

  const baseOutput = rendered.join('\n')
  const folders = rendered.filter(line => line.startsWith('[dir] ')).length
  const counts = `${rendered.length} ${rendered.length === 1 ? 'entry' : 'entries'}: ${folders} ${folders === 1 ? 'folder' : 'folders'}, ${rendered.length - folders} ${rendered.length - folders === 1 ? 'file' : 'files'}.`
  const hasPaginationMeta = hasMore || pageOffset > 0 || maxDepth !== 1 || pageLimit !== DEFAULT_LIST_DIRECTORY_LIMIT
  if (!baseOutput && !hasMore && pageOffset === 0) {
    if (!hasPaginationMeta) return `${counts}\nDirectory is empty.`
    return `${counts}\nShowing 0 entries from offset 0 (depth=${maxDepth}, limit=${pageLimit}).\nDirectory is empty.`
  }
  if (!hasPaginationMeta) return `${counts}\n${baseOutput}`

  const summary = `Showing ${rendered.length} entr${rendered.length === 1 ? 'y' : 'ies'} from offset ${pageOffset} (depth=${maxDepth}, limit=${pageLimit}).`
  const nextHint = hasMore
    ? `\n[More entries available. Re-run list_directory with ${JSON.stringify({
      path: dirPath,
      depth: maxDepth,
      offset: pageOffset + rendered.length,
      limit: pageLimit,
    })}]`
    : ''
  return `${counts}\n${summary}\n${baseOutput}${nextHint}`.trim()
}

/**
 * search_code - regex/string search across text files in the project.
 */
export async function searchCode(projectRoot, input = {}, options = {}) {
  return runSearchCode(projectRoot, input, options)
}

/**
 * edit_file - apply a targeted search-and-replace edit to an existing file.
 * Returns previous content for artifact versioning + diff display.
 */
export async function editFile(projectRoot, { path: filePath, old_text, new_text }, options = {}) {
  validateWritablePath(filePath)
  if (!old_text && old_text !== '') throw new Error('edit_file requires old_text (the exact text to replace).')
  if (new_text === undefined || new_text === null) throw new Error('edit_file requires new_text (the replacement text).')

  const abs = resolveToolPath(projectRoot, filePath, options)
  await ensureNotSymlink(fs, abs, 'edit')
  const stat = await statIfExists(fs, abs)
  if (!stat) throw fileToolError('file_not_found', `File not found: ${filePath}`)
  if (stat.isDirectory()) throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory for this path.`)
  // Name only tools every edit route has: the range reader and file writes, which share this limit.
  if (stat.size > 1_048_576) {
    throw fileToolError('file_too_large', `File too large for edit_file (> 1 MB): ${filePath}. Read it with read_file using start_line and end_line. `
      + 'File edits and writes are limited to 1 MB, so change it by splitting it into smaller files, or ask the user.')
  }

  const raw = await fs.readFile(abs)
  assertUtf8TextBytes(raw, filePath, 'edit_file')
  assertFileInspection(options.fileRevisionContext, abs, raw, filePath)
  const prevContent = raw.toString('utf8')
  const nextContent = resolveExactFileEdit(prevContent, { path: filePath, old_text, new_text })
  const bytes = Buffer.byteLength(nextContent, 'utf8')
  if (bytes > MAX_WRITE_FILE_BYTES) {
    throw fileToolError('file_too_large',
      `Refusing oversized edit_file result (> ${Math.round(MAX_WRITE_FILE_BYTES / 1024)} KB): ${filePath}`,
    )
  }

  await ensureNotSymlink(fs, abs, 'edit')
  await writeFileAtomic(fs, abs, nextContent, {
    beforeCommit: () => assertDiskInspection(options.fileRevisionContext, abs, filePath),
  })
  recordFileInspection(options.fileRevisionContext, abs, Buffer.from(nextContent, 'utf8'), { scope: 'preserve' })
  return { message: `File edited successfully: ${filePath}`, prevContent }
}

/**
 * create_directory - create a directory (and parents) inside the project.
 */
export async function createDirectory(projectRoot, { path: dirPath }, options = {}) {
  validateWritablePath(dirPath)
  validatePathShape(dirPath, 'path')
  const abs = resolveToolPath(projectRoot, dirPath, options)
  await fs.mkdir(abs, { recursive: true })
  return `Directory created: ${dirPath}`
}

/**
 * delete_file - delete an existing file and return previous content when available.
 */
export async function deleteFile(projectRoot, { path: filePath }, options = {}) {
  validatePathShape(filePath, 'path')
  const abs = resolveToolPath(projectRoot, filePath, options)
  await ensureNotSymlink(fs, abs, 'delete')
  const stat = await statIfExists(fs, abs)
  if (!stat) throw fileToolError('file_not_found', `File not found: ${filePath}`)
  if (stat.isDirectory()) throw fileToolError('path_is_directory', `"${filePath}" is a directory, not a file. Use list_directory for this path.`)
  const prevContent = stat.size <= 1_048_576 ? textOrNull(await fs.readFile(abs)) : null
  await fs.unlink(abs)
  recordFileInspection(options.fileRevisionContext, abs, null)
  return { message: `File deleted successfully: ${filePath}`, prevContent }
}

/**
 * rename_file - rename or move a file within the project root.
 */
export async function renameFile(projectRoot, { old_path, new_path }, options = {}) {
  validateWritablePath(new_path)
  validatePathShape(old_path, 'old_path')
  validatePathShape(new_path, 'new_path')
  const fromAbs = resolveToolPath(projectRoot, old_path, options)
  const toAbs = resolveToolPath(projectRoot, new_path, options)
  await ensureNoSymlinkSegments(fs, projectRoot, old_path, 'rename', options)
  await ensureNoSymlinkSegments(fs, projectRoot, new_path, 'rename', options)
  const fromStat = await statIfExists(fs, fromAbs)
  if (!fromStat) throw fileToolError('file_not_found', `Source file not found: ${old_path}`)
  if (fromStat.isDirectory()) throw fileToolError('path_is_directory', `"${old_path}" is a directory, not a file. Use list_directory for this path.`)
  // A rename replaces what is there, so this also runs before each retry.
  const assertDestinationFree = async () => {
    const found = await lstatIfExists(fs, toAbs)
    if (found?.isSymbolicLink()) throw fileToolError('symlink_refused', 'Refusing to rename through a symbolic link.')
    if (found) throw fileToolError('destination_exists', `Destination already exists: ${new_path}. Choose another new_path, or delete_file the destination first if it should be replaced.`)
  }
  await assertDestinationFree()
  const prevContent = fromStat.size <= 1_048_576 ? textOrNull(await fs.readFile(fromAbs)) : null
  await fs.mkdir(path.dirname(toAbs), { recursive: true })
  await renameWithRetryAsync(fs, fromAbs, toAbs, { beforeAttempt: assertDestinationFree })
  moveFileRevision(options.fileRevisionContext, fromAbs, toAbs)
  return {
    message: `File renamed successfully: ${old_path} -> ${new_path}`,
    oldPath: String(old_path || ''),
    newPath: String(new_path || ''),
    prevContent,
    destinationPrevContent: '', // The destination was checked absent before each try.
  }
}

// Internal range reader backing targeted read_file (start_line/end_line/symbol/anchor_line).
async function readFileRange(projectRoot, { path: filePath, start_line, end_line, start_column }, options = {}) {
  return runViewFileRange({
    fs,
    projectRoot,
    filePath,
    startLineInput: start_line,
    endLineInput: end_line,
    startColumnInput: start_column,
    defaultedEnd: options.defaultedEnd === true,
    extraNote: String(options.extraNote || ''),
    budgetChars: options.toolResultBudgetChars,
    signal: options.signal,
    onRead: (abs, scan) => {
      recordFileRevision(options.fileRevisionContext, abs, scan.revision, { scope: scan.fullFile ? 'full' : 'partial' })
      recordReadSource(options, projectRoot, abs, scan)
    },
    helpers: {
      safePath: (root, targetPath) => resolveToolPath(root, targetPath, options),
      ensureNoSymlinkSegments: (root, targetPath, operation) => ensureNoSymlinkSegments(fs, root, targetPath, operation, options),
      statIfExists: (absPath) => statIfExists(fs, absPath),
    },
  })
}

/**
 * grep_file - search for a pattern within a single file with optional context.
 */
export async function grepFile(projectRoot, { path: filePath, pattern, context_lines = 0, literal = false }, options = {}) {
  return runGrepFile({
    fs,
    projectRoot,
    filePath,
    pattern,
    literal,
    contextLines: context_lines,
    budgetChars: options.toolResultBudgetChars,
    signal: options.signal,
    helpers: {
      safePath: (root, targetPath) => resolveToolPath(root, targetPath, options),
      ensureNoSymlinkSegments: (root, targetPath, operation) => ensureNoSymlinkSegments(fs, root, targetPath, operation, options),
      statIfExists: (absPath) => statIfExists(fs, absPath),
      clampInt,
      buildSafeSearchRegex,
    },
  })
}

/**
 * rollback_file - list revisions or apply a specific previous revision.
 */
export async function rollbackFile(projectRoot, { path: filePath, revision_id } = {}, options = {}) {
  return runRollbackFile({
    fs,
    path,
    projectRoot,
    filePath,
    revisionId: revision_id,
    threadId: options?.threadId,
    turnId: options?.turnId,
    helpers: {
      validatePathShape,
      safePath: (root, targetPath) => resolveToolPath(root, targetPath, options),
      ensureNoSymlinkSegments: (root, targetPath, operation) => ensureNoSymlinkSegments(fs, root, targetPath, operation, options),
      statIfExists: (absPath) => statIfExists(fs, absPath),
      writeFileAtomic: async (absPath, content) => {
        await writeFileAtomic(fs, absPath, content)
        recordFileInspection(options.fileRevisionContext, absPath, Buffer.from(String(content ?? ''), 'utf8'), { scope: 'full' })
      },
      maxWriteFileBytes: MAX_WRITE_FILE_BYTES,
      loadArtifactStore: () => import('../memory/artifact-store.mjs'),
    },
  })
}

/**
 * find_files - find files matching a glob pattern or name fragment.
 */
export async function findFiles(projectRoot, {
  pattern,
  path: searchDir = '.',
  type: entryType = 'file',
  limit = 50,
} = {}, options = {}) {
  return runFindFiles({
    fs,
    path,
    projectRoot,
    pattern,
    searchDir,
    entryType,
    limit,
    helpers: {
      safePath: (root, targetPath) => resolveToolPath(root, targetPath, options),
      ensureNoSymlinkSegments: (root, targetPath, operation) => ensureNoSymlinkSegments(fs, root, targetPath, operation, options),
      statIfExists: (absPath) => statIfExists(fs, absPath),
      clampInt,
      createPathFilter: (root, filterOptions = {}) => createPathFilter(fs, root, { ...options, ...filterOptions }),
      sortDirEntries,
      isSymbolicLinkEntry,
      wildcardToRegexSource,
      toPosixRel,
      formatDisplayPath,
    },
  })
}
