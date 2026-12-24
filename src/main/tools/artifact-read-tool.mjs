import fs from 'node:fs'
import path from 'node:path'
import { countLineDelta } from '../../common/chat/diff-math.mjs'
import { previewArtifactRevisionApply, resolveArtifactRevisionApplyContext } from './artifact-apply-tool.mjs'

// What a staged revision would do, read before deciding to apply it. Nothing is written: the
// preview is the same check apply_artifact_revision runs first, so "applies cleanly" here means
// an apply now would go through, and a stale revision gives the same reason apply would.
export async function readArtifactRevision(projectRoot, input = {}) {
  const context = resolveArtifactRevisionApplyContext(projectRoot, input)
  const { revisionId, operationType, targetPath, sourcePath } = context
  let preview = null
  let staleReason = ''
  try {
    preview = await previewArtifactRevisionApply(projectRoot, input)
  } catch (error) {
    staleReason = String(error?.message || error)
  }
  // A plain write (staged as write_file, or with no operation) names what it does to the file: a
  // create when nothing is there yet, else an update.
  const writes = !operationType || operationType === 'write_file'
  const isNew = preview ? preview.prevContent == null : !fs.existsSync(path.resolve(projectRoot, targetPath))
  const operation = writes ? (isNew ? 'create_file' : 'update_file') : operationType
  const pathText = operation === 'move_file' && sourcePath !== targetPath ? `${sourcePath} -> ${targetPath}` : targetPath

  const lines = [`Staged revision ${revisionId}: ${operation} ${pathText}`]
  if (preview) {
    const delta = countLineDelta(preview.prevContent ?? '', preview.content ?? '')
    const base = preview.prevContent == null ? 'new file' : 'against the file on disk now'
    lines.push(preview.alreadyApplied
      ? 'Status: already applied; the file on disk matches it.'
      : `Status: applies cleanly (+${delta.addedLines} -${delta.removedLines} lines, ${base}${preview.merged ? ', merged with later edits' : ''}).`)
  } else {
    lines.push(`Status: would not apply now. ${staleReason}`)
  }
  if (operation === 'delete_file') {
    lines.push('Content: none; applying it deletes the file.')
    return lines.join('\n')
  }
  // The content that would land: the merged result when it applies, else the staged text itself.
  const content = String(preview ? preview.content : context.revision.content ?? '')
  lines.push(`Content${preview ? ' as it would land' : ' as staged'}:`, content)
  return lines.join('\n')
}
