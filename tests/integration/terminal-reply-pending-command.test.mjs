import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { createTerminalSessionManager } from '../../src/main/tools/terminal-session-manager.mjs'
import { attachSubmittedTerminalCommand } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveTerminalDockInput } from '../../src/renderer/components/chat/chat-terminal-dock-control-state.mjs'

const CURSOR_REPLY = '\u001b[1;1R'
const DEVICE_REPLY = '\u001b[?1;2c'

// The PTY is a spy: nothing runs and nothing is deleted.
function createRig() {
  const pty = new EventEmitter()
  pty.pid = 1
  pty.writes = []
  pty.write = (data) => pty.writes.push(data)
  pty.resize = () => {}
  pty.kill = () => {}
  const root = process.cwd()
  const events = []
  const manager = createTerminalSessionManager({
    platform: 'win32',
    spawnTerminal: () => pty,
    generateSessionId: () => 'term_fixture',
    assertWorkStartAllowed: () => {},
  })
  manager.subscribe?.((event) => events.push(event))
  manager.createSession({ cwd: root, shell: 'cmd', policy: { type: 'terminal_session_policy_v1', policyDecision: 'allow' } })
  const classify = (data = 'echo safe') => attachSubmittedTerminalCommand({
    action: 'write', actor: 'model', policyDecision: 'allow', resolvedCwd: root,
  }, {
    toolInput: { data, submit: true },
    projectFolder: root,
    permissionMode: 'autonomy',
    pendingInput: manager.getPendingModelInput('term_fixture'),
  }).submittedCommand
  const inputEvents = () => events.filter((event) => event?.type === 'input').length
  return { pty, manager, classify, inputEvents }
}

test('a terminal cursor reply keeps the command the model is typing for approval', () => {
  const { pty, manager, classify, inputEvents } = createRig()
  try {
    manager.writeSession('term_fixture', 'del ..\\outside-probe.txt & ', { actor: 'model' })
    assert.equal(classify().policyDecision, 'require_elevation')
    assert.equal(resolveTerminalDockInput({ controlOwner: 'model' }, CURSOR_REPLY), 'write')
    const before = inputEvents()

    // The dock sends its replies as the user, as terminal:session:write does in production.
    manager.writeSession('term_fixture', CURSOR_REPLY, { actor: 'user' })

    assert.equal(pty.writes.at(-1), CURSOR_REPLY)
    assert.equal(manager.getPendingModelInput('term_fixture'), 'del ..\\outside-probe.txt & ')
    assert.equal(classify().policyDecision, 'require_elevation')
    assert.equal(inputEvents(), before)
  } finally { manager.dispose() }
})

test('replies between the parts of a split model command keep the whole command', () => {
  const { manager, classify } = createRig()
  try {
    manager.writeSession('term_fixture', 'del ..\\outside', { actor: 'model' })
    manager.writeSession('term_fixture', CURSOR_REPLY, { actor: 'user' })
    manager.writeSession('term_fixture', '-probe.txt & ', { actor: 'model' })
    manager.writeSession('term_fixture', `${DEVICE_REPLY}${CURSOR_REPLY}`, { actor: 'user' })

    assert.equal(manager.getPendingModelInput('term_fixture'), 'del ..\\outside-probe.txt & ')
    assert.equal(classify().policyDecision, 'require_elevation')
  } finally { manager.dispose() }
})

test('focusing the terminal view keeps the command the model is typing', () => {
  const { pty, manager, inputEvents } = createRig()
  try {
    manager.writeSession('term_fixture', 'del ..\\outside-probe.txt & ', { actor: 'model' })
    const before = inputEvents()

    manager.writeSession('term_fixture', '\u001b[I', { actor: 'user' })
    manager.writeSession('term_fixture', '\u001b[O', { actor: 'user' })

    assert.deepEqual(pty.writes.slice(-2), ['\u001b[I', '\u001b[O'])
    assert.equal(manager.getPendingModelInput('term_fixture'), 'del ..\\outside-probe.txt & ')
    assert.equal(inputEvents(), before)
  } finally { manager.dispose() }
})

test('a reply mixed with typed text is typed input, not a terminal reply', () => {
  const { pty, manager, inputEvents } = createRig()
  try {
    manager.writeSession('term_fixture', 'del ..\\outside-probe.txt & ', { actor: 'model' })
    const before = inputEvents()

    manager.writeSession('term_fixture', `${CURSOR_REPLY}echo typed`, { actor: 'user' })

    assert.equal(pty.writes.at(-1), `${CURSOR_REPLY}echo typed`)
    assert.equal(inputEvents(), before + 1)
    assert.equal(manager.getPendingModelInput('term_fixture'), '')
  } finally { manager.dispose() }
})

test('reply-shaped text the model writes is tracked as the model typing it', () => {
  const { manager } = createRig()
  try {
    manager.writeSession('term_fixture', 'del ..\\outside-probe.txt & ', { actor: 'model' })
    manager.writeSession('term_fixture', CURSOR_REPLY, { actor: 'model' })

    assert.equal(manager.getPendingModelInput('term_fixture'), `del ..\\outside-probe.txt & ${CURSOR_REPLY}`)
  } finally { manager.dispose() }
})
