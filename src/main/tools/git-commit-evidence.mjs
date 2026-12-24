// Read the created object, including hook changes, rather than trusting requested arguments.
export async function readGitCommitEvidence(projectRoot, runGit, commitOutput) {
  // Git's own completion header identifies this commit even if HEAD moves before our read.
  const shortOid = String(commitOutput || '').split(/\r?\n/, 1)[0].match(/^\[.+\s([a-f0-9]{4,64})\] /i)?.[1]
  if (!shortOid) return null
  const identity = await runGit(projectRoot, ['log', '-1', '--no-show-signature', '--no-decorate', '--format=%H%x00%s%x00', shortOid], 'log', { protocolOutput: true })
  const [oid, subject, end] = String(identity.stdout || '').split('\0')
  if (!identity.ok || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(oid) || !oid.startsWith(shortOid) || subject == null || end == null) return null
  const root = await runGit(projectRoot, ['rev-parse', '--show-toplevel'], 'rev-parse', { protocolOutput: true })
  if (!root.ok || !root.stdout) return null
  const files = await runGit(projectRoot, ['diff-tree', '--root', '--first-parent', '-m', '--no-commit-id', '--name-only',
    '-r', '--no-renames', '--no-relative', '-z', oid], 'diff-tree', { protocolOutput: true })
  if (!files.ok || (files.stdout && !files.stdout.endsWith('\0'))) return null
  return { version: 1, type: 'commit', payload: { repositoryRoot: root.stdout.replace(/\r?\n$/, ''), oid, subject,
    changedPaths: [...new Set(String(files.stdout || '').split('\0').filter(Boolean))] } }
}
