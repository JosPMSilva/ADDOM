import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'



function hasGitBinary() {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}


function runGit(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' })
}


function commitFile(repoRoot, filePath, content, message) {
  fs.writeFileSync(path.join(repoRoot, filePath), content, 'utf8')
  runGit(repoRoot, ['add', '--', filePath])
  runGit(repoRoot, ['commit', '-m', message])
}


function commitAll(repoRoot, message) {
  runGit(repoRoot, ['add', '--all'])
  runGit(repoRoot, ['commit', '-m', message])
}


function createNumberedFile(lineCount = 14) {
  return Array.from({ length: lineCount }, (_value, index) => `line ${index + 1}`).join('\n') + '\n'
}


async function withTempRepo(fn) {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-tools-'))
  try {
    runGit(repoRoot, ['init'])
    runGit(repoRoot, ['config', 'user.email', 'test@addom.local'])
    runGit(repoRoot, ['config', 'user.name', 'ADDOM Test'])
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'hello\n', 'utf8')
    runGit(repoRoot, ['add', '.'])
    runGit(repoRoot, ['commit', '-m', 'initial commit'])
    return await fn(repoRoot)
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true })
  }
}
const HAS_GIT = hasGitBinary()
export { HAS_GIT, runGit, commitFile, commitAll, createNumberedFile, withTempRepo }
