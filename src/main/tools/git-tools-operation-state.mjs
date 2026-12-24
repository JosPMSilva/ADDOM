// What Git operation is in progress in a working tree (merge, rebase, cherry-pick, revert), and the
// names of its two sides, read from the state files Git writes under the worktree's git dir.
// A conflicted `git stash pop` writes no state file, so it reads as `none` here; the panel then
// names the sides from the conflict markers.
import fs from 'node:fs/promises'
import path from 'node:path'

import { parseConflictBlocks } from './git-conflict-blocks.mjs'
import { runGitInCwd } from './git-tools-runtime.mjs'

const STATE_FILES = ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'MERGE_MSG', 'sequencer']

async function exists(target) {
  try {
    await fs.stat(target)
    return true
  } catch {
    return false
  }
}

async function readText(target) {
  try {
    return await fs.readFile(target, 'utf8')
  } catch {
    return ''
  }
}

function shortBranch(ref = '') {
  return String(ref || '').trim().replace(/^refs\/heads\//, '').replace(/^refs\/remotes\//, '')
}

// A branch or remote branch whose tip is this commit, else the short commit id.
async function nameCommit(repoRoot, rev) {
  const nameRun = await runGitInCwd(repoRoot, ['name-rev', '--name-only', '--no-undefined', '--refs=refs/heads/*', '--refs=refs/remotes/*', rev], 'name-rev')
  const name = nameRun.ok ? String(nameRun.stdout || '').trim().replace(/^remotes\//, '') : ''
  if (name && !/[~^]/.test(name)) return { name, isBranch: true }
  const shaRun = await runGitInCwd(repoRoot, ['rev-parse', '--short', rev], 'rev-parse')
  return { name: shaRun.ok ? String(shaRun.stdout || '').trim() : '', isBranch: false }
}

// MERGE_MSG as a commit message: Git's comment lines (such as "# Conflicts:") removed.
export function cleanMergeMessage(text = '') {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// The conflict kind of one status entry, from its two-letter porcelain code.
const CONFLICT_KINDS = {
  UU: 'both_modified',
  AA: 'both_added',
  DD: 'both_deleted',
  DU: 'deleted_by_us',
  UD: 'deleted_by_them',
  AU: 'added_by_us',
  UA: 'added_by_them',
}

export function readConflictKind(stagedCode = '', unstagedCode = '') {
  return CONFLICT_KINDS[`${stagedCode || ' '}${unstagedCode || ' '}`] || ''
}

// The branch a rebase will put back when it ends: HEAD is detached meanwhile.
export async function readRebasingBranch(cwd) {
  const dirs = ['rebase-merge', 'rebase-apply']
  const run = await runGitInCwd(cwd, ['rev-parse', ...dirs.flatMap((dir) => ['--git-path', `${dir}/head-name`])], 'rev-parse')
  if (!run.ok) return ''
  for (const file of String(run.stdout || '').split(/\r?\n/).filter(Boolean)) {
    const ref = (await readText(path.resolve(cwd, file))).trim()
    if (ref.startsWith('refs/heads/')) return shortBranch(ref)
  }
  return ''
}

function operationId(kind, ...parts) {
  return [kind, ...parts.map((part) => String(part || '').trim().replace(/\s+/g, ','))].join(':')
}

// The sequencer's todo list starts with the commit being applied, or the one just committed by hand.
async function readSequence(dir) {
  const [todo, head] = await Promise.all([readText(path.join(dir, 'todo')), readText(path.join(dir, 'head'))])
  const steps = todo.split('\n').filter((line) => /^(pick|revert) /.test(line))
  if (steps.length === 0) return { kind: '', remaining: 0, head: '' }
  return { kind: steps[0].startsWith('revert') ? 'revert' : 'cherry_pick', remaining: steps.length - 1, head }
}

/** Each unmerged path's index stages, `<mode> <blob> <stage>`, by repo-relative path. */
export async function readUnmergedStages(repoRoot) {
  const run = await runGitInCwd(repoRoot, ['ls-files', '--unmerged', '-z'], 'ls-files')
  const byPath = new Map()
  for (const record of run.ok ? String(run.stdout || '').split('\0').filter(Boolean) : []) {
    const tab = record.indexOf('\t')
    const name = record.slice(tab + 1)
    byPath.set(name, [...(byPath.get(name) || []), record.slice(0, tab)])
  }
  return byPath
}

/**
 * What a whole-file choice was made on: the conflict's stages and the file as it was then. A later
 * edit, or a merge that became a rebase (which swaps the sides), gives another stamp.
 */
export async function readConflictStamp(repoRoot, repoRelativePath, stages) {
  const info = await fs.stat(path.join(repoRoot, ...repoRelativePath.split('/'))).catch(() => null)
  return [...(stages.get(repoRelativePath) || []), info ? `${info.mtimeMs}:${info.size}` : 'missing'].join('|')
}

/** The stashes a conflicted pop can have come from: those whose files are the conflict's "theirs" side. */
export async function findConflictStashes(repoRoot, stages) {
  const paths = [...stages.keys()]
  if (paths.length === 0) return []
  // What `git stash list` runs, with each stash's change to these paths against the commit it was made on.
  const run = await runGitInCwd(repoRoot, [
    '--literal-pathspecs', 'log', '-g', '--first-parent', '-m', '--format=%x01%H', '--raw', '--no-abbrev', '--no-renames', '-z',
    'refs/stash', '--', ...paths,
  ], 'log')
  if (!run.ok) return []
  const theirs = (name) => stages.get(name).find((stage) => stage.endsWith(' 3'))?.split(' ')[1] || ''
  return String(run.stdout || '').split('\x01').slice(1).flatMap((record) => {
    const [id, ...fields] = record.split('\0').map((field) => field.trim())
    const blobs = new Map()
    for (let at = 0; at < fields.length; at += 1) {
      if (!fields[at].startsWith(':')) continue
      blobs.set(fields[at + 1], fields[at].split(' ')[3].replace(/^0+$/, ''))
      at += 1
    }
    return paths.every((name) => blobs.has(name) && blobs.get(name) === theirs(name)) ? [id] : []
  })
}

/**
 * @returns {Promise<{ kind: 'merge'|'rebase'|'cherry_pick'|'revert'|'none', current: string,
 *   incoming: string, incomingIsBranch: boolean, id: string, commit?: string, paused?: boolean, remaining?: number, message: string, sides: { ours: 'yours'|'incoming', theirs: 'yours'|'incoming' },
 *   oursName: string, theirsName: string }>}
 * `oursName`/`theirsName` name Git's stage 2 ("ours", HEAD) and stage 3 ("theirs") sides. In a rebase
 * HEAD is the branch being rebased onto, so "ours" is the incoming side and "theirs" is yours.
 * `id` tells this operation from a later one of the same kind. `remaining` counts the commits a
 * cherry-pick or revert of several still has after this one; `paused` means it waits between two.
 */
export async function readGitOperationState(repoRoot, { currentBranch = '' } = {}) {
  const none = { kind: 'none', current: currentBranch, incoming: '', incomingIsBranch: false, id: '', message: '', sides: { ours: 'yours', theirs: 'incoming' }, oursName: currentBranch, theirsName: '' }
  const pathRun = await runGitInCwd(repoRoot, ['rev-parse', ...STATE_FILES.flatMap((name) => ['--git-path', name])], 'rev-parse')
  if (!pathRun.ok) return none
  const resolved = String(pathRun.stdout || '').split(/\r?\n/).filter(Boolean).map((p) => path.resolve(repoRoot, p))
  if (resolved.length !== STATE_FILES.length) return none
  const files = Object.fromEntries(STATE_FILES.map((name, index) => [name, resolved[index]]))
  const [hasMerge, hasRebaseMerge, hasRebaseApply, hasPick, hasRevert] = await Promise.all(
    ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'].map((name) => exists(files[name])),
  )

  if (hasRebaseMerge || hasRebaseApply) {
    const dir = hasRebaseMerge ? files['rebase-merge'] : files['rebase-apply']
    const [headName, onto, origHead] = await Promise.all(['head-name', 'onto', 'orig-head'].map((name) => readText(path.join(dir, name))))
    const yours = shortBranch(headName) || currentBranch
    const named = onto.trim() ? await nameCommit(repoRoot, onto.trim()) : { name: '', isBranch: false }
    const incoming = named.name
    return { kind: 'rebase', id: operationId('rebase', origHead, onto), current: yours, incoming, incomingIsBranch: named.isBranch, message: '', sides: { ours: 'incoming', theirs: 'yours' }, oursName: incoming, theirsName: yours }
  }

  const sequence = await readSequence(files.sequencer)
  const message = cleanMergeMessage(await readText(files.MERGE_MSG))
  if (hasMerge) {
    const { name: incoming, isBranch } = await nameCommit(repoRoot, 'MERGE_HEAD')
    return { kind: 'merge', id: operationId('merge', await readText(files.MERGE_HEAD)), current: currentBranch, incoming, incomingIsBranch: isBranch, message, sides: { ours: 'yours', theirs: 'incoming' }, oursName: currentBranch, theirsName: incoming }
  }
  if (hasPick || hasRevert) {
    const kind = hasPick ? 'cherry_pick' : 'revert'
    const rev = hasPick ? 'CHERRY_PICK_HEAD' : 'REVERT_HEAD'
    const shaRun = await runGitInCwd(repoRoot, ['rev-parse', '--short', rev], 'rev-parse')
    const commit = shaRun.ok ? String(shaRun.stdout || '').trim() : ''
    const { name: incoming, isBranch } = await nameCommit(repoRoot, rev)
    return { kind, id: operationId(kind, await readText(files[rev])), remaining: sequence.remaining, current: currentBranch, incoming, incomingIsBranch: isBranch, commit, message, sides: { ours: 'yours', theirs: 'incoming' }, oursName: currentBranch, theirsName: incoming }
  }
  // Committed by hand between two commits of a longer cherry-pick or revert: no commit is being
  // applied, yet Git still holds the rest (git-cherry-pick, "SEQUENCER SUBCOMMANDS").
  if (sequence.kind) return { ...none, kind: sequence.kind, id: operationId(sequence.kind, sequence.head), paused: true, remaining: sequence.remaining }
  return none
}

const MAX_MARKER_LINES = 200
const MARKER_LINE = /^(.+):(\d+): leftover conflict marker$/

// `git diff --check` names each leftover conflict marker line (git-diff, --check). It also reports
// whitespace problems with the same exit code, so only marker lines count. Paths are repo-relative.
export async function readConflictMarkerLines(repoRoot, repoRelativePaths = []) {
  const paths = Array.isArray(repoRelativePaths) ? repoRelativePaths.filter(Boolean) : []
  const run = await runGitInCwd(
    repoRoot,
    ['-c', 'core.quotepath=off', '--literal-pathspecs', 'diff', '--check', ...(paths.length ? ['--', ...paths] : [])],
    'diff',
    { allowedExitCodes: [0, 2] },
  )
  const byPath = new Map()
  if (!run.ok) return { ok: false, error: run.error, byPath }
  for (const line of String(run.stdout || '').split('\n')) {
    const match = MARKER_LINE.exec(line.trimEnd())
    if (!match) continue
    const lines = byPath.get(match[1]) || []
    if (lines.length < MAX_MARKER_LINES) lines.push(Number(match[2]))
    byPath.set(match[1], lines)
  }
  // A file with nothing reported may still hold the longer markers below.
  await Promise.all(paths.filter((name) => !byPath.has(name)).map(async (name) => {
    const text = await readSmallText(path.join(repoRoot, ...name.split('/')))
    if (!text.includes('<<<<<<<<')) return
    const { blocks } = parseConflictBlocks(text, { markerSize: await readConflictMarkerSize(repoRoot, name, text) })
    const lines = blocks.flatMap((block) => [block.start, block.baseAt, block.middle, block.end].filter((at) => at >= 0).map((at) => at + 1))
    if (lines.length > 0) byPath.set(name, lines.slice(0, MAX_MARKER_LINES))
  }))
  return { ok: true, byPath }
}

// Git's own test for binary content (xdiff's buffer_is_binary): a NUL in the first 8000 bytes.
const BINARY_SNIFF_BYTES = 8000

export function isBinaryContent(buffer) {
  return Boolean(buffer) && buffer.subarray(0, BINARY_SNIFF_BYTES).includes(0)
}

// A PDF can be all text bytes, which Git then counts as lines; nobody reads it as lines.
export function isPdfPath(filePath = '') {
  return /\.pdf$/i.test(String(filePath || ''))
}

export async function isBinaryWorktreeFile(absolutePath) {
  if (isPdfPath(absolutePath)) return true
  let handle = null
  try {
    handle = await fs.open(absolutePath, 'r')
    const buffer = Buffer.alloc(BINARY_SNIFF_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, BINARY_SNIFF_BYTES, 0)
    return isBinaryContent(buffer.subarray(0, bytesRead))
  } catch {
    return false
  } finally {
    await handle?.close().catch(() => {})
  }
}

// The `conflict-marker-size` attribute (gitattributes) changes the marker length from 7. When both
// sides renamed a file, Git marks its contents one character longer (and `--check` misses those), so
// the longer size is used when only it finds conflicts in `text`.
export async function readConflictMarkerSize(repoRoot, repoRelativePath, text = '') {
  const run = await runGitInCwd(repoRoot, ['check-attr', '-z', 'conflict-marker-size', '--', repoRelativePath], 'check-attr')
  const value = run.ok ? String(run.stdout || '').split('\0')[2] : ''
  const size = Number.parseInt(value, 10)
  const own = Number.isInteger(size) && size > 0 && size < 100 ? size : 7
  const finds = (markerSize) => parseConflictBlocks(text, { markerSize }).blocks.length > 0
  return finds(own) || !finds(own + 1) ? own : own + 1
}

// Conflicts the app can edit are in files up to this size; larger ones open in the editor.
export const MAX_CONFLICT_TEXT_BYTES = 512 * 1024

async function readSmallText(absolutePath) {
  const info = await fs.stat(absolutePath).catch(() => null)
  return info?.isFile() && info.size <= MAX_CONFLICT_TEXT_BYTES ? readText(absolutePath) : ''
}
