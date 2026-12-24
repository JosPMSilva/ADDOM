import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveToolApprovalForStep } from '../../src/main/chat/chat-tool-approval.mjs'
import { buildApprovalPolicyForTool, attachSubmittedTerminalCommand } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { requiresPlaywrightCommandConfirmation } from '../../src/main/chat/tool-call-linter.mjs'

for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
  test(`Playwright requires fresh real consent in ${permissionMode}, including account local_shell`, async () => {
    for (const [toolName, toolInput] of [
      ['run_command', { command: 'npx playwright test' }],
      ['run_command', { command: 'npx playwright screenshot https://example.com shot.png' }],
      ['local_shell', { action: { type: 'exec', command: ['npx', 'playwright', 'test'] } }],
    ]) {
      let requests = 0
      const loop = { cancelled: false, abortController: new AbortController() }
      const invoke = decision => resolveToolApprovalForStep({
        tc: { name: toolName }, toolInput, toolEventInput: toolInput,
        projectFolder: process.cwd(), loop, settings: { permissionMode },
        activeThreadId: 'fixture-thread', activeTurnId: 'fixture-turn',
        hostFullAccessApprovedForTurn: true,
        send: () => {}, persistTimelineEvent: () => {},
        requestApprovalFn: async () => { requests++; return { decision } },
      })
      const approved = await invoke('approved')
      assert.equal(approved.decision, 'approved', toolName)
      assert.equal(approved.approvalPromptShown, true)
      await invoke('approved')
      const denied = await invoke('denied')
      assert.equal(denied.decision, 'denied')
      assert.equal(denied.approvalPromptShown, true)
      assert.equal(denied.approvalPolicy.confirmEachTime, true)
      assert.equal(requests, 3, 'an earlier approval or host grant must not authorize another command')
    }
  })
}

test('terminal submission receives the same confirmation, scoped tests retain ordinary policy, hard denials win', async () => {
  const terminalPolicy = attachSubmittedTerminalCommand({ action: 'write', actor: 'model', policyDecision: 'allow' }, {
    toolInput: { data: 'npx playwright test', submit: true }, projectFolder: process.cwd(), permissionMode: 'full_access',
  })
  assert.equal(terminalPolicy.submittedCommand.confirmEachTime, true)
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', permissionMode: 'full_access', approvalPolicy: terminalPolicy }).action, 'prompt')
  const scoped = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: { command: 'npx playwright test tests/example.spec.ts' }, projectFolder: process.cwd() })
  assert.notEqual(scoped.confirmEachTime, true)
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', permissionMode: 'full_access',
    approvalPolicy: { confirmEachTime: true, hardRefusal: true, policyDecision: 'deny' } }).action, 'deny')
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', permissionMode: 'full_access',
    toolInput: { command: 'npx playwright screenshot https://example.com shot.png' },
    approvalPolicy: { confirmEachTime: true }, networkApprovalState: { networkDeniedForTurn: true } }).action, 'deny')
})

test('command wrappers and chains cannot bypass consent, while quoted data is harmless', () => {
  for (const [command, shell] of [
    ['echo ready && npx playwright test', 'cmd'],
    ['cmd /c "npx playwright test"', 'powershell'],
    ['bash -c "npx playwright screenshot https://example.com shot.png"', 'bash'],
    ['pwsh -Command "npx playwright test"', 'powershell'],
    ['npx -y playwright test', 'powershell'],
    ['playwright.cmd test', 'cmd'],
  ]) assert.equal(requiresPlaywrightCommandConfirmation(command, { shell }), true, command)
  for (const [command, shell] of [
    ['echo "playwright test"', 'bash'],
    ['git log --grep="npx playwright test"', 'bash'],
    ['npx playwright test tests/foo.spec.ts', 'powershell'],
    ['npm run test:e2e', 'bash'],
  ]) assert.equal(requiresPlaywrightCommandConfirmation(command, { shell }), false, command)
})
