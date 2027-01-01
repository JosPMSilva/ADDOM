import fs from 'node:fs'
import path from 'node:path'

import { assertDiskInspection } from './file-revision-context.mjs'
import { splitContentLines } from '../../common/chat/diff-math.mjs'
import { buildUnifiedDiffHunks } from './apply-patch-exact-diff.mjs'
import { deleteFile, MAX_WRITE_FILE_BYTES, writeFile } from './file-tools.mjs'
import { resolveToolPath, validateWritablePath } from './file-tools-path-utils.mjs'
import { assertUtf8TextBytes, isUtf8TextBytes } from '../utils/text-file-bytes.mjs'
import { parsePatchOperationHeader } from '../../common/chat/patch-target-headers.mjs'

const PATCH_BEGIN_MARKER = '*** Begin Patch'
const PATCH_END_MARKER = '*** End Patch'
const PATCH_END_OF_FILE_MARKER = '*** End of File'

export function normalizeRelativeWorkspacePath(projectRoot = '', rawPath = '') {
  const root = String(projectRoot || '').trim()
  const candidate = String(rawPath || '').trim()
  if (!root || !candidate) {
    throw new Error('A workspace-relative path is required.')
  }
  const absolutePath = path.resolve(root, candidate)
  const relativePath = path.relative(root, absolutePath)
  if ((!relativePath && candidate !== '.') || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new Error('Patch paths must stay inside the active workspace.')
  }
  return relativePath.replace(/\\/g, '/')
}

function normalizeApplyPatchPath(projectRoot = '', rawPath = '', options = {}) {
  const root = String(projectRoot || '').trim()
  const candidate = String(rawPath || '').trim()
  if (!root || !candidate) {
    throw new Error('A workspace-relative path is required.')
  }
  const absolutePath = path.resolve(root, candidate)
  const relativePath = path.relative(root, absolutePath)
  const staysInsideWorkspace = !(relativePath.startsWith('..') || path.isAbsolute(relativePath))
  if (!staysInsideWorkspace && options?.fileSystemHostFullAccess !== true) {
    throw new Error('Patch paths must stay inside the active workspace.')
  }
  // The preview reads the file before approval, so it resolves links as the write will:
  // a path that leaves the project through a symlink or junction is refused here too.
  resolveToolPath(root, candidate, options)
  return staysInsideWorkspace ? relativePath.replace(/\\/g, '/') : path.normalize(absolutePath)
}

function resolvePatchAbsolutePath(projectRoot = '', normalizedPath = '') {
  const candidate = String(normalizedPath || '').trim()
  if (!candidate) return ''
  return path.isAbsolute(candidate) ? candidate : path.resolve(projectRoot, candidate)
}

function splitTextIntoLines(text = '') {
  const normalized = String(text || '').replace(/\r\n/g, '\n')
  const hasTrailingNewline = normalized.endsWith('\n')
  const body = hasTrailingNewline ? normalized.slice(0, -1) : normalized
  return {
    lines: body ? body.split('\n') : [],
    hasTrailingNewline,
  }
}

function parseUnifiedDiff(diffText = '') {
  const normalized = String(diffText || '').replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  const hunks = []
  let currentHunk = null
  let sawNoNewlineMarker = false
  let blankLines = 0

  for (const line of lines) {
    if (line === PATCH_END_OF_FILE_MARKER) {
      if (currentHunk) currentHunk.endOfFile = true
      continue
    }
    if (line.startsWith('@@ ')) {
      const match = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)
      currentHunk = match
        ? { kind: 'numbered', oldStart: Number(match[1] || 0) || 0, lines: [] }
        : { kind: 'anchor', anchor: line.slice(3), lines: [] }
      blankLines = 0
      if ((!currentHunk.anchor?.trim() || line.startsWith('@@ -')) && currentHunk.kind === 'anchor') {
        throw new Error('Unsupported apply_patch hunk header.')
      }
      hunks.push(currentHunk)
      continue
    }

    if (line === '@@') {
      currentHunk = {
        kind: 'search',
        lines: [],
      }
      blankLines = 0
      hunks.push(currentHunk)
      continue
    }

    if (!currentHunk) continue
    // Models often write a blank context line without its leading space. Between two hunk lines it
    // counts; before the next header or the end it is only spacing.
    if (line === '') {
      if (currentHunk.lines.length > 0) blankLines += 1
      continue
    }
    if (
      line.startsWith(' ')
      || line.startsWith('+')
      || line.startsWith('-')
      || line === '\\ No newline at end of file'
    ) {
      if (line === '\\ No newline at end of file') {
        sawNoNewlineMarker = true
      }
      for (; blankLines > 0; blankLines -= 1) currentHunk.lines.push(' ')
      currentHunk.lines.push(line)
    }
  }

  if (hunks.length === 0) {
    throw new Error('apply_patch requires unified diff hunks.')
  }

  return {
    hunks,
    sawNoNewlineMarker,
  }
}

