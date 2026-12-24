import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

test('the compaction error card source is valid UTF-8 with no decoding loss', () => {
  const bytes = fs.readFileSync(new URL('../../src/main/chat/continuity/compaction-failure.mjs', import.meta.url))
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  assert.ok(!source.includes('\ufffd'))
})

test('the source encoding lint rejects malformed UTF-8, accepts Unicode, and skips binary assets', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-source-utf8-'))
  try {
    fs.mkdirSync(path.join(root, 'nested'))
    fs.writeFileSync(path.join(root, 'valid.mjs'), 'export const text = "漢字 café"\n')
    fs.writeFileSync(path.join(root, 'nested', 'bad.jsx'), Buffer.from([0x92]))
    fs.writeFileSync(path.join(root, 'binary.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const run = () => spawnSync(process.execPath, ['scripts/check-source-encoding.mjs', root], { encoding: 'utf8' })
    const invalid = run()
    assert.equal(invalid.status, 1)
    assert.match(invalid.stderr, /invalid_utf8.*nested\/bad\.jsx/)
    fs.writeFileSync(path.join(root, 'nested', 'bad.jsx'), 'const text = "model’s"\n')
    const valid = run()
    assert.equal(valid.status, 0, valid.stderr)
    assert.match(valid.stdout, /2 source files/)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
