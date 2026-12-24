import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync, execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { dependencies, selectAffected } from '../lib/affected-test-selection.mjs'
import { acquireFullRunLock, fullRunInProgress, nativeRunLockPath } from '../lib/integration-run-lock.mjs'
import { checkTiers } from '../lib/integration-test-tiers.mjs'
import { coreSmoke } from '../lib/affected-test-selection.mjs'
import { fullRunRequested } from '../lib/run-selected-tests.mjs'

test('selection follows transitive, dynamic, re-export, require and renderer imports', () => {
  const sources = new Map([
    ['src/shared.mjs', 'export const value = 1'],
    ['src/middle.mjs', "export { value } from './shared.mjs'"],
    ['tests/integration/a.test.mjs', "await import('../../src/middle.mjs')"],
    ['tests/integration/b.test.mjs', "require('../../src/shared.mjs')"],
    ['tests/integration/c.test.mjs', "ssrLoadRendererModule('/thing.jsx')"],
    ['src/renderer/thing.jsx', 'export default 1'],
  ])
  const selected = selectAffected({ sources, changed: ['src/shared.mjs'], smoke: [] })
  assert.equal(selected.full, false)
  assert.deepEqual([...selected.reasons.keys()], ['tests/integration/a.test.mjs', 'tests/integration/b.test.mjs'])
  assert.match(selected.reasons.get('tests/integration/a.test.mjs').join(' '), /shared\.mjs.*middle\.mjs/)
  assert.deepEqual([...selectAffected({ sources, changed: ['src/renderer/thing.jsx'], smoke: [] }).reasons.keys()], ['tests/integration/c.test.mjs'])
  assert.deepEqual(dependencies('src/a.mjs', "// import './fake.mjs'\nconst x = 'import ./fake.mjs'", sources), [])
})

test('shared infrastructure and untraced runtime changes force a disclosed full selection', () => {
  const sources = new Map([['tests/integration/a.test.mjs', ''], ['src/orphan.mjs', '']])
  for (const changed of [['package.json'], ['scripts/x.mjs'], ['tests/helpers/x.mjs'], ['tests/fixtures/x.txt'], ['src/orphan.mjs']]) {
    const result = selectAffected({ sources, changed, smoke: [] })
    assert.equal(result.full, true, changed.join())
    assert.ok(result.fallback.length)
    assert.equal(result.reasons.size, 1)
  }
})

test('a deleted import target stays reachable and smoke is always selected', () => {
  const sources = new Map([['tests/integration/a.test.mjs', "import '../../src/deleted.mjs'"], ['tests/integration/smoke.test.mjs', '']])
  const result = selectAffected({ sources, changed: ['src/deleted.mjs'], smoke: ['tests/integration/smoke.test.mjs'] })
  assert.equal(result.full, false)
  assert.equal(result.reasons.size, 2)
  assert.match(result.reasons.get('tests/integration/smoke.test.mjs')[0], /smoke/)
})

test('tier coverage rejects duplicates, overlaps, missing and obsolete files', () => {
  assert.equal(checkTiers({ fast: ['a'], slow: ['b'] }, ['a', 'b']).length, 0)
  for (const tiers of [{ fast: ['a', 'a'], slow: ['b'] }, { fast: ['a'], slow: ['a', 'b'] }, { fast: ['a'], slow: [] }, { fast: ['a'], slow: ['b', 'c'] }]) {
    assert.ok(checkTiers(tiers, ['a', 'b']).length)
  }
})

test('CLI includes committed, staged, unstaged and untracked changes relative to the requested base', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-selection-contract-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text) }
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  git('init', '-q'); git('config', 'user.name', 'Selection fixture'); git('config', 'user.email', 'fixture@example.invalid')
  for (const file of coreSmoke) write(file, '')
  for (const name of ['committed', 'staged', 'working', 'new', 'index-only']) {
    write(`src/${name}.mjs`, 'export const value = 1')
    write(`tests/integration/${name}.test.mjs`, `import '../../src/${name}.mjs'`)
  }
  git('add', '.'); git('commit', '-qm', 'baseline')
  const base = git('rev-parse', 'HEAD')
  write('src/committed.mjs', 'export const value = 2'); git('add', '.'); git('commit', '-qm', 'change')
  write('src/staged.mjs', 'export const value = 2'); git('add', 'src/staged.mjs')
  write('src/working.mjs', 'export const value = 2')
  write('src/index-only.mjs', 'export const value = 2'); git('add', 'src/index-only.mjs')
  write('src/index-only.mjs', 'export const value = 1')
  fs.unlinkSync(path.join(root, 'src/new.mjs'))
  write('src/added.mjs', 'export const value = 3')
  write('tests/integration/added.test.mjs', "import '../../src/added.mjs'")
  const result = spawnSync(process.execPath, [path.resolve('scripts/run-affected-tests.mjs'), '--base', base, '--dry-run'], { cwd: root, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.ok(!result.stdout.includes('FULL SUITE:'), result.stdout)
  for (const name of ['committed', 'staged', 'working', 'new', 'added', 'index-only']) assert.ok(result.stdout.includes(`tests/integration/${name}.test.mjs`), name)
})

