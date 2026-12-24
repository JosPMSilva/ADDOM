import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const moduleUrl = new URL('../../src/main/platform/electron-app.mjs', import.meta.url).href

async function readChildPaths(override, openDatabase = false) {
  const env = { ...process.env }
  delete env.ADDOM_USER_DATA_PATH
  if (override !== undefined) env.ADDOM_USER_DATA_PATH = override
  const code = `import { getUserDataPath } from ${JSON.stringify(moduleUrl)};
    import fs from 'node:fs';
    const first=getUserDataPath();
    ${openDatabase ? `const { getDb } = await import(${JSON.stringify(new URL('../../src/main/memory/db.mjs', import.meta.url).href)}); getDb().pragma('user_version');` : ''}
    console.log(JSON.stringify({ pid:process.pid, first, second:getUserDataPath(), createdWhileRunning:fs.statSync(first).isDirectory() }))`
  const { stdout } = await run(process.execPath, ['--input-type=module', '-e', code], { env })
  return JSON.parse(stdout.trim())
}

test('parallel Node processes get separate default profiles and stable paths within a process', async () => {
  const children = await Promise.all([readChildPaths(undefined, true), readChildPaths(undefined, true)])
  try {
    assert.notEqual(children[0].first, children[1].first, 'parallel tests must not share memory.db')
    for (const child of children) {
      assert.equal(child.first, child.second)
      assert.equal(child.createdWhileRunning, true)
      await assert.rejects(fs.stat(child.first), { code: 'ENOENT' }, 'ephemeral profile is removed on process exit')
    }
  } finally {
    for (const child of children) {
      const ownedPath = path.join(os.tmpdir(), `addom-node-test-userdata-${child.pid}`)
      // Never remove the legacy shared profile when this test runs on old source.
      if (path.resolve(child.first) === path.resolve(ownedPath)) {
        await fs.rm(ownedPath, { recursive: true, force: true })
      }
    }
  }
})

test('an explicit Node profile override keeps its exact path across processes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-profile-override-'))
  try {
    const override = path.join(root, 'profile')
    const children = await Promise.all([readChildPaths(override), readChildPaths(override)])
    for (const child of children) {
      assert.equal(child.first, override)
      assert.equal(child.second, override)
      assert.equal((await fs.stat(override)).isDirectory(), true, 'explicit profiles are preserved on process exit')
    }
  } finally {
    assert.equal(path.dirname(root), os.tmpdir())
    assert.ok(path.basename(root).startsWith('addom-profile-override-'))
    await fs.rm(root, { recursive: true, force: true })
  }
})
