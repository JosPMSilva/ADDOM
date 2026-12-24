import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { getRunCommandPolicyView } from '../../src/renderer/components/tool-approval-policy-view.mjs'

after(closeViteSsrLoader)

test('protected data access is explicit in the primary summary on shell, terminal and native payloads', async () => {
  const { ApprovalIntentSummary } = await ssrLoadRendererModule('/components/ToolApprovalOverlayDecisionDetails.jsx')
  for (const toolName of ['run_command', 'local_shell', 'terminal_session_write']) {
    const commandPolicy = {
      type: 'run_command_policy_v1', executionTarget: 'host', elevationRequired: true,
      policyDecision: 'require_elevation', policyReasons: ['addom_data_access'],
    }
    const pending = { toolName, policy: toolName === 'terminal_session_write'
      ? { type: 'terminal_session_policy_v1', submittedCommand: { ...commandPolicy, reasons: ['addom_data_access'] } }
      : JSON.parse(JSON.stringify(commandPolicy)) }
    const html = renderToStaticMarkup(React.createElement(ApprovalIntentSummary, {
      pending, toolName, toolInput: { command: 'Get-Content logs/app.log' },
      runCommandPolicyView: getRunCommandPolicyView(pending),
    }))
    assert.match(html, /Targets ADDOM&#x27;s protected data folder\./, toolName)
    assert.doesNotMatch(html, /Runs with full access to your computer, not just the project\./, toolName)
  }
})

test('ordinary host access retains its own summary', async () => {
  const { ApprovalIntentSummary } = await ssrLoadRendererModule('/components/ToolApprovalOverlayDecisionDetails.jsx')
  const pending = { toolName: 'run_command', policy: {
    type: 'run_command_policy_v1', executionTarget: 'host', elevationRequired: true,
    policyReasons: ['host_configuration_mutation'],
  } }
  const html = renderToStaticMarkup(React.createElement(ApprovalIntentSummary, {
    pending, toolName: pending.toolName, toolInput: { command: 'setx EXAMPLE value' },
    runCommandPolicyView: getRunCommandPolicyView(pending),
  }))
  assert.match(html, /Runs with full access to your computer, not just the project\./)
  assert.doesNotMatch(html, /protected data folder/)
})
