import path from 'node:path'
import { resolveExistingGitProbeCwd } from './git-tools-status.mjs'
import {
  canonicalizeExistingPath,
  isGitNotRepositoryError,
  normalizeRepoRelativePath,
  resolveProjectFilePath,
  runGitInCwd,
} from './git-tools-runtime.mjs'

export async function resolveGitFileRepo(projectRoot, filePath = '') {
  const target = resolveProjectFilePath(projectRoot, filePath)
  const probeCwd = await resolveExistingGitProbeCwd(target.projectRoot, target.absolutePath)
  const probeRun = await runGitInCwd(probeCwd, ['rev-parse', '--show-toplevel'], 'rev-parse')
  if (!probeRun.ok) {
    if (isGitNotRepositoryError(probeRun.error)) {
      return {
        ok: true,
        insideWorkTree: false,
        repoRoot: '',
        relativePath: '',
        projectRoot: target.projectRoot,
        projectRelativePath: target.projectRelativePath,
        absolutePath: target.absolutePath,
      }
    }
    return {
      ok: false,
      error: 'git_repo_probe_failed',
      message: probeRun.error,
    }
  }

  const [canonicalProjectRoot, repoRoot] = await Promise.all([
    canonicalizeExistingPath(target.projectRoot),
    canonicalizeExistingPath(String(probeRun.stdout || '').trim()),
  ])
  const absolutePath = path.resolve(
    canonicalProjectRoot,
    ...target.projectRelativePath.split('/').filter(Boolean),
  )
  const relativePath = normalizeRepoRelativePath(repoRoot, absolutePath)
  if (!relativePath) {
    return {
      ok: true,
      insideWorkTree: false,
      repoRoot,
      relativePath: '',
      projectRoot: canonicalProjectRoot,
      projectRelativePath: target.projectRelativePath,
      absolutePath,
    }
  }

  return {
    ok: true,
    insideWorkTree: true,
    repoRoot,
    relativePath,
    projectRoot: canonicalProjectRoot,
    projectRelativePath: target.projectRelativePath,
    absolutePath,
  }
}
