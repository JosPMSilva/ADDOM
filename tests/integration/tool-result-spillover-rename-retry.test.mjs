import '../helpers/network-guard.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { persistToolResultSpillover, readToolResultSpillover } from '../../src/main/tools/tool-result-spillover.mjs'

test('a spillover rename refused for a moment is retried, not replaced by a write a reader can see half done', t => {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-spillover-rename-'))
  t.after(() => fs.rmSync(userDataPath, { recursive: true, force: true }))
  const rename = fs.renameSync
  const write = fs.writeFileSync
  let refused = 0
  const inPlace = []
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (refused++ === 0) throw Object.assign(new Error('busy'), { code: 'EPERM' })
    return rename(from, to)
  })
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (!String(file).endsWith('.tmp')) inPlace.push(String(file))
    return write(file, ...rest)
  })
  const result = persistToolResultSpillover({ providerId: 'anthropic', model: 'claude-sonnet-4-6', toolName: 'run_command',
    resultText: 'stdout:\n' + 'x'.repeat(4_000), originalChars: 4_008, userDataPath })
  t.mock.restoreAll()
  assert.equal(refused, 2)
  assert.deepEqual(inPlace.filter(file => file === result.persistedOutputPath), [])
  assert.ok(readToolResultSpillover(result.persistedOutputPath))
})
