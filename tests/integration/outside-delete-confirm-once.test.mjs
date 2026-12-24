import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-confirm-once-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'data')
const projectFolder = path.join(fixture, 'project')
fs.mkdirSync(projectFolder, { recursive: true })

const { closeViteSsrLoader, ssrLoadRendererModule } = await import('../helpers/vite-ssr-loader.mjs')
const { attachSubmittedTerminalCommand, buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { isConfirmEachTimePolicy, resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { resolveToolApprovalForStep } = await import('../../src/main/chat/chat-tool-approval.mjs')
const { buildApprovalRequestPayload } = await import('../../src/main/chat/approval-flow-payload.mjs')
const { clearApprovalTurnGrants } = await import('../../src/main/chat/approval-grants.mjs')
const { confirmOnceRowKind, confirmOnceWarningKind, getRunCommandPolicyView, isConfirmOnceApproval } = await import('../../src/renderer/components/tool-approval-policy-view.mjs')

let ToolApprovalOverlayDialog = null
let ApprovalAnnouncementText = null
before(async () => {
  const overlayMod = await ssrLoadRendererModule('/components/ToolApprovalOverlay.jsx')
  ToolApprovalOverlayDialog = overlayMod?.ToolApprovalOverlayDialog || null
  ApprovalAnnouncementText = overlayMod?.ApprovalAnnouncementText || null
})
after(async () => {
  await closeViteSsrLoader()
  fs.rmSync(fixture, { recursive: true, force: true })
})

// Outside the project and outside the system temp folder, on every platform.
const outsideTarget = path.resolve('/addom-confirm-once-canary')
const outsideDelete = `Remove-Item -Recurse -Force '${outsideTarget}'`

test('an outside delete asks every time and is never remembered, Full access included', async () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    const threadId = `confirm-once-${permissionMode}`
    const prompts = []
    const options = {
      tc: { name: 'run_command' }, toolInput: { command: outsideDelete, cwd: '.', shell: 'powershell' },
      projectFolder, activeThreadId: threadId, activeTurnId: 'turn', loop: {},
      settings: { permissionMode, commandSafety: {} }, send: () => {}, persistTimelineEvent: () => {},
      // The user picks every wider option the dialog could offer.
      requestApprovalFn: async (...args) => {
        prompts.push(args.at(-1))
        return { decision: 'approved', approvalMeta: { grant: { scope: 'rest_of_turn' }, runCommand: { hostFullAccess: true, hostFullAccessThisTurn: true } } }
      },
    }
    const first = await resolveToolApprovalForStep({ ...options, hostFullAccessApprovedForTurn: permissionMode === 'full_access' })
    assert.equal(first.approvalPromptShown, true, permissionMode)
    assert.equal(first.decision, 'approved', permissionMode)
    assert.equal(first.approvalPolicy.confirmEachTime, true, permissionMode)
    assert.deepEqual(prompts[0].grantOptions, { restOfTurn: false, alwaysAllowCommand: false }, permissionMode)
    const second = await resolveToolApprovalForStep({ ...options, hostFullAccessApprovedForTurn: first.hostFullAccessApprovedForTurn })
    assert.equal(second.approvalPromptShown, true, permissionMode)
    assert.equal(prompts.length, 2, permissionMode)
    clearApprovalTurnGrants(threadId, 'turn')
  }
})

test('a protected place is refused before any prompt, in every mode', async () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    let prompts = 0
    const result = await resolveToolApprovalForStep({
      tc: { name: 'run_command' }, toolInput: { command: 'rm -rf ~', cwd: '.', shell: 'auto' },
      projectFolder, activeThreadId: 'protected', activeTurnId: 'turn', loop: {},
      settings: { permissionMode, commandSafety: {} }, send: () => {}, persistTimelineEvent: () => {},
      hostFullAccessApprovedForTurn: true,
      requestApprovalFn: async () => { prompts += 1; return { decision: 'approved' } },
    })
    assert.equal(result.decision, 'denied', permissionMode)
    assert.equal(result.approvalPromptShown, false, permissionMode)
    assert.equal(prompts, 0, permissionMode)
  }
})

