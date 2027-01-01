import { formatToolResultForDisplay } from '../../common/chat/tool-result-display.mjs'
import { buildInterruptedReasoningSnapshot } from './chat-turn-events.mjs'
import { TOOL_CALL_LINT_DECISIONS } from './tool-call-linter.mjs'
import { resolveModeCapability } from './turn-mode.mjs'
import { buildModeToolRefusalOutcome } from './turn-state-block.mjs'
import { validateToolInput } from '../tools/tool-input-validator.mjs'
import { appendModelCliDelegationFact } from '../tools/local-model-command-policy.mjs'

export const APPROVAL_RENDERER_UNAVAILABLE_MESSAGE = 'Approval interrupted because the window reloaded or closed. Reopen the thread and retry.'

export function updateRunCommandPolicyActivityMeta(meta, result, extractMeta) {
  if (!meta?.runCommandPolicy) return meta
  const fallbackReason = extractMeta(result, 'sandbox_fallback_reason')
  const backend = extractMeta(result, 'sandbox_backend')
  const policy = typeof meta.runCommandPolicy === 'object' ? meta.runCommandPolicy : {}
  return { ...meta, runCommandPolicy: {
    ...policy,
    ...(fallbackReason ? { sandboxFallbackReason: fallbackReason } : {}),
    ...(backend ? { sandbox: { ...(typeof policy.sandbox === 'object' ? policy.sandbox : {}), backend } } : {}),
  } }
}

// The validator's own sentence ("input must NOT have additional properties", "action must be
// equal to one of the allowed values") tells the model what to change. Without it the model
// only learns that the call failed and repeats it.
function describeInvalidToolArguments(providerError = '') {
  const text = String(providerError || '')
  const marker = text.lastIndexOf('Error message:')
  const reason = (marker >= 0 ? text.slice(marker + 'Error message:'.length) : text).replace(/\s+/g, ' ').trim()
  return reason ? ` Reason: ${reason.slice(0, 1200)}` : ''
}

export function buildQuestionUserAssistantText(result = {}) {
  const normalized = result && typeof result === 'object' ? result : {}
  // It stays in the transcript after the answer, so it records the question and never asks for a reply.
  return formatToolResultForDisplay('question_user', normalized).trim()
}

const FILE_MUTATION_TOOLS = new Set([
  'apply_artifact_revision',
  'apply_patch',
  'delete_file',
  'edit_file',
  'rename_file',
  'write_file',
])

export function isFileMutationTool(toolName = '') {
  return FILE_MUTATION_TOOLS.has(String(toolName || '').trim().toLowerCase())
}

export function getBlockedToolNames(loop = null) {
  if (!loop || typeof loop !== 'object') return new Set()
  if (!(loop.blockedToolNames instanceof Set)) {
    loop.blockedToolNames = new Set()
  }
  return loop.blockedToolNames
}

export function getBlockedToolStates(loop = null) {
  if (!loop || typeof loop !== 'object') return new Map()
  if (!(loop.blockedToolStates instanceof Map)) {
    loop.blockedToolStates = new Map()
  }
  return loop.blockedToolStates
}

function getMalformedPatchFailureCount(loop = null) {
  if (!loop || typeof loop !== 'object') return 0
  const count = Number(loop.malformedPatchFailureCount || 0) || 0
  return count > 0 ? count : 0
}

function setMalformedPatchFailureCount(loop = null, count = 0) {
  if (!loop || typeof loop !== 'object') return 0
  const normalized = Math.max(0, Number(count || 0) || 0)
  loop.malformedPatchFailureCount = normalized
  return normalized
}