function getHunkConsumedLineCount(hunk = null) {
  if (!hunk || !Array.isArray(hunk.lines)) return 0
  let count = 0
  for (const line of hunk.lines) {
    if (line === '\\ No newline at end of file') continue
    const prefix = line[0]
    if (prefix === ' ' || prefix === '-') count += 1
  }
  return count
}

function tryApplyHunkAt(sourceLines = [], hunk = null, startIndex = 0, ignoreTrailingWhitespace = false) {
  const outputLines = []
  let sourceIndex = startIndex

  for (const line of (Array.isArray(hunk?.lines) ? hunk.lines : [])) {
    if (line === '\\ No newline at end of file') continue
    const prefix = line[0]
    const text = line.slice(1)
    if (prefix === ' ') {
      const actual = sourceLines[sourceIndex]
      if (actual !== text && !(ignoreTrailingWhitespace && actual?.replace(/\s+$/, '') === text.replace(/\s+$/, ''))) {
        return {
          ok: false,
          reason: 'Patch context did not match the current file content.',
          mismatch: 'context',
        }
      }
      outputLines.push(sourceLines[sourceIndex])
      sourceIndex += 1
      continue
    }
    if (prefix === '-') {
      const actual = sourceLines[sourceIndex]
      if (actual !== text && !(ignoreTrailingWhitespace && actual?.replace(/\s+$/, '') === text.replace(/\s+$/, ''))) {
        return {
          ok: false,
          reason: 'Patch removal did not match the current file content.',
          mismatch: 'removal',
        }
      }
      sourceIndex += 1
      continue
    }
    if (prefix === '+') {
      outputLines.push(text)
    }
  }

  return {
    ok: true,
    outputLines,
    nextSourceIndex: sourceIndex,
  }
}

function resolveForwardHunkMatch(sourceLines = [], hunk = null, sourceIndex = 0) {
  const firstAttempt = tryApplyHunkAt(sourceLines, hunk, sourceIndex)
  if (firstAttempt.ok) return { targetIndex: sourceIndex, match: firstAttempt }
  const maxStartIndex = Math.max(sourceIndex, sourceLines.length - getHunkConsumedLineCount(hunk))
  // Ascending candidates make repeated context deterministic: use the first match after the cursor.
  for (let targetIndex = sourceIndex + 1; targetIndex <= maxStartIndex; targetIndex += 1) {
    const match = tryApplyHunkAt(sourceLines, hunk, targetIndex)
    if (match.ok) return { targetIndex, match }
  }
  for (let targetIndex = sourceIndex; targetIndex <= maxStartIndex; targetIndex += 1) {
    const match = tryApplyHunkAt(sourceLines, hunk, targetIndex, true)
    if (match.ok) return { targetIndex, match }
  }
  return { targetIndex: sourceIndex, match: firstAttempt }
}

const isContextFreeAddition = (hunk) => hunk?.lines?.some((line) => line !== '\\ No newline at end of file')
  && hunk.lines.filter((line) => line !== '\\ No newline at end of file').every((line) => line.startsWith('+'))

function resolveEndOfFileHunk(sourceLines = [], hunk = null, sourceIndex = 0) {
  const targetIndex = sourceLines.length - getHunkConsumedLineCount(hunk)
  if (targetIndex < sourceIndex) return { targetIndex: sourceIndex, match: { ok: false, reason: 'Patch context did not match the current file content.' } }
  const exact = tryApplyHunkAt(sourceLines, hunk, targetIndex)
  const match = exact.ok ? exact : tryApplyHunkAt(sourceLines, hunk, targetIndex, true)
  return { targetIndex, match: match.ok ? match : exact }
}