test('a terminal command carries the hard refusal and the ask-once flag to the approval rules', async () => {
  const writePolicy = { type: 'terminal_session_policy_v1', action: 'write', actor: 'model', policyDecision: 'allow', resolvedCwd: projectFolder }
  const decide = async (command) => {
    const toolInput = { sessionId: 'terminal-example', data: command, submit: true }
    const approvalPolicy = attachSubmittedTerminalCommand(writePolicy, { toolInput, projectFolder, permissionMode: 'full_access' })
    return resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', projectFolder, approvalPolicy, permissionMode: 'full_access', toolInput })
  }
  assert.equal((await decide('rm -rf ~')).action, 'deny')
  const outside = await decide(outsideDelete)
  assert.equal(outside.action, 'prompt')
  assert.equal(outside.confirmEachTime, true)
})

test('file tools ask once for an outside delete or move and refuse a protected place', async () => {
  const decide = async (toolName, toolInput, permissionMode = 'full_access') => {
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder, permissionMode, commandSafetySettings: {} })
    return { approvalPolicy, decision: resolveToolApprovalPromptDecision({ toolName, projectFolder, approvalPolicy, permissionMode, toolInput }) }
  }
  for (const [toolName, toolInput] of [
    ['delete_file', { path: path.join(outsideTarget, 'notes.txt') }],
    ['rename_file', { old_path: path.join(outsideTarget, 'notes.txt'), new_path: 'notes.txt' }],
  ]) {
    const { approvalPolicy, decision } = await decide(toolName, toolInput)
    assert.equal(isConfirmEachTimePolicy(approvalPolicy), true, toolName)
    assert.equal(decision.action, 'prompt', toolName)
  }
  // Writing outside is not removing anything there: Full access still runs it directly.
  assert.equal((await decide('rename_file', { old_path: 'notes.txt', new_path: path.join(outsideTarget, 'notes.txt') })).decision.action, 'approve')
  assert.equal((await decide('delete_file', { path: path.join(fixture, 'scratch.txt') })).decision.action, 'approve')
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    const { approvalPolicy, decision } = await decide('delete_file', { path: os.homedir() }, permissionMode)
    assert.equal(decision.action, 'deny', permissionMode)
    assert.equal(approvalPolicy.denyReason, 'protected_place_delete', permissionMode)
  }
})

test('temp file deletes and moves never reuse approval in Ask or Autonomy', async () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    for (const [name, toolInput] of [
      ['delete_file', { path: path.join(fixture, 'scratch.txt') }],
      ['rename_file', { old_path: path.join(fixture, 'scratch.txt'), new_path: 'scratch.txt' }],
    ]) {
      const threadId = `temp-once-${permissionMode}-${name}`
      let prompts = 0
      const options = {
        tc: { name }, toolInput, projectFolder, activeThreadId: threadId, activeTurnId: 'turn', loop: {},
        settings: { permissionMode, commandSafety: {} }, send: () => {}, persistTimelineEvent: () => {},
        requestApprovalFn: async () => {
          prompts += 1
          return { decision: 'approved', approvalMeta: { grant: { scope: 'rest_of_turn' }, fileSystem: { hostFullAccess: true } } }
        },
      }
      const first = await resolveToolApprovalForStep(options)
      const second = await resolveToolApprovalForStep(options)
      assert.equal(prompts, permissionMode === 'full_access' ? 0 : 2, `${permissionMode} ${name}`)
      assert.equal(first.approvalPromptShown, permissionMode !== 'full_access')
      assert.equal(second.approvalPromptShown, permissionMode !== 'full_access')
      if (permissionMode !== 'full_access') assert.equal(first.approvalPolicy.confirmEachTime, true)
      clearApprovalTurnGrants(threadId, 'turn')
    }
  }
})

