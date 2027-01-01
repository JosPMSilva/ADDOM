import React from 'react'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { formatBackgroundJobSummary } from './chat/background-job-summary.mjs'
import ApprovalPlainDetails from './ToolApprovalOverlayPlainDetails.jsx'
import { delegationApprovalPolicy, delegationScopeText, delegationWarningText } from './delegation-approval-view.mjs'
import { getDecisionTitle, asText } from './tool-approval-decision-title.mjs'
import { confirmOnceRowKind } from './tool-approval-policy-view.mjs'
import { instructionGitNote } from './instruction-approval-view.mjs'
import { CommandText } from './chat/CommandText.jsx'

function commandFromInput(toolName, toolInput = {}) {
  if (asText(toolInput.command)) return asText(toolInput.command)
  const action = toolInput.action && typeof toolInput.action === 'object' ? toolInput.action : null
  if (Array.isArray(action?.command)) return action.command.map((part) => asText(part)).filter(Boolean).join(' ')
  if (asText(action?.command)) return asText(action.command)
  if (toolName === 'terminal_session_write' && asText(toolInput.data)) return asText(toolInput.data)
  return ''
}

function valueFromInput(toolInput = {}, keys = []) {
  for (const key of keys) {
    const value = asText(toolInput?.[key])
    if (value) return value
  }
  return ''
}

const BROWSER_ELEMENT_ACTIONS = new Set(['click', 'double_click', 'right_click', 'drag', 'type', 'press', 'select_option', 'hover'])

function isBrowserScript(toolName, toolInput = {}) {
  return toolName === 'browser_action' && asText(toolInput?.action) === 'execute_js' && asText(toolInput?.code) !== ''
}

// The browser actions a card can ask about, in words; an unlisted one keeps a general name.
function browserActionName(action, t) {
  switch (action) {
    case 'inspect': return t('core:toolApprovalOverlay.intent.browser.inspect', { defaultValue: 'Inspect the page' })
    case 'read_text': return t('core:toolApprovalOverlay.intent.browser.readText', { defaultValue: "Read the page's text" })
    case 'click': return t('core:toolApprovalOverlay.intent.browser.click', { defaultValue: 'Click' })
    case 'double_click': return t('core:toolApprovalOverlay.intent.browser.doubleClick', { defaultValue: 'Double-click' })
    case 'right_click': return t('core:toolApprovalOverlay.intent.browser.rightClick', { defaultValue: 'Right-click' })
    case 'drag': return t('core:toolApprovalOverlay.intent.browser.drag', { defaultValue: 'Drag' })
    case 'answer_dialog': return t('core:toolApprovalOverlay.intent.browser.answerDialog', { defaultValue: "Answer the page's question" })
    case 'answer_download': return t('core:toolApprovalOverlay.intent.browser.answerDownload', { defaultValue: 'Save a download' })
    case 'type': return t('core:toolApprovalOverlay.intent.browser.type', { defaultValue: 'Type' })
    case 'fill_form': return t('core:toolApprovalOverlay.intent.browser.fillForm', { defaultValue: 'Fill in a form' })
    case 'press': return t('core:toolApprovalOverlay.intent.browser.press', { defaultValue: 'Press' })
    case 'find_elements': return t('core:toolApprovalOverlay.intent.browser.findElements', { defaultValue: 'Find on the page' })
    case 'list_options': return t('core:toolApprovalOverlay.intent.browser.listOptions', { defaultValue: 'List the options' })
    case 'console_messages': return t('core:toolApprovalOverlay.intent.browser.consoleMessages', { defaultValue: "Read the page's console" })
    case 'network_errors': return t('core:toolApprovalOverlay.intent.browser.networkErrors', { defaultValue: 'Read network errors' })
    case 'screenshot': return t('core:toolApprovalOverlay.intent.browser.screenshot', { defaultValue: 'Take a screenshot' })
    case 'scroll': return t('core:toolApprovalOverlay.intent.browser.scroll', { defaultValue: 'Scroll' })
    case 'wait_for': return t('core:toolApprovalOverlay.intent.browser.waitFor', { defaultValue: 'Wait for the page' })
    case 'get_page_info': return t('core:toolApprovalOverlay.intent.browser.pageInfo', { defaultValue: "Read the page's details" })
    case 'select_option': return t('core:toolApprovalOverlay.intent.browser.selectOption', { defaultValue: 'Select' })
    case 'hover': return t('core:toolApprovalOverlay.intent.browser.hover', { defaultValue: 'Point at' })
    case 'accessibility_tree': return t('core:toolApprovalOverlay.intent.browser.accessibilityTree', { defaultValue: "Read the page's structure" })
    case 'start_recording': return t('core:toolApprovalOverlay.intent.browser.startRecording', { defaultValue: 'Start a video recording' })
    default: return t('core:toolApprovalOverlay.intent.useBrowser', { defaultValue: 'Use browser' })
  }
}