function normalizeBlockedTargetPath(rawPath = '', projectFolder = '') {
  let normalized = String(rawPath || '').trim().replace(/\\/g, '/')
  if (!normalized) return ''
  const root = String(projectFolder || '').trim().replace(/\\/g, '/').replace(/\/+$/, '')
  if (root) {
    const comparePath = process.platform === 'win32' ? normalized.toLowerCase() : normalized
    const compareRoot = process.platform === 'win32' ? root.toLowerCase() : root
    if (comparePath.startsWith(`${compareRoot}/`)) {
      normalized = normalized.slice(root.length + 1)
    }
  }
  normalized = normalized.replace(/^(?:\.\/)+/, '').replace(/\/+/g, '/')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

export function updatePerToolRecoveryState({
  roundResults = [],
  loop = null,
  errorDiagnostics = {},
  projectFolder = '',
} = {}) {
  const blockedToolNames = getBlockedToolNames(loop)
  const blockedToolStates = getBlockedToolStates(loop)
  let malformedPatchFailureCount = getMalformedPatchFailureCount(loop)

  for (const row of Array.isArray(roundResults) ? roundResults : []) {
    const toolName = String(row?.toolName || '').trim().toLowerCase()
    const failureClass = String(row?.failureClass || '').trim().toUpperCase()
    const approvedSuccess = String(row?.decision || '').trim().toLowerCase() === 'approved'
      && row?.isError !== true

    if (failureClass === 'MALFORMED_PATCH_SYNTAX') {
      const previousCount = malformedPatchFailureCount
      malformedPatchFailureCount = setMalformedPatchFailureCount(loop, previousCount + 1)
      if (previousCount < 1 && malformedPatchFailureCount >= 1) {
        errorDiagnostics.toolWorkflowApplyPatchRetryAllowedCount = Number(
          errorDiagnostics.toolWorkflowApplyPatchRetryAllowedCount || 0,
        ) + 1
      }
    } else if (toolName === 'apply_patch' && approvedSuccess) {
      malformedPatchFailureCount = setMalformedPatchFailureCount(loop, 0)
    }

    if (failureClass === 'EXACT_TEXT_NO_MATCH') {
      const targetKey = normalizeBlockedTargetPath(row?.input?.path || row?.toolInput?.path || '', projectFolder)
      blockedToolNames.add('edit_file')
      const existing = blockedToolStates.get('edit_file')
      if (targetKey) {
        if (!existing || existing.blockedPaths instanceof Set) {
          const blockedPaths = existing?.blockedPaths instanceof Set ? new Set(existing.blockedPaths) : new Set()
          blockedPaths.add(targetKey)
          blockedToolStates.set('edit_file', {
            lintCode: 'edit_file_disabled_for_turn',
            failureClass: 'EXACT_TEXT_NO_MATCH',
            rerouteToolName: 'read_file',
            blockedPaths,
          })
        }
      } else {
        blockedToolStates.set('edit_file', {
          lintCode: 'edit_file_disabled_for_turn',
          failureClass: 'EXACT_TEXT_NO_MATCH',
          rerouteToolName: 'read_file',
        })
      }
    } else if (
      approvedSuccess
      && toolName === 'read_file'
    ) {
      const readKey = normalizeBlockedTargetPath(row?.input?.path || row?.toolInput?.path || '', projectFolder)
      const existing = blockedToolStates.get('edit_file')
      if (existing?.blockedPaths instanceof Set && readKey) {
        existing.blockedPaths.delete(readKey)
        if (existing.blockedPaths.size === 0) {
          blockedToolNames.delete('edit_file')
          blockedToolStates.delete('edit_file')
        }
      } else {
        blockedToolNames.delete('edit_file')
        blockedToolStates.delete('edit_file')
      }
    }
  }

  return malformedPatchFailureCount
}

export function createPendingToolRecoveryOutcomeApplier({
  turnToolResults = [],
  loop = null,
  errorDiagnostics = {},
  projectFolder = '',
} = {}) {
  let cursor = turnToolResults.length
  return () => {
    const pendingOutcomes = turnToolResults.slice(cursor)
    cursor = turnToolResults.length
    if (pendingOutcomes.length === 0) return
    updatePerToolRecoveryState({
      roundResults: pendingOutcomes,
      loop,
      errorDiagnostics,
      projectFolder,
    })
  }
}

export function buildBlockedToolResult({ toolName = '', blockedState = null, targetPath = '' } = {}) {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  const rerouteToolName = String(blockedState?.rerouteToolName || '').trim()
  const failureClass = String(blockedState?.failureClass || '').trim()
  const lintCode = String(blockedState?.lintCode || '').trim()
  if (normalizedToolName === 'edit_file') {
    // Name the target only when the blocked call gave one; a successful read clears the block.
    const path = typeof targetPath === 'string' ? targetPath.trim() : ''
    return {
      result: `Tool error: edit_file is blocked until a successful read_file of the target. ${path ? `Read ${path}, then retry` : 'Read the file, then retry'} with unique exact old_text.`,
      lintResult: {
        decision: TOOL_CALL_LINT_DECISIONS.REJECT,
        lintCode: lintCode || 'edit_file_disabled_for_turn',
        failureClass: failureClass || 'EXACT_TEXT_NO_MATCH',
        rerouteToolName: rerouteToolName || 'read_file',
        severity: 'error',
      },
    }
  }
  return {
    result: `Tool error: ${toolName} is disabled for this turn due to repeated failure.`,
    lintResult: {
      decision: TOOL_CALL_LINT_DECISIONS.REJECT,
      lintCode: lintCode || 'tool_disabled_for_turn',
      failureClass,
      rerouteToolName,
      severity: 'error',
    },
  }
}

export function recordBlockedToolRetryStep({
  blockedToolNames = new Set(),
  blockedToolStates = new Map(),
  tc = {},
  toolInput = {},
  toolEventInput = {},
  recordToolStepOutcome = () => {},
  recordToolWorkflowOutcome = () => {},
  turnToolResults = [],
  history = [],
  send = () => {},
  persistTimelineEvent = () => {},
  buildToolResultMessage = () => ({}),
  trimText = (value) => String(value ?? ''),
  extractRunCommandMeta = () => ({}),
  stepId = '',
  stepSequence = 0,
  stepStartedAt = 0,
  activeThreadId = '',
  activeTurnId = '',
  projectFolder = '',
  providerId = '',
  model = '',
  promptBudgetProfile = null,
  errorDiagnostics = {},
  turnStartedAt = 0,
  toolExecutionMap = {},
} = {}) {
  const toolName = String(tc?.name || '').trim().toLowerCase()
  if (!toolName || !blockedToolNames.has(toolName)) return false
  const blockedState = blockedToolStates.get(toolName) || null
  if (blockedState?.blockedPaths instanceof Set && blockedState.blockedPaths.size > 0) {
    const targetKey = normalizeBlockedTargetPath(toolInput?.path || toolEventInput?.path || '', projectFolder)
    if (targetKey && !blockedState.blockedPaths.has(targetKey)) return false
  }
  const stepFinishedAt = Date.now()
  const durationMs = Math.max(0, stepFinishedAt - stepStartedAt)
  const blockedTool = buildBlockedToolResult({
    toolName: tc?.name,
    blockedState,
    targetPath: toolInput?.path,
  })
  recordToolStepOutcome({
    turnToolResults,
    history,
    send,
    persistTimelineEvent,
    buildToolResultMessage,
    trimText,
    extractRunCommandMeta,
    approvalId: '',
    tc,
    toolInput,
    toolEventInput,
    result: blockedTool.result,
    isError: true,
    decision: 'approved',
    denyReason: '',
    missingDependencySuspected: false,
    stepId,
    sequence: stepSequence,
    startedAt: stepStartedAt,
    finishedAt: stepFinishedAt,
    durationMs,
    threadId: activeThreadId,
    turnId: activeTurnId,
    projectFolder,
    providerId,
    model,
    promptBudgetProfile,
    errorDiagnostics,
    lintResult: blockedTool.lintResult,
    canonicalToolName: String(toolExecutionMap?.[tc?.name] || tc?.name || '').trim(),
    toolExecutionPath: 'recovery_guard',
  })
  const blockedOutcome = turnToolResults[turnToolResults.length - 1] || {}
  recordToolWorkflowOutcome(errorDiagnostics, {
    toolName: tc?.name,
    decision: 'approved',
    isError: true,
    failureClass: blockedOutcome.failureClass || blockedTool.lintResult?.failureClass || '',
    failureStage: blockedOutcome.failureStage || '',
    failureReasonCode: blockedOutcome.failureReasonCode || '',
    canonicalToolName: blockedOutcome.canonicalToolName || tc?.name,
    toolExecutionPath: blockedOutcome.toolExecutionPath || 'recovery_guard',
    rerouteToolName: blockedOutcome.rerouteToolName || blockedTool.lintResult?.rerouteToolName || '',
    turnStartedAt,
    finishedAt: stepFinishedAt,
    repeatedBlockedRetry: true,
  })
  return true
}

export function recordInvalidProviderToolCallStep({
  tc = null,
  mode = 'execute',
  toolInput = {},
  toolEventInput = {},
  toolExecutionMap = {},
  recordToolStepOutcome = () => {},
  recordToolWorkflowOutcome = () => {},
  turnToolResults = [],
  history = [],
  send = () => {},
  persistTimelineEvent = () => {},
  buildToolResultMessage = () => ({}),
  trimText = (value) => String(value ?? ''),
  extractRunCommandMeta = () => ({}),
  stepId = '',
  stepSequence = 0,
  stepStartedAt = 0,
  activeThreadId = '',
  activeTurnId = '',
  projectFolder = '',
  providerId = '',
  model = '',
  promptBudgetProfile = null,
  errorDiagnostics = {},
  turnStartedAt = 0,
  planAction = null,
} = {}) {
  if (tc?.invalid !== true) return false
  const stepFinishedAt = Date.now()
  const canonicalToolName = String(toolExecutionMap?.[tc.name] || tc.name || '').trim()
  const capability = resolveModeCapability(canonicalToolName, mode)
  const modeCapability = !capability.allowed && capability.identity?.family !== 'other' ? capability : null
  const providerError = String(tc.error?.message || tc.error || tc.inputError || '').trim()
  const unavailable = /NoSuchToolError|not available|unknown tool/i.test(`${tc.error?.name || ''} ${providerError}`)
  let parsedInput = tc.rawInput ?? tc.input ?? toolInput
  let parseFailed = false
  if (typeof parsedInput === 'string') {
    try { parsedInput = JSON.parse(parsedInput) } catch { parseFailed = true }
  }
  const validation = !parseFailed && !unavailable && !modeCapability ? validateToolInput(canonicalToolName, parsedInput) : null
  const inputValidationError = validation?.success === false
    ? validation.error
    : !parseFailed && !unavailable && !modeCapability
      && /TypeValidationError|InvalidToolInputError|invalid_tool_input|schema|must (?:NOT |be )/i.test(`${tc.error?.name || ''} ${tc.error?.cause?.name || ''} ${providerError}`)
      ? { code: 'invalid_tool_input', message: providerError }
      : null
  const refusal = modeCapability
    ? buildModeToolRefusalOutcome(projectFolder, { toolName: canonicalToolName, threadId: activeThreadId, mode, planAction })
    : null
  const result = refusal
    ? refusal.result
    : unavailable
      ? `Tool error: ${canonicalToolName} is not available for this turn; use one of the offered tools. The call was not executed.`
      : inputValidationError
        ? `Tool error: Tool arguments for ${String(tc.name || 'tool')} were rejected by the input schema; the call was not executed.${describeInvalidToolArguments(inputValidationError.message || providerError)}`
        : `Tool error: Provider returned malformed tool arguments for ${String(tc.name || 'tool')}; the call was not executed.${describeInvalidToolArguments(providerError)}`
  const diagnosticInput = {
    ...(toolEventInput && typeof toolEventInput === 'object' && !Array.isArray(toolEventInput) ? toolEventInput : {}),
    rawArguments: tc.rawInput ?? toolInput,
    ...(providerError ? { providerError } : {}),
  }
  recordToolStepOutcome({
    turnToolResults, history, send, persistTimelineEvent,
    buildToolResultMessage, trimText, extractRunCommandMeta,
    approvalId: '', tc, toolInput, toolEventInput: diagnosticInput, result, stateLine: refusal?.stateLine || '', modeCapability, inputValidationError,
    isError: true, decision: 'approved', denyReason: '', stepId,
    sequence: stepSequence, startedAt: stepStartedAt, finishedAt: stepFinishedAt,
    durationMs: Math.max(0, stepFinishedAt - stepStartedAt),
    threadId: activeThreadId, turnId: activeTurnId, projectFolder,
    providerId, model, promptBudgetProfile, errorDiagnostics,
    canonicalToolName, toolExecutionPath: 'provider_adapter',
  })
  const latestOutcome = turnToolResults[turnToolResults.length - 1] || {}
  recordToolWorkflowOutcome(errorDiagnostics, {
    toolName: tc.name, decision: 'approved', isError: true,
    failureClass: latestOutcome.failureClass || '',
    failureStage: latestOutcome.failureStage || (modeCapability || unavailable ? 'capability' : inputValidationError ? 'input_validation' : 'argument_parse'),
    failureReasonCode: latestOutcome.failureReasonCode || (modeCapability ? 'mode_not_allowed' : unavailable ? 'tool_surface_unavailable' : inputValidationError ? 'schema_rejected' : 'arguments_parse_failed'),
    canonicalToolName: latestOutcome.canonicalToolName || canonicalToolName,
    toolExecutionPath: latestOutcome.toolExecutionPath || 'provider_adapter',
    turnStartedAt, finishedAt: stepFinishedAt,
  })
  return true
}

// The chat mode's gate. The tool list is the same in every mode, so a call the mode does not allow
// is refused here, before recovery, lint, delegation or approval run; the result names the mode
// and the next plan step.
export function recordModeRefusedToolCallStep({
  tc = {},
  mode = 'execute',
  toolInput = {},
  toolEventInput = {},
  toolExecutionMap = {},
  recordToolStepOutcome = () => {},
  recordToolWorkflowOutcome = () => {},
  turnToolResults = [],
  history = [],
  send = () => {},
  persistTimelineEvent = () => {},
  buildToolResultMessage = () => ({}),
  trimText = (value) => String(value ?? ''),
  extractRunCommandMeta = () => ({}),
  stepId = '',
  stepSequence = 0,
  stepStartedAt = 0,
  activeThreadId = '',
  activeTurnId = '',
  projectFolder = '',
  providerId = '',
  model = '',
  promptBudgetProfile = null,
  errorDiagnostics = {},
  turnStartedAt = 0,
  planAction = null,
} = {}) {
  const modeCapability = resolveModeCapability(tc?.name, mode, {
    backendToolName: toolExecutionMap?.[tc?.name],
  })
  if (modeCapability.allowed) return false
  const canonicalToolName = String(toolExecutionMap?.[tc.name] || tc.name || '').trim()
  const stepFinishedAt = Date.now()
  recordToolStepOutcome({
    turnToolResults, history, send, persistTimelineEvent,
    buildToolResultMessage, trimText, extractRunCommandMeta,
    approvalId: '', tc, toolInput, toolEventInput,
    ...buildModeToolRefusalOutcome(projectFolder, { toolName: tc.name, threadId: activeThreadId, mode, planAction }),
    modeCapability, isError: true, decision: 'approved', denyReason: '', stepId,
    sequence: stepSequence, startedAt: stepStartedAt, finishedAt: stepFinishedAt,
    durationMs: Math.max(0, stepFinishedAt - stepStartedAt),
    threadId: activeThreadId, turnId: activeTurnId, projectFolder,
    providerId, model, promptBudgetProfile, errorDiagnostics,
    canonicalToolName, toolExecutionPath: 'pre_execution',
  })
  const latestOutcome = turnToolResults[turnToolResults.length - 1] || {}
  recordToolWorkflowOutcome(errorDiagnostics, {
    toolName: tc.name, decision: 'approved', isError: true,
    failureClass: latestOutcome.failureClass || '',
    failureStage: latestOutcome.failureStage || 'capability',
    failureReasonCode: latestOutcome.failureReasonCode || 'mode_not_allowed',
    canonicalToolName: latestOutcome.canonicalToolName || canonicalToolName,
    toolExecutionPath: latestOutcome.toolExecutionPath || 'pre_execution',
    turnStartedAt, finishedAt: stepFinishedAt,
  })
  return true
}

export function buildDeniedToolCallResult(args = {}) {
  const outcome = buildDeniedToolCallResultBody(args)
  return { ...outcome, result: appendModelCliDelegationFact(outcome.result, args.approvalPolicy?.modelCliDelegationDisabled) }
}

function buildDeniedToolCallResultBody({
  toolName = '',
  denyReason = '',
  approvalPolicy = null,
} = {}) {
  const normalizedDenyReason = String(denyReason || '').trim().toLowerCase()
  if (normalizedDenyReason === 'timeout') {
    return {
      result: `Tool approval expired (timeout): ${toolName}. No one answered the approval prompt before it timed out. This tool call did not run. Do not resend the same call unchanged or try to route around approval. Continue with work that needs no approval, and report what is waiting for approval.`,
      isError: false,
    }
  }
  if (normalizedDenyReason === 'cancelled') {
    return { result: `Tool call cancelled: ${toolName}. This tool call did not run.`, isError: false }
  }
  if (normalizedDenyReason === 'renderer_unavailable') {
    return { result: `${APPROVAL_RENDERER_UNAVAILABLE_MESSAGE} (${toolName}). This tool call did not run.`, isError: true }
  }
  if (normalizedDenyReason === 'network_denied_for_turn') {
    return { result: `Network action blocked for this turn: ${toolName} did not run and no approval was shown. The user declined an earlier network action in this turn, so ADDOM blocks network actions until the turn ends, including local addresses. Do not retry or route around this. Continue without network, or tell the user what still needs it.`, isError: false }
  }
  if (normalizedDenyReason === 'policy_denied') {
    const policyHints = Array.isArray(approvalPolicy?.hints)
      ? approvalPolicy.hints.map((message) => String(message || '').trim()).filter(Boolean)
      : []
    // An argument to fix is not a safety block: the message leads and the result carries its code.
    if (approvalPolicy?.reason === 'browser_invalid_input') {
      return { result: `${toolName} did not run: invalid input. ${policyHints[0] || 'Check the required inputs for this action.'}`, isError: true, toolErrorCode: 'browser_invalid_input' }
    }
    if (approvalPolicy?.reason === 'command_too_long') {
      return { result: `${toolName} did not run. ${policyHints[0]}`, isError: true, toolErrorCode: 'command_too_long' }
    }
    // An instruction-file change or automation that cannot apply: the reason, not a safety block.
    if (['instruction_update_refused', 'automation_refused'].includes(approvalPolicy?.reason)) {
      return { result: `${toolName} did not run. ${policyHints[0] || 'Check its input.'}`, isError: true,
        toolErrorCode: String(approvalPolicy.code || 'invalid_input') }
    }
    // A selector that matched nothing is a fact about the page, not a safety block.
    if (approvalPolicy?.reason === 'browser_element_not_found') {
      return {
        result: `Browser element ${approvalPolicy.elementHidden === true ? 'hidden' : 'not found'}: ${toolName}. This tool call did not run. ${policyHints[0] || 'No visible element matched the selector.'}`,
        isError: true,
        toolErrorCode: 'browser_element_not_found',
      }
    }
    const policyHintBlock = policyHints.length > 0
      ? `\n\nPolicy hints:\n- ${Array.from(new Set(policyHints)).join('\n- ')}`
      : ''
    return {
      result: `Tool call blocked by command safety policy: ${toolName}. This tool call did not run.${policyHintBlock}`,
      isError: true,
    }
  }
  // Any other reason is a check ADDOM ran before asking anyone, not a decision by the user.
  if (normalizedDenyReason && normalizedDenyReason !== 'user_denied') {
    const hints = Array.isArray(approvalPolicy?.hints) ? approvalPolicy.hints.map(hint => String(hint || '').trim()).filter(Boolean) : []
    return { result: `Tool call blocked by ADDOM before any approval (${normalizedDenyReason}): ${toolName} did not run and nothing changed. The user did not decline it.${hints.length ? `\n\nDetails:\n- ${[...new Set(hints)].join('\n- ')}` : ''}`, isError: true }
  }
  // A model can still report a declined call as done, so the result states the outcome as a fact.
  return { result: `Tool call denied by user: ${toolName}. It did not run and nothing changed. Tell the user it was declined; do not report it as done.`, isError: false }
}

export function updateToolBatchFailureState({
  roundResults = [],
  loop = null,
  consecutiveErrorRounds = 0,
  errorDiagnostics = {},
  recoveryStateApplied = false,
  projectFolder = '',
} = {}) {
  // Counts repeated all-failed rounds for the forced stop. It adds no history row: each failed
  // call's stored tool result is the model's whole feedback, so the next turn rebuilds the
  // same request prefix.
  if (!recoveryStateApplied) updatePerToolRecoveryState({ roundResults, loop, errorDiagnostics, projectFolder })
  const roundAllFailed = roundResults.length > 0
    && roundResults.every((result) => result.isError && result.decision !== 'denied'
      && result.failureClass !== 'PERMISSION_DENIED')
  if (!roundAllFailed) {
    if (loop) loop.lastToolErrorFingerprint = ''
    return 0
  }

  const fingerprint = JSON.stringify(roundResults.map((result) => [
    result.canonicalToolName || result.toolName || '',
    result.failureClass || '',
    result.failureReasonCode || String(result.result || '').slice(0, 1000),
  ]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))))
  const repeated = loop?.lastToolErrorFingerprint === fingerprint
  if (loop) loop.lastToolErrorFingerprint = fingerprint

  return repeated ? consecutiveErrorRounds + 1 : 1
}

