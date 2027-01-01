import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const DEFAULT_GIT_TIMEOUT_MS = 15_000
// Commits run repository hooks; keep reads short without killing a healthy hook.
const COMMIT_GIT_TIMEOUT_MS = 120_000
export const MAX_GIT_OUTPUT_CHARS = 120_000
const MAX_GIT_BUFFER_BYTES = 2 * 1024 * 1024

export const GIT_FILE_DIFF_CONTEXT_LINES = 3

export function normalizeNewlines(value = '') {
  return String(value || '').replace(/\r\n/g, '\n')
}

export function normalizeProjectRoot(projectRoot) {
  const root = String(projectRoot || '').trim()
  if (!root) throw new Error('Project root is required.')
  return path.resolve(root)
}

export async function canonicalizeExistingPath(inputPath = '') {
  const resolved = path.resolve(String(inputPath || '').trim() || '.')
  try {
    return await fs.realpath(resolved)
  } catch {
    return resolved
  }
}

export function normalizeRepoPath(projectRoot, targetPath = '.') {
  const root = normalizeProjectRoot(projectRoot)
  const raw = String(targetPath || '').trim() || '.'
  const abs = path.resolve(root, raw)
  const rel = path.relative(root, abs)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path "${targetPath}" escapes the project root.`)
  }
  return rel ? rel.split(path.sep).join('/') : '.'
}

export function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.trunc(n)))
}

export function trimOutput(value, maxChars = MAX_GIT_OUTPUT_CHARS) {
  const text = String(value || '')
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}\n...[truncated]`
}

export function normalizeRepoPaths(projectRoot, rawPaths) {
  if (!Array.isArray(rawPaths)) return []
  const out = []
  const seen = new Set()
  for (const item of rawPaths) {
    const next = normalizeRepoPath(projectRoot, item)
    if (!next || next === '.') continue
    const key = next.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(next)
  }
  return out
}

export function normalizeCommitMessage(message) {
  const text = String(message || '').trim()
  if (!text) throw new Error('Commit message is required.')
  if (text.includes('\0')) throw new Error('Commit message cannot contain a null character.')
  if (text.length > 16_384) throw new Error('Commit message is too long (max 16384 chars).')
  return text
}

export function normalizeRef(inputRef = 'HEAD') {
  const ref = String(inputRef || 'HEAD').trim()
  if (!ref) return 'HEAD'
  if (ref.startsWith('-')) throw new Error('Invalid git ref.')
  if (ref.includes('\0')) throw new Error('Invalid git ref.')
  return ref
}

export function normalizeGitScope(scope = 'unstaged') {
  const normalized = String(scope || '').trim().toLowerCase()
  return normalized === 'staged' ? 'staged' : 'unstaged'
}

export function normalizeLineSelection(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return 0
  return Math.max(0, Math.trunc(parsed))
}

export function isGitNotRepositoryError(message = '') {
  return /not a git repository/i.test(String(message || ''))
}

/**
 * A plain headline, then Git's own reason: no command line, and none of the marks Git writes for a
 * terminal (its locale is not pinned, so the reason itself is not parsed). A run that Git did not end
 * itself (a timeout, no Git) keeps ADDOM's own explanation.
 */
export function gitSays(headline, run) {
  const said = Number.isInteger(run?.exitCode)
    ? String(run.stderr || '').trim() || String(run.stdout || '').trim()
    : String(run?.error || '').trim()
  const reason = said.replace(/^(?:error|fatal): /gm, '').replace(/\n+Aborting$/, '')
  return reason ? `${headline}\n${reason}` : headline
}

function toGitErrorResult(opName, err, { cwd, timedOut, timeoutMs }) {
  const code = String(err?.code || '').trim().toUpperCase()
  if (code === 'ENOENT') {
    // A missing working folder fails the same way as a missing program.
    if (!existsSync(cwd)) return `This folder no longer exists: ${cwd}`
    return 'Git is not available on this system PATH.'
  }
  const stderr = trimOutput(String(err?.stderr || '').trim(), 12_000)
  const stdout = trimOutput(String(err?.stdout || '').trim(), 12_000)
  const message = String(err?.message || `git ${opName} failed`).trim()
  const reason = timedOut
    ? `git ${opName} timed out after ${timeoutMs / 1000} s.`
    : err?.killed || err?.signal
      ? `git ${opName} was terminated${err.signal ? ` by ${err.signal}` : ''}: ${message}`
      : `git ${opName} failed: ${message}`
  const parts = [reason]
  if (timedOut && opName === 'commit') {
    parts.push('Hook child processes may still be running after Git times out. Check for those processes and check git status and git log before retrying; a hook may have run after the commit was created.')
  }
  if (stderr) parts.push(`stderr:\n${stderr}`)
  if (stdout) parts.push(`stdout:\n${stdout}`)
  return parts.join('\n\n')
}