// A terminal submission runs everything on the command line, including text
// typed earlier without Enter, so the card shows the whole command.
function commandToRun({ toolName, toolInput = {}, pending = null }) {
  const submitted = toolName === 'terminal_session_write' ? asText(pending?.policy?.submittedCommand?.command) : ''
  return submitted || commandFromInput(toolName, toolInput)
}

function getPrimaryValue({ toolName, toolInput = {}, pending = null, t }) {
  // The title names the instruction file; its path is in Details.
  if (['update_instructions', 'automations'].includes(toolName)) return ''
  if (toolName === 'find_files' || toolName === 'search_code') {
    return [asText(toolInput.path) || '.', asText(toolInput.pattern || toolInput.query),
      Array.isArray(toolInput.file_extensions) ? toolInput.file_extensions.map(asText).join(', ') : ''].filter(Boolean).join('\n')
  }
  if (toolName === 'apply_artifact_revision' && toolInput.operation_type === 'move_file') {
    return `${asText(toolInput.old_path)} → ${asText(toolInput.path)}`
  }
  if (toolName === 'stop_background_command') {
    return asText(toolInput.job_id)
  }
  if (toolName === 'plan_drop' && (asText(toolInput.plan_title) || asText(toolInput.path))) {
    return [asText(toolInput.plan_title), asText(toolInput.path)].filter(Boolean).join(' — ')
  }
  if (toolName === 'rename_file' && (asText(toolInput.old_path) || asText(toolInput.new_path))) {
    return `${asText(toolInput.old_path)} → ${asText(toolInput.new_path)}`
  }
  if (toolName === 'git_commit' && asText(toolInput.message)) {
    return asText(toolInput.message).split(/\r?\n/)[0]
  }
  const command = commandToRun({ toolName, toolInput, pending })
  if (command) return command
  // An upload names the exact file and where it goes; the page receives its contents.
  const uploadPath = asText(pending?.policy?.upload?.absolutePath)
  if (toolName === 'browser_action' && asText(toolInput.action) === 'upload_file' && uploadPath) {
    const origin = asText(pending?.policy?.targetOrigin)
    return origin ? `${uploadPath} → ${origin}` : uploadPath
  }
  // The page's own words and the answer it gets, or the file it wants to save.
  const request = pending?.policy?.pageRequest
  if (toolName === 'browser_action' && request?.kind === 'question' && request.type === 'leave') {
    const answer = request.accept === true ? t('core:browserPreview.requests.leave', { defaultValue: 'Leave' }) : t('core:browserPreview.requests.stay', { defaultValue: 'Stay' })
    const title = t('core:browserPreview.requests.leaveTitle', { defaultValue: 'Leave this page?' })
    const detail = t('core:browserPreview.requests.leaveDetail', { defaultValue: 'Changes you made may not be saved.' })
    return `${title}\n${detail}\n→ ${answer}`
  }
  if (toolName === 'browser_action' && request?.kind === 'question') {
    const answer = request.accept === true ? t('core:browserPreview.requests.ok', { defaultValue: 'OK' }) : t('core:common.cancel', { defaultValue: 'Cancel' })
    return [asText(request.message), `→ ${asText(request.text) ? JSON.stringify(asText(request.text)) : answer}`].filter(Boolean).join('\n')
  }
  if (toolName === 'browser_action' && request?.kind === 'download') return [asText(request.name), asText(request.site)].filter(Boolean).join(' · ')
  // A script runs with the page's access, so the card shows the code itself.
  if (isBrowserScript(toolName, toolInput)) return String(toolInput.code ?? '').trim()
  // An element action names the element and what it enters, so an "accept all" or submit button
  // is visible before Allow: its role and name when the page exposes them, else the selector.
  const at = pending?.policy?.point
  const approved = pending?.policy?.element || at
  const element = asText(approved?.role) && asText(approved?.name)
    ? `${asText(approved.role)} ${JSON.stringify(asText(approved.name))}`
    : asText(toolInput.selector) || (Number.isFinite(at?.x) && Number.isFinite(at?.y) ? `(${Math.round(at.x)}, ${Math.round(at.y)})` : '')
  if (toolName === 'browser_action' && BROWSER_ELEMENT_ACTIONS.has(asText(toolInput.action)) && element) {
    const entered = asText(toolInput.action) === 'type' ? asText(toolInput.text) : asText(toolInput.action) === 'press' ? asText(toolInput.key) : asText(toolInput.action) === 'select_option' ? valueFromInput(toolInput, ['label', 'value']) : ''
    return [browserActionName(asText(toolInput.action), t), entered ? JSON.stringify(entered) : '', `→ ${element}`].filter(Boolean).join(' ')
  }
  // Every field and what goes into it, so nothing is entered unseen.
  if (toolName === 'browser_action' && asText(toolInput.action) === 'fill_form' && Array.isArray(toolInput.fields)) {
    return [browserActionName('fill_form', t), ...toolInput.fields.map((field, index) => {
      const name = asText(pending?.policy?.fields?.[index]?.name) || asText(field?.selector) || `(${Math.round(field?.x)}, ${Math.round(field?.y)})`
      return `${name}: ${typeof field?.text === 'string' ? JSON.stringify(field.text) : '✓'}`
    })].join('\n')
  }
  // A key pressed without an element goes to whatever has focus, so the card names the key.
  if (toolName === 'browser_action' && asText(toolInput.action) === 'press' && asText(toolInput.key)) return `${browserActionName('press', t)} ${JSON.stringify(asText(toolInput.key))}`
  if (toolName === 'browser_action') return valueFromInput(toolInput, ['url', 'target', 'href']) || browserActionName(asText(toolInput.action), t)
  if (toolName === 'generate_image') return asText(toolInput.prompt)
  if (toolName === 'fetch_page' || toolName === 'web_search') return valueFromInput(toolInput, ['url', 'query'])
  if (toolName === 'file_change') {
    const changes = Array.isArray(pending?.changes || toolInput?.changes) ? (pending?.changes || toolInput.changes) : []
    if (changes.length === 1) return asText(changes[0]?.path)
    if (changes.length > 1) return `${changes.length} files`
  }
  // Opening a terminal runs nothing; the scope line already names its folder,
  // except a host path, which the box then shows in full.
  if (toolName === 'terminal_session_open') {
    return pending?.policy?.hostAccessRequired === true
      ? asText(pending?.policy?.resolvedCwd) || valueFromInput(toolInput, ['cwd', 'workingDirectory'])
      : ''
  }
  return valueFromInput(toolInput, ['path', 'cwd', 'workingDirectory', 'filePath', 'name'])
}