test('full-run scope recognizes default, relative and absolute full-suite globs', () => {
  assert.equal(fullRunRequested([]), true)
  assert.equal(fullRunRequested(['tests/integration/*.test.mjs']), true)
  assert.equal(fullRunRequested([path.resolve('tests/integration/*.test.mjs')]), true)
  assert.equal(fullRunRequested(['tests/integration/integration-runner-scope.test.mjs']), false)
})

test('manifest runner retains file isolation, supports both reporters, and propagates invalid flags', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-manifest-contract-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const manifest = path.join(root, 'files.json'), output = path.join(root, 'events.log')
  fs.writeFileSync(manifest, JSON.stringify(['tests/integration/integration-runner-scope.test.mjs', 'tests/integration/browser-tool-diagnostics.test.mjs']))
  const env = { ...process.env, ADDOM_INTEGRATION_FILE_LIST: manifest }
  delete env.NODE_TEST_CONTEXT
  const result = spawnSync(process.execPath, ['scripts/run-integration-test-manifest.mjs', '--test-concurrency=2', '--test-reporter=spec', '--test-reporter=tap', '--test-reporter-destination=stdout', `--test-reporter-destination=${output}`], { encoding: 'utf8', env })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /explicit integration pattern/)
  const tap = fs.readFileSync(output, 'utf8')
  assert.match(tap, /the runner supplies an explicit integration pattern/)
  assert.match(tap, /# fail 0/)
  const invalid = spawnSync(process.execPath, ['scripts/run-integration-test-manifest.mjs', '--unknown=1'], { encoding: 'utf8', env })
  assert.notEqual(invalid.status, 0)
  assert.match(invalid.stderr, /Unsupported.*flag/)
})

test('full-run lock excludes a second owner, announces waiting, releases and recovers a dead owner', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-lock-contract-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const lockPath = path.join(directory, 'full.lock')
  const first = await acquireFullRunLock({ lockPath, inherited: true })
  t.after(first.release)
  assert.equal(fullRunInProgress(lockPath), true)
  const inherited = await acquireFullRunLock({ lockPath, inherited: true, inheritedToken: first.token })
  inherited.release()
  assert.equal(fullRunInProgress(lockPath), true, 'a child does not release its parent lease')
  assert.equal(nativeRunLockPath(), nativeRunLockPath(), 'dependency lock identity is stable')
  const notices = []
  let second = null
  const waiting = acquireFullRunLock({ lockPath, pollMs: 5, log: text => notices.push(text) }).then(value => { second = value })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(second, null)
  assert.equal(notices.length, 1)
  first.release()
  await waiting
  assert.equal(fullRunInProgress(lockPath), true)
  second.release()
  assert.equal(fullRunInProgress(lockPath), false)
  fs.writeFileSync(lockPath, JSON.stringify({ pid: 2147483647, token: 'dead' }))
  const recovered = await acquireFullRunLock({ lockPath })
  recovered.release()
  assert.equal(fs.existsSync(lockPath), false)
})

test('independent processes in different working directories share the same lock', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-machine-lock-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const lockPath = path.join(directory, 'full.lock')
  const first = await acquireFullRunLock({ lockPath })
  t.after(first.release)
  const moduleUrl = new URL('../lib/integration-run-lock.mjs', import.meta.url).href
  const script = `import {acquireFullRunLock} from ${JSON.stringify(moduleUrl)}; const lease=await acquireFullRunLock({lockPath:${JSON.stringify(lockPath)},pollMs:5}); console.log('ACQUIRED'); lease.release()`
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { cwd: directory, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => { if (child.exitCode === null) child.kill() })
  let output = ''
  child.stdout.on('data', bytes => { output += bytes })
  const closed = once(child, 'close')
  await once(child.stdout, 'data')
  assert.match(output, /Waiting for/)
  assert.ok(!output.includes('ACQUIRED'))
  first.release()
  const [code] = await closed
  assert.equal(code, 0)
  assert.match(output, /ACQUIRED/)
})
