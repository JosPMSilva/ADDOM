import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import { resolveGitFileRepo } from './git-tools-file-repo.mjs'
import { buildFileMutationUnavailable } from './git-tools-diff-details.mjs'
import { collectGitStatusEntries, findStatusEntryForRepoPath } from './git-tools-status.mjs'
import { normalizeFileInputPath, runGitInCwd } from './git-tools-runtime.mjs'
import {
  readConflictMarkerLines,
  readConflictMarkerSize,
  readConflictStamp,
  readUnmergedStages,
} from './git-tools-operation-state.mjs'
import { resolveConflictBlock } from './git-conflict-blocks.mjs'

const RESOLVE_CHOICES = new Set(['keep', 'delete', 'ours', 'theirs'])

/**
 * Mark one conflicted file resolved: the only way an unmerged path enters the index from the panel.
 * - keep: stage the file as it is, refused while `git diff --check` finds conflict markers in it,
 *   unless `force` (a file whose text really contains marker-like lines);
 * - delete: remove it (a delete/change conflict where the deletion wins);
 * - ours / theirs: take one side whole (binary files), then stage it.
 * The last three replace or remove the file, so `stamp` must still match what the choice was made on.
 */
export async function markGitResolved(projectRoot, input = {}) {
  const filePath = normalizeFileInputPath(input?.filePath || input?.path || '')
  const choice = RESOLVE_CHOICES.has(input?.choice) ? input.choice : 'keep'
  const repoInfo = await resolveGitFileRepo(projectRoot, filePath)
  if (!repoInfo.ok) return repoInfo
  if (!repoInfo.insideWorkTree) {
    return buildFileMutationUnavailable('no_repo', 'The selected file is not inside a git repository.')
  }
  const statusResult = await collectGitStatusEntries(projectRoot, repoInfo)
  if (!statusResult.ok) return statusResult
  const fileStatus = findStatusEntryForRepoPath(statusResult.entries, repoInfo.relativePath)
  if (!fileStatus?.isConflicted) {
    return buildFileMutationUnavailable('not_conflicted', 'The selected file has no merge conflict.')
  }
  const root = repoInfo.repoRoot
  const target = repoInfo.relativePath
  if (choice !== 'keep' && String(input?.stamp || '') !== await readConflictStamp(root, target, await readUnmergedStages(root))) {
    return { ok: false, error: 'file_changed', message: `${repoInfo.projectRelativePath} changed since it was shown. Look again, then choose.` }
  }
  if (choice === 'keep' && input?.force !== true) {
    const markers = await readConflictMarkerLines(root, [target])
    if (!markers.ok) return { ok: false, error: 'mark_resolved_failed', message: markers.error }
    const lines = markers.byPath.get(target) || []
    if (lines.length > 0) {
      return {
        ok: false,
        error: 'conflict_markers_left',
        message: `Conflict markers remain in ${repoInfo.projectRelativePath} (lines ${lines.slice(0, 6).join(', ')}${lines.length > 6 ? ', …' : ''}).`,
        lines,
        filePath: repoInfo.projectRelativePath,
      }
    }
  }
  if (choice === 'ours' || choice === 'theirs') {
    const checkoutRun = await runGitInCwd(root, ['--literal-pathspecs', 'checkout', `--${choice}`, '--', target], 'checkout')
    if (!checkoutRun.ok) return { ok: false, error: 'mark_resolved_failed', message: checkoutRun.error }
  }
  const resolveRun = choice === 'delete'
    ? await runGitInCwd(root, ['--literal-pathspecs', 'rm', '--quiet', '--', target], 'rm')
    : await runGitInCwd(root, ['--literal-pathspecs', 'add', '--', target], 'add')
  if (!resolveRun.ok) return { ok: false, error: 'mark_resolved_failed', message: resolveRun.error }
  return {
    ok: true,
    status: 'ok',
    action: 'mark_resolved',
    choice,
    filePath: repoInfo.projectRelativePath,
    repoRoot: root,
  }
}