function resolveHunkStartIndex(sourceLines = [], hunk = null, sourceIndex = 0) {
  if (hunk?.kind === 'anchor') {
    const anchorMatchers = [
      (line) => line === hunk.anchor,
      (line) => line.replace(/\s+$/, '') === hunk.anchor.replace(/\s+$/, ''),
      (line) => line.trim() === hunk.anchor.trim(),
    ]
    let anchorIndex = -1
    for (const matchesAnchor of anchorMatchers) {
      anchorIndex = sourceLines.findIndex((line, index) => index >= sourceIndex && matchesAnchor(line))
      if (anchorIndex >= 0) break
    }
    if (anchorIndex < 0) {
      return {
        targetIndex: sourceIndex,
        match: { ok: false, reason: 'Patch context did not match the current file content.' },
      }
    }
    if (hunk.endOfFile) return resolveEndOfFileHunk(sourceLines, hunk, anchorIndex + 1)
    if (isContextFreeAddition(hunk)) return { targetIndex: sourceLines.length, match: tryApplyHunkAt(sourceLines, hunk, sourceLines.length) }
    return resolveForwardHunkMatch(sourceLines, hunk, anchorIndex + 1)
  }

  if (hunk?.endOfFile) return resolveEndOfFileHunk(sourceLines, hunk, sourceIndex)

  if (hunk?.kind === 'search') {
    if (isContextFreeAddition(hunk)) return { targetIndex: sourceLines.length, match: tryApplyHunkAt(sourceLines, hunk, sourceLines.length) }
    return resolveForwardHunkMatch(sourceLines, hunk, sourceIndex)
  }

  const targetIndex = Math.max(sourceIndex, Math.max(0, Number(hunk?.oldStart || 1) - 1))
  const consumedLineCount = getHunkConsumedLineCount(hunk)
  const firstAttempt = tryApplyHunkAt(sourceLines, hunk, targetIndex)
  if (firstAttempt.ok || consumedLineCount === 0) {
    return {
      targetIndex,
      match: firstAttempt,
    }
  }

  const maxStartIndex = Math.max(sourceIndex, sourceLines.length - consumedLineCount)
  const searchWindow = Math.min(
    Math.max(consumedLineCount * 4, 24),
    Math.max(24, sourceLines.length - sourceIndex),
  )
  const seen = new Set([targetIndex])

  for (let offset = 1; offset <= searchWindow; offset += 1) {
    const forwardIndex = targetIndex + offset
    if (forwardIndex <= maxStartIndex && !seen.has(forwardIndex)) {
      seen.add(forwardIndex)
      const forwardMatch = tryApplyHunkAt(sourceLines, hunk, forwardIndex)
      if (forwardMatch.ok) {
        return {
          targetIndex: forwardIndex,
          match: forwardMatch,
        }
      }
    }

    const backwardIndex = targetIndex - offset
    if (backwardIndex >= sourceIndex && !seen.has(backwardIndex)) {
      seen.add(backwardIndex)
      const backwardMatch = tryApplyHunkAt(sourceLines, hunk, backwardIndex)
      if (backwardMatch.ok) {
        return {
          targetIndex: backwardIndex,
          match: backwardMatch,
        }
      }
    }
  }

  // When exact placement fails, retry the same bounded numbered-header search ignoring trailing whitespace.
  const whitespaceFirst = tryApplyHunkAt(sourceLines, hunk, targetIndex, true)
  if (whitespaceFirst.ok) return { targetIndex, match: whitespaceFirst }
  for (let offset = 1; offset <= searchWindow; offset += 1) {
    for (const candidate of [targetIndex + offset, targetIndex - offset]) {
      if (candidate < sourceIndex || candidate > maxStartIndex) continue
      const match = tryApplyHunkAt(sourceLines, hunk, candidate, true)
      if (match.ok) return { targetIndex: candidate, match }
    }
  }

  return {
    targetIndex,
    match: firstAttempt,
  }
}

