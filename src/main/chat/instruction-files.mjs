import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

import { isGitNotRepositoryError, runGitInCwd } from '../tools/git-tools-runtime.mjs'
import { withFileMutationLocks } from '../tools/file-revision-context.mjs'
import { PROJECT_CONTEXT_KEYS, PROJECT_CONTEXT_MAX_FILE_BYTES, instructionFilePath, projectContextHash, readInstructionFileText } from './project-context.mjs'

// Reading and writing the user's instruction files (global ADDOM.md, the project's AGENTS.md and ADDOM.md)
// for the panel and update_instructions. Every write checks the revision the writer started from, so a
// change made elsewhere in the meantime is never overwritten silently.

export const ABSENT_REVISION = 'absent'

export class InstructionFileConflictError extends Error {
  constructor(current) {
    super('The file changed since it was last read.')
    this.code = 'instruction_file_conflict'
    this.current = current
  }
}

function targetPath(key, folders) {
  if (!PROJECT_CONTEXT_KEYS.includes(key)) throw new Error(`Unknown instruction file "${key}".`)
  const filePath = instructionFilePath(key, folders)
  if (!filePath) throw new Error(key === 'global' ? 'ADDOM\'s data folder is not known.' : 'No project folder is open.')
  return filePath
}

async function readCurrent(filePath, key) {
  const read = await readInstructionFileText(filePath, { linksAnywhere: key === 'global' })
  if (read.status === 'ok') {
    const linked = (await fs.lstat(filePath).catch(() => null))?.isSymbolicLink() === true
    return { exists: true, text: read.text, revision: read.hash, ...(linked ? { linked } : {}) }
  }
  if (read.status === 'absent') {
    // A folder (or other non-file) under the name is not something ADDOM may replace.
    const occupied = await fs.lstat(filePath).then(() => true, () => false)
    if (occupied) throw Object.assign(new Error(`${filePath} is not a file.`), { code: 'instruction_file_not_file' })
    return { exists: false, text: '', revision: ABSENT_REVISION }
  }
  if (read.status === 'too_large') throw Object.assign(new Error('The file is over 4 MiB.'), { code: 'instruction_file_too_large' })
  if (read.error === 'links_outside_folder') {
    throw Object.assign(new Error(`${path.basename(filePath)} is a link to a file outside its folder; ADDOM does not read or replace it.`),
      { code: 'instruction_file_outside_folder' })
  }
  throw Object.assign(new Error(`ADDOM could not read ${path.basename(filePath)} (${read.error}).`), { code: 'instruction_file_unreadable' })
}

// Whether git keeps the project file out: no repository, tracked, ignored (and by which rule), or untracked.
export async function instructionFileGitState(projectFolder, fileName) {
  const probe = await runGitInCwd(projectFolder, ['rev-parse', '--show-toplevel'], 'rev-parse')
  if (!probe.ok) return { state: isGitNotRepositoryError(probe.error) ? 'no_repository' : 'unknown' }
  const tracked = await runGitInCwd(projectFolder, ['ls-files', '--error-unmatch', '--', fileName], 'ls-files',
    { allowedExitCodes: [1] })
  if (tracked.ok && tracked.exitCode === 0) return { state: 'tracked' }
  // The plain check decides: verbose mode also exits 0 for a matching negation ("!ADDOM.md"), which
  // means the file is NOT ignored. Verbose output only names the rule that ignores it.
  const ignored = await runGitInCwd(projectFolder, ['check-ignore', '-q', '--no-index', '--', fileName], 'check-ignore',
    { allowedExitCodes: [1] })
  if (!ignored.ok) return { state: 'unknown' }
  if (ignored.exitCode !== 0) {
    // Verbose output for a path that is not ignored names a negation that includes it again.
    const rule = await runGitInCwd(projectFolder, ['check-ignore', '-v', '--no-index', '--', fileName], 'check-ignore',
      { allowedExitCodes: [1] })
    const reincludedBy = rule.ok && rule.exitCode === 0 ? String(rule.stdout || '').split('\t')[0] : ''
    return { state: 'untracked', ...(reincludedBy ? { reincludedBy } : {}) }
  }
  const rule = await runGitInCwd(projectFolder, ['check-ignore', '-v', '--no-index', '--', fileName], 'check-ignore',
    { allowedExitCodes: [1] })
  return { state: 'ignored', source: String(rule.stdout || '').split(/\t/)[0].replace(/:\d+:.*$/, '') }
}

