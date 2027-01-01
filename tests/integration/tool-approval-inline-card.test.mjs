import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { getRunCommandPolicyView, getTerminalSessionPolicyView } from '../../src/renderer/components/tool-approval-policy-view.mjs'
import {
  listPendingApprovals,
  resolveApprovalThreadTarget,
  resolveApprovalThreadTitle,
  resolveNextApprovalAfterAnswer,
  summarizePendingApproval,
} from '../../src/renderer/components/approval-attention-model.mjs'

let ToolApprovalOverlayDialog = null
let ToolApprovalInlineCard = null
let ApprovalAnnouncementText = null

before(async () => {
  const overlayMod = await ssrLoadRendererModule('/components/ToolApprovalOverlay.jsx')
  ToolApprovalOverlayDialog = overlayMod?.ToolApprovalOverlayDialog || null
  ToolApprovalInlineCard = overlayMod?.ToolApprovalInlineCard || null
  ApprovalAnnouncementText = overlayMod?.ApprovalAnnouncementText || null
})

after(async () => {
  await closeViteSsrLoader()
})

function renderCard(pendingOverrides = {}, props = {}) {
  const pending = {
    approvalId: 'approval_inline_1',
    toolName: 'run_command',
    toolInput: { command: 'node -e "console.log(1)"', cwd: '.' },
    meta: { label: 'Run Command' },
    expiresAt: Date.now() + 60_000,
    prevContent: null,
    ...pendingOverrides,
  }
  return renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, {
    pending,
    remainingMs: 45_000,
    approve: () => {},
    approveForSession: () => {},
    approveHostInstallFallback: () => {},
    approveHostFullAccess: () => {},
    approveHostFullAccessThisTurn: () => {},
    approveWslCompatibility: () => {},
    deny: () => {},
    openCommandSafetySettings: () => {},
    toolName: pending.toolName,
    toolInput: pending.toolInput,
    meta: pending.meta,
    prevContent: pending.prevContent,
    approvalId: pending.approvalId,
    approvalExpired: false,
    approvalAction: null,
    countdownClass: 'text-text-tertiary',
    countdownText: 'Expires in 0:45',
    isDiffTool: false,
    isAccountFileChangeReview: false,
    runCommandPolicyView: getRunCommandPolicyView(pending),
    browserActionPolicyView: null,
    terminalSessionPolicyView: getTerminalSessionPolicyView(pending),
    overlayDialogRef: { current: null },
    ...props,
  }))
}

test('staged move approval shows both paths instead of only the destination', () => {
  const html = renderCard({ toolName: 'apply_artifact_revision',
    toolInput: { revision_id: 'revision-move', operation_type: 'move_file', old_path: 'src/old.js', path: 'src/new.js' },
    meta: { label: 'Apply Artifact Revision', risk: 'high' } })
  assert.match(html, /src\/old\.js → src\/new\.js/)
})

test('approval renders as a non-modal inline region with visible expiry', () => {
  const html = renderCard()
  assert.match(html, /data-ui="tool-approval-dialog"/)
  assert.match(html, /role="region"/)
  assert.match(html, /aria-label="Approval needed: Run command"/)
  assert.match(html, /Expires in 0:45/)
  assert.doesNotMatch(html, /aria-modal/)
  assert.doesNotMatch(html, /fixed inset-0/)
  assert.doesNotMatch(html, /bg-overlay-scrim/)
})

test('turn and command grants appear only when the main process offers them', () => {
  const plain = renderCard()
  assert.doesNotMatch(plain, /data-ui="approval-allow-rest-of-turn"/)
  assert.doesNotMatch(plain, /data-ui="approval-always-allow-command"/)

  const granted = renderCard({ grantOptions: { restOfTurn: true, alwaysAllowCommand: true } })
  assert.match(granted, /data-ui="approval-allow-rest-of-turn"/)
  assert.match(granted, />Allow for this turn</)
  assert.match(granted, /data-ui="approval-always-allow-command"/)
  assert.match(granted, />Always allow this command</)
  assert.match(granted, /Network use, installs and anything outside the project still ask\./)
})

test('the card says when more approvals are queued in the same thread', () => {
  assert.doesNotMatch(renderCard(), /data-ui="tool-approval-queue"/)
  assert.match(renderCard({}, { pendingCount: 3 }), /More waiting in this thread: 2/)
})