export function applyUnifiedDiffToText(sourceText = '', diffText = '', { defaultTrailingNewline = false } = {}) {
  const source = splitTextIntoLines(sourceText)
  const parsed = parseUnifiedDiff(diffText)
  const output = []
  let sourceIndex = 0

  for (const [hunkIndex, hunk] of parsed.hunks.entries()) {
    const { targetIndex, match } = resolveHunkStartIndex(source.lines, hunk, sourceIndex)
    while (sourceIndex < targetIndex && sourceIndex < source.lines.length) {
      output.push(source.lines[sourceIndex])
      sourceIndex += 1
    }

    if (!match.ok) {
      throw Object.assign(new Error(match.reason || 'Patch context did not match the current file content.'), {
        code: 'apply_patch_hunk_mismatch',
        hunkNumber: hunkIndex + 1,
        mismatch: match.mismatch || 'context',
      })
    }
    output.push(...match.outputLines)
    sourceIndex = match.nextSourceIndex
  }

  while (sourceIndex < source.lines.length) {
    output.push(source.lines[sourceIndex])
    sourceIndex += 1
  }

  const shouldEndWithNewline = parsed.sawNoNewlineMarker
    ? false
    : (source.hasTrailingNewline || defaultTrailingNewline)
  return output.join('\n') + (shouldEndWithNewline ? '\n' : '')
}

// A patch is computed on text, so it refuses files whose bytes are not UTF-8 text, and files over the
// edit_file limit, which are never read whole. Deleting one only drops it, and its history content stays
// empty instead of a lossy decoding or an unbounded read.
function readWorkspaceFile(projectRoot = '', relativePath = '', { displayPath = relativePath, forDelete = false } = {}) {
  const absolutePath = path.resolve(projectRoot, relativePath)
  if (!fs.existsSync(absolutePath)) return null
  const stat = fs.statSync(absolutePath)
  if (stat.isFile() && stat.size > MAX_WRITE_FILE_BYTES) {
    if (forDelete) return ''
    throw Object.assign(new Error(
      `apply_patch refused ${displayPath}: the file is ${stat.size} bytes and patching is limited to 1 MB. `
      + 'Use read_file with start_line and end_line to inspect it. No files were changed.',
    ), { code: 'apply_patch_file_too_large', path: displayPath })
  }
  const raw = fs.readFileSync(absolutePath)
  if (forDelete) return isUtf8TextBytes(raw) ? raw.toString('utf8') : ''
  assertUtf8TextBytes(raw, displayPath, 'apply_patch')
  return raw.toString('utf8')
}

function nextNonEmptyIndex(lines = [], startIndex = 0, endIndex = lines.length) {
  for (let index = startIndex; index < endIndex; index += 1) {
    if (String(lines[index] || '').trim()) return index
  }
  return -1
}

function buildContentFromAddLines(lines = []) {
  const bodyLines = Array.isArray(lines) ? lines : []
  if (bodyLines.length === 0) {
    throw new Error('apply_patch add-file blocks require content lines.')
  }
  let sawNoNewlineMarker = false
  const output = []
  for (const line of bodyLines) {
    if (line === '\\ No newline at end of file') {
      sawNoNewlineMarker = true
      continue
    }
    if (!line.startsWith('+')) {
      throw new Error('apply_patch add-file blocks must use "+" lines or unified diff hunks.')
    }
    output.push(line.slice(1))
  }
  const body = output.join('\n')
  if (!body) return sawNoNewlineMarker ? '' : '\n'
  return sawNoNewlineMarker ? body : `${body}\n`
}