export function stopAfterConsecutiveToolErrors({
  maxConsecutiveErrorRounds = 3,
  turnReasoningSegments = [],
  send = () => {},
  sendTurnState = () => {},
  persistTimelineEvent = () => {},
  commitFailureTurn = null,
  emitTurnRuntimeDiagnostics = () => {},
  activeThreadId = '',
  activeTurnId = '',
} = {}) {
  const reasoningSnapshot = buildInterruptedReasoningSnapshot({ turnReasoningSegments })
  emitTurnRuntimeDiagnostics()
  const message = `Stopped after ${maxConsecutiveErrorRounds} rounds repeating the same tool failure. Check the failed action details, then retry.`
  const errorMeta = {
    threadId: String(activeThreadId || ''),
    turnId: String(activeTurnId || ''),
    reason: 'consecutive_tool_errors',
    maxConsecutiveErrorRounds,
    ...(reasoningSnapshot ? { reasoningSnapshot } : {}),
  }
  if (typeof commitFailureTurn === 'function') {
    commitFailureTurn({ message, reason: 'consecutive_tool_errors', errorMeta })
  } else {
    persistTimelineEvent('chat_error', {
      role: 'system',
      content: message,
      meta: errorMeta,
    })
    send('chat:error', { ...errorMeta, message })
    sendTurnState('completed', { status: 'error', reason: 'consecutive_tool_errors' })
  }
}

