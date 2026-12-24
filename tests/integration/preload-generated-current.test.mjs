import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
test('the shipped preload equals a fresh generation without changing the checkout', () => {
  const result = spawnSync(process.execPath, ['scripts/build-preload-bundle.mjs', '--check'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || result.stdout)
})