test('browser turn approval describes its origin scope and keeps command grants hidden', () => {
  const html = renderCard({ toolName: 'browser_action', toolInput: { action: 'navigate', url: 'http://localhost:3000/' },
    grantOptions: { restOfTurn: true, alwaysAllowCommand: false } })
  assert.match(html, /data-ui="approval-allow-rest-of-turn"/)
  assert.match(html, /same origin/)
  assert.match(html, /Uploads, JavaScript and recordings still ask/)
  assert.doesNotMatch(html, /data-ui="approval-always-allow-command"/)
  assert.doesNotMatch(html, /Run further project commands/)
})

test('keyboard shortcuts are scoped to the card, not the whole window', () => {
  const source = fs.readFileSync(new URL('../../src/renderer/components/ToolApprovalOverlay.jsx', import.meta.url), 'utf8')
  assert.match(source, /card\.addEventListener\('keydown', onKeyDown\)/)
  assert.doesNotMatch(source, /window\.addEventListener\('keydown'/)
})

test('a command for an open terminal outside the project names that folder instead of saying it opens', () => {
  const html = renderCard({
    toolName: 'terminal_session_write',
    toolInput: { sessionId: 'term-1', data: 'Get-Content notes.txt', submit: true },
    meta: { label: 'Write Terminal Session' },
    policy: { type: 'terminal_session_policy_v1', action: 'write', hostAccessRequired: true, resolvedCwd: 'C:\\elsewhere' },
  })
  assert.match(html, /Outside the project: C:\\elsewhere/)
  assert.doesNotMatch(html, /Opens in a folder/)
})

test('an install without its isolated environment offers the host run, not a plain Allow that would fail', () => {
  const html = renderCard({
    toolInput: { command: 'npm install vite', cwd: '.' },
    policy: { type: 'run_command_policy_v1', commandClass: 'install', policyDecision: 'route_to_sandbox', executionTarget: 'install_sandbox',
      install: { isInstallLike: true, isGlobalOrSystemInstall: false }, sandbox: { backend: 'none', available: false, fallbackHostAvailable: true } },
  })
  assert.match(html, /Run on my computer/)
  assert.doesNotMatch(html, /title="Allow \(Enter\)"/)
})

test('attention model lists approvals across threads and names what they want', () => {
  const pending = listPendingApprovals({
    b: [{ approvalId: 'late', threadId: 'b', expiresAt: 200, toolName: 'write_file', toolInput: { path: 'src/app.js' } }],
    a: [{ approvalId: 'early', expiresAt: 100, toolName: 'run_command', toolInput: { command: 'npm test' } }],
  })
  assert.deepEqual(pending.map((row) => [row.approvalId, row.threadId]), [['early', 'a'], ['late', 'b']])
  assert.equal(summarizePendingApproval(pending[0]), 'Run: npm test')
  assert.equal(summarizePendingApproval(pending[1]), 'Use src/app.js')
  assert.equal(summarizePendingApproval({ toolName: 'browser_action', meta: { label: 'Browser Action' } }), 'Use browser')
  assert.equal(resolveApprovalThreadTitle([{ id: 'a', title: 'Fix tests' }], { threadId: 'a' }), 'Fix tests')
  assert.equal(resolveApprovalThreadTitle([{ id: 'a', title: 'Hop test.' }], { threadId: 'a' }), 'Hop test')
  // A thread of a project that is not open is named by the title its request carries.
  assert.equal(resolveApprovalThreadTitle([], { threadId: 'b', threadTitle: 'Count words.' }), 'Count words')
  assert.equal(resolveApprovalThreadTitle([], { threadId: 'missing' }), 'Another thread')
  assert.deepEqual(resolveApprovalThreadTarget({ threadId: 'b', threadProjectId: 'p2' }), { projectId: 'p2', threadId: 'b' })
  assert.equal(resolveApprovalThreadTarget({}), null)
})

test('the approval region and announcement name the action as the card title does', () => {
  const html = renderCard({ toolName: 'terminal_session_open', toolInput: { cwd: '.' }, meta: { label: 'Open Terminal Session', risk: 'medium' } })
  assert.match(html, /aria-label="Approval needed: Open terminal"/)
  assert.doesNotMatch(html, /Open Terminal Session/)
  const announcement = renderToStaticMarkup(React.createElement(ApprovalAnnouncementText, {
    pending: { approvalId: 'a1', toolName: 'terminal_session_open', toolInput: { cwd: '.' }, meta: { label: 'Open Terminal Session', risk: 'medium' } },
  }))
  assert.match(announcement, /^Approval needed: Open terminal/)
})

test('the approval status region is mounted before any approval arrives', () => {
  // WCAG technique ARIA22: the role=status container exists before its message, so the first
  // approval is announced. With nothing pending it is the card's only, empty output.
  const html = renderToStaticMarkup(React.createElement(ToolApprovalInlineCard, { threadId: 'thread-without-approvals' }))
  assert.equal(html, '<p class="sr-only" role="status" aria-live="polite" data-ui="tool-approval-announcer"></p>')
})

test('opening a terminal shows no command box, and Details shares the decision row', () => {
  const html = renderCard({
    toolName: 'terminal_session_open',
    toolInput: { cwd: '.', shell: 'powershell' },
    meta: { label: 'Open Terminal Session' },
    policy: { type: 'terminal_session_policy_v1', action: 'open', resolvedCwd: 'C:\\Users\\example\\project' },
  })
  assert.doesNotMatch(html, /data-ui="tool-approval-primary-value"/)
  assert.doesNotMatch(html, /<details class="group">/)
  const toggle = html.indexOf('data-ui="tool-approval-details-toggle"')
  const deny = html.indexOf('>Deny<')
  assert.ok(toggle > 0 && deny > toggle, 'Details sits before Deny on the decision row')
  assert.match(html, /aria-expanded="false"/)
  assert.match(html, /hidden=""[^>]*data-ui="tool-approval-details"/)
})

test('a terminal opened on a host path still shows that path', () => {
  const html = renderCard({
    toolName: 'terminal_session_open',
    toolInput: { cwd: 'C:\\Users\\example\\elsewhere' },
    meta: { label: 'Open Terminal Session' },
    policy: { type: 'terminal_session_policy_v1', action: 'open', hostAccessRequired: true, resolvedCwd: 'C:\\Users\\example\\elsewhere' },
  })
  assert.match(html, /data-ui="tool-approval-primary-value">C:\\Users\\example\\elsewhere</)
})

test('Details is one plain list without labels: no nested technical layer, no repeated folder, the request on the command tint', () => {
  const pending = {
    toolName: 'terminal_session_open',
    toolInput: { cwd: '.', shell: 'powershell' },
    meta: { label: 'Open Terminal Session' },
    threadId: 'thread_details_1',
    policy: {
      type: 'terminal_session_policy_v1', action: 'open', requestedCwd: '.', resolvedCwd: 'C:\\Users\\example\\project',
      requestedShell: 'powershell', resolvedShell: 'powershell', policyDecision: 'ask', reasons: ['interactive_workspace_shell'],
    },
  }
  const html = renderCard(pending, { terminalSessionPolicyView: getTerminalSessionPolicyView(pending) })
  const details = html.slice(html.indexOf('data-ui="tool-approval-details"'))
  assert.match(html, /Working directory: C:\\Users\\example\\project/)
  assert.doesNotMatch(html, /<details|Technical details|Terminal policy|Approval provenance|thread_details_1|interactive_workspace_shell/)
  // The scope line already names the folder, so Details does not repeat it.
  assert.doesNotMatch(details, /Folder: /)
  assert.doesNotMatch(details, /Why ADDOM asks/)
  assert.match(details, /data-ui="tool-approval-reasons"><p[^>]*>Your current permission mode asks before this kind of action\.<\/p>/)
  // Each line reads on its own, so no row carries a label.
  assert.doesNotMatch(details, /Visibility|Exact request|What it touches|<dt/)
  assert.match(details, /<p data-ui="tool-approval-visibility">If approved, ADDOM opens a terminal you can see in this chat\. The assistant keeps using that same terminal\.<\/p>/)
  assert.doesNotMatch(details, /terminal_session_\*/)
  // The request fields share the command's tint, so they stand out as the part to check.
  assert.match(details, /class="[^"]*\brounded bg-surface\b[^"]*" data-ui="tool-approval-exact-request"><span[^>]*>cwd<\/span><pre[^>]*><code>\.<\/code><\/pre><span[^>]*>shell<\/span>/)
})

test('Exact request skips what the card already prints and keeps short lists on one line', () => {
  const command = renderCard({ toolInput: { command: 'npm test', cwd: '.' } })
  assert.match(command, /data-ui="tool-approval-primary-value"><span class="hljs-title">npm<\/span> test</)
  assert.doesNotMatch(command, /data-ui="tool-approval-exact-request"/)

  const commit = renderCard({ toolName: 'git_commit', toolInput: { message: 'fix: tidy the parser', paths: ['src/a.js', 'src/b.js'] }, meta: { label: 'Git Commit' } })
  const request = commit.slice(commit.indexOf('data-ui="tool-approval-exact-request"'))
  assert.doesNotMatch(request, />message</)
  assert.match(request, /<span[^>]*>paths<\/span><pre[^>]*><code>\[&quot;src\/a\.js&quot;,&quot;src\/b\.js&quot;\]<\/code>/)
})

test('a diff card names its file once and does not repeat the new content under Details', () => {
  const patch = '*** Begin Patch\n*** Update File: src/app.js\n-const a = 1\n+const a = 2\n*** End Patch'
  const html = renderCard({ toolName: 'apply_patch',
    toolInput: { path: 'src/app.js', patch, content: 'const a = 2\n' }, prevContent: 'const a = 1\n',
    meta: { label: 'Apply Patch' } }, { isDiffTool: true })
  assert.doesNotMatch(html, /data-ui="tool-approval-primary-value"/)
  assert.equal(html.match(/>src\/app\.js</g)?.length, 1)
  const request = html.slice(html.indexOf('data-ui="tool-approval-exact-request"'))
  assert.match(request, />patch<\/span>/)
  assert.doesNotMatch(request, />content<\/span>/)
  // Code starts a little after the change rail instead of touching it.
  assert.match(html, /data-diff-rail="added"[^>]*><\/span><span class="block py-0\.5 pl-2/)

  // A move still shows both paths: the diff header names only the new one.
  const move = renderCard({ toolName: 'apply_artifact_revision',
    toolInput: { revision_id: 'r1', operation_type: 'move_file', old_path: 'src/old.js', path: 'src/new.js', content: 'x\n' },
    prevContent: 'x\n', meta: { label: 'Apply Artifact Revision' } }, { isDiffTool: true })
  assert.match(move, /data-ui="tool-approval-primary-value">src\/old\.js → src\/new\.js</)
})

test('every ADDOM tool that can ask gets a plain translated title; outside tools keep their own name', () => {
  for (const [toolName, label, title] of [
    ['git_commit', 'Git Commit', 'Commit changes'],
    ['apply_patch', 'Apply Patch', 'Edit files'],
    ['apply_artifact_revision', 'Apply Artifact Revision', 'Apply agent change'],
    ['stop_background_command', 'Stop Background Command', 'Stop background job'],
    ['terminal_session_close', 'Close Terminal Session', 'Close terminal'],
    ['terminal_session_write', 'Write Terminal Session', 'Use terminal'],
    ['permission_request', '', 'Grant extra access'],
  ]) {
    const html = renderCard({ toolName, toolInput: {}, meta: { label } })
    assert.match(html, new RegExp(`aria-label="Approval needed: ${title}"`), toolName)
  }
  const external = renderCard({ toolName: 'mcp__docs__search_pages', toolInput: { query: 'x' }, meta: { label: 'Search pages (docs)' } })
  assert.match(external, /aria-label="Approval needed: Search pages \(docs\)"/)
  for (const toolName of ['constructor', '__proto__', 'toString']) {
    const inherited = renderCard({ toolName, toolInput: {}, meta: { label: 'External tool' } })
    assert.match(inherited, /aria-label="Approval needed: External tool"/, toolName)
    assert.match(inherited, /data-ui="tool-approval-dialog" class="[^"]*focus-within:border-accent/, "the card shows when it holds focus")
  }
})

test('after the approval in view is answered, the earliest one waiting elsewhere is offered next', () => {
  const view = { activeThreadId: 'a', activePanel: 'chat' }
  const pending = listPendingApprovals({
    b: [{ approvalId: 'b1', threadId: 'b', expiresAt: 300 }],
    c: [{ approvalId: 'c1', threadId: 'c', expiresAt: 200 }],
  })
  assert.equal(resolveNextApprovalAfterAnswer({ previousVisibleIds: ['a1'], pending, view })?.approvalId, 'c1')
  // Nothing was answered in view: leaving a thread with an approval still waiting offers nothing.
  assert.equal(resolveNextApprovalAfterAnswer({ previousVisibleIds: [], pending, view }), null)
  // Another approval in view is still waiting: the card already shows it.
  const stillHere = listPendingApprovals({ a: [{ approvalId: 'a2', threadId: 'a', expiresAt: 400 }], b: [{ approvalId: 'b1', threadId: 'b', expiresAt: 300 }] })
  assert.equal(resolveNextApprovalAfterAnswer({ previousVisibleIds: ['a1', 'a2'], pending: stillHere, view }), null)
  // Nothing left anywhere.
  assert.equal(resolveNextApprovalAfterAnswer({ previousVisibleIds: ['a1'], pending: [], view }), null)
})
