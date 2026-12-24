import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { createTerminalSessionManager } from '../../src/main/tools/terminal-session-manager.mjs'

// The PTY is a spy: nothing runs. Output is emitted by the test, shaped like a PowerShell screen.
class FakePty extends EventEmitter {
  constructor() {
    super()
    this.pid = 1
    this.writes = []
  }

  onData(listener) {
    this.on('data', listener)
    return { dispose: () => this.off('data', listener) }
  }

  onExit(listener) {
    this.on('exit-event', listener)
    return { dispose: () => this.off('exit-event', listener) }
  }

  write(data) { this.writes.push(String(data)) }
  resize() {}
  kill() {}
}

const PROMPT = 'PS C:\\work> '

function createRig({ platform = 'linux', windowsPtyBuildNumber } = {}) {
  const pty = new FakePty()
  const timers = new Map()
  let nextTimerId = 1
  const manager = createTerminalSessionManager({
    platform,
    windowsPtyBuildNumber,
    env: { SHELL: '/bin/bash' },
    generateSessionId: () => 'term_wait',
    spawnTerminal: () => pty,
    setTimer: (fn) => { const id = nextTimerId++; timers.set(id, fn); return id },
    clearTimer: (id) => timers.delete(id),
  })
  manager.createSession({ cwd: process.cwd(), shell: 'default' })
  const output = (data) => pty.emit('data', data)
  // The shell echoes what was typed at the prompt, then runs it.
  const submit = (command) => {
    const session = manager.writeSession('term_wait', command, { actor: 'model', submit: true })
    return Number(session.outputSequence || 0)
  }
  const expireWaits = () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn() } }
  return { manager, output, submit, expireWaits }
}

async function settle(promise) {
  let state = 'pending'
  promise.then(() => { state = 'resolved' }, () => { state = 'rejected' })
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setTimeout(resolve, 5))
  return state
}

test('a wait after a new command ignores the same text from an earlier run', async () => {
  const { manager, output, submit, expireWaits } = createRig()
  try {
    output(PROMPT)
    submit('Start-Sleep 2; Write-Output READY')
    output('Start-Sleep 2; Write-Output READY\r\nREADY\r\n')
    output(PROMPT)

    submit('Start-Sleep 3; Write-Output DONE')
    const wait = manager.waitForOutput('term_wait', { text: 'READY', timeoutMs: 5000 })
    output('Start-Sleep 3; Write-Output DONE\r\n')
    assert.equal(await settle(wait), 'pending')

    expireWaits()
    const result = await wait
    assert.equal(result.wait.matched, false)
    assert.equal(result.wait.timedOut, true)
    // The returned screen still shows the earlier run for context.
    assert.match(result.output.text, /READY/)
  } finally { manager.dispose() }
})

test('a wait does not match the echo of the command it waits for', async () => {
  const { manager, output, submit } = createRig()
  try {
    output(PROMPT)
    const sequence = submit('Start-Sleep 2; Write-Output READY')
    const withoutCursor = manager.waitForOutput('term_wait', { text: 'READY', timeoutMs: 5000 })
    const withCursor = manager.waitForOutput('term_wait', { text: 'READY', sinceSequence: sequence, timeoutMs: 5000 })
    output('Start-Sleep 2; Write-Output READY\r\n')
    assert.equal(await settle(withoutCursor), 'pending')
    assert.equal(await settle(withCursor), 'pending')

    output('READY\r\n')
    output(PROMPT)
    for (const wait of [withoutCursor, withCursor]) {
      const result = await wait
      assert.equal(result.wait.matched, true)
      assert.equal(result.wait.matchAfterSequence, sequence)
    }
  } finally { manager.dispose() }
})

test('a command echo still arriving at the cursor does not match', async () => {
  const { manager, output, submit } = createRig()
  try {
    output(PROMPT)
    submit('Write-Output READY; Start-Sleep 1')
    const wait = manager.waitForOutput('term_wait', { text: 'READY', timeoutMs: 5000 })
    output('Write-Output READY; Sta')
    assert.equal(await settle(wait), 'pending')

    output('rt-Sleep 1\r\nREADY\r\n')
    assert.equal((await wait).wait.matched, true)
  } finally { manager.dispose() }
})

test('an explicit cursor of 0 keeps matching the whole screen', async () => {
  const { manager, output, submit } = createRig()
  try {
    output(PROMPT)
    submit('Write-Output READY')
    output('Write-Output READY\r\nREADY\r\n')
    output(PROMPT)
    submit('Write-Output DONE')

    const result = await manager.waitForOutput('term_wait', { text: 'READY', sinceSequence: 0, timeoutMs: 5000 })
    assert.equal(result.wait.matched, true)
    assert.equal(result.wait.matchAfterSequence, 0)
  } finally { manager.dispose() }
})

test('a redraw that repaints earlier lines unchanged is not new output', async () => {
  const { manager, output, submit, expireWaits } = createRig()
  try {
    output('build: BUILD_OK\r\n')
    output(PROMPT)
    const sequence = submit('npm test')
    const wait = manager.waitForOutput('term_wait', { text: 'BUILD_OK', sinceSequence: sequence, timeoutMs: 5000 })
    // Move to the top, repaint the first line as it was, then return and echo the command.
    output('\u001b[H\u001b[2Kbuild: BUILD_OK\r\n\u001b[2K' + PROMPT + 'npm test\r\n')
    output('tests running\r\n')
    assert.equal(await settle(wait), 'pending')

    expireWaits()
    assert.equal((await wait).wait.matched, false)
  } finally { manager.dispose() }
})

