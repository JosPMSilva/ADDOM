import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plain-details-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'data')
const projectFolder = path.join(fixture, 'project')
fs.mkdirSync(projectFolder, { recursive: true })

const { closeViteSsrLoader, ssrLoadRendererModule } = await import('../helpers/vite-ssr-loader.mjs')
const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { getRunCommandPolicyView } = await import('../../src/renderer/components/tool-approval-policy-view.mjs')
const { getApprovalReasonKinds, getApprovalTouches } = await import('../../src/renderer/components/approval-plain-details.mjs')

let ToolApprovalOverlayDialog = null
before(async () => {
  ToolApprovalOverlayDialog = (await ssrLoadRendererModule('/components/ToolApprovalOverlay.jsx'))?.ToolApprovalOverlayDialog || null
})
after(async () => {
  await closeViteSsrLoader()
  fs.rmSync(fixture, { recursive: true, force: true })
})

const outsideTarget = path.resolve('/addom-plain-details-canary')

async function outsideDeletePending() {
  const toolInput = { command: `Remove-Item -Recurse -Force '${outsideTarget}'`, cwd: '.', shell: 'powershell' }
  const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'autonomy', commandSafetySettings: {} })
  return { approvalId: 'plain-1', toolName: 'run_command', toolInput, meta: { label: 'Run Command', risk: 'high' }, expiresAt: 0, threadId: 'thread-plain', policy }
}

test('reason codes map to plain reasons, route suffixes included', () => {
  const pending = { policy: { policyReasons: ['outside_workspace_delete', 'external_path_host_full_access', 'unknown_command_class_unconfined', 'some_future_code'] } }
  assert.deepEqual(getApprovalReasonKinds(pending), ['outsideDelete', 'outsidePath', 'unknownCommand'])
  assert.deepEqual(getApprovalReasonKinds({ policy: { submittedCommand: { reasons: ['addom_data_access'] } } }), ['dataFolder'])
  assert.deepEqual(getApprovalReasonKinds({}), [])
})

test('terminal details include the submitted command targets and existing host scope', () => {
  const pending = { policy: { reasons: ['existing_host_scoped_session'], submittedCommand: {
    resolvedCwd: '/project', pathRefs: { resolvedExternalPaths: ['/outside/example.txt'] }, networkHosts: ['example.invalid'],
  } } }
  const touches = getApprovalTouches({ pending })
  assert.ok(touches.some(row => row.kind === 'outside' && row.value === '/outside/example.txt'))
  assert.ok(touches.some(row => row.kind === 'network' && row.value === 'example.invalid'))
  assert.deepEqual(getApprovalReasonKinds(pending), ['outsideFolder'])
  assert.deepEqual(getApprovalReasonKinds({ policy: { policyReasons: ['command_not_understood'] } }), ['unknownCommand'])
})

test('details lead with what the action touches and why, and keep the raw policy one level down', async () => {
  const pending = await outsideDeletePending()
  const runCommandPolicyView = getRunCommandPolicyView(pending)
  assert.ok(getApprovalTouches({ toolInput: pending.toolInput, runCommandPolicyView }).some((touch) => touch.kind === 'outside'))
  const markup = renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, {
    pending, toolName: pending.toolName, toolInput: pending.toolInput, meta: pending.meta, approvalId: pending.approvalId,
    runCommandPolicyView, onRespond: () => {},
  }))
  const plain = markup.slice(markup.indexOf('data-ui="tool-approval-plain-details"'))
  // Every line reads as a sentence on its own: the reason leads, then what it touches, then the request.
  assert.doesNotMatch(plain, /Why ADDOM asks|What it touches|Exact request/)
  assert.match(plain, /data-ui="tool-approval-reasons"><ul[^>]*><li[^>]*>It deletes something outside the project\./)
  assert.match(plain, /data-ui="tool-approval-touches">[\s\S]*Outside the project: /)
  assert.match(plain, /data-ui="tool-approval-exact-request"/)
  // One level only: the raw policy ids, thread id and nested technical layer are gone.
  assert.doesNotMatch(markup, /unknown_or_high_risk|require_elevation|thread-plain|Technical details|tool-approval-technical-details/)
  assert.doesNotMatch(plain, /host_full_access/)
  // The renderer's own copy no longer names a removed host action or policy ids.
  assert.doesNotMatch(markup, /workspace_safe|explicit host action|one-shot host_full_access/)
})

test('every plain reason and touch label is translated in every shipped locale', () => {
  const localesRoot = path.join(import.meta.dirname, '..', '..', 'src', 'renderer', 'i18n', 'locales')
  const english = JSON.parse(fs.readFileSync(path.join(localesRoot, 'en', 'core.json'), 'utf8')).toolApprovalOverlay.plainDetails
  for (const locale of fs.readdirSync(localesRoot)) {
    const plain = JSON.parse(fs.readFileSync(path.join(localesRoot, locale, 'core.json'), 'utf8')).toolApprovalOverlay?.plainDetails
    assert.ok(plain, locale)
    for (const group of ['reason', 'touch']) {
      assert.deepEqual(Object.keys(plain[group]).sort(), Object.keys(english[group]).sort(), `${locale} ${group}`)
      for (const [kind, value] of Object.entries(plain[group])) assert.ok(String(value).trim(), `${locale} ${group}.${kind}`)
    }
    for (const value of Object.values(plain.touch)) assert.match(value, /\{\{value\}\}/, locale)
  }
})
