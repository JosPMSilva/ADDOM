import test from 'node:test'
import assert from 'node:assert/strict'
import { trackTerminalProcess, waitForTerminalProcesses } from '../../src/main/tools/terminal-process-exit.mjs'

const terminal = (innerPid) => ({ _agent: { innerPid, exitCode: undefined } })

test('quitting waits until each terminal reports its end', async () => {
  const first = trackTerminalProcess(terminal(11), 'win32')
  const second = trackTerminalProcess(terminal(12), 'win32')
  let done = false
  const waiting = waitForTerminalProcesses(5_000).then((ended) => { done = true; return ended })
  first._agent.exitCode = 0
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(done, false)
  second._agent.exitCode = 1
  assert.equal(await waiting, true)
})

test('a terminal that never ends holds the quit only until the time limit', async () => {
  const stuck = trackTerminalProcess(terminal(13), 'win32')
  assert.equal(await waitForTerminalProcesses(30), false)
  stuck._agent.exitCode = 0
  assert.equal(await waitForTerminalProcesses(30), true)
})

test('a terminal that never started does not hold the quit', async () => {
  trackTerminalProcess(terminal(0), 'win32')
  assert.equal(await waitForTerminalProcesses(0), true)
})
