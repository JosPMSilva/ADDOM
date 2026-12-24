import fs from 'node:fs'
import path from 'node:path'
import { getLatestRevision, recordWrite } from '../memory/artifact-store.mjs'
import { applyUnifiedDiffToText, buildPreviewableUnifiedDiff } from '../tools/apply-patch-core.mjs'
import { recordFileInspection } from '../tools/file-revision-context.mjs'
import { countLineDelta } from '../../common/chat/diff-math.mjs'
import { withTurnNetFromBaseline } from './chat-tool-step-artifact-meta.mjs'

// Same limit as the other tracked writes: larger files keep their change line without a revision.
const MAX_TRACKED_FILE_BYTES = 1_048_576
const NATIVE_EDIT_NOTE = 'Native file edit'

const toLf = (value) => String(value ?? '').replace(/\r\n/g, '\n')

function projectRelativePath(projectFolder, filePath) {
  const raw = String(filePath || '').trim()
  if (!raw || !projectFolder) return ''
  const absolute = path.resolve(projectFolder, raw)
  const relative = path.relative(path.resolve(projectFolder), absolute)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return ''
  return relative.split(path.sep).join('/')
}

// Read synchronously, while the provider event is handled, so a later edit to the same file
// cannot land between the edit and the read.
function readTrackedText(absolutePath) {
  try {
    const stat = fs.statSync(absolutePath)
    if (!stat.isFile() || stat.size > MAX_TRACKED_FILE_BYTES) return null
    const bytes = fs.readFileSync(absolutePath)
    if (bytes.includes(0)) return null
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { text, bytes }
  } catch {
    return null
  }
}

// True when ADDOM already holds this exact result as the file's latest revision: the provider is
// reporting an edit that one of ADDOM's own file tools made, so there is nothing new to record.
function changeIsAlreadyRecorded(projectFolder, change) {
  const sourcePath = projectRelativePath(projectFolder, change?.path)
  if (!sourcePath) return false
  const movePath = projectRelativePath(projectFolder, change?.movePath)
  const targetPath = movePath && movePath !== sourcePath ? movePath : sourcePath
  const latest = getLatestRevision(projectFolder, targetPath)
  if (typeof latest?.content !== 'string') return false
  if (targetPath !== sourcePath && getLatestRevision(projectFolder, sourcePath)?.content !== '') return false
  const absoluteTarget = path.resolve(projectFolder, targetPath)
  if (String(change?.kind?.type || '').trim().toLowerCase() === 'delete') {
    return latest.content === '' && !fs.existsSync(absoluteTarget)
  }
  const after = readTrackedText(absoluteTarget)
  return Boolean(after) && after.text === latest.content
}

export function isNativeFileChangeAlreadyRecorded({ output = null, projectFolder = '' } = {}) {
  if (!projectFolder || output?.type !== 'fileChange' || output?.status !== 'completed') return false
  const changes = Array.isArray(output.changes) ? output.changes : []
  return changes.length > 0 && changes.every((change) => changeIsAlreadyRecorded(projectFolder, change))
}

export function invertUnifiedDiff(diffText = '') {
  return toLf(diffText).split('\n').map((line) => {
    const header = line.match(/^@@ -(\d+(?:,\d+)?) \+(\d+(?:,\d+)?) @@(.*)$/)
    if (header) return `@@ -${header[2]} +${header[1]} @@${header[3]}`
    if (line.startsWith('+')) return `-${line.slice(1)}`
    if (line.startsWith('-')) return `+${line.slice(1)}`
    return line
  }).join('\n')
}

function applyOrNull(sourceText, diffText) {
  try {
    return applyUnifiedDiffToText(sourceText, diffText)
  } catch {
    return null
  }
}

/**
 * Rebuilds the content a native edit replaced from the content after it and the edit's diff.
 * The last known revision is used when the diff turns it into the file on disk; otherwise the
 * diff is applied in reverse. Either way the result must turn back into the file on disk, or it
 * is not trusted (`proven: false`).
 */
export function reconstructContentBeforeNativeEdit({ afterText = '', diffText = '', knownText = null } = {}) {
  const after = toLf(afterText)
  const diff = toLf(diffText).trim()
  if (!diff) return { beforeText: null, proven: false }
  if (typeof knownText === 'string') {
    const forward = applyOrNull(toLf(knownText), diff)
    if (forward !== null && forward === after) return { beforeText: knownText, proven: true }
  }
  const reversed = applyOrNull(after, invertUnifiedDiff(diff))
  if (reversed !== null && applyOrNull(reversed, diff) === after) {
    return { beforeText: String(afterText).includes('\r\n') ? reversed.replace(/\n/g, '\r\n') : reversed, proven: true }
  }
  return { beforeText: null, proven: false }
}

function deletedContentFromDiff(diffText = '') {
  const lines = toLf(diffText).split('\n')
  if (!lines.some((line) => line.startsWith('@@'))) return toLf(diffText)
  return lines.filter((line) => line.startsWith('-') && !line.startsWith('---')).map((line) => line.slice(1)).join('\n')
}