const KEEP_SIDE_CHOICES = new Set(['ours', 'theirs', 'both', 'both_theirs_first'])

/**
 * Keeps one side of one conflict region (`ours`, `theirs`, `both` or `both_theirs_first`) in the working
 * file. The file must still hash as the card read it, so an edit made since is never overwritten.
 * The write goes to a temporary file that replaces the original, keeping line endings and a BOM.
 */
// Said in plain words: the system's own text names ADDOM's temporary file.
function keepSideFailed(error, file) {
  const code = String(error?.code || '')
  const message = ['EPERM', 'EACCES', 'EBUSY'].includes(code)
    ? `ADDOM couldn't change ${file}: it is read-only or another program has it open.`
    : `ADDOM couldn't change ${file}${code ? ` (${code})` : ''}.`
  return { ok: false, error: 'keep_side_failed', message }
}

export async function keepGitConflictSide(projectRoot, input = {}) {
  const filePath = normalizeFileInputPath(input?.filePath || input?.path || '')
  const choice = String(input?.choice || '')
  const blockIndex = Number(input?.index)
  if (!KEEP_SIDE_CHOICES.has(choice)) return { ok: false, error: 'invalid_choice', message: 'Choose ours, theirs or both.' }
  if (!Number.isInteger(blockIndex) || blockIndex < 0) return { ok: false, error: 'conflict_not_found', message: 'That conflict is no longer in the file.' }
  const repoInfo = await resolveGitFileRepo(projectRoot, filePath)
  if (!repoInfo.ok) return repoInfo
  if (!repoInfo.insideWorkTree) {
    return buildFileMutationUnavailable('no_repo', 'The selected file is not inside a git repository.')
  }
  const statusResult = await collectGitStatusEntries(projectRoot, repoInfo)
  if (!statusResult.ok) return statusResult
  if (!findStatusEntryForRepoPath(statusResult.entries, repoInfo.relativePath)?.isConflicted) {
    return buildFileMutationUnavailable('not_conflicted', 'The selected file has no merge conflict.')
  }
  let buffer
  try {
    buffer = await fs.readFile(repoInfo.absolutePath)
  } catch (error) {
    return keepSideFailed(error, repoInfo.projectRelativePath)
  }
  const hash = createHash('sha256').update(buffer).digest('hex')
  if (String(input?.hash || '') !== hash) {
    return { ok: false, error: 'file_changed', message: `${repoInfo.projectRelativePath} changed since it was shown. Look again, then choose.` }
  }
  // Only UTF-8 text is rewritten: another encoding would lose its non-ASCII bytes.
  const text = buffer.toString('utf8')
  if (!Buffer.from(text, 'utf8').equals(buffer)) {
    return { ok: false, error: 'not_utf8', message: `${repoInfo.projectRelativePath} is not UTF-8 text. Resolve it in the editor, then mark it resolved.` }
  }
  const markerSize = await readConflictMarkerSize(repoInfo.repoRoot, repoInfo.relativePath, text)
  const resolved = resolveConflictBlock(text, blockIndex, choice, { markerSize })
  if (!resolved.ok) return { ok: false, error: resolved.error, message: 'That conflict is no longer in the file.' }
  const temporary = `${repoInfo.absolutePath}.${process.pid}.${Date.now().toString(36)}.tmp`
  try {
    // The replacement keeps the file's mode (an executable script stays executable).
    const { mode } = await fs.stat(repoInfo.absolutePath)
    await fs.writeFile(temporary, resolved.text, { encoding: 'utf8', mode })
    await fs.rename(temporary, repoInfo.absolutePath)
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {})
    return keepSideFailed(error, repoInfo.projectRelativePath)
  }
  return {
    ok: true,
    action: 'keep_side',
    choice,
    index: blockIndex,
    remaining: resolved.remaining,
    filePath: repoInfo.projectRelativePath,
  }
}
