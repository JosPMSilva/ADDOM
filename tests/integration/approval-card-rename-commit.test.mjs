import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(async () => {
  await closeViteSsrLoader()
})

async function renderSummary(toolName, toolInput, pending = undefined) {
  const { ApprovalIntentSummary } = await ssrLoadRendererModule('/components/ToolApprovalOverlayDecisionDetails.jsx')
  return renderToStaticMarkup(React.createElement(ApprovalIntentSummary, { pending, toolName, toolInput, meta: {} }))
}

test('a rename approval names both paths', async () => {
  const html = await renderSummary('rename_file', { old_path: 'backend/scripts/db-counts.js', new_path: 'backend/scripts/count-rows.js' })
  assert.match(html, /backend\/scripts\/db-counts\.js → backend\/scripts\/count-rows\.js/)
})

test('a commit approval shows the subject and what it stages', async () => {
  const paths = await renderSummary('git_commit', { message: 'Rename db-counts script\n\nLong body.', paths: ['a.js', 'b.js'] })
  assert.match(paths, /Rename db-counts script/)
  assert.doesNotMatch(paths, /Long body/)
  assert.match(paths, /Stages and commits: a\.js, b\.js/)
  assert.match(await renderSummary('git_commit', { message: 'All', add_all: true }), /Stages all changes, then commits\./)
  assert.match(await renderSummary('git_commit', { message: 'Staged' }), /Commits the changes already staged\./)
  // The branch it lands on leads, as ADDOM read it when it asked.
  const policy = { type: 'file_tool_policy_v1', commitBranch: 'feature/x' }
  assert.match(await renderSummary('git_commit', { message: 'Staged' }, { policy }), /Branch: feature\/x\s+Commits the changes already staged\./)
})

test('an upload approval names the exact file and its destination', async () => {
  const { ApprovalIntentSummary } = await ssrLoadRendererModule('/components/ToolApprovalOverlayDecisionDetails.jsx')
  const { getBrowserActionPolicyView } = await ssrLoadRendererModule('/components/tool-approval-policy-view.mjs')
  const pending = {
    toolName: 'browser_action',
    policy: {
      type: 'browser_action_policy_v1', action: 'upload_file', targetClass: 'private_network',
      targetOrigin: 'http://localhost:4818', approvalClass: 'browser_file_upload', policyDecision: 'prompt',
      upload: { absolutePath: 'fixtures/bank-a.csv', size: 632, selector: '#csv' },
    },
  }
  const html = renderToStaticMarkup(React.createElement(ApprovalIntentSummary, {
    pending, toolName: 'browser_action', toolInput: { action: 'upload_file', selector: '#csv', path: 'fixtures/bank-a.csv' }, meta: {},
    browserActionPolicyView: getBrowserActionPolicyView(pending),
  }))
  assert.match(html, /fixtures\/bank-a\.csv → http:\/\/localhost:4818/)
  assert.match(html, /The page receives this file/)
})

test('a browser script approval shows the script and what it can do', async () => {
  const { ApprovalIntentSummary } = await ssrLoadRendererModule('/components/ToolApprovalOverlayDecisionDetails.jsx')
  const { getBrowserActionPolicyView } = await ssrLoadRendererModule('/components/tool-approval-policy-view.mjs')
  const pending = {
    toolName: 'browser_action',
    policy: {
      type: 'browser_action_policy_v1', action: 'execute_js', targetClass: 'private_network',
      targetOrigin: 'http://localhost:4818', approvalClass: 'browser_private_execute_js', policyDecision: 'prompt',
    },
  }
  const code = 'const rows = document.querySelectorAll("tr")\nreturn rows.length'
  const html = renderToStaticMarkup(React.createElement(ApprovalIntentSummary, {
    pending, toolName: 'browser_action', toolInput: { action: 'execute_js', code }, meta: {},
    browserActionPolicyView: getBrowserActionPolicyView(pending),
  }))
  assert.match(html, /data-ui="tool-approval-script"/)
  assert.match(html, /document\.querySelectorAll\(&quot;tr&quot;\)\nreturn rows\.length/)
  assert.match(html, /This script runs in the page/)
  assert.match(html, /Target: http:\/\/localhost:4818/)
})

test('a browser click or typing approval names the element and the text it enters', async () => {
  const click = await renderSummary('browser_action', { action: 'click', selector: '#pwa-consent-layer-accept-all-button' })
  assert.match(click, /Click → #pwa-consent-layer-accept-all-button/)
  // The element's role and name, when the page exposes them, say more than a selector.
  const named = await renderSummary('browser_action', { action: 'click', selector: 'a:nth-of-type(1)' },
    { policy: { type: 'browser_action_policy_v1', action: 'click', element: { role: 'button', name: 'Aceptar todas' } } })
  assert.match(named, /Click → button &quot;Aceptar todas&quot;/)
  assert.doesNotMatch(named, /nth-of-type/)
  assert.match(await renderSummary('browser_action', { action: 'type', selector: 'input[name=q]', text: 'mx master' }), /Type &quot;mx master&quot; → input/)
  assert.match(await renderSummary('browser_action', { action: 'select_option', selector: '#country', label: 'Portugal' }), /Select &quot;Portugal&quot; → #country/)
  assert.match(await renderSummary('browser_action', { action: 'navigate', url: 'https://example.com/p' }), /https:\/\/example\.com\/p/)
})

test('a key press approval names the key, and the element when one is given', async () => {
  assert.match(await renderSummary('browser_action', { action: 'press', key: 'Enter', selector: '#q' }), /Press &quot;Enter&quot; → #q/)
  // Without a selector the key goes to whatever has focus, so the card names the key itself.
  assert.match(await renderSummary('browser_action', { action: 'press', key: 'Escape' }), /Press &quot;Escape&quot;/)
})

test('a browser action without a target is named in words, never by its internal id', async () => {
  assert.match(await renderSummary('browser_action', { action: 'start_recording' }), /Start a video recording/)
  const { ORDINARY_BROWSER_ACTIONS } = await import('../../src/main/chat/approval-grants.mjs')
  for (const action of ORDINARY_BROWSER_ACTIONS) {
    const html = await renderSummary('browser_action', { action })
    assert.doesNotMatch(html, new RegExp(`>${action}<`), action)
    if (action !== 'navigate') assert.doesNotMatch(html, /primary-value">Use browser</, action)
  }
})