function diffLineCounts(diffText = '') {
  let addedLines = 0
  let removedLines = 0
  for (const line of toLf(diffText).split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue
    if (line.startsWith('+')) addedLines += 1
    else if (line.startsWith('-')) removedLines += 1
  }
  return { addedLines, removedLines }
}

function buildFileChange({ filePath, record, beforeText, afterText, changeType, renamedFrom = '', diffText = '', proven = true }) {
  const known = typeof beforeText === 'string'
  const counts = known && proven ? countLineDelta(beforeText, afterText) : diffLineCounts(diffText)
  return {
    filePath,
    ...(renamedFrom ? { renamedFrom } : {}),
    newRevId: String(record?.newRevId || ''),
    prevRevId: String(record?.prevRevId || ''),
    rev: Number(record?.rev || 0) || 0,
    contentBytes: Buffer.byteLength(String(afterText ?? ''), 'utf8'),
    addedLines: Number(counts.addedLines || 0) || 0,
    removedLines: Number(counts.removedLines || 0) || 0,
    diffText: known && proven
      ? buildPreviewableUnifiedDiff({ previousContent: beforeText, nextContent: afterText })
      : buildPreviewableUnifiedDiff({ diffText }),
    changeType,
    source: 'ai_write',
    nativeEdit: true,
    ...(proven ? {} : { nativeDiffUnverified: true }),
  }
}

/**
 * Records the provider's own completed file edits as revisions, the same way ADDOM's file tools
 * do: one revision per file, the turn's baseline on its first write, undo, and a read stamp so the
 * next ADDOM edit of that file is not refused as stale. Returns the file changes to emit.
 */
export function trackNativeFileChanges({
  output = null,
  projectFolder = '',
  threadId = '',
  turnId = '',
  fileRevisionContext = null,
  sendArtifactsUpdated = () => {},
} = {}) {
  if (!projectFolder || output?.type !== 'fileChange' || output?.status !== 'completed') return []
  const changes = Array.isArray(output.changes) ? output.changes : []
  const fileChanges = []
  for (const change of changes) {
    const sourcePath = projectRelativePath(projectFolder, change?.path)
    if (!sourcePath || changeIsAlreadyRecorded(projectFolder, change)) continue
    const movePath = projectRelativePath(projectFolder, change?.movePath)
    const targetPath = movePath && movePath !== sourcePath ? movePath : sourcePath
    const kind = String(change?.kind?.type || '').trim().toLowerCase()
    const diffText = String(change?.diff || '')
    const absoluteTarget = path.resolve(projectFolder, targetPath)
    const latest = getLatestRevision(projectFolder, sourcePath)
    const knownText = typeof latest?.content === 'string' ? latest.content : null
    try {
      if (kind === 'delete') {
        if (fs.existsSync(absoluteTarget)) continue
        const beforeText = knownText ?? deletedContentFromDiff(diffText)
        const record = recordWrite({ project: projectFolder, filePath: sourcePath, newContent: '', prevContent: beforeText,
          source: 'ai_write', note: NATIVE_EDIT_NOTE, threadId, turnId })
        recordFileInspection(fileRevisionContext, absoluteTarget, null)
        sendArtifactsUpdated(sourcePath)
        fileChanges.push(withTurnNetFromBaseline(
          buildFileChange({ filePath: sourcePath, record, beforeText, afterText: '', changeType: 'deleted', diffText }),
          { projectFolder, filePath: sourcePath, turnId, finalContent: '' }))
        continue
      }
      const after = readTrackedText(absoluteTarget)
      if (!after) continue
      let beforeText = null
      let proven = true
      if (kind === 'create') {
        beforeText = knownText === null ? null : ''
      } else {
        const rebuilt = reconstructContentBeforeNativeEdit({ afterText: after.text, diffText, knownText })
        beforeText = rebuilt.proven ? rebuilt.beforeText : knownText
        proven = rebuilt.proven
      }
      const renamed = targetPath !== sourcePath
      const record = recordWrite({ project: projectFolder, filePath: targetPath, newContent: after.text,
        prevContent: renamed ? null : beforeText, source: 'ai_write', note: NATIVE_EDIT_NOTE, threadId, turnId })
      if (renamed) {
        recordWrite({ project: projectFolder, filePath: sourcePath, newContent: '', prevContent: beforeText,
          source: 'ai_write', note: `Moved to ${targetPath}`, threadId, turnId })
        sendArtifactsUpdated(sourcePath)
      }
      recordFileInspection(fileRevisionContext, absoluteTarget, after.bytes)
      sendArtifactsUpdated(targetPath)
      const changeType = kind === 'create' ? 'created' : (renamed ? 'renamed' : 'edited')
      fileChanges.push(withTurnNetFromBaseline(
        buildFileChange({ filePath: targetPath, record, beforeText: kind === 'create' ? '' : beforeText, afterText: after.text,
          changeType, renamedFrom: renamed ? sourcePath : '', diffText, proven }),
        { projectFolder, filePath: targetPath, turnId, finalContent: after.text }))
    } catch (error) {
      console.warn('[native-file-change] could not record a revision:', error?.message || error)
    }
  }
  return fileChanges
}