test('the approval dialog offers only Allow once, with a warning, for an ask-once action', () => {
  assert.equal(typeof ToolApprovalOverlayDialog, 'function')
  const pending = {
    approvalId: 'approval-confirm-once',
    responseChannel: 'tool:approval-response:approval-confirm-once',
    toolName: 'run_command',
    toolInput: { command: outsideDelete, cwd: '.', shell: 'powershell' },
    meta: { label: 'Run Command', risk: 'high' },
    expiresAt: 0,
    availableDecisions: ['accept', 'acceptForSession', 'decline'],
    grantOptions: { restOfTurn: true, alwaysAllowCommand: true },
    policy: { type: 'run_command_policy_v1', policyDecision: 'require_elevation', confirmEachTime: true, hints: [] },
  }
  assert.equal(isConfirmOnceApproval(pending), true)
  assert.equal(isConfirmOnceApproval({ ...pending, policy: { ...pending.policy, policyDecision: 'deny' } }), false)
  const markup = renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, { pending, onRespond: () => {} }))
  assert.match(markup, /data-ui="approval-confirm-once-warning"/)
  assert.match(markup, /Allow once/)
  assert.doesNotMatch(markup, /data-ui="approval-always-allow-command"/)
  assert.doesNotMatch(markup, /data-ui="approval-allow-rest-of-turn"/)
  // Enter allows it once, like every other card, and the announcement says so.
  assert.match(markup, /data-ui="approval-shortcut-enter"/)
  assert.match(renderToStaticMarkup(React.createElement(ApprovalAnnouncementText, { pending })), /Press Enter to allow/)
})

test('each ask-once card names its own reason, not the outside-delete warning', async () => {
  for (const [command, kind, text] of [
    [outsideDelete, 'outsideDelete', /Deletes or moves files outside the project/],
    ['setx ADDOM_POLICY_TEST 1', 'hostConfiguration', /Changes system settings, services or scheduled tasks/],
    ['schtasks /create /tn AddomPolicyTest /tr notepad.exe /sc once /st 23:59', 'hostConfiguration', /Changes system settings/],
    ['git reset --hard', 'projectWipe', /rewrite Git history/],
    ['gh release create v0.0.0-test --notes test', 'publish', /Publishes outside the project/],
  ]) {
    const toolInput = { command, cwd: '.', shell: 'powershell' }
    const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'autonomy', commandSafetySettings: {} })
    const pending = { approvalId: `kind-${kind}`, toolName: 'run_command', toolInput, meta: { label: 'Run Command', risk: 'high' }, expiresAt: 0, policy }
    assert.equal(isConfirmOnceApproval(pending), true, command)
    assert.equal(confirmOnceWarningKind(pending), kind, command)
    const markup = renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, {
      pending, toolName: pending.toolName, toolInput, meta: pending.meta, approvalId: pending.approvalId,
      runCommandPolicyView: getRunCommandPolicyView(pending), onRespond: () => {},
    }))
    assert.match(markup, text, command)
    if (kind !== 'outsideDelete') assert.doesNotMatch(markup, /Deletes or moves files outside the project/, command)
    // Host access is said once, in the scope line.
    assert.match(markup, /Runs with full access to your computer, not just the project\./, command)
    assert.doesNotMatch(markup, /explicit host access decision/, command)
    // The decision row says why; the summary adds no second yellow line.
    assert.doesNotMatch(markup, /<p class="text-\[11px\] leading-4 text-warning-soft">/, command)
  }
  assert.equal(confirmOnceWarningKind({ policy: { confirmEachTime: true } }), 'generic')
  // A background command keeps the host-access line under the command, except when the row already warns.
  const toolInput = { command: 'git reset --hard', cwd: '.', shell: 'powershell', background: true }
  const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'autonomy', commandSafetySettings: {} })
  const pending = { approvalId: 'kind-background', toolName: 'run_command', toolInput, meta: { label: 'Run Command', risk: 'high' }, expiresAt: 0, policy }
  const markup = renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, {
    pending, toolName: pending.toolName, toolInput, meta: pending.meta, approvalId: pending.approvalId,
    runCommandPolicyView: getRunCommandPolicyView(pending), onRespond: () => {},
  }))
  assert.match(markup, /rewrite Git history/)
  assert.doesNotMatch(markup, /explicit host access decision/)
})