// The folder ADDOM resolved, never the model's own wording of it.
// Waking the agent when the command ends also runs it in the background, as the approval rule counts it.
const runsInBackground = (toolInput) => toolInput?.background === true || toolInput?.wake_on_exit === true

function outsideProjectFolder(policy, toolInput = {}) {
  if (!policy?.cwdOutsideWorkspace || runsInBackground(toolInput)) return ''
  return asText(policy.resolvedCwd)
}

// The end of a path says which folder it is, so the start is what gets shortened.
function shortFolder(folder = '') {
  const separator = folder.includes('\\') ? '\\' : '/'
  const parts = folder.split(/[\\/]/).filter(Boolean)
  return parts.length > 2 ? `…${separator}${parts.slice(-2).join(separator)}` : folder
}

// The scope line, plus the folder it names when it names one, so Details need not repeat it.
function getScope(args) {
  const { toolInput = {}, runCommandPolicyView, terminalSessionPolicyView, t } = args
  const text = getScopeText(args)
  const outsideFolder = outsideProjectFolder(runCommandPolicyView?.policy, toolInput)
  if (outsideFolder && text === t('core:toolApprovalOverlay.intent.scopeHostAccess', { defaultValue: 'Runs with full access to your computer, not just the project.' })) {
    return {
      text: t('core:toolApprovalOverlay.intent.scopeOutsideProject', { defaultValue: 'Outside the project: {{folder}}', folder: shortFolder(outsideFolder) }),
      // Shortened here, so Details keeps the full path.
      cwd: '',
      fullPath: outsideFolder,
    }
  }
  const terminalPolicy = terminalSessionPolicyView?.policy
  const cwd = terminalPolicy?.resolvedCwd && !terminalPolicy?.hostAccessRequired
    ? asText(terminalPolicy.resolvedCwd)
    : asText(toolInput.cwd || toolInput.workingDirectory)
  const named = cwd && text === t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { defaultValue: 'Working directory: {{cwd}}', cwd })
  return { text, cwd: named ? cwd : '' }
}

