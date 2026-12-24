import test from 'node:test'
import assert from 'node:assert/strict'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { BASE_TOOLS } from '../../src/main/tools/tool-definitions-base.mjs'
import { TERMINAL_SESSION_TOOLS } from '../../src/main/tools/tool-definitions-terminal.mjs'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { buildDeniedToolCallResult } from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'
import { resolveToolFailureDiagnostics } from '../../src/main/chat/tool-failure-classifier.mjs'
import { findSessionTab } from '../../src/main/tools/browser-tool-tabs.mjs'
import { resolveBrowserUploadFile } from '../../src/main/tools/browser-tool-upload.mjs'

const TOOL_DEFINITION_BY_NAME = new Map([...BASE_TOOLS, ...TERMINAL_SESSION_TOOLS].map((definition) => [definition.name, definition]))

const rejects = (toolName, input, pattern) => {
  const result = validateToolInput(toolName, input)
  assert.equal(result.success, false, JSON.stringify(input))
  assert.equal(result.error.code, 'invalid_tool_input')
  assert.match(result.error.message, pattern)
}

test('browser actions missing the inputs their handler needs are refused before approval', () => {
  rejects('browser_action', { action: 'navigate' }, /url is required for the navigate action/)
  rejects('browser_action', { action: 'navigate', url: '  ' }, /url is required/)
  rejects('browser_action', { action: 'navigate', url: 'file:///D:/site/' }, /url must be an http or https address, not a file:\/\/ path\. Open a project file with open_file/)
  rejects('browser_action', { action: 'navigate', url: 'localhost:3000' }, /url must be a full http or https address, like https:\/\/example\.com/)
  rejects('browser_action', { action: 'navigate', url: 'javascript:alert(1)' }, /full http or https address/)
  rejects('browser_action', { action: 'wait_for' }, /selector is required for the wait_for action/)
  rejects('browser_action', { action: 'upload_file', selector: '#file' }, /path is required for the upload_file action/)
  rejects('browser_action', { action: 'upload_file' }, /path is required for the upload_file action/)
  rejects('browser_action', { action: 'open_file' }, /path is required for the open_file action/)
  rejects('browser_action', { action: 'execute_js' }, /code is required for the execute_js action/)
  rejects('browser_action', { action: 'switch_tab' }, /tab is required for the switch_tab action/)
  rejects('browser_action', { action: 'select_option', selector: '#size' }, /value or label is required/)
  rejects('browser_action', { action: 'find_elements' }, /query is required for the find_elements action/)
  rejects('browser_action', { action: 'list_options' }, /selector or element_index is required/)
  for (const input of [
    { action: 'navigate', url: 'https://example.org' },
    { action: 'navigate', url: 'http://localhost:3000/' },
    { action: 'navigate', url: 'about:blank' },
    { action: 'wait_for', selector: 'main' },
    { action: 'select_option', selector: '#size', label: 'Large' },
    // <option value=""> is a real choice, and the handler selects it.
    { action: 'select_option', selector: '#size', value: '' },
    { action: 'list_options', element_index: 3 },
    { action: 'switch_tab', tab: 2 },
    { action: 'find_elements', query: 'Sign in' },
    { action: 'find_elements', mode: 'selector', selector: 'main a' },
    { action: 'list_tabs' },
  ]) assert.equal(validateToolInput('browser_action', input).success, true, JSON.stringify(input))
})

test('type needs explicit text, and an explicit empty string still clears the field', () => {
  rejects('browser_action', { action: 'type', selector: '#name' }, /text is required for the type action.*empty string clears/)
  rejects('browser_action', { action: 'type', selector: '#name', text: null }, /text is required/)
  assert.equal(validateToolInput('browser_action', { action: 'type', selector: '#name', text: '' }).success, true)
  assert.equal(validateToolInput('browser_action', { action: 'type', selector: '#name', text: 'Ada' }).success, true)
})