function parsePatchText(patchText = '') {
  const normalized = String(patchText || '').replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  const firstIndex = nextNonEmptyIndex(lines, 0, lines.length)
  if (firstIndex < 0) {
    throw new Error('apply_patch requires non-empty patch text.')
  }
  let lastIndex = lines.length - 1
  while (lastIndex >= firstIndex && !String(lines[lastIndex] || '').trim()) {
    lastIndex -= 1
  }
  if (String(lines[firstIndex] || '').trim() !== PATCH_BEGIN_MARKER) {
    throw new Error(`apply_patch patch text must start with "${PATCH_BEGIN_MARKER}".`)
  }
  if (String(lines[lastIndex] || '').trim() !== PATCH_END_MARKER) {
    throw new Error(`apply_patch patch text must end with "${PATCH_END_MARKER}".`)
  }

  const operations = []
  let index = firstIndex + 1
  while (index < lastIndex) {
    const headerIndex = nextNonEmptyIndex(lines, index, lastIndex)
    if (headerIndex < 0) break
    index = headerIndex
    const headerLine = String(lines[index] || '')
    const operationHeader = parsePatchOperationHeader(headerLine)
    let kind = operationHeader?.operation === 'create' ? 'add' : operationHeader?.operation
    let filePath = operationHeader?.path || ''

    if (!operationHeader) {
      const header = headerLine.trimStart()
      throw new Error(`Unsupported apply_patch block header: ${header || 'unknown'}`)
    }

    if (kind !== 'delete') validateWritablePath(filePath)
    filePath = filePath.trim()

    if (!filePath) {
      throw new Error('apply_patch file headers require a non-empty path.')
    }

    index += 1
    let moveTo = ''
    if (kind === 'update' && index < lastIndex) {
      const maybeMove = String(lines[index] || '').trimStart()
      if (maybeMove.startsWith('*** Move to: ')) {
        moveTo = maybeMove.slice('*** Move to: '.length)
        validateWritablePath(moveTo)
        moveTo = moveTo.trim()
        if (!moveTo) {
          throw new Error('apply_patch move targets require a non-empty destination path.')
        }
        index += 1
      }
    }

    const body = []
    while (index < lastIndex) {
      const candidate = String(lines[index] || '').trim()
      if (
        candidate.startsWith('*** Add File: ')
        || candidate.startsWith('*** Update File: ')
        || candidate.startsWith('*** Delete File: ')
      ) {
        break
      }
      if (candidate === PATCH_END_MARKER) break
      if (candidate === PATCH_END_OF_FILE_MARKER) {
        body.push(lines[index])
        index += 1
        continue
      }
      body.push(lines[index])
      index += 1
    }

    if (kind === 'delete') {
      if (body.some((line) => String(line || '').trim())) {
        throw new Error('apply_patch delete-file blocks cannot include body content.')
      }
      operations.push({
        type: 'delete_file',
        path: filePath,
        newPath: '',
        diffText: '',
        contentText: '',
      })
      continue
    }

    const normalizedBody = body
    const contentBody = normalizedBody.filter((line) => String(line || '').trim() !== PATCH_END_OF_FILE_MARKER)
    const hasHunks = normalizedBody.some((line) => /^@@(?: |$)/.test(String(line || '')))

    if (kind === 'add' && !hasHunks) {
      operations.push({
        type: 'create_file',
        path: filePath,
        newPath: '',
        diffText: '',
        contentText: buildContentFromAddLines(contentBody),
      })
      continue
    }

    const diffText = hasHunks ? normalizedBody.join('\n') : ''
    // A move may carry no hunks: the file keeps its content under the new path.
    if (!hasHunks && (!moveTo || contentBody.some((line) => String(line || '').trim()))) {
      throw new Error('apply_patch update blocks require unified diff hunks.')
    }
    if (hasHunks) parseUnifiedDiff(diffText)
    operations.push({
      type: moveTo ? 'move_file' : (kind === 'add' ? 'create_file' : 'update_file'),
      path: filePath,
      newPath: moveTo,
      diffText,
      contentText: '',
    })
  }

  if (operations.length === 0) {
    throw new Error('apply_patch requires at least one patch block.')
  }
  return operations
}

function normalizePreviewableDiffText(value = '') {
  const normalized = String(value || '').replace(/\r\n/g, '\n').trim()
  if (!normalized) return ''
  try {
    parseUnifiedDiff(normalized)
    return normalized
  } catch {
    return ''
  }
}

export function buildPreviewableUnifiedDiff({
  diffText = '',
  previousContent = '',
  nextContent = '',
} = {}) {
  const normalizedDiff = normalizePreviewableDiffText(diffText)
  if (normalizedDiff) return normalizedDiff

  const before = String(previousContent ?? '').replace(/\r\n/g, '\n')
  const after = String(nextContent ?? '').replace(/\r\n/g, '\n')
  if (before === after) return ''

  return buildUnifiedDiffHunks(splitContentLines(before), splitContentLines(after)).join('\n').trim()
}

export function normalizeApplyPatchInput({
  toolInput = null,
} = {}) {
  const source = toolInput && typeof toolInput === 'object' ? toolInput : {}
  const patchText = String(source.patch || '').trim()
  if (!patchText) {
    throw new Error('apply_patch requires a non-empty patch string.')
  }
  return {
    format: 'patch_text',
    operations: parsePatchText(patchText),
  }
}