export function stopAfterMaxToolRounds({
  maxToolRounds = Number.POSITIVE_INFINITY,
  history = [],
  turnReasoningSegments = [],
  send = () => {},
  sendTurnState = () => {},
  persistTimelineEvent = () => {},
  commitFailureTurn = null,
  emitTurnRuntimeDiagnostics = () => {},
  activeThreadId = '',
  activeTurnId = '',
} = {}) {
  const reasoningSnapshot = buildInterruptedReasoningSnapshot({ turnReasoningSegments })
  emitTurnRuntimeDiagnostics()
  const message = `Maximum tool call rounds (${maxToolRounds}) reached. Stopping.`
  const lastAssistant = history.findLast((entry) => entry?.role === 'assistant')
  const partialAssistantText = (Array.isArray(lastAssistant?.content)
    ? lastAssistant.content.filter((part) => part?.type === 'text').map((part) => String(part.text || '')).join('\n\n')
    : String(lastAssistant?.content || '')).trim()
  const errorMeta = {
    threadId: String(activeThreadId || ''),
    turnId: String(activeTurnId || ''),
    reason: 'max_tool_rounds',
    maxToolRounds,
    ...(partialAssistantText ? { partialAssistantText } : {}),
    ...(reasoningSnapshot ? { reasoningSnapshot } : {}),
  }
  if (typeof commitFailureTurn === 'function') {
    commitFailureTurn({ message, reason: 'max_tool_rounds', errorMeta })
  } else {
    persistTimelineEvent('chat_error', {
      role: 'system',
      content: message,
      meta: errorMeta,
    })
    send('chat:error', { ...errorMeta, message })
    sendTurnState('completed', { status: 'error', reason: 'max_tool_rounds' })
  }
}