test('a browser input error reaches the model as an input error with its own class, not a safety block', async () => {
  const policy = await buildApprovalPolicyForTool({ toolName: 'browser_action', toolInput: { action: 'navigate' }, threadId: 'input-contract' })
  assert.equal(policy.policyDecision, 'deny')
  assert.equal(policy.reason, 'browser_invalid_input')
  assert.deepEqual(policy.riskSignals, ['browser_invalid_input'])
  assert.match(policy.hints[0], /^url is required for the navigate action/)
  assert.equal(policy.hints.length, 1)

  const denied = buildDeniedToolCallResult({ toolName: 'browser_action', denyReason: 'policy_denied', approvalPolicy: policy })
  assert.equal(denied.result, `browser_action did not run: invalid input. ${policy.hints[0]}`)
  assert.equal(denied.isError, true)
  assert.equal(denied.toolErrorCode, 'browser_invalid_input')
  assert.doesNotMatch(denied.result, /safety|policy/i)

  const diagnostics = resolveToolFailureDiagnostics({ toolName: 'browser_action', result: denied.result, isError: true,
    decision: 'denied', denyReason: 'policy_denied', toolErrorCode: denied.toolErrorCode })
  assert.deepEqual(diagnostics, { failureClass: 'BROWSER_INVALID_INPUT', failureStage: 'input_validation', failureReasonCode: 'browser_invalid_input' })
  const blocked = resolveToolFailureDiagnostics({ toolName: 'browser_action', result: 'x', isError: true, decision: 'denied', denyReason: 'policy_denied' })
  assert.equal(blocked.failureClass, 'COMMAND_POLICY_BLOCKED')

  // A file:// address is the same kind of mistake: it says what to use instead, never a safety block.
  const filePolicy = await buildApprovalPolicyForTool({ toolName: 'browser_action',
    toolInput: { action: 'navigate', url: 'file:///D:/site/' }, threadId: 'input-contract' })
  assert.equal(filePolicy.reason, 'browser_invalid_input')
  const fileDenied = buildDeniedToolCallResult({ toolName: 'browser_action', denyReason: 'policy_denied', approvalPolicy: filePolicy })
  assert.match(fileDenied.result, /^browser_action did not run: invalid input\. url must be an http or https address.*open_file/)
  assert.doesNotMatch(fileDenied.result, /safety|Failed to analyze/i)

})

test('input mistakes found while preparing a browser action carry the typed input code', async () => {
  const session = { tabs: [] }
  assert.throws(() => findSessionTab(session, 9), (error) => error.code === 'browser_invalid_input' && /There is no tab 9/.test(error.message))
  const root = process.cwd()
  await assert.rejects(resolveBrowserUploadFile(root, { selector: '#file' }), { code: 'browser_invalid_input' })
  await assert.rejects(resolveBrowserUploadFile(root, { selector: '#file', path: 'no-such-upload-file.txt' }),
    (error) => error.code === 'browser_invalid_input' && error.message === 'File not found: no-such-upload-file.txt')
})

test('terminal waits take exactly one matcher and a JavaScript regex, checked before dispatch', () => {
  rejects('terminal_session_wait_for_output', { sessionId: 't1', text: 'Ready', pattern: 'Ready' }, /either pattern or text, not both/)
  rejects('terminal_session_wait_for_output', { sessionId: 't1', pattern: '(?i)(stopped|shutdown)' },
    /Terminal wait pattern is invalid: .*inline flags such as \(\?i\), or wait for literal text, e\.g\. \{"text":"Ready"\}/)
  assert.equal(validateToolInput('terminal_session_wait_for_output', { sessionId: 't1', text: 'Ready' }).success, true)
  assert.equal(validateToolInput('terminal_session_wait_for_output', { sessionId: 't1', pattern: 'listening on \\d+' }).success, true)
})

test('workdir is no longer advertised, still runs as cwd, and a conflicting pair is refused', () => {
  for (const toolName of ['run_command', 'terminal_session_open']) {
    const base = toolName === 'run_command' ? { command: 'npm test' } : {}
    assert.equal(Object.hasOwn(TOOL_DEFINITION_BY_NAME.get(toolName).parameters.properties, 'workdir'), false, toolName)
    const aliased = validateToolInput(toolName, { ...base, workdir: 'frontend' })
    assert.equal(aliased.success, true, toolName)
    assert.equal(aliased.value.cwd, 'frontend')
    assert.equal(Object.hasOwn(aliased.value, 'workdir'), false)
    assert.equal(validateToolInput(toolName, { ...base, cwd: 'frontend/', workdir: 'frontend' }).success, true)
    rejects(toolName, { ...base, cwd: '.', workdir: 'frontend' }, /cwd "\." and workdir "frontend" disagree; give cwd only/)
  }
})

test('browser and terminal descriptions state the inputs and the terminal choice', () => {
  const browser = TOOL_DEFINITION_BY_NAME.get('browser_action').parameters.properties
  assert.match(browser.action.description, /^Inputs by action: navigate:url; .*type also needs text \(empty string clears\).*Example: \{"action":"wait_for","selector":"main"\}/)
  assert.match(browser.text.description, /^type: replaces the field\./)
  assert.match(TOOL_DEFINITION_BY_NAME.get('run_command').description, /background=true for noninteractive servers or watchers; use terminal_session_open when a visible terminal or interactive input is needed/)
  assert.match(TOOL_DEFINITION_BY_NAME.get('terminal_session_open').description, /visible terminal or interactive input is needed, including TUIs\. Use run_command for one-shot commands, or background=true/)
  const wait = TOOL_DEFINITION_BY_NAME.get('terminal_session_wait_for_output')
  assert.match(wait.description, /give exactly one of text or pattern.*A match reports output seen, not command completion; a timeout does not stop the process/)
  assert.match(wait.parameters.properties.pattern.description, /^JavaScript RegExp source, with multiline matching; no \/\.\.\.\/ delimiters or inline \(\?i\) flags/)
})