function buildExactApplyPatchDiffText({
  previousContent = '',
  nextContent = '',
} = {}) {
  const before = String(previousContent ?? '')
  const after = String(nextContent ?? '')
  if (before === after) return ''
  return buildPreviewableUnifiedDiff({
    previousContent: before,
    nextContent: after,
  })
}

export function resolveApplyPatchTargetPaths({
  toolInput = null,
  projectRoot = '',
  fileSystemHostFullAccess = false,
} = {}) {
  const normalized = normalizeApplyPatchInput({ toolInput })
  return normalized.operations
    .map((entry) => normalizeApplyPatchPath(projectRoot, String(entry.newPath || entry.path || '').trim(), {
      fileSystemHostFullAccess,
    }))
    .filter(Boolean)
}

// Previews resolve before any write, so a hunk that does not match leaves every file unchanged.
function applyPatchDiffToFile(relativePath, sourceText, diffText, options) {
  try {
    return applyUnifiedDiffToText(sourceText, diffText, options)
  } catch (error) {
    if (error?.code !== 'apply_patch_hunk_mismatch') throw error
    throw Object.assign(new Error(
      `Patch ${error.mismatch} did not match ${relativePath}, update hunk ${error.hunkNumber}. `
      + 'Re-read that file and rebuild the hunk from its current text. No files were changed.',
    ), { code: error.code, hunkNumber: error.hunkNumber, mismatch: error.mismatch, path: relativePath })
  }
}

function resolveSingleApplyPatchPreview({
  projectRoot = '',
  entry = null,
  fileSystemHostFullAccess = false,
} = {}) {
  if (!entry || typeof entry !== 'object') {
    throw new Error('apply_patch entry is required.')
  }

  const type = String(entry.type || '').trim().toLowerCase()
  const relativePath = normalizeApplyPatchPath(projectRoot, entry.path, {
    fileSystemHostFullAccess,
  })
  const existingContent = readWorkspaceFile(projectRoot, resolvePatchAbsolutePath(projectRoot, relativePath), {
    displayPath: relativePath,
    forDelete: type === 'delete_file',
  })

  if (type === 'delete_file') {
    const previousContent = existingContent ?? ''
    const nextContent = ''
    return {
      type,
      relativePath,
      diffText: buildExactApplyPatchDiffText({
        previousContent,
        nextContent,
      }),
      previousContent,
      nextContent,
    }
  }

  if (type === 'move_file') {
    if (existingContent == null) {
      throw new Error('Cannot move a file that does not exist inside the workspace.')
    }
    const targetRelativePath = normalizeApplyPatchPath(projectRoot, entry.newPath, {
      fileSystemHostFullAccess,
    })
    const hasDiff = String(entry.diffText || '').trim().length > 0
    const nextContent = hasDiff
      ? applyPatchDiffToFile(relativePath, existingContent, entry.diffText, {
        defaultTrailingNewline: true,
      })
      : existingContent
    return {
      type,
      relativePath,
      targetRelativePath,
      diffText: buildExactApplyPatchDiffText({
        previousContent: existingContent,
        nextContent,
      }),
      previousContent: existingContent,
      nextContent,
    }
  }

  if (type !== 'create_file' && type !== 'update_file') {
    throw new Error(`Unsupported apply_patch operation: ${type || 'unknown'}`)
  }

  if (type === 'update_file' && existingContent == null) {
    throw new Error('Cannot update a file that does not exist inside the workspace.')
  }

  const hasInlineContent = Object.prototype.hasOwnProperty.call(entry, 'contentText') && String(entry.contentText || '') !== ''
  const nextContent = hasInlineContent
    ? String(entry.contentText || '')
    : applyPatchDiffToFile(relativePath, existingContent || '', entry.diffText, {
      defaultTrailingNewline: type === 'create_file',
    })

  return {
    type,
    relativePath,
    diffText: buildExactApplyPatchDiffText({
      previousContent: existingContent ?? '',
      nextContent,
    }),
    previousContent: existingContent ?? '',
    previousExisted: existingContent != null,
    nextContent,
  }
}

export function resolveApplyPatchPreview({
  projectRoot = '',
  toolInput = null,
  fileSystemHostFullAccess = false,
} = {}) {
  const normalized = normalizeApplyPatchInput({ toolInput })
  const changes = normalized.operations.map((entry) => resolveSingleApplyPatchPreview({
    projectRoot,
    entry,
    fileSystemHostFullAccess,
  }))
  const primary = changes[0] || null
  if (!primary) {
    throw new Error('apply_patch requires at least one patch block.')
  }
  return {
    ...primary,
    changes,
    operationCount: changes.length,
    format: normalized.format,
  }
}

