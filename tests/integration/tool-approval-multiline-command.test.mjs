import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { getRunCommandPolicyView } from '../../src/renderer/components/tool-approval-policy-view.mjs'

let Dialog
before(async () => { Dialog = (await ssrLoadRendererModule('/components/ToolApprovalOverlay.jsx')).ToolApprovalOverlayDialog })
after(async () => { await closeViteSsrLoader() })

test('an approval card shows a multiline command with its line breaks', () => {
  const command = 'Write-Output "first line\nsecond line"; Remove-Item ../outside.txt -Force'
  const pending = {
    toolName: 'run_command', toolInput: { command }, meta: { label: 'Run Command' },
    policy: { type: 'run_command_policy_v1', commandClass: 'unknown_or_high_risk', executionTarget: 'host', elevationRequired: true, pathScope: 'outside_root' },
  }
  const html = renderToStaticMarkup(React.createElement(Dialog, {
    pending, toolName: pending.toolName, toolInput: pending.toolInput, meta: pending.meta,
    runCommandPolicyView: getRunCommandPolicyView(pending), approvalId: 'multiline',
  }))
  const value = html.match(/<p class="([^"]*)" data-ui="tool-approval-primary-value">(.*?)<\/p>/s)
  assert.ok(value, 'command value rendered')
  assert.match(value[1], /whitespace-pre-wrap/)
  assert.equal(value[2].replace(/<[^>]*>/g, ''), 'Write-Output &quot;first line\nsecond line&quot;; Remove-Item ../outside.txt -Force')
})