async function runGitCommand(cwd, args, opName, { allowedExitCodes = [0], protocolOutput = false, env = null } = {}) {
  const normalizedCwd = path.resolve(String(cwd || '').trim() || '.')
  const commandIndex = args.findIndex(arg => !arg.startsWith('-'))
  const command = args[commandIndex]
  // Commits and a rebase's next step run hooks, so both get the commit timeout.
  const timeoutMs = command === 'commit' || command === 'rebase' ? COMMIT_GIT_TIMEOUT_MS : DEFAULT_GIT_TIMEOUT_MS
  const startedAt = performance.now()
  try {
    // Repository-local configuration must not execute code during automatic reads.
    const readOnly = ['status', 'diff', 'diff-index', 'diff-tree', 'log', 'show', 'rev-parse', 'ls-files', 'ls-tree', 'cat-file', 'var', 'config', 'check-ignore', 'grep'].includes(command)
    // Helper checkouts sit under a longer root than the project, so a path that fits there can pass 260 characters here.
    const safeArgs = ['-c', 'core.fsmonitor=false', ...(process.platform === 'win32' ? ['-c', 'core.longpaths=true'] : []), ...(readOnly ? ['-c', 'core.hooksPath=/dev/null'] : []), ...args]
    if (['diff', 'log', 'show'].includes(command)) {
      safeArgs.splice(safeArgs.length - args.length + commandIndex + 1, 0, '--no-ext-diff', '--no-textconv')
    }
    const { stdout, stderr } = await execFileAsync('git', safeArgs, {
      cwd: normalizedCwd,
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: MAX_GIT_BUFFER_BYTES,
      // A read must not rewrite the index: that takes its lock, which can make a commit or stage
      // running at the same moment (an agent's, a terminal's) fail (git-status, BACKGROUND REFRESH).
      ...(env || readOnly ? { env: { ...process.env, ...(readOnly ? { GIT_OPTIONAL_LOCKS: '0' } : {}), ...env } } : {}),
    })
    return {
      ok: true,
      stdout: protocolOutput ? String(stdout || '') : normalizeNewlines(trimOutput(String(stdout || '').trimEnd())),
      stderr: normalizeNewlines(trimOutput(String(stderr || '').trimEnd())),
      exitCode: 0,
      truncated: !protocolOutput && String(stdout || '').trimEnd().length > MAX_GIT_OUTPUT_CHARS,
    }
  } catch (err) {
    // execFile reports its timeout as killed + SIGTERM, without ETIMEDOUT.
    // A buffer overflow or an early external kill must not be called a timeout.
    const timedOut = err?.code === 'ETIMEDOUT' || (
      err?.code == null && err?.killed === true && err?.signal === 'SIGTERM'
      && performance.now() - startedAt >= timeoutMs
    )
    const exitCode = Number.isInteger(err?.code) ? Number(err.code) : null
    if (exitCode != null && allowedExitCodes.includes(exitCode)) {
      return {
        ok: true,
        stdout: normalizeNewlines(trimOutput(String(err?.stdout || '').trimEnd())),
        stderr: normalizeNewlines(trimOutput(String(err?.stderr || '').trimEnd())),
        exitCode,
      }
    }
    return {
      ok: false,
      error: toGitErrorResult(opName, err, { cwd: normalizedCwd, timedOut, timeoutMs }),
      exitCode: timedOut || err?.killed ? null : exitCode,
      truncated: err?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
      stdout: normalizeNewlines(trimOutput(String(err?.stdout || '').trim(), 12_000)),
      // Git's own words, for messages shown to the user without the command line.
      stderr: normalizeNewlines(trimOutput(String(err?.stderr || '').trim(), 12_000)),
      timedOut,
      timeoutMs,
    }
  }
}

export async function runGit(projectRoot, args, opName, options = {}) {
  return runGitCommand(normalizeProjectRoot(projectRoot), args, opName, options)
}

export async function runGitInCwd(cwd, args, opName, options = {}) {
  return runGitCommand(cwd, args, opName, options)
}

export function normalizeFileInputPath(filePath = '') {
  const normalized = String(filePath || '').trim()
  if (!normalized) throw new Error('A file path is required.')
  return normalized
}

export function resolveProjectFilePath(projectRoot, filePath = '') {
  const root = normalizeProjectRoot(projectRoot)
  const normalizedPath = normalizeFileInputPath(filePath)
  const absolutePath = path.resolve(root, normalizedPath)
  const relativePath = path.relative(root, absolutePath)
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new Error(`Path "${filePath}" escapes the project root.`)
  }
  return {
    projectRoot: root,
    absolutePath,
    projectRelativePath: relativePath.split(path.sep).join('/'),
  }
}

export function normalizeRepoRelativePath(repoRoot, absolutePath) {
  const relativePath = path.relative(repoRoot, absolutePath)
  if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    return ''
  }
  return relativePath.split(path.sep).join('/')
}

export function projectRelativePathFromRepoPath(projectRoot, repoRoot, repoRelativePath = '') {
  const raw = String(repoRelativePath || '').trim()
  if (!raw) return ''
  const absolutePath = path.resolve(repoRoot, raw.split('/').join(path.sep))
  const relativePath = path.relative(projectRoot, absolutePath)
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    return ''
  }
  return relativePath.split(path.sep).join('/')
}

export function normalizeStatusPath(value = '') {
  return String(value || '').replace(/\0/g, '').replace(/\\/g, '/').trim()
}

export function resolveRepoRelativeProjectPath(projectRoot, repoRoot, filePath = '') {
  const target = resolveProjectFilePath(projectRoot, filePath)
  const repoRelativePath = normalizeRepoRelativePath(repoRoot, target.absolutePath)
  if (!repoRelativePath) {
    throw new Error(`Path "${filePath}" is not inside the git repository.`)
  }
  return {
    ...target,
    repoRelativePath,
  }
}
