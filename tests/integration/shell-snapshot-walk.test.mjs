import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { detectShellWriteArtifactChanges, takeShellWriteSnapshot } from '../../src/main/chat/chat-tool-step-shell-snapshot.mjs'

function project(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-shell-walk-'))
  for (const [relative, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true })
    fs.writeFileSync(path.join(root, relative), text)
  }
  return root
}

function countStats() {
  let calls = 0
  let inFlight = 0
  let peak = 0
  const real = fsPromises.stat
  const spy = mock.method(fsPromises, 'stat', async (...args) => {
    calls += 1
    inFlight += 1
    peak = Math.max(peak, inFlight)
    try {
      await new Promise((resolve) => setImmediate(resolve))
      return await real(...args)
    } finally {
      inFlight -= 1
    }
  })
  return { get calls() { return calls }, get peak() { return peak }, restore: () => spy.mock.restore() }
}

const options = (root, command) => ({ commandText: command, resolvedCwd: root, shell: 'powershell' })

test('a read-only command takes no project walk before or after it runs', async () => {
  const root = project({ 'src/a.js': 'a', 'src/b.js': 'b' })
  const stats = countStats()
  try {
    const before = await takeShellWriteSnapshot(root, options(root, 'git status'))
    assert.equal(before.walkSkipped, 'read_only')
    assert.equal(before.entries.size, 0)
    const outcome = await detectShellWriteArtifactChanges({ projectFolder: root, beforeSnapshot: before, commandText: 'git status' })
    assert.equal(stats.calls, 0)
    assert.deepEqual(outcome.changes, [])
    assert.deepEqual(outcome.diagnostics.reasonCodes, ['read_only_command'])
  } finally {
    stats.restore()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a broad command the detector suppresses takes no walk either', async () => {
  const root = project({ 'package.json': '{}' })
  const stats = countStats()
  try {
    const before = await takeShellWriteSnapshot(root, options(root, 'npm install left-pad'))
    assert.equal(before.walkSkipped, 'suppressed')
    const outcome = await detectShellWriteArtifactChanges({ projectFolder: root, beforeSnapshot: before, commandText: 'npm install left-pad' })
    assert.equal(stats.calls, 0)
    assert.deepEqual(outcome.diagnostics.reasonCodes, ['broad_command'])
  } finally {
    stats.restore()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a writing command walks the project in stat batches and skips build output directories', async () => {
  const files = { 'out.txt': 'old' }
  for (let index = 0; index < 100; index += 1) files[`src/file-${index}.js`] = String(index)
  for (const dir of ['dist', 'dist-electron', 'build', 'out', 'coverage', 'target']) files[`${dir}/bundle.js`] = 'x'
  const root = project(files)
  const stats = countStats()
  try {
    const before = await takeShellWriteSnapshot(root, options(root, 'Set-Content out.txt new'))
    assert.equal(before.walkSkipped, undefined)
    assert.equal(before.entries.size, 101)
    assert.ok(before.entries.has('src/file-99.js'))
    assert.ok(![...before.entries.keys()].some((key) => /^(dist|dist-electron|build|out|coverage|target)\//.test(key)))
    assert.ok(stats.peak > 1, 'stats run concurrently')
    assert.ok(stats.peak <= 32, `at most one batch in flight (peak ${stats.peak})`)
  } finally {
    stats.restore()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
