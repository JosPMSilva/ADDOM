import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'
import { killProcessTreeByPid, stopBackgroundCommand } from '../../src/main/tools/command-tools-background.mjs'

function createProject(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-lingering-'))
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(root, name), content)
  return root
}

async function waitFor(check, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (check()) return true
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return check()
}

function processExists(pid) {
  try { process.kill(pid, 0); return true } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}

async function cleanupProject(root, pid) {
  if (pid && processExists(pid)) {
    await killProcessTreeByPid(pid, true)
    assert.ok(await waitFor(() => !processExists(pid)), 'the fixture child exits before its folder is removed')
  }
  assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()))
  assert.match(path.basename(root), /^addom-lingering-/)
  // Process exit and release of Windows directory handles are separate events.
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 30, retryDelay: 200 })
}

// The spawner starts a child that inherits the command's output pipes and outlives it,
// which is what "start a server and return" commands do.
const SPAWNER = `
const { spawn } = require('node:child_process')
const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'inherit', detached: true })
child.unref()
console.log('lingering pid=' + child.pid)
`

test('a command that leaves a process holding its output still finishes', async () => {
  const root = createProject({ 'spawner.cjs': SPAWNER })
  let lingeringPid = 0
  try {
    const startedAt = Date.now()
    const output = await runCommand(root, { command: 'node spawner.cjs', timeout_ms: 30_000 }, { commandSafety: {} })
    const elapsedMs = Date.now() - startedAt
    lingeringPid = Number(/lingering pid=(\d+)/.exec(output)?.[1] || 0)

    assert.ok(lingeringPid > 0, 'the command output is returned')
    assert.match(output, /a process it started is still running/)
    assert.ok(elapsedMs < 15_000, `finished in ${elapsedMs} ms instead of waiting for the lingering process`)
  } finally {
    await cleanupProject(root, lingeringPid)
  }
})

test('a background command is actually started and stays running', async () => {
  const root = createProject({
    'keepalive.cjs': `
require('node:fs').writeFileSync('started.txt', String(process.pid))
setInterval(() => {}, 1000)
`,
  })
  let jobId = ''
  try {
    const result = await runCommand(root, { command: 'node keepalive.cjs', background: true }, { commandSafety: {} })
    jobId = /\[job ([^\]]+)\]/.exec(result)?.[1] || ''

    assert.match(result, /Background command started/)
    assert.ok(await waitFor(() => fs.existsSync(path.join(root, 'started.txt'))), 'the background command ran')
  } finally {
    if (jobId) await stopBackgroundCommand(jobId, { force: true }).catch(() => {})
    const pid = Number(fs.existsSync(path.join(root, 'started.txt')) ? fs.readFileSync(path.join(root, 'started.txt'), 'utf8') : 0)
    await cleanupProject(root, pid)
  }
})
