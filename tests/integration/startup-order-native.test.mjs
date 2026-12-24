import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

// The other tests stand in for Electron, so only a real run shows a call that is not allowed this early.
test('the main process registers its handlers before Electron is ready', { timeout: 60_000 }, async (t) => {
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return t.skip('Electron needs a display server')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-startup-order-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(createRequire(import.meta.url)('electron'), [path.resolve('tests/fixtures/startup-order/main.mjs'), `--profile=${root}`, '--disable-gpu'],
    { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => { if (child.exitCode === null) child.kill() })
  let out = ''
  let err = ''
  child.stdout.on('data', (bytes) => { out += bytes })
  child.stderr.on('data', (bytes) => { err += bytes })
  await once(child, 'close')
  const line = out.split(/\r?\n/).find((row) => row.startsWith('RESULT '))
  assert.ok(line, out + err)
  assert.deepEqual(JSON.parse(line.slice('RESULT '.length)), { readyBefore: false })
})
