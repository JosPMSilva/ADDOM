import fs from 'node:fs/promises'
import path from 'node:path'
import { classifyPathAccess } from './path-guards.mjs'

export function recordTurnRenameCommitPaths(loop, changes, { isError, turnId, projectFolder }) {
  if (isError || !Array.isArray(changes)) return
  loop.gitRenamePairs ||= []
  loop.gitRenamePairs.push(...changes.filter((change) => change?.renamedFrom && change?.filePath)
    .map((change) => ({ oldPath: change.renamedFrom, newPath: change.filePath, turnId, projectFolder })))
}

export async function expandTurnRenameCommitPaths(projectRoot, paths, options, { normalizeRepoPath, runGit }) {
  if (!options?.turnId || !Array.isArray(options.gitRenamePairs)) return paths
  const root = path.resolve(projectRoot)
  const pairs = options.gitRenamePairs.filter((pair) => pair?.turnId === options.turnId
    && path.resolve(String(pair?.projectFolder || '')) === root)
  const expanded = new Set(paths)
  // Walk backwards so A -> B -> C includes the original tracked source A.
  for (const pair of [...pairs].reverse()) {
    const oldPath = normalizeRepoPath(root, pair.oldPath)
    const newPath = normalizeRepoPath(root, pair.newPath)
    if (!expanded.has(newPath) || oldPath === '.' || newPath === '.') continue
    const access = classifyPathAccess(root, oldPath)
    if (access.escapesProjectRoot || access.escapesProjectRootViaSymlink) continue
    try { await fs.lstat(path.resolve(root, oldPath)); continue } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    const tracked = await runGit(root, ['--literal-pathspecs', 'ls-files', '--error-unmatch', '--', oldPath], 'ls-files')
    if (tracked.ok) expanded.add(oldPath)
    else if (pairs.some((prior) => normalizeRepoPath(root, prior.newPath) === oldPath)) expanded.add(oldPath)
  }
  // Intermediate names in a chain are neither on disk nor in the index.
  const selected = []
  for (const filePath of expanded) {
    if (paths.includes(filePath)) { selected.push(filePath); continue }
    const tracked = await runGit(root, ['--literal-pathspecs', 'ls-files', '--error-unmatch', '--', filePath], 'ls-files')
    if (tracked.ok) selected.push(filePath)
  }
  return selected
}