function buildSingleApplyPatchMessage(preview = null) {
  if (!preview || typeof preview !== 'object') {
    return 'Patch applied successfully.'
  }
  if (preview.type === 'delete_file') {
    return `File deleted successfully: ${preview.relativePath}`
  }
  if (preview.type === 'move_file') {
    return `Patched and moved file: ${preview.relativePath} -> ${preview.targetRelativePath}`
  }
  return preview.type === 'create_file'
    ? `Patched new file successfully: ${preview.relativePath}`
    : `Patched file successfully: ${preview.relativePath}`
}

function buildApplyPatchChangeMeta(preview = null) {
  if (!preview || typeof preview !== 'object') return null
  return {
    type: String(preview.type || '').trim(),
    path: String(preview.relativePath || '').trim(),
    newPath: String(preview.targetRelativePath || '').trim(),
    diffText: String(preview.diffText || '').trim(),
    newContent: String(preview.nextContent ?? ''),
    prevContent: String(preview.previousContent ?? ''),
    ...(preview.type === 'move_file' ? { targetPrevContent: preview.targetPrevContent ?? null } : {}),
    ...(preview.type === 'create_file' ? { prevExisted: preview.previousExisted === true } : {}),
  }
}

export async function executeApplyPatchOperation({
  projectRoot = '',
  toolInput = null,
  signal = undefined,
  fileSystemHostFullAccess = false,
  fileRevisionContext,
} = {}) {
  const normalized = normalizeApplyPatchInput({ toolInput })
  const previews = normalized.operations.map(entry => resolveSingleApplyPatchPreview({
    projectRoot, entry, fileSystemHostFullAccess,
  }))

  // Every inspection requirement is checked before the first mutation, so a patch that is going to be
  // refused for an uninspected file changes nothing.
  for (const preview of previews) {
    await assertDiskInspection(fileRevisionContext, resolvePatchAbsolutePath(projectRoot, preview.relativePath), preview.relativePath)
    if (preview.type === 'move_file') {
      await assertDiskInspection(fileRevisionContext, resolvePatchAbsolutePath(projectRoot, preview.targetRelativePath), preview.targetRelativePath)
    }
  }

  const completed = []
  const baseOpts = { signal, fileSystemHostFullAccess, fileRevisionContext }
  for (const preview of previews) {
    try {
      if (preview.type === 'delete_file') {
        await deleteFile(projectRoot, { path: preview.relativePath }, baseOpts)
      } else if (preview.type === 'move_file') {
        const written = await writeFile(projectRoot, { path: preview.targetRelativePath, content: preview.nextContent }, { ...baseOpts, requireFullRead: false, revisionScope: 'preserve' })
        preview.targetPrevContent = written.prevContent
        completed.push(`${preview.targetRelativePath} (created)`)
        await deleteFile(projectRoot, { path: preview.relativePath }, baseOpts)
      } else {
        const isUpdate = preview.type === 'update_file'
        await writeFile(projectRoot, { path: preview.relativePath, content: preview.nextContent }, { ...baseOpts, requireFullRead: !isUpdate, revisionScope: isUpdate ? 'preserve' : 'full' })
      }
      completed.push(preview.type === 'move_file' ? `${preview.relativePath} (moved)` : preview.relativePath)
    } catch (error) {
      if (completed.length > 0) {
        error.partialMutation = true
        error.appliedPaths = completed.slice()
        error.message = `${error.message} The patch was only partly applied; these changes are already on disk and were not rolled back: ${completed.join(', ')}.`
      }
      throw error
    }
  }

  const primary = previews[0] || null
  const applyPatchChanges = previews
    .map((preview) => buildApplyPatchChangeMeta(preview))
    .filter(Boolean)

  return {
    message: previews.length === 1
      ? buildSingleApplyPatchMessage(primary)
      : `Applied patch successfully: ${previews.length} changes.`,
    prevContent: primary?.previousContent ?? '',
    applyPatchMeta: applyPatchChanges[0] || null,
    applyPatchChanges,
  }
}
