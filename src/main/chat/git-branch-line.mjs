// The checked-out Git branch as one Turn State line, so a switch made between turns (from the Git
// panel or a terminal) is never a surprise. Read straight from Git's HEAD file: the block renders
// synchronously for every request, and a branch read needs no Git process.
import fs from 'node:fs'
import path from 'node:path'

const HEADS = 'refs/heads/'

function readText(file) {
  try { return fs.readFileSync(file, 'utf8').trim() } catch { return '' }
}

// `.git` is a folder, or in a linked worktree a file naming one (gitrepository-layout).
function findGitDir(startFolder) {
  for (let folder = path.resolve(startFolder); ;) {
    const dotGit = path.join(folder, '.git')
    const stat = fs.statSync(dotGit, { throwIfNoEntry: false })
    if (stat?.isDirectory()) return dotGit
    const linked = stat?.isFile() ? /^gitdir: (.+)$/m.exec(readText(dotGit))?.[1] : ''
    if (linked) return path.resolve(folder, linked.trim())
    const parent = path.dirname(folder)
    if (parent === folder) return ''
    folder = parent
  }
}

function branchOf(ref) {
  // `.invalid` is the placeholder a reftable repository keeps in HEAD.
  return ref.startsWith(HEADS) && ref !== `${HEADS}.invalid` ? ref.slice(HEADS.length) : ''
}

export function renderGitBranchLine(projectRoot = '') {
  const gitDir = projectRoot ? findGitDir(projectRoot) : ''
  const head = gitDir ? readText(path.join(gitDir, 'HEAD')) : ''
  if (!head) return ''
  if (head.startsWith('ref: ')) {
    const branch = branchOf(head.slice('ref: '.length).trim())
    return branch ? `Git branch checked out: ${branch}` : ''
  }
  const rebasing = ['rebase-merge', 'rebase-apply'].map((dir) => branchOf(readText(path.join(gitDir, dir, 'head-name')))).find(Boolean)
  return rebasing
    ? `Git branch checked out: none, a rebase of ${rebasing} is in progress`
    : `Git branch checked out: none, HEAD is detached at ${head.slice(0, 9)}`
}

export const gitBranchSource = (projectRoot) => () => renderGitBranchLine(projectRoot)
