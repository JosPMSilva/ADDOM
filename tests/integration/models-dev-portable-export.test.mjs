import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { exportPortableTree, readBlobs } from '../../scripts/export-models-dev-portable.mjs'

function git(gitDir, args, { input, env } = {}) {
  // core.protectNTFS would refuse the `:` name that upstream really has.
  return execFileSync('git', ['-c', 'core.protectNTFS=false', `--git-dir=${gitDir}`, ...args], {
    input,
    env: { ...process.env, ...env },
  }).toString('utf8').trim()
}

// Builds a bare repository through plumbing, so it can hold names Windows
// cannot create on disk (such as `:`) and a symlink, on any platform.
function createBareRepository(root, files) {
  const gitDir = path.join(root, 'upstream.git')
  execFileSync('git', ['init', '--bare', '-q', gitDir])
  const env = { GIT_INDEX_FILE: path.join(root, 'index') }
  for (const file of files) {
    const oid = git(gitDir, ['hash-object', '-w', '--stdin'], { input: file.contents })
    git(gitDir, ['update-index', '--add', '--cacheinfo', `${file.mode || '100644'},${oid},${file.path}`], { env })
  }
  const tree = git(gitDir, ['write-tree'], { env })
  const commit = git(gitDir, ['commit-tree', tree, '-m', 'fixture'], {
    env: {
      GIT_AUTHOR_NAME: 'fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'fixture',
      GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    },
  })
  git(gitDir, ['update-ref', 'refs/heads/dev', commit])
  git(gitDir, ['symbolic-ref', 'HEAD', 'refs/heads/dev'])
  return gitDir
}

async function listFiles(root, current = root) {
  const files = []
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const next = path.join(current, entry.name)
    if (entry.isDirectory()) files.push(...await listFiles(root, next))
    else files.push(path.relative(root, next).split(path.sep).join('/'))
  }
  return files.sort()
}

test('portable export writes every blob byte for byte and renames Windows-invalid names', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'addom-models-dev-export-'))
  const multiLine = '# comment\nschema = 2\nname = "Chat"\n\n[limit]\ncontext = 128_000\n'
  const crlf = 'schema = 2\r\nname = "Windows"\r\n'
  const binary = Buffer.from([0x00, 0x0a, 0xff, 0x0a, 0x0a])
  const mirror = createBareRepository(root, [
    { path: 'providers/host/provider.toml', contents: 'name = "Host"\n' },
    { path: 'providers/host/models/vendor/chat:free.toml', contents: multiLine },
    { path: 'providers/host/models/crlf.toml', contents: crlf },
    { path: 'providers/host/logo.bin', contents: binary },
    { path: 'providers/mirror/models/chat.toml', contents: '../../host/models/crlf.toml', mode: '120000' },
    { path: 'empty.txt', contents: '' },
  ])
  const output = path.join(root, 'portable')

  const summary = await exportPortableTree({ mirror, output })

  assert.deepEqual(summary, { files: 6, toml: 4, svg: 0, remapped: 1 })
  assert.deepEqual(await listFiles(output), [
    '.path-map.json',
    'empty.txt',
    'providers/host/logo.bin',
    'providers/host/models/crlf.toml',
    'providers/host/models/vendor/chat__58__free.toml',
    'providers/host/provider.toml',
    'providers/mirror/models/chat.toml',
  ])
  assert.equal(await readFile(path.join(output, 'providers/host/models/vendor/chat__58__free.toml'), 'utf8'), multiLine)
  assert.equal(await readFile(path.join(output, 'providers/host/models/crlf.toml'), 'utf8'), crlf)
  assert.deepEqual(await readFile(path.join(output, 'providers/host/logo.bin')), binary)
  assert.equal(await readFile(path.join(output, 'providers/mirror/models/chat.toml'), 'utf8'), crlf)
  assert.equal(await readFile(path.join(output, 'empty.txt'), 'utf8'), '')
  assert.deepEqual(JSON.parse(await readFile(path.join(output, '.path-map.json'), 'utf8')), [{
    original: 'providers/host/models/vendor/chat:free.toml',
    portable: 'providers/host/models/vendor/chat__58__free.toml',
  }])
})

test('portable export replaces an earlier export', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'addom-models-dev-export-'))
  const output = path.join(root, 'portable')
  await exportPortableTree({
    mirror: createBareRepository(path.join(root, 'a'), [{ path: 'old.toml', contents: 'a = 1\n' }]),
    output,
  })
  await exportPortableTree({
    mirror: createBareRepository(path.join(root, 'b'), [{ path: 'new.toml', contents: 'b = 2\n' }]),
    output,
  })
  assert.deepEqual(await listFiles(output), ['.path-map.json', 'new.toml'])
})

test('blob reader fails on an object the mirror does not have', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'addom-models-dev-export-'))
  const mirror = createBareRepository(root, [{ path: 'a.toml', contents: 'a = 1\n' }])
  await assert.rejects(readBlobs(mirror, ['0'.repeat(40)]), /could not read 0{40}: 0{40} missing/)
})