// Keeps the project's ADDOM.md out of git before its private text is written. The entry goes in the file
// `git rev-parse --git-path info/exclude` names (shared by every linked worktree), relative to the
// repository root, so a project opened in a subfolder is covered too. A tracked file is left alone.
export async function ensureInstructionFileExcluded(projectFolder, fileName = 'ADDOM.md') {
  const before = await instructionFileGitState(projectFolder, fileName)
  // A rule that includes the file again wins over the exclude file, so no entry is written.
  if (before.state !== 'untracked' || before.reincludedBy) return before
  const [prefix, gitPath] = await Promise.all([
    runGitInCwd(projectFolder, ['rev-parse', '--show-prefix'], 'rev-parse'),
    runGitInCwd(projectFolder, ['rev-parse', '--git-path', 'info/exclude'], 'rev-parse'),
  ])
  if (!prefix.ok || !gitPath.ok) return { state: 'unknown' }
  // The path git prints is relative to the folder it ran in.
  const excludePath = path.resolve(projectFolder, String(gitPath.stdout || '').trim())
  // A folder name can hold gitignore pattern characters; escaped, they match only themselves.
  const literal = value => value.replace(/[\\*?[\]!#]/g, character => `\\${character}`)
  const entry = `/${literal(String(prefix.stdout || '').trim())}${literal(fileName)}`
  await fs.mkdir(path.dirname(excludePath), { recursive: true })
  const existing = await fs.readFile(excludePath, 'utf8').catch(error => { if (error?.code === 'ENOENT') return ''; throw error })
  if (!existing.split(/\r?\n/).includes(entry)) {
    await fs.writeFile(excludePath, `${existing}${existing && !existing.endsWith('\n') ? '\n' : ''}${entry}\n`, 'utf8')
  }
  const after = await instructionFileGitState(projectFolder, fileName)
  return after.state === 'ignored' ? { ...after, excludeEntry: entry } : after
}

export function instructionFileNotKeptOut(git = {}) {
  return Object.assign(new Error(git.state === 'untracked'
    ? `ADDOM cannot keep ADDOM.md out of git: a rule in this repository includes it again${git.reincludedBy ? ` (${git.reincludedBy})` : ''}. Nothing was written.`
    : `ADDOM could not check whether git would keep ADDOM.md out (${git.state || 'unknown'}). Nothing was written.`),
  { code: 'instruction_file_not_kept_out', git })
}

// One file as it is on disk now, for the panel or a tool preview.
export async function readInstructionFile(key, { projectFolder = '', userDataPath = '' } = {}) {
  const filePath = targetPath(key, { projectFolder, userDataPath })
  const current = await readCurrent(filePath, key)
  const git = key === 'global' ? null : await instructionFileGitState(projectFolder, path.basename(filePath))
  return { key, path: filePath, ...current, git }
}

// Reading a link is allowed by the loader. Editing through it would either detach the link
// or change a different file from the one named on the approval card.
export function assertInstructionFileWritable(current) {
  if (current.linked) throw Object.assign(new Error('This instruction file is a symbolic link. Edit its target directly.'),
    { code: 'instruction_file_linked' })
}

// Stage first, then publish a new file without replacing an intervening creation.
// For replacements recheck the revision immediately before the atomic rename.
export async function writeInstructionFile(key, { projectFolder = '', userDataPath = '', content = '', expectedRevision = '' } = {}) {
  const filePath = targetPath(key, { projectFolder, userDataPath })
  const text = String(content)
  if (Buffer.byteLength(text, 'utf8') > PROJECT_CONTEXT_MAX_FILE_BYTES) {
    throw Object.assign(new Error('The file would be over 4 MiB.'), { code: 'instruction_file_too_large' })
  }
  return withFileMutationLocks([filePath], async () => {
    const current = await readCurrent(filePath, key)
    assertInstructionFileWritable(current)
    if (current.revision !== expectedRevision) throw new InstructionFileConflictError(current)
    let git = null
    if (key === 'project' && !current.exists) {
      git = await ensureInstructionFileExcluded(projectFolder, path.basename(filePath))
      // The private file is created only where git keeps it out (or there is no repository): a rule that
      // re-includes it, or a git ADDOM cannot query, would leave the private text ready to be committed.
      // A tracked file (deleted from the working tree) is the user's choice to share it, so it is allowed.
      if (!['ignored', 'no_repository', 'tracked'].includes(git.state)) throw instructionFileNotKeptOut(git)
    }
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    const mode = key === 'agents' ? 0o666 : 0o600
    const temporary = `${filePath}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(temporary, text, { flag: 'wx', mode })
      if (current.exists) {
        const latest = await readCurrent(filePath, key)
        assertInstructionFileWritable(latest)
        if (latest.revision !== expectedRevision) throw new InstructionFileConflictError(latest)
        await fs.rename(temporary, filePath)
      } else {
        try {
          await fs.link(temporary, filePath)
        } catch (error) {
          if (error?.code === 'EEXIST') throw new InstructionFileConflictError(await readCurrent(filePath, key))
          if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'].includes(error?.code)) throw error
          try {
            await fs.writeFile(filePath, text, { flag: 'wx', mode })
          } catch (writeError) {
            if (writeError?.code === 'EEXIST') throw new InstructionFileConflictError(await readCurrent(filePath, key))
            throw writeError
          }
        }
      }
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {})
    }
    return { key, path: filePath, previous: current, revision: projectContextHash(text), text, ...(git ? { git } : {}) }
  })
}
