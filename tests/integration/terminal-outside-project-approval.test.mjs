import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { setTerminalSessionManagerForChat } from '../../src/main/chat/terminal-session-events.mjs'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-terminal-outside-'))
const [projectFolder, otherProject, outside, elsewhere] = ['project', 'other', 'outside', 'elsewhere'].map((name) => {
  const folder = path.join(root, name)
  fs.mkdirSync(folder)
  return folder
})
test.after(() => fs.rmSync(root, { recursive: true, force: true }))

async function withManager(run) {
  const sessions = []
  setTerminalSessionManagerForChat({
    createSession: ({ cwd, policy, threadId }) => {
      const session = { id: `session-${sessions.length + 1}`, status: 'running', cwd, shell: 'default', policy: { ...policy }, threadId }
      sessions.push(session)
      return { session, output: {} }
    },
    getSession: (id) => sessions.find((session) => session.id === id) || null,
    listSessions: () => sessions,
  })
  try { await run(sessions) } finally { setTerminalSessionManagerForChat(null) }
}

const policyFor = (toolName, toolInput, options = {}) => buildApprovalPolicyForTool({
  toolName, toolInput, projectFolder, permissionMode: 'ask', ...options,
})
const open = (cwd, terminalSessionApproval) => executeApprovedToolStep({
  tc: { id: 'call-1', name: 'terminal_session_open' }, toolInput: { cwd }, projectFolder,
  permissionMode: 'ask', activeThreadId: 'thread-1', activeTurnId: 'turn-1', loop: {}, terminalSessionApproval,
  helpers: { isAbortError: () => false },
})

test('a terminal outside the project opens once approved, and only in the approved folder', async () => {
  await withManager(async (sessions) => {
    const approved = await policyFor('terminal_session_open', { cwd: outside })
    assert.equal(approved.policyDecision, 'require_elevation')

    assert.equal((await open(outside, null)).isError, true)
    assert.equal((await open(elsewhere, approved)).isError, true)
    assert.deepEqual(sessions, [])

    const outcome = await open(outside, approved)
    assert.notEqual(outcome.isError, true)
    assert.deepEqual(sessions.map((session) => session.cwd), [outside])
  })
})

test('an approved outside terminal can be used from its project, and each command in it still asks', async () => {
  await withManager(async (sessions) => {
    await open(outside, await policyFor('terminal_session_open', { cwd: outside }))
    const sessionId = sessions[0].id
    assert.equal((await policyFor('terminal_session_read_snapshot', { sessionId })).policyDecision, 'allow')
    assert.equal((await policyFor('terminal_session_read_snapshot', { sessionId }, { projectFolder: otherProject })).policyDecision, 'deny')

    for (const permissionMode of ['ask', 'autonomy']) {
      const toolInput = { sessionId, data: 'Remove-Item notes.txt', submit: true }
      const approvalPolicy = await policyFor('terminal_session_write', toolInput, { permissionMode })
      assert.equal(approvalPolicy.policyDecision, 'allow')
      assert.equal(approvalPolicy.submittedCommand.policyDecision, 'require_elevation')
      const decision = resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', toolInput, permissionMode, approvalPolicy, projectFolder })
      assert.equal(decision.action, 'prompt', permissionMode)
    }
  })
})