test('an omitted cursor excludes echo when submission precedes the first output', async () => {
  const { manager, output, submit, expireWaits } = createRig()
  try {
    submit('Write-Output READY; Start-Sleep 1') // no initial prompt/output
    const wait = manager.waitForOutput('term_wait', { text: 'READY', timeoutMs: 5000 })
    output('Write-Output READY; Start-Sleep 1\r\n')
    assert.equal(await settle(wait), 'pending')
    expireWaits()
    assert.equal((await wait).wait.matched, false)
  } finally { manager.dispose() }
})

test('an omitted cursor before the first output still matches the command output', async () => {
  const { manager, output, submit } = createRig()
  try {
    submit('Write-Output READY; Start-Sleep 1')
    const wait = manager.waitForOutput('term_wait', { text: 'READY', timeoutMs: 5000 })
    output('Write-Output READY; Start-Sleep 1\r\n')
    output('READY\r\n')
    assert.equal((await wait).wait.matched, true)
  } finally { manager.dispose() }
})

test('changing an earlier line does not make unchanged old output fresh', async () => {
  const { manager, output, submit, expireWaits } = createRig()
  try {
    output('before\r\nOLD_READY\r\n' + PROMPT)
    submit('npm test')
    const wait = manager.waitForOutput('term_wait', { text: 'OLD_READY', timeoutMs: 5000 })
    output('\u001b[1;1H\u001b[2Kafter') // OLD_READY is untouched
    assert.equal(await settle(wait), 'pending')
    expireWaits()
    assert.equal((await wait).wait.matched, false)
  } finally { manager.dispose() }
})

test('old output stays old when earlier lines scroll out of the scrollback', async () => {
  const { manager, output, submit, expireWaits } = createRig()
  try {
    output(`${'filler\r\n'.repeat(5000)}OLD_READY\r\n${PROMPT}`)
    submit('npm test')
    const wait = manager.waitForOutput('term_wait', { text: 'OLD_READY', timeoutMs: 5000 })
    // Enough new lines to trim the oldest filler rows, but not OLD_READY.
    output(`npm test\r\n${'running\r\n'.repeat(6000)}`)
    assert.equal(await settle(wait), 'pending')
    output('NEW_READY\r\n')
    expireWaits()
    const result = await wait
    assert.equal(result.wait.matched, false)
    assert.equal(result.wait.timedOut, true)
  } finally { manager.dispose() }
})

// A resize reflows the old output, so its rows change without any new text.
async function assertResizeKeepsOldOutputOld(rigOptions, { before, resizes }) {
  const { manager, output, submit, expireWaits } = createRig(rigOptions)
  try {
    manager.resizeSession('term_wait', { cols: 80, rows: 24 })
    output(before + PROMPT)
    submit('npm test')
    const wait = manager.waitForOutput('term_wait', { text: 'OLD_READY', timeoutMs: 5000 })
    for (const cols of resizes) {
      manager.resizeSession('term_wait', { cols, rows: 24 })
      output('\u001b[6n') // the cursor query a resize brings, and no new text
    }
    assert.equal(await settle(wait), 'pending')
    expireWaits()
    assert.equal((await wait).wait.matched, false)
  } finally { manager.dispose() }
}

test('resize alone cannot make an old logical line fresh', async () => {
  await assertResizeKeepsOldOutputOld({}, { before: `${'x'.repeat(70)}OLD_READY\r\n`, resizes: [40] })
})

test('narrowing then widening again keeps old output old', async () => {
  await assertResizeKeepsOldOutputOld({}, { before: `${'x'.repeat(70)}OLD_READY\r\n`, resizes: [40, 120, 80] })
})

test('an old line already wrapped at the old width stays old after a resize', async () => {
  await assertResizeKeepsOldOutputOld({}, { before: `${'x'.repeat(120)}OLD_READY tail\r\n`, resizes: [40] })
})

test('without reflow (older Windows ConPTY) a narrower screen keeps old rows old', async () => {
  await assertResizeKeepsOldOutputOld(
    { platform: 'win32', windowsPtyBuildNumber: 19045 },
    { before: `OLD_READY ${'x'.repeat(60)}\r\n`, resizes: [40] },
  )
})

test('new output after a resize still matches, also when it repeats old text', async () => {
  const { manager, output, submit } = createRig()
  try {
    manager.resizeSession('term_wait', { cols: 80, rows: 24 })
    output(`${'x'.repeat(70)}OLD_READY\r\n${PROMPT}`)
    submit('npm test')
    const wait = manager.waitForOutput('term_wait', { text: 'OLD_READY', timeoutMs: 5000 })
    manager.resizeSession('term_wait', { cols: 40, rows: 24 })
    output('\u001b[6n')
    output('npm test\r\n')
    assert.equal(await settle(wait), 'pending')
    output('OLD_READY\r\n')
    assert.equal((await wait).wait.matched, true)
  } finally { manager.dispose() }
})
