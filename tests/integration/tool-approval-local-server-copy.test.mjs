import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { getRunCommandPolicyView } from '../../src/renderer/components/tool-approval-policy-view.mjs'

let Dialog
before(async () => { Dialog = (await ssrLoadRendererModule('/components/ToolApprovalOverlay.jsx')).ToolApprovalOverlayDialog })
after(async () => { await closeViteSsrLoader() })

function pendingRequest(policyChanges = {}, command = 'Invoke-WebRequest http://localhost:3000/api/health') {
  return {
    toolName: 'run_command', toolInput: { command }, meta: { label: 'Run Command' },
    policy: {
      type: 'run_command_policy_v1', commandClass: 'network_fetch_non_install',
      executionTarget: 'host', elevationRequired: true, pathScope: 'root_only',
      networkIntent: 'external', networkHosts: ['localhost'],
      riskSignals: ['external_network_intent', 'private_network_target'],
      ...policyChanges,
    },
  }
}

test('local server approvals describe the destination without changing explicit host decisions', () => {
  const pending = pendingRequest()
  const view = getRunCommandPolicyView(pending)
  assert.deepEqual(view.localServerTargets, ['localhost:3000'])
  assert.equal(view.actionsVariant.requireExplicitHostFullAccess, true)
  assert.equal(view.actionsVariant.disableDefaultAllow, true)
  const html = renderToStaticMarkup(React.createElement(Dialog, {
    pending, toolName: pending.toolName, toolInput: pending.toolInput, meta: pending.meta,
    runCommandPolicyView: view, approvalId: 'local',
  }))
  assert.match(html, /Calls a local server: localhost:3000/)
  assert.match(html, />Allow once</)
  assert.match(html, />Allow for this turn</)
  assert.match(html, /title="Allow once"/)
  assert.match(html, /title="Allow for this turn"/)
  // Enter allows once here too; the chip sits on Allow once only.
  assert.equal((html.match(/data-ui="approval-shortcut-enter"/g) || []).length, 1)
  assert.match(html, /title="Allow once"(?:(?!<\/button>)[\s\S])*data-ui="approval-shortcut-enter"/)
  assert.doesNotMatch(html, /Allow host full access/)
  assert.doesNotMatch(html, /Requires host access|Host once|Host this turn|Choose explicit action|Host access required|Use an explicit approval action/)
  assert.equal((html.match(/<button/g) || []).length, 4) // Details, Deny, turn, once.
})

test('the decision buttons wrap as one group, so Allow once never stands alone on a narrow card', () => {
  const pending = pendingRequest()
  const html = renderToStaticMarkup(React.createElement(Dialog, {
    pending, toolName: pending.toolName, toolInput: pending.toolInput, meta: pending.meta,
    runCommandPolicyView: getRunCommandPolicyView(pending), approvalId: 'local',
  }))
  const group = html.match(/<div class="([^"]*)" data-ui="tool-approval-decisions">([\s\S]*?)<\/div><\/section>/)
  assert.ok(group, 'the decisions sit in one wrapper')
  // Two columns on a narrow card, an odd last button filling its row; from md up the wrapper adds no box.
  const classes = group[1].replace(/&amp;/g, '&').replace(/&gt;/g, '>').split(/\s+/)
  for (const expected of ['grid', 'w-full', 'grid-cols-2', 'max-md:[&>:last-child:nth-child(odd)]:col-span-2', 'md:contents']) {
    assert.ok(classes.includes(expected), expected)
  }
  // Deny, Allow for this turn and Allow once all live inside it, in that order; Details stays outside.
  const labels = [...group[2].matchAll(/<button[^>]*title="([^"]*)"/g)].map((match) => match[1])
  assert.deepEqual(labels, ['Deny (Esc)', 'Allow for this turn', 'Allow once'])
  assert.doesNotMatch(group[2], /aria-expanded/)
})

test('local server copy stays restricted to loopback-only project network requests', () => {
  for (const policy of [
    { networkHosts: ['localhost', 'example.com'] },
    { pathScope: 'external_requested' },
    { commandClass: 'dependency_install_global_or_system' },
    { riskSignals: ['privileged_host_operation'] },
    { pathRefs: { resolvedExternalPaths: ['C:/outside'] } },
    { networkHosts: ['192.168.1.20'] },
  ]) assert.deepEqual(getRunCommandPolicyView(pendingRequest(policy)).localServerTargets, [])
  for (const host of ['127.0.0.1', '[::1]']) {
    const view = getRunCommandPolicyView(pendingRequest({ networkHosts: [host] }, `curl http://${host}:3100/health`))
    assert.deepEqual(view.localServerTargets, [`${host}:3100`])
  }
})