function getScopeText({ pending, toolName = '', toolInput = {}, runCommandPolicyView, browserActionPolicyView, terminalSessionPolicyView, t }) {
  const policy = pending?.policy
  const delegationScope = delegationScopeText(policy, t)
  if (delegationScope) return delegationScope
  const reasons = [policy?.policyReasons, policy?.reasons, policy?.submittedCommand?.policyReasons, policy?.submittedCommand?.reasons]
    .flatMap(value => Array.isArray(value) ? value : [])
  if (reasons.includes('addom_data_access')) {
    return t('core:toolApprovalOverlay.intent.scopeAddomData', { defaultValue: "Targets ADDOM's protected data folder." })
  }
  if (policy?.type === 'file_tool_policy_v1' && policy.externalPaths?.length > 0) {
    return t('core:toolApprovalOverlay.plainDetails.reason.outsidePath', { defaultValue: 'It uses paths outside the project.' })
  }
  if (toolName === 'generate_image') return t('core:toolApprovalOverlay.intent.scopeImageBilling', { defaultValue: 'Sent to OpenAI and billed to your OpenAI API key.' })
  if (toolName === 'git_commit') {
    const paths = Array.isArray(toolInput.paths) ? toolInput.paths.map(asText).filter(Boolean) : []
    const branch = asText(policy?.commitBranch)
    const onBranch = (text) => (branch
      ? `${t('core:sourceControl.summary.branch', { defaultValue: 'Branch: {{branch}}', branch })}\n${text}`
      : text)
    if (toolInput.add_all === true) return onBranch(t('core:toolApprovalOverlay.intent.scopeCommitAll', { defaultValue: 'Stages all changes, then commits.' }))
    if (paths.length > 0) return onBranch(t('core:toolApprovalOverlay.intent.scopeCommitPaths', { defaultValue: 'Stages and commits: {{paths}}', paths: paths.join(', ') }))
    return onBranch(t('core:toolApprovalOverlay.intent.scopeCommitStaged', { defaultValue: 'Commits the changes already staged.' }))
  }
  const runPolicy = runCommandPolicyView?.policy
  if (runCommandPolicyView?.localServerTargets?.length > 0) {
    return t('core:toolApprovalOverlay.intent.scopeLocalServer', { defaultValue: 'Calls a local server: {{target}}', target: runCommandPolicyView.localServerTargets.join(', ') })
  }
  if (runPolicy?.executionTarget === 'install_sandbox' && runPolicy?.sandbox?.available === false) {
    return t('core:toolApprovalOverlay.intent.scopeSandboxUnavailable', { defaultValue: "The isolated environment isn't available; you can run this install on your computer instead." })
  }
  // WSL reaches the computer's files, so its install is not called isolated.
  if (runPolicy?.executionTarget === 'install_sandbox' && runPolicy?.sandbox?.compatibilityMode === 'wsl') return t('core:toolApprovalOverlay.intent.scopeInstallWsl', { defaultValue: 'Installs in WSL.' })
  if (runPolicy?.executionTarget === 'install_sandbox') return t('core:toolApprovalOverlay.intent.scopeInstallSandbox', { defaultValue: 'Installs inside an isolated environment.' })
  // A background command outlives the turn, which the card must say before it is allowed; an
  // elevated one keeps its host access warning below.
  if (runPolicy?.executionTarget === 'host' && runsInBackground(toolInput)) {
    return t('core:toolApprovalOverlay.intent.scopeBackground', { defaultValue: 'Starts in the background and keeps running after this turn.' })
  }
  if (runPolicy?.executionTarget === 'host' && runPolicy?.elevationRequired) return t('core:toolApprovalOverlay.intent.scopeHostAccess', { defaultValue: 'Runs with full access to your computer, not just the project.' })
  if (runPolicy?.executionTarget === 'host') return t('core:toolApprovalOverlay.intent.scopeWorkspaceShell', { defaultValue: 'Runs in the project folder.' })

  const browserPolicy = browserActionPolicyView?.policy
  // Allowing one field covers the rest of its form, which the card must say before Allow.
  if (browserPolicy?.targetOrigin && asText(policy?.form)) {
    return t('core:toolApprovalOverlay.intent.scopeBrowserForm', {
      defaultValue: 'Target: {{target}}\nAllow also covers the other fields of this form. Sending it asks again.', target: browserPolicy.targetOrigin,
    })
  }
  if (browserPolicy?.targetOrigin) return t('core:toolApprovalOverlay.intent.scopeBrowserTarget', { defaultValue: 'Target: {{target}}', target: browserPolicy.targetOrigin })
  if (browserPolicy?.targetHost) return t('core:toolApprovalOverlay.intent.scopeBrowserTarget', { defaultValue: 'Target: {{target}}', target: browserPolicy.targetHost })

  const terminalPolicy = terminalSessionPolicyView?.policy
  // Input to a terminal that is already open names its folder; only opening one says it opens.
  if (terminalPolicy?.hostAccessRequired && terminalPolicy.action !== 'open' && terminalPolicy.resolvedCwd) {
    return t('core:toolApprovalOverlay.intent.scopeOutsideProject', { defaultValue: 'Outside the project: {{folder}}', folder: terminalPolicy.resolvedCwd })
  }
  if (terminalPolicy?.hostAccessRequired) return t('core:toolApprovalOverlay.intent.scopeTerminalHostPath', { defaultValue: 'Opens in a folder outside the project.' })
  if (terminalPolicy?.resolvedCwd) return t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { defaultValue: 'Working directory: {{cwd}}', cwd: terminalPolicy.resolvedCwd })

  const cwd = asText(toolInput.cwd || toolInput.workingDirectory)
  return cwd ? t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { defaultValue: 'Working directory: {{cwd}}', cwd }) : ''
}

