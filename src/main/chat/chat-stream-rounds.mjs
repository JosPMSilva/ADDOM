import { executeApprovedToolStep } from './chat-stream-tool-execution.mjs'
import { askToContinueRepeatedCall as askToContinueRepeatedCallDefault } from './chat-tool-approval.mjs'
import { recordToolWorkflowLintEvent, recordToolWorkflowOutcome } from './chat-runtime-diagnostics.mjs'
import {
  buildLintBlockedResult,
  lintToolCall,
  TOOL_CALL_LINT_DECISIONS,
} from './tool-call-linter.mjs'
import {
  handleHiddenKnownToolRecoveryStep,
  primeHiddenRerouteToolRecovery,
} from './tool-surface-recovery.mjs'
import { normalizeQuestionUserRequest } from '../../common/chat/question-user-request.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'
import { delegationDirectiveRow, dropDeliveredDelegationDirectives } from './delegation-finalizer.mjs'
import { recordTurnRenameCommitPaths } from '../tools/git-rename-commit-paths.mjs'
import { deferredToolLoadingInRequest, recordDeferredToolStep, resolveDeferredToolCall } from './deferred-tool-surface.mjs'
import { APPROVAL_RENDERER_UNAVAILABLE_MESSAGE, buildDeniedToolCallResult, buildQuestionUserAssistantText, createPendingToolRecoveryOutcomeApplier, getBlockedToolNames, getBlockedToolStates, isFileMutationTool, recordBlockedToolRetryStep, recordInvalidProviderToolCallStep, recordModeRefusedToolCallStep, stopAfterConsecutiveToolErrors, updateToolBatchFailureState, updateRunCommandPolicyActivityMeta } from './chat-stream-rounds-tool-batch-helpers.mjs'
export async function runToolCallBatchForRound({
  toolCalls = [],
  supportsVision = false,
  generatedArtifacts = [],
  hostedImageGenerated = false,
  repeat = null,
  loop,
  sender = null,
  wid = 0,
  settings = null,
  mode = 'execute',
  permissionMode = '',
  projectFolder = '',
  providerId = '',
  model = '',
  promptBudgetProfile = null,
  providerRuntimeSettings = null,
  orchestratorIntent = '',
  delegationSelectionIntent = '',
  moaRoles = [],
  moaPolicy = null,
  agentSettings = null,
  activeThreadId = '',
  activeTurnId = '',
  activeAssistantMessageId = '',
  history = [],
  turnToolResults = [],
  turnReasoningSegments = [],
  toolExecutionMap = {},
  activeToolDefinitions = {},
  deferredToolDefinitions = {},
  tools = {},
  errorDiagnostics = {},
  send = () => {},
  persistTimelineEvent = () => {},
  sendTurnState = () => {},
  emitTurnRuntimeDiagnostics = () => {},
  requestFanoutConfirmation = () => Promise.resolve(null),
  getApiKey = null,
  getCachedCapabilities = null,
  turnStartedAt = 0,
  stepSequence = 0,
  consecutiveErrorRounds = 0,
  hostFullAccessApprovedForTurn = false,
  moaPreflightRepairRetryUsed = false,
  moaPendingPreflightRepairRetryAttempt = false,
  moaRetryState = null,
  maxConsecutiveErrorRounds = 3,
  helpers = {},
} = {}) {
  const {
    toToolEventInput,
    recordToolStepOutcome,
    buildToolResultMessage,
    trimText,
    extractRunCommandMeta,
    runDelegationToolCall,
    resolveToolApprovalForStep,
    bumpRuntimeCount,
    takeShellWriteSnapshot,
    detectShellWriteArtifactChanges,
    executeOpenAILocalRuntimeTool,
    isOpenAILocalRuntimeToolName,
    executeTool,
    resolveToolWriteArtifactMeta,
    getBaseRevisionId,
    buildMissingDependencyInstallHint,
    isAbortError,
    extractPrefixedMetaFromResultText,
    askToContinueRepeatedCall = askToContinueRepeatedCallDefault,
  } = helpers
  let repeatAnswered = false

  let pendingDelegationDirective = null
  let questionUserRequest = null
  const effectivePermissionMode = String(permissionMode || settings?.permissionMode || 'ask').trim().toLowerCase() || 'ask'
  let shouldBreakRoundLoop = false
  let shouldStopToolBatch = false
  let executedToolCallCount = 0
  const blockedToolNames = getBlockedToolNames(loop)
  const blockedToolStates = getBlockedToolStates(loop)
  const applyPendingToolRecoveryOutcomes = createPendingToolRecoveryOutcomeApplier({ turnToolResults, loop, errorDiagnostics, projectFolder })
  const directToolNamesAtRoundStart = Object.keys(
    Object.keys(activeToolDefinitions || {}).length > 0
      ? activeToolDefinitions
      : (tools || {}),
  )
  // Deferred tools are known to this turn; hidden-tool recovery must not re-add them to the request.
  const visibleToolNamesAtRoundStart = [...directToolNamesAtRoundStart, ...Object.keys(deferredToolDefinitions || {})]
  const deferredToolLoading = deferredToolLoadingInRequest(activeToolDefinitions)
  for (const providerToolCall of toolCalls) {
    applyPendingToolRecoveryOutcomes()
    if (loop.cancelled) break
    stepSequence += 1
    const stepId = `${activeTurnId}:step:${stepSequence}`
    const stepStartedAt = Date.now()
    const deferredCall = await resolveDeferredToolCall(providerToolCall, {
      deferredTools: deferredToolDefinitions,
      directToolNames: directToolNamesAtRoundStart,
      loading: deferredToolLoading,
    })
    if (deferredCall.search || deferredCall.refusal) {
      recordDeferredToolStep({
        tc: providerToolCall, outcome: deferredCall.search || deferredCall.refusal, loop,
        recordToolStepOutcome, turnToolResults, history, send, persistTimelineEvent, buildToolResultMessage, trimText,
        extractRunCommandMeta, stepId, stepSequence, stepStartedAt, activeThreadId, activeTurnId, projectFolder,
        providerId, model, promptBudgetProfile, errorDiagnostics,
      })
      executedToolCallCount += 1
      continue
    }
    // A call_tool call runs as its inner tool; only the model-facing result keeps the call_tool name.
    const tc = deferredCall.tc
    const toolInput = tc.input ?? tc.args ?? {}
    const toolEventInput = toToolEventInput(tc.name, toolInput, projectFolder)

    if (recordBlockedToolRetryStep({
      blockedToolNames, blockedToolStates, tc, toolInput, toolEventInput,
      recordToolStepOutcome, recordToolWorkflowOutcome, turnToolResults,
      history, send, persistTimelineEvent, buildToolResultMessage, trimText,
      extractRunCommandMeta, stepId, stepSequence, stepStartedAt,
      activeThreadId, activeTurnId, projectFolder, providerId,
      model: model ?? '',
      promptBudgetProfile, errorDiagnostics, turnStartedAt, toolExecutionMap,
    })) {
      executedToolCallCount += 1
      continue
    }

    if (recordInvalidProviderToolCallStep({
      tc, mode, toolInput, toolEventInput, toolExecutionMap, recordToolStepOutcome, recordToolWorkflowOutcome,
      turnToolResults, history, send, persistTimelineEvent,
      buildToolResultMessage, trimText, extractRunCommandMeta,
      stepId, stepSequence, stepStartedAt, activeThreadId, activeTurnId,
      projectFolder, providerId, model: model ?? '', promptBudgetProfile,
      errorDiagnostics, turnStartedAt, planAction: loop?.planAction,
    })) {
      executedToolCallCount += 1
      continue
    }

    if (recordModeRefusedToolCallStep({
      tc, mode, toolInput, toolEventInput, toolExecutionMap, recordToolStepOutcome, recordToolWorkflowOutcome,
      turnToolResults, history, send, persistTimelineEvent,
      buildToolResultMessage, trimText, extractRunCommandMeta,
      stepId, stepSequence, stepStartedAt, activeThreadId, activeTurnId,
      projectFolder, providerId, model: model ?? '', promptBudgetProfile,
      errorDiagnostics, turnStartedAt, planAction: loop?.planAction,
    })) {
      executedToolCallCount += 1
      continue
    }

    // The model made this exact batch in each of its last steps. The first time, it is answered
    // without running; after that, the user decides once per batch: one more round, or end the turn.
    if (repeat?.askUser && !repeatAnswered) {
      repeatAnswered = true
      const choice = await askToContinueRepeatedCall({ sender, wid, tc, toolInput: toolEventInput, projectFolder, loop,
        activeThreadId, activeTurnId, repeatedCount: repeat.repeatedCount, stepId, stepSequence, stepStartedAt, sendTurnState })
      if (choice !== 'continue') {
        loop.cancelled = true
        loop.cancelReason = loop.cancelReason || (choice === 'timeout' ? 'Ended: the question about a repeated tool call was not answered in time.' : 'Ended by the user: the model kept repeating the same tool call.')
        break
      }
    }
    if (repeat && !repeat.askUser) {
      const result = repeat.cycleLength
        ? `${tc.name} was not run again: your last ${repeat.cycleLength * repeat.repeatedCount - 1} steps repeated the same ${repeat.cycleLength} calls, with the same inputs and in the same order, ${repeat.repeatedCount} times. Their results have not changed. Use the results you already have, or make a different call.`
        : `${tc.name} was not run again: you made this exact call, with the same input, in each of your last ${repeat.repeatedCount - 1} steps. Use the result you already have, or make a different call.`
      recordToolStepOutcome({ turnToolResults, history, send, persistTimelineEvent, buildToolResultMessage, trimText, extractRunCommandMeta,
        tc, toolInput, toolEventInput, result, isError: false, decision: 'deferred', stepId, sequence: stepSequence,
        startedAt: stepStartedAt, finishedAt: Date.now(), threadId: activeThreadId, turnId: activeTurnId, projectFolder,
        providerId, model, promptBudgetProfile, errorDiagnostics, canonicalToolName: String(toolExecutionMap?.[tc.name] || tc.name || '').trim(),
        toolExecutionPath: 'pre_execution' })
      continue
    }

    if (tc.name === 'save_attachment' && (hostedImageGenerated || generatedArtifacts.some(a => a.kind === 'image' && !a.source))) {
      const images = generatedArtifacts.filter(a => a.kind === 'image' && a.attachmentId)
      const result = 'save_attachment was not run: this response also generated an image, so the requested id may refer to an older image. '
        + (images.length ? `New images: ${JSON.stringify(images.map(a => ({ attachment_id: a.attachmentId, fileName: a.fileName, prompt: a.prompt || null })))}. Call save_attachment again with the intended new attachment_id.`
          : 'No new attachment_id is available because the image could not be cached. Do not save an older image as this result.')
      recordToolStepOutcome({ turnToolResults, history, send, persistTimelineEvent, buildToolResultMessage, trimText, extractRunCommandMeta,
        tc, toolInput, toolEventInput, result, isError: false, decision: 'deferred', stepId, sequence: stepSequence,
        startedAt: stepStartedAt, finishedAt: Date.now(), threadId: activeThreadId, turnId: activeTurnId, projectFolder,
        providerId, model, promptBudgetProfile, errorDiagnostics, canonicalToolName: 'save_attachment', toolExecutionPath: 'pre_execution' })
      continue
    }

    const hiddenKnownRecovery = handleHiddenKnownToolRecoveryStep({
      tc, toolInput, toolEventInput,
      visibleToolNames: visibleToolNamesAtRoundStart,
      loop, activeThreadId, activeTurnId, activeToolDefinitions, tools,
      toolExecutionMap, errorDiagnostics, recordToolStepOutcome,
      recordToolWorkflowOutcome, turnToolResults, history, send,
      persistTimelineEvent, buildToolResultMessage, trimText,
      extractRunCommandMeta, stepId, stepSequence, stepStartedAt, providerId, projectFolder,
      model: model ?? '',
      promptBudgetProfile, turnStartedAt,
    })
    if (hiddenKnownRecovery.handled) {
      if (hiddenKnownRecovery.blockedForTurn) {
        const blockedName = String(tc?.name || '').trim().toLowerCase()
        blockedToolNames.add(blockedName)
        blockedToolStates.set(blockedName, {
          lintCode: hiddenKnownRecovery.lintResult?.lintCode || '',
          failureClass: hiddenKnownRecovery.lintResult?.failureClass || '',
          rerouteToolName: hiddenKnownRecovery.lintResult?.rerouteToolName || '',
        })
      }
      executedToolCallCount += 1
      continue
    }

    const lintResult = lintToolCall({
      toolName: tc.name,
      toolInput,
    })
    recordToolWorkflowLintEvent(errorDiagnostics, {
      toolName: tc.name,
      lintResult,
    })
    if (lintResult.decision === TOOL_CALL_LINT_DECISIONS.REJECT) {
      primeHiddenRerouteToolRecovery({
        loop,
        rerouteToolName: lintResult.rerouteToolName,
        visibleToolNames: visibleToolNamesAtRoundStart,
        activeToolDefinitions,
        tools,
        toolExecutionMap,
      })
      const stepFinishedAt = Date.now()
      const durationMs = Math.max(0, stepFinishedAt - stepStartedAt)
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
        result: buildLintBlockedResult({
          toolName: tc.name,
          lintResult,
        }),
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
        turnId: activeTurnId, projectFolder,
        providerId,
        model: model ?? '',
        promptBudgetProfile,
        errorDiagnostics,
        lintResult,
        canonicalToolName: String(toolExecutionMap?.[tc.name] || tc.name || '').trim(),
        toolExecutionPath: 'pre_execution',
      })
      const latestOutcome = turnToolResults[turnToolResults.length - 1] || {}
      recordToolWorkflowOutcome(errorDiagnostics, {
        toolName: tc.name,
        decision: 'approved',
        isError: true,
        failureClass: latestOutcome.failureClass || lintResult.failureClass || '',
        failureStage: latestOutcome.failureStage || '',
        failureReasonCode: latestOutcome.failureReasonCode || '',
        canonicalToolName: latestOutcome.canonicalToolName || tc.name,
        toolExecutionPath: latestOutcome.toolExecutionPath || 'pre_execution',
        rerouteToolName: lintResult.rerouteToolName || '',
        turnStartedAt,
        finishedAt: stepFinishedAt,
      })
      executedToolCallCount += 1
      continue
    }

    const executionToolName = String(toolExecutionMap?.[tc.name] || tc.name || '').trim()

    if (executionToolName === 'delegate_to_agents') {
      const isPreflightRepairRetryAttempt = moaPendingPreflightRepairRetryAttempt
      const delegationToolInput = toolInput
      const delegationOutcome = await runDelegationToolCall({
        tc,
        toolInput: delegationToolInput,
        stepId,
        stepSequence,
        stepStartedAt,
        activeThreadId,
        activeTurnId,
        activeAssistantMessageId,
        projectFolder,
        loop,
        moaRoles,
        moaPolicy,
        agentSettings,
        requestFanoutConfirmation,
        history,
        turnToolResults,
        send,
        persistTimelineEvent,
        providerRuntimeSettings,
        moaRetryState,
        allowPreflightRepairRetry: !moaPreflightRepairRetryUsed,
        orchestratorProviderId: providerId,
        orchestratorModel: model ?? '',
        orchestratorIntent,
        delegationSelectionIntent,
        isPreflightRepairRetryAttempt,
      })
      if (delegationOutcome?.handled) {
        executedToolCallCount += 1
        if (isPreflightRepairRetryAttempt) {
          moaPendingPreflightRepairRetryAttempt = false
        }
        if (delegationOutcome?.preflightRepairTriggered) {
          moaPreflightRepairRetryUsed = true
          moaPendingPreflightRepairRetryAttempt = true
        }
        pendingDelegationDirective = delegationOutcome.pendingDelegationDirective || pendingDelegationDirective
        if (shouldStopToolBatch) break
        continue
      }
    }

    // Each tool is approved and run under the mode stored now, so switching to Ask mid-turn asks next time.
    const stepPermissionMode = typeof loop?.readPermissionMode === 'function'
      ? String(loop.readPermissionMode() || '').trim().toLowerCase() || effectivePermissionMode
      : effectivePermissionMode
    const approvalOutcome = await resolveToolApprovalForStep({
      sender,
      wid,
      tc,
      toolInput,
      toolEventInput,
      stepId,
      stepSequence,
      stepStartedAt,
      activeThreadId,
      activeTurnId,
      projectFolder,
      loop,
      settings: stepPermissionMode === settings?.permissionMode ? settings : { ...settings, permissionMode: stepPermissionMode },
      hostFullAccessApprovedForTurn,
      send,
      persistTimelineEvent,
      sendTurnState,
    })
    if (approvalOutcome?.cancelled || loop.cancelled) break

    const applyPreviewContent = approvalOutcome?.applyPreviewContent
    const approvalId = String(approvalOutcome?.approvalId || '')
    const approvalPolicy = approvalOutcome?.approvalPolicy || null
    const approvalPromptSource = String(approvalOutcome?.approvalPromptSource || '').trim()
    const approvalPromptAction = String(approvalOutcome?.approvalPromptAction || '').trim()
    if (approvalOutcome?.approvalPromptShown === true) {
      errorDiagnostics.approvalPromptCount += 1
      if (tc.name === 'run_command' && approvalPolicy?.elevationRequired === true) {
        errorDiagnostics.riskyApprovalPromptCount += 1
      }
    } else if (approvalPromptSource && approvalPromptAction === 'approve') {
      bumpRuntimeCount(errorDiagnostics.approvalAutoSources, approvalPromptSource)
    }
    const decision = approvalOutcome?.decision === 'approved' ? 'approved' : 'denied'
    const denyReason = decision === 'approved'
      ? ''
      : String(approvalOutcome?.denyReason || 'user_denied').trim().toLowerCase()
    if (decision === 'approved') {
      errorDiagnostics.approvalApprovedCount += 1
    } else {
      errorDiagnostics.approvalDeniedCount += 1
      const isPolicyBlock = denyReason !== 'user_denied'
        && denyReason !== 'timeout'
        && denyReason !== 'cancelled'
        && denyReason !== 'renderer_unavailable'
        && denyReason !== 'network_denied_for_turn'
        && approvalPolicy?.reason !== 'browser_invalid_input'
        && approvalPolicy?.reason !== 'browser_element_not_found'
      if (isPolicyBlock) errorDiagnostics.approvalPolicyBlockedCount += 1
      if (denyReason === 'user_denied') errorDiagnostics.approvalUserDeniedCount += 1
      if (denyReason === 'timeout') errorDiagnostics.approvalTimeoutCount += 1
    }
    let runCommandPolicyActivityMeta = approvalOutcome?.runCommandPolicyActivityMeta
      && typeof approvalOutcome.runCommandPolicyActivityMeta === 'object'
      ? approvalOutcome.runCommandPolicyActivityMeta
      : {}
    const browserActionPolicyActivityMeta = approvalOutcome?.browserActionPolicyActivityMeta
      && typeof approvalOutcome.browserActionPolicyActivityMeta === 'object'
      ? approvalOutcome.browserActionPolicyActivityMeta
      : {}
    const approvalEffectiveCommandSafety = approvalOutcome?.approvalEffectiveCommandSafety
    const approvalCommandSafetyOverride = approvalOutcome?.approvalCommandSafetyOverride
    hostFullAccessApprovedForTurn = approvalOutcome?.hostFullAccessApprovedForTurn === true
      ? true
      : hostFullAccessApprovedForTurn

    let result
    let isError = false
    let missingDependencySuspected = false
    let writeArtifactMeta = null
    let writeArtifactChanges = []
    let shellWriteDiagnostics = null
    let toolResultMedia = null
    let terminalSessionActivityMeta = null
    let executionDiagnostics = { canonicalToolName: String(toolExecutionMap?.[tc.name] || tc.name || '').trim(), toolExecutionPath: decision === 'approved' ? '' : 'approval' }

    if (decision === 'approved') {
      sendTurnState(isFileMutationTool(tc.name) ? 'applying_artifact' : 'running_tool', {
        status: isFileMutationTool(tc.name) ? 'applying_artifact' : 'running_tool',
        label: isFileMutationTool(tc.name) ? 'applying artifact' : 'running tool',
        stepId,
        sequence: stepSequence,
        startedAt: stepStartedAt,
        toolName: tc.name,
      })
      const executingPayload = {
        threadId: activeThreadId,
        turnId: activeTurnId,
        stepId,
        sequence: stepSequence,
        startedAt: stepStartedAt,
        toolName: tc.name,
        toolInput: toolEventInput,
        ...runCommandPolicyActivityMeta,
        ...browserActionPolicyActivityMeta,
      }
      commitProjectedTimelineEvent({
        persistTimelineEvent, send, kind: 'tool_executing',
        options: {
          role: 'assistant',
          content: `Running: ${tc.name}`,
          meta: executingPayload,
        },
        channel: 'chat:tool-executing', payload: executingPayload,
      })
      try {
        const executionOutcome = await executeApprovedToolStep({
          persistTimelineEvent,
          tc,
          toolInput,
          mode,
          providerId, model, promptBudgetProfile, supportsVision,
          providerRuntimeSettings,
          toolExecutionMap,
          projectFolder,
          permissionMode: stepPermissionMode,
          activeThreadId,
          activeTurnId,
          loop,
          approvalEffectiveCommandSafety,
          approvalCommandSafetyOverride,
          fileSystemHostFullAccess: approvalOutcome?.fileSystemHostFullAccess === true,
          browserFileUploadApproval: approvalOutcome?.browserFileUploadApproval || null,
          browserActionApproval: approvalOutcome?.approvalPolicy?.type === 'browser_action_policy_v1' ? approvalOutcome.approvalPolicy : null,
          automationCall: approvalOutcome?.approvalPolicy?.type === 'automation_call_v1' ? approvalOutcome.approvalPolicy : null,
          terminalSessionApproval: approvalOutcome?.approvalPolicy?.type === 'terminal_session_policy_v1' ? approvalOutcome.approvalPolicy : null,
          applyPreviewContent,
          moaRoles,
          moaPolicy,
          agentSettings,
          activeProjectId: String(loop?.projectId || ''),
          getApiKey,
          getCachedCapabilities,
          send,
          stepId,
          stepSequence,
          stepStartedAt,
          helpers: {
            takeShellWriteSnapshot,
            detectShellWriteArtifactChanges,
            executeOpenAILocalRuntimeTool,
            isOpenAILocalRuntimeToolName,
            executeTool,
            resolveToolWriteArtifactMeta,
            getBaseRevisionId,
            buildMissingDependencyInstallHint,
            isAbortError,
          },
        })
        result = executionOutcome.result
        isError = executionOutcome.isError
        missingDependencySuspected = executionOutcome.missingDependencySuspected
        writeArtifactMeta = executionOutcome.writeArtifactMeta
        writeArtifactChanges = executionOutcome.writeArtifactChanges
        recordTurnRenameCommitPaths(loop, writeArtifactChanges, { isError, turnId: activeTurnId, projectFolder })
        shellWriteDiagnostics = executionOutcome.shellWriteDiagnostics
        toolResultMedia = executionOutcome.toolResultMedia
        terminalSessionActivityMeta = executionOutcome.terminalSessionActivityMeta || null
        executionDiagnostics = {
          executionFacts: executionOutcome.executionFacts || [],
          toolErrorCode: executionOutcome.toolErrorCode || '',
          shellErrorFacts: executionOutcome.shellErrorFacts || null,
          stateLine: executionOutcome.stateLine || '',
          fileRevisionError: executionOutcome.fileRevisionError || null,
          inputValidationError: executionOutcome.inputValidationError || null, modeCapability: executionOutcome.modeCapability || null,
          canonicalToolName: String(executionOutcome.canonicalToolName || executionDiagnostics.canonicalToolName).trim(),
          toolExecutionPath: String(executionOutcome.toolExecutionPath || '').trim() }
      } catch (err) {
        if (loop.cancelled || isAbortError(err)) break
        throw err
      }
    } else {
      const deniedToolCall = buildDeniedToolCallResult({
        toolName: tc.name,
        denyReason,
        approvalPolicy,
      })
      result = deniedToolCall.result
      isError = deniedToolCall.isError
      if (deniedToolCall.toolErrorCode) executionDiagnostics.toolErrorCode = deniedToolCall.toolErrorCode
    }

    if (tc.name === 'run_command') {
      runCommandPolicyActivityMeta = updateRunCommandPolicyActivityMeta(runCommandPolicyActivityMeta, result, extractPrefixedMetaFromResultText)
    }

    const stepFinishedAt = Date.now()
    const durationMs = Math.max(0, stepFinishedAt - stepStartedAt)
    recordToolStepOutcome({
      turnToolResults,
      history,
      send,
      persistTimelineEvent,
      buildToolResultMessage,
      trimText,
      extractRunCommandMeta,
      approvalId,
      approvalWait: approvalOutcome,
      tc,
      toolInput,
      toolEventInput,
      result,
      isError,
      decision,
      denyReason,
      missingDependencySuspected,
      stepId,
      sequence: stepSequence,
      startedAt: stepStartedAt,
      finishedAt: stepFinishedAt,
      durationMs,
      threadId: activeThreadId,
      turnId: activeTurnId, projectFolder,
      providerId,
      model: model ?? '',
      promptBudgetProfile,
      errorDiagnostics,
      runCommandPolicyActivityMeta,
      browserActionPolicyActivityMeta,
      terminalSessionActivityMeta,
      writeArtifactMeta,
      writeArtifactChanges,
      shellWriteDiagnostics,
      toolResultMedia,
      lintResult,
      ...executionDiagnostics,
      cancelled: approvalOutcome?.cancelled === true,
    })
    executedToolCallCount += 1
    const latestOutcome = turnToolResults[turnToolResults.length - 1] || {}
    recordToolWorkflowOutcome(errorDiagnostics, {
      toolName: tc.name,
      decision,
      isError,
      failureClass: latestOutcome.failureClass || '',
      failureStage: latestOutcome.failureStage || '',
      failureReasonCode: latestOutcome.failureReasonCode || '',
      canonicalToolName: latestOutcome.canonicalToolName || executionDiagnostics.canonicalToolName,
      toolExecutionPath: latestOutcome.toolExecutionPath || executionDiagnostics.toolExecutionPath,
      rerouteToolName: latestOutcome.rerouteToolName || '',
      writeArtifactChanges,
      shellWriteDiagnostics,
      turnStartedAt,
      finishedAt: stepFinishedAt,
    })
    if (denyReason === 'renderer_unavailable') {
      loop.cancelled = true
      loop.cancelReason = APPROVAL_RENDERER_UNAVAILABLE_MESSAGE
      shouldBreakRoundLoop = true
      break
    }
    if (tc.name === 'question_user' && decision === 'approved' && !isError) {
      const resolvedQuestionResult = result && typeof result === 'object'
        ? result
        : (toolInput && typeof toolInput === 'object' ? toolInput : {})
      const normalizedQuestionUser = normalizeQuestionUserRequest(resolvedQuestionResult)
      questionUserRequest = {
        ...(normalizedQuestionUser || {}),
        originMode: mode,
        assistantText: buildQuestionUserAssistantText(resolvedQuestionResult),
      }
      shouldBreakRoundLoop = true
      break
    }
  }
  applyPendingToolRecoveryOutcomes()
  dropDeliveredDelegationDirectives(history)
  if (pendingDelegationDirective) history.push(delegationDirectiveRow(pendingDelegationDirective))
  if (loop.cancelled) {
    return {
      stepSequence,
      consecutiveErrorRounds,
      hostFullAccessApprovedForTurn,
      moaPreflightRepairRetryUsed,
      moaPendingPreflightRepairRetryAttempt,
      questionUserRequest,
      shouldBreakRoundLoop: true,
    }
  }
  const roundResults = executedToolCallCount > 0 ? turnToolResults.slice(-executedToolCallCount) : []
  consecutiveErrorRounds = updateToolBatchFailureState({
    roundResults, loop, consecutiveErrorRounds, errorDiagnostics, recoveryStateApplied: true, projectFolder,
  })

  if (consecutiveErrorRounds >= maxConsecutiveErrorRounds) {
    stopAfterConsecutiveToolErrors({
      maxConsecutiveErrorRounds, turnReasoningSegments, send, sendTurnState,
      persistTimelineEvent, commitFailureTurn: helpers.commitFailureTurn,
      emitTurnRuntimeDiagnostics, activeThreadId, activeTurnId,
    })
    shouldBreakRoundLoop = true
  }
  return {
    stepSequence,
    consecutiveErrorRounds,
    hostFullAccessApprovedForTurn,
    moaPreflightRepairRetryUsed,
    moaPendingPreflightRepairRetryAttempt,
    questionUserRequest,
    shouldBreakRoundLoop,
  }
}

export { runRequiredAgentDelegationBeforeRoot } from './required-agent-delegation.mjs'