export function finalizeQuestionUserRound({
  helpers = {},
  send = () => {},
  persistTimelineEvent = () => {},
  sendTurnState = () => {},
  projectFolder = '',
  userMessage = '',
  questionUserRequest = null,
  turnReasoningSegments = [],
  turnToolResults = [],
  mode = '',
  providerId = '',
  apiKey = '',
  model = '',
  loop = null,
  activeThreadId = '',
  activeTurnId = '',
  activeAssistantMessageId = '',
  round = 0,
  assistantFinalPhase = '',
} = {}) {
  const { finalizeRoundWithoutTools } = helpers
  if (typeof finalizeRoundWithoutTools !== 'function') {
    throw new Error('finalizeRoundWithoutTools helper is required for question_user handoff.')
  }
  finalizeRoundWithoutTools({
    send,
    persistTimelineEvent,
    sendTurnState,
    touchProjectUsageByThread: typeof helpers.touchProjectUsageByThread === 'function' ? helpers.touchProjectUsageByThread : () => {},
    runPostTurnTasks: typeof helpers.runPostTurnTasks === 'function' ? helpers.runPostTurnTasks : () => {},
    projectFolder,
    userMessage,
    assistantText: String(questionUserRequest?.assistantText || '').trim(),
    reasoningSegments: turnReasoningSegments,
    turnToolResults,
    mode,
    providerId,
    apiKey,
    model,
    loop,
    isAbortError: typeof helpers.isAbortError === 'function' ? helpers.isAbortError : () => false,
    threadId: activeThreadId,
    turnId: activeTurnId,
    assistantMessageId: activeAssistantMessageId,
    round,
    stopReason: 'question_user',
    assistantPhase: assistantFinalPhase,
    questionUser: questionUserRequest,
  })
}