function getWarningText({ pending, toolInput = {}, runCommandPolicyView, browserActionPolicyView, terminalSessionPolicyView, t }) {
  const delegationWarning = delegationWarningText(pending?.policy, t)
  if (delegationWarning) return delegationWarning
  // A card whose decision row already says why it asks keeps to that one yellow line.
  if (confirmOnceRowKind(pending) === 'warning') return ''
  if (runCommandPolicyView?.localServerTargets?.length > 0) return ''
  if (runCommandPolicyView?.actionsVariant?.requireExplicitHostFullAccess) {
    // The specific risk (outside paths, the internet, a system install) says what to check.
    const specific = asText(runCommandPolicyView?.warnings?.[0])
    if (specific) return specific
    // Otherwise the scope line already says it runs with full access; repeating it adds nothing. A
    // background command's scope line says it keeps running instead, so the warning stays.
    const runPolicy = runCommandPolicyView?.policy
    if (runPolicy?.executionTarget === 'host' && runPolicy?.elevationRequired && !runsInBackground(toolInput)) return ''
    return t('core:toolApprovalOverlay.intent.warningExplicitHost', { defaultValue: 'Runs with full access to your computer, not just the project.' })
  }
  if (runCommandPolicyView?.actionsVariant?.requireExplicitWslCompatibilityApproval) {
    return t('core:toolApprovalOverlay.intent.warningExplicitWsl', { defaultValue: "WSL can reach the files on your computer, so it doesn't isolate this install. Allow only if that's fine." })
  }
  if (browserActionPolicyView?.policy?.approvalClass === 'browser_file_upload') {
    return t('core:toolApprovalOverlay.intent.warningFileUpload', { defaultValue: 'The page receives this file and may send it on at once.' })
  }
  if (browserActionPolicyView?.policy?.approvalClass === 'browser_download') {
    return t('core:toolApprovalOverlay.intent.warningDownload', { defaultValue: 'Saves a file from this site in your Downloads folder.' })
  }
  if (browserActionPolicyView?.policy?.approvalClass?.includes?.('execute_js')) {
    return t('core:toolApprovalOverlay.intent.warningExecuteJs', { defaultValue: 'This script runs in the page: it can read and change what the page shows and send requests as the page.' })
  }
  if (browserActionPolicyView?.policy?.targetClass === 'private_network') {
    return t('core:toolApprovalOverlay.intent.warningPrivateNetwork', { defaultValue: 'This page is on this computer or your local network.' })
  }
  // The scope line already says the terminal opens outside the project.
  if (terminalSessionPolicyView?.policy?.hostAccessRequired) return ''
  const warnings = [
    ...(runCommandPolicyView?.warnings || []),
    ...(browserActionPolicyView?.warnings || []),
    ...(terminalSessionPolicyView?.warnings || []),
  ].map(asText).filter(Boolean)
  return warnings[0] || ''
}

