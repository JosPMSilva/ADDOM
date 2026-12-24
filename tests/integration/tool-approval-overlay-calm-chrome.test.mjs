import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { getRunCommandPolicyView } from '../../src/renderer/components/tool-approval-policy-view.mjs'

let ToolApprovalOverlayDialog = null

before(async () => {
  const overlayMod = await ssrLoadRendererModule('/components/ToolApprovalOverlay.jsx')
  ToolApprovalOverlayDialog = overlayMod?.ToolApprovalOverlayDialog || null
})

after(async () => {
  await closeViteSsrLoader()
})

function renderDialog(overrides = {}) {
  const pending = {
    approvalId: 'approval_calm_1',
    responseChannel: 'tool:approval-response:approval_calm_1',
    toolName: 'run_command',
    toolInput: {
      command: 'npm install',
      cwd: '.',
      shell: 'powershell',
    },
    meta: {
      label: 'Run Command',
      risk: 'critical',
    },
    expiresAt: Date.now() + 60_000,
    prevContent: null,
    ...overrides.pending,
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
    countdownText: '0:45',
    isDiffTool: false,
    isAccountFileChangeReview: false,
    runCommandPolicyView: getRunCommandPolicyView(pending),
    browserActionPolicyView: null,
    terminalSessionPolicyView: null,
    overlayDialogRef: { current: null },
    ...overrides,
  }))
}

test('outside-project searches name the pattern and reason on the card face with a turn choice', () => {
  for (const [toolName, input] of [['find_files', { pattern: '**/*.d.ts' }], ['search_code', { query: 'createClient', file_extensions: ['.ts'] }]]) {
    const html = renderDialog({ pending: {
      toolName, toolInput: { path: 'node_modules', ...input },
      policy: { type: 'file_tool_policy_v1', hostAccessRequired: true, externalPaths: ['/dependencies'] },
      grantOptions: { restOfTurn: true },
    } })
    const face = html.split('data-ui="tool-approval-details"')[0]
    assert.match(face, /It uses paths outside the project\./)
    assert.match(face, /node_modules/)
    assert.ok(face.includes(input.pattern || input.query))
    assert.match(html, /data-ui="approval-allow-rest-of-turn"/)
    assert.doesNotMatch(html, /Run further project commands/)
  }
})

test('ToolApprovalOverlayDialog calm chrome: single tonal card, no risk badge, Esc/Enter chips, neutral Allow', () => {
  assert.equal(typeof ToolApprovalOverlayDialog, 'function')
  const html = renderDialog()

  assert.match(html, /data-ui="tool-approval-dialog"/)
  assert.match(html, /Run command/)
  assert.match(html, /0:45/)
  // Modal card sits one tone above the scrim (panel, not raised/shell).
  assert.match(html, /bg-surface-panel/)
  assert.doesNotMatch(html, /bg-surface-raised/)
  assert.doesNotMatch(html, /Expires in/)
  assert.doesNotMatch(html, /Runs code/)
  assert.doesNotMatch(html, /Writes file/)
  assert.doesNotMatch(html, /Read-only/)

  // No segmented header/footer bands.
  assert.doesNotMatch(html, /border-b border-surface-border/)
  assert.doesNotMatch(html, /border-t border-surface-border bg-surface-panel/)

  assert.match(html, /data-ui="approval-shortcut-esc"/)
  assert.match(html, />esc</)
  assert.match(html, /data-ui="approval-shortcut-enter"/)
  assert.match(html, /Deny \(Esc\)/)
  assert.match(html, /Allow \(Enter\)/)

  // Critical Allow stays neutral graphite — not a danger fill. Its quiet tint has no
  // transparent class to lose against, and it is not the card's own panel color.
  assert.doesNotMatch(html, /bg-danger-bg/)
  const allowClass = html.match(/class="([^"]*)" title="Allow \(Enter\)"/)?.[1] || ''
  assert.match(allowClass, /bg-text-primary\/8/)
  assert.doesNotMatch(allowClass, /bg-transparent|muted-strong/)
})
