import { runGitInCwd } from './git-tools-runtime.mjs'

export function parseGitIdentity(value = '') {
  const match = String(value).trim().match(/^(.+) <([^<>]+)> \d+ [+-]\d+$/)
  return match ? { name: match[1], email: match[2] } : null
}

export async function readGitCommitIdentity(repoRoot) {
  const [author, committer] = await Promise.all([
    runGitInCwd(repoRoot, ['var', 'GIT_AUTHOR_IDENT'], 'var'),
    runGitInCwd(repoRoot, ['var', 'GIT_COMMITTER_IDENT'], 'var'),
  ])
  return {
    author: author.ok ? parseGitIdentity(author.stdout) : null,
    committer: committer.ok ? parseGitIdentity(committer.stdout) : null,
  }
}