async function renderCard(command, permissionMode = 'autonomy') {
  const toolInput = { command, cwd: '.', shell: 'powershell' }
  const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode, commandSafetySettings: {} })
  const pending = { approvalId: `card-${command.length}`, toolName: 'run_command', toolInput, meta: { label: 'Run Command', risk: 'high' }, expiresAt: 0, policy }
  const markup = renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, {
    pending, toolName: pending.toolName, toolInput, meta: pending.meta, approvalId: pending.approvalId,
    runCommandPolicyView: getRunCommandPolicyView(pending), onRespond: () => {},
  }))
  const row = markup.match(/<p class="([^"]*)" data-ui="approval-confirm-once-warning">([^<]*)</) || []
  return { pending, markup, rowClass: row[1] || '', rowText: row[2] || '', yellow: (markup.match(/<p class="[^"]*text-warning-soft[^"]*"/g) || []).length }
}

test('a destructive step chained before a Playwright run keeps its warning; Playwright alone is a quiet note', async () => {
  const chained = await renderCard('git reset --hard; npx playwright test')
  assert.equal(confirmOnceRowKind(chained.pending), 'warning')
  assert.match(chained.rowText, /rewrite Git history/)
  assert.match(chained.rowClass, /text-warning-soft/)
  assert.equal(chained.yellow, 1)

  const alone = await renderCard('npx playwright test')
  assert.equal(confirmOnceRowKind(alone.pending), 'note')
  assert.match(alone.rowText, /Allow this one action/)
  assert.match(alone.rowClass, /text-text-tertiary/)
  assert.ok(alone.yellow <= 1)
})

test('a host-access card in Ask names the specific risk under the command', async () => {
  const network = await renderCard('curl https://example.com', 'ask')
  assert.match(network.markup, /Runs with full access to your computer, not just the project\./)
  assert.match(network.markup, /<p class="text-\[11px\] leading-4 text-warning-soft">It may connect to the internet\.<\/p>/)
  assert.equal(network.yellow, 1)
})

const warningCommands = [
  [outsideDelete, 'outsideDelete'],
  ['setx ADDOM_POLICY_TEST 1', 'hostConfiguration'],
  ['schtasks /create /tn AddomPolicyTest /tr notepad.exe /sc once /st 23:59', 'hostConfiguration'],
  ['git reset --hard', 'projectWipe'],
  ['gh release create v0.0.0-test --notes test', 'publish'],
  [`Get-Content -LiteralPath '${path.join(fixture, 'data', 'app.log')}'`, 'dataFolder'],
]

test('terminal-submission reason codes survive the approval payload and select the actual warning', () => {
  for (const [command, kind] of warningCommands) {
    const toolInput = { sessionId: 'terminal-example', data: command, submit: true }
    const policy = attachSubmittedTerminalCommand({
      type: 'terminal_session_policy_v1', action: 'write', actor: 'model', policyDecision: 'allow', resolvedCwd: projectFolder,
    }, { toolInput, projectFolder, permissionMode: 'autonomy' })
    const pending = JSON.parse(JSON.stringify(buildApprovalRequestPayload({
      approvalId: 'terminal-reasons', toolName: 'terminal_session_write', toolInput, projectRoot: projectFolder, policy,
    })))
    assert.equal(isConfirmOnceApproval(pending), true, command)
    assert.equal(confirmOnceWarningKind(pending), kind, command)
    assert.ok(pending.policy.submittedCommand.reasons.length > 0, command)
  }
})