function primaryValueIsBrowserTarget(value = '', policy = null) {
  const origin = asText(policy?.targetOrigin)
  const host = asText(policy?.targetHost)
  if (!value || (!origin && !host)) return false
  try {
    const url = new URL(value)
    return origin ? url.origin === origin : url.hostname === host
  } catch {
    return false
  }
}

// One plain line: the model's reason, then, for the private file, what git does with it.
function InstructionFileSummary({ toolInput = {}, t }) {
  const reason = asText(toolInput.reason)
  const note = instructionGitNote(toolInput)
  const gitNote = note ? t(`core:toolApprovalOverlay.instructionFile.${note[0]}`, { defaultValue: note[1] }) : ''
  if (!reason && !gitNote) return null
  return (
    <p className="text-[12px] leading-[18px] text-text-secondary" data-ui="tool-approval-instruction-file">
      {[reason, gitNote].filter(Boolean).join(' ')}
    </p>
  )
}

export function ApprovalIntentSummary({
  diffPath = '',
  pending,
  toolName,
  toolInput,
  meta,
  countdownText = '',
  countdownClass = 'text-text-tertiary',
  runCommandPolicyView,
  browserActionPolicyView,
  terminalSessionPolicyView,
}) {
  const { t } = useRendererTranslation(['core'])
  const title = getDecisionTitle({ toolName, meta, policy: pending?.policy, t })
  const rawPrimaryValue = toolName === 'stop_background_command' && (toolInput?.job || toolInput?.program)
    ? [asText(toolInput.job_id), formatBackgroundJobSummary(t, toolInput.job || toolInput)].filter(Boolean).join(' — ')
    : getPrimaryValue({ toolName, toolInput, pending, t })
  // The diff below names its file, so the same path is not printed twice.
  const primaryValue = asText(diffPath) && rawPrimaryValue === asText(diffPath) ? '' : rawPrimaryValue
  const primaryIsCommand = Boolean(primaryValue) && primaryValue === commandToRun({ toolName, toolInput: toolInput || {}, pending })
  const { text: rawScopeText, cwd: namedCwd, fullPath } = getScope({
    pending,
    toolName,
    toolInput,
    runCommandPolicyView,
    browserActionPolicyView,
    terminalSessionPolicyView,
    t,
  })
  // The box already shows the full address on that target, so the target line would repeat it.
  const scopeText = primaryValueIsBrowserTarget(primaryValue, browserActionPolicyView?.policy) ? '' : rawScopeText
  const warningText = getWarningText({
    pending,
    toolInput,
    runCommandPolicyView,
    browserActionPolicyView,
    terminalSessionPolicyView,
    t,
  })
  const timerText = asText(countdownText)
  const scopeCwd = fullPath || namedCwd

  return (
    <section className="space-y-1" data-ui="tool-approval-intent-summary">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="chat-typo-exec-row-label min-w-0 font-medium text-text-primary">{title}</h2>
        {timerText ? (
          // Inset like the Allow button's label, so the timer ends where its Enter key does; quiet, as stream metadata is.
          <p className={`chat-typo-exec-header-meta shrink-0 pr-2 tabular-nums ${countdownClass}`}>{timerText}</p>
        ) : null}
      </div>
      {toolName === 'update_instructions' ? <InstructionFileSummary toolInput={toolInput} t={t} /> : null}
      {/* A folder stays on one line; hovering shows it whole and Details repeats it. */}
      {scopeText && <p title={scopeCwd || undefined} className={`text-[11px] leading-4 text-text-secondary${scopeCwd ? ' truncate' : ' whitespace-pre-line'}`}>{scopeText}</p>}
      {primaryValue && isBrowserScript(toolName, toolInput) ? (
        <pre className="m-0 max-h-24 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] leading-4 text-text-primary" data-ui="tool-approval-script">
          <code>{primaryValue}</code>
        </pre>
      ) : primaryValue && (
        // Line breaks in a command are part of what runs, so the card keeps them and adds none.
        <div className="max-h-24 overflow-auto rounded bg-surface px-1.5 py-0.5">
          <p className="select-text whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-[11px] leading-4 text-text-primary" data-ui="tool-approval-primary-value">{primaryIsCommand ? <CommandText command={primaryValue} shell={asText(toolInput?.shell)} /> : primaryValue}</p>
        </div>
      )}
      {warningText && (
        <p className="text-[11px] leading-4 text-warning-soft">
          {warningText}
        </p>
      )}
    </section>
  )
}

// Sits on the decision row, so a card with little to show stays one row shorter.
export function ApprovalDetailsToggle({ pending = null, open = false, onToggle, controlsId }) {
  const { t } = useRendererTranslation(['core'])
  // The delegation card says all there is in its scope line; its raw fields would only add jargon.
  if (delegationApprovalPolicy(pending?.policy)) return null
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controlsId}
      onClick={onToggle}
      data-ui="tool-approval-details-toggle"
      className="-ml-2 inline-flex h-6 items-center rounded-md px-2 text-[11px] text-text-tertiary outline-none transition-colors hover:bg-surface-panel-alt hover:text-text-secondary"
    >
      {t('core:toolApprovalOverlay.production.details', { defaultValue: 'Details' })}
    </button>
  )
}

export function ApprovalDetailsDisclosure({
  id,
  open = false,
  shownContent = '',
  pending,
  toolName,
  toolInput,
  runCommandPolicyView,
  browserActionPolicyView,
  terminalSessionPolicyView,
}) {
  const { t } = useRendererTranslation(['core'])
  if (delegationApprovalPolicy(pending?.policy)) return null
  const views = { runCommandPolicyView, browserActionPolicyView, terminalSessionPolicyView }
  const { cwd } = getScope({ pending, toolName, toolInput, ...views, t })
  const shownValue = getPrimaryValue({ toolName, toolInput: toolInput || {}, pending, t })
  return (
    <div id={id} hidden={!open} className="border-t border-surface-border pt-1.5" data-ui="tool-approval-details">
      <ApprovalPlainDetails pending={pending} toolInput={toolInput} {...views} shownCwd={cwd} shownValue={shownValue} shownContent={shownContent} />
    </div>
  )
}
