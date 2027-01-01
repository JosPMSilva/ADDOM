import {
  buildLintBlockedResult,
  lintToolCall,
  TOOL_CALL_LINT_DECISIONS,
} from './tool-call-linter.mjs'
import { resolveApplyPatchTargetPaths } from '../tools/apply-patch-core.mjs'
import { answerRootInterruptAgent, answerRootSendMessage, answerWaitAgents } from './root-agent-tools.mjs'
import {
  executeTerminalSessionToolStep,
  isTerminalSessionTool,
} from './terminal-session-events.mjs'
import { resolveModeCapability } from './turn-mode.mjs'
import { buildModeToolRefusalOutcome } from './turn-state-block.mjs'
import { buildAgentCatalogSnapshot } from '../moa/agent-catalog-service.mjs'
import { validateToolInput } from '../tools/tool-input-validator.mjs'
import path from 'node:path'
import { normalizeRunCommandLikeToolInput } from './run-command-approval-policy.mjs'
import { appendModelCliDelegationFact, localModelCommandFacts } from '../tools/local-model-command-policy.mjs'
import { resolveRouteToolResultBudgetChars } from '../tools/tool-result-budget.mjs'
import { getThreadFileRevisionContext } from '../tools/file-revision-context.mjs'
import { MAX_TOOL_IMAGE_BYTES } from '../attachments/request-image-limits.mjs'

function boundedToolImage(media) {
  const data = String(media?.data || '').trim()
  const mediaType = String(media?.mediaType || '').trim().toLowerCase()
  if (!data || !mediaType.startsWith('image/')) return null
  if (data.length > 4 * Math.ceil(MAX_TOOL_IMAGE_BYTES / 3)) return null
  if (!/^[a-z0-9+/]+={0,2}$/i.test(data)) return null
  return { type: 'image', data, mediaType }
}

function serializeAgentCatalog({ input = {}, roles = [], policy = {}, getApiKey, getCachedCapabilities, agentRouteContext = {} } = {}) {
  const snapshot = buildAgentCatalogSnapshot({
    ...agentRouteContext,
    includeUnavailable: input.include_unavailable === true,
    providerId: input.provider_id,
    query: input.query,
    moaRoles: roles,
    moaPolicy: policy,
    getApiKey,
    getCachedCapabilities,
  })
  if (input?.include_unavailable === true) return JSON.stringify(snapshot)
  const readyRoles = snapshot.roles.filter((role) => role.status === 'ready')
  return JSON.stringify({
    ...snapshot,
    role_count: readyRoles.length,
    unavailable_role_count: 0,
    roles: readyRoles,
  })
}

async function resolveApplyPatchArtifactChanges({
  tc = {},
  projectFolder = '',
  toolInput = {},
  execResult = {},
  applyPreviewContent = '',
  sendArtifactsUpdated = () => {},
  expectedBaseRevId = '',
  threadId = '',
  turnId = '',
  resolveToolWriteArtifactMeta = async () => null,
} = {}) {
  const rawChanges = Array.isArray(execResult?.applyPatchChanges)
    ? execResult.applyPatchChanges.filter((entry) => entry && typeof entry === 'object')
    : []
  if (rawChanges.length === 0) {
    const single = await resolveToolWriteArtifactMeta({
      tc,
      projectFolder,
      toolInput,
      execResult,
      applyPreviewContent,
      sendArtifactsUpdated,
      expectedBaseRevId,
      threadId,
      turnId,
    })
    return {
      writeArtifactMeta: single,
      writeArtifactChanges: single ? [single] : [],
    }
  }

  const resolved = []
  for (const patchMeta of rawChanges) {
    const artifactMeta = await resolveToolWriteArtifactMeta({
      tc,
      projectFolder,
      toolInput,
      execResult: {
        prevContent: patchMeta.prevContent,
        applyPatchMeta: patchMeta,
      },
      applyPreviewContent: String(patchMeta.newContent ?? ''),
      sendArtifactsUpdated,
      expectedBaseRevId,
      threadId,
      turnId,
    })
    if (artifactMeta) resolved.push(artifactMeta)
  }
  return {
    writeArtifactMeta: resolved[0] || null,
    writeArtifactChanges: resolved,
  }
}

export async function executeApprovedToolStep(args = {}) {
  const outcome = await executeApprovedToolStepBody(args)
  const toolName = String(args.toolExecutionMap?.[args.tc?.name] || args.tc?.name || '').trim()
  if (args.approvalEffectiveCommandSafety?.agentDelegationEnabled !== false || !['run_command', 'local_shell'].includes(toolName)) return outcome
  let input
  try { input = normalizeRunCommandLikeToolInput(toolName, args.toolInput) } catch { return outcome }
  const facts = localModelCommandFacts(input.command, { shell: input.shell })
  return { ...outcome, result: appendModelCliDelegationFact(outcome.result, facts.localModelCli) }
}

async function executeApprovedToolStepBody({
  tc,
  toolInput,
  toolExecutionMap = {},
  mode = 'execute',
  providerId = '',
  model = '',
  supportsVision = false,
  promptBudgetProfile = null,
  providerRuntimeSettings = null,
  projectFolder = '',
  permissionMode = 'ask',
  activeThreadId = '',
  activeTurnId = '',
  loop,
  approvalEffectiveCommandSafety,
  approvalCommandSafetyOverride,
  fileSystemHostFullAccess = false,
  browserFileUploadApproval = null,
  browserActionApproval = null,
  automationCall = null,
  terminalSessionApproval = null,
  applyPreviewContent = null,
  moaRoles = [],
  moaPolicy = {},
  agentSettings = null,
  activeProjectId = '',
  getApiKey = null,
  getCachedCapabilities = null,
  send = () => {},
  stepId = '',
  stepSequence = 0,
  stepStartedAt = 0,
  helpers = {},
  persistTimelineEvent = () => {},
} = {}) {
  const {
    takeShellWriteSnapshot,
    detectShellWriteArtifactChanges,
    executeOpenAILocalRuntimeTool,
    isOpenAILocalRuntimeToolName,
    executeTool,
    resolveToolWriteArtifactMeta,
    buildMissingDependencyInstallHint,
    isAbortError,
    getBaseRevisionId: getBaseRevisionIdHelper,
  } = helpers

  const fileRevisionContext = loop
    ? (loop.fileRevisionContext ||= getThreadFileRevisionContext(activeThreadId))
    : getThreadFileRevisionContext(activeThreadId)
  const executionToolName = String(toolExecutionMap?.[tc?.name] || tc?.name || '').trim()
  const inputValidation = validateToolInput(executionToolName, toolInput)
  if (!inputValidation.success) {
    return {
      result: `Tool error: ${inputValidation.error.message}`,
      isError: true,
      missingDependencySuspected: false,
      writeArtifactMeta: null,
      writeArtifactChanges: [],
      inputValidationError: inputValidation.error,
      canonicalToolName: executionToolName,
      toolExecutionPath: 'pre_execution',
    }
  }
  toolInput = inputValidation.value

  const lintResult = lintToolCall({
    toolName: tc?.name,
    toolInput,
  })
  const modeCapability = resolveModeCapability(tc?.name, mode, {
    backendToolName: toolExecutionMap?.[tc?.name],
  })
  // A backstop: the round loop refuses these calls before approval.
  if (!modeCapability.allowed) {
    return {
      ...buildModeToolRefusalOutcome(projectFolder, { toolName: tc?.name, threadId: activeThreadId, mode, planAction: loop?.planAction }),
      isError: true,
      missingDependencySuspected: false,
      writeArtifactMeta: null,
      writeArtifactChanges: [],
      modeCapability,
      canonicalToolName: executionToolName,
      toolExecutionPath: 'pre_execution',
    }
  }
  if (lintResult.decision === TOOL_CALL_LINT_DECISIONS.REJECT) {
    return {
      result: buildLintBlockedResult({
        toolName: tc?.name,
        lintResult,
      }),
      isError: true,
      missingDependencySuspected: false,
      writeArtifactMeta: null,
      writeArtifactChanges: [],
      lintResult,
      canonicalToolName: executionToolName,
      toolExecutionPath: 'pre_execution',
    }
  }

  let result = ''
  let executionFacts = []
  let isError = false
  let missingDependencySuspected = false
  let writeArtifactMeta = null
  let writeArtifactChanges = []
  let shellWriteDiagnostics = null
  let terminalSessionActivityMeta = null
  let toolResultMedia = null
  let fileRevisionError = null
  let toolErrorCode = ''
  // A plan tool's state line, appended to the model's copy of an error only.
  let stateLine = ''
  let shellErrorFacts = null
  let toolExecutionPath = ''
  let toolOutputSequence = 0
  const emitToolOutputChunk = ({ stream = 'stdout', chunk = '', emittedAt = 0 } = {}) => {
    const text = String(chunk ?? '')
    if (!text) return
    send('chat:tool-output', {
      threadId: activeThreadId,
      turnId: activeTurnId,
      stepId,
      sequence: ++toolOutputSequence,
      startedAt: stepStartedAt,
      toolName: tc.name,
      stream,
      chunk: text,
      emittedAt: Number(emittedAt || 0) || Date.now(),
    })
  }
  const sendArtifactsUpdated = (filePath) => {
    send('artifacts:updated', { filePath })
  }
  const shouldTrackShellFileEffects = (
    (executionToolName === 'run_command' || executionToolName === 'local_shell')
    && String(projectFolder || '').trim().length > 0
  )
  // Capture base revision for the target file before execution so that
  // conflict detection can compare after the write lands.
  let expectedBaseRevId = ''
  if (typeof getBaseRevisionIdHelper === 'function' && projectFolder) {
    const patchTargets = String(tc?.name || '').trim().toLowerCase() === 'apply_patch'
      ? resolveApplyPatchTargetPaths({
        toolInput,
        projectRoot: projectFolder,
        fileSystemHostFullAccess,
      })
      : []
    const targetPath = String(
      toolInput?.path
      || toolInput?.old_path
      || patchTargets[0]
      || ''
    ).trim()
    if (targetPath) {
      try { expectedBaseRevId = getBaseRevisionIdHelper(projectFolder, targetPath) } catch { /* non-fatal */ }
    }
  }

  let shellWriteSnapshotBefore = null
  const shellTrackingInput = shouldTrackShellFileEffects ? normalizeRunCommandLikeToolInput(executionToolName, toolInput) : null
  if (shouldTrackShellFileEffects) {
    shellWriteSnapshotBefore = await takeShellWriteSnapshot(projectFolder, {
      commandText: shellTrackingInput.command,
      resolvedCwd: path.resolve(projectFolder, shellTrackingInput.cwd || '.'),
      shell: shellTrackingInput.shell,
    })
  }
  try {
    loop?.abortController?.signal?.throwIfAborted()
    persistTimelineEvent('tool_execution_started', { role: 'system', content: '', meta: {
      toolCallId: tc.id, toolName: tc.name, stepId, producerId: tc.captureProducer || 'ordinary_tool', startedAt: Date.now(),
    } })
    const agentCatalogResult = executionToolName === 'agent_catalog'
      ? serializeAgentCatalog({
          agentRouteContext: loop?.agentRouteContext,
          input: toolInput,
          roles: moaRoles,
          policy: moaPolicy,
          getApiKey,
          getCachedCapabilities,
        })
      : null
    const rootAgentToolResult = agentCatalogResult !== null
      ? null
      : executionToolName === 'wait_agents'
        ? { result: await answerWaitAgents({ threadId: activeThreadId, loop, input: toolInput, signal: loop?.abortController?.signal || null }), isError: false }
        : executionToolName === 'send_message'
          ? await answerRootSendMessage({
              threadId: activeThreadId,
              projectId: activeProjectId || String(loop?.projectId || ''),
              turnId: activeTurnId,
              stepId,
              stepSequence,
              input: toolInput,
              loop,
              getApiKey,
              providerRuntimeSettings,
              moaPolicy,
              agentSettings,
              orchestratorProviderId: providerId,
              orchestratorModel: model,
            })
          : executionToolName === 'interrupt_agent'
            ? await answerRootInterruptAgent({ threadId: activeThreadId, input: toolInput })
            : null
    const terminalSessionResult = agentCatalogResult === null && rootAgentToolResult === null && isTerminalSessionTool(tc?.name)
      ? await executeTerminalSessionToolStep({
        tc,
        toolInput,
        projectFolder,
        permissionMode,
        approvedPolicy: terminalSessionApproval,
        activeThreadId,
        activeTurnId,
        emitToolOutputChunk,
      })
      : null
    if (agentCatalogResult !== null) {
      toolExecutionPath = 'addom_native'
      result = agentCatalogResult
    } else if (rootAgentToolResult !== null) {
      toolExecutionPath = 'addom_native'
      result = rootAgentToolResult.result
      isError = rootAgentToolResult.isError === true
    } else if (terminalSessionResult) {
      toolExecutionPath = 'terminal_session'
      result = terminalSessionResult.result
      isError = terminalSessionResult.isError === true
      terminalSessionActivityMeta = terminalSessionResult.terminalSessionActivityMeta || null
    } else {
      if (
        String(providerId || '').trim().toLowerCase() === 'openai'
        && isOpenAILocalRuntimeToolName(tc.name)
      ) {
        toolExecutionPath = 'openai_local_runtime'
        const execResult = await executeOpenAILocalRuntimeTool({
          projectRoot: projectFolder,
          toolName: executionToolName || tc.name,
          toolInput,
          threadId: activeThreadId,
          turnId: activeTurnId,
          runtimeSettings: providerRuntimeSettings?.openai,
          signal: loop.abortController.signal,
          commandSafety: approvalEffectiveCommandSafety,
          commandSafetyOverride: approvalCommandSafetyOverride,
          fileSystemHostFullAccess,
          fileRevisionContext,
          onOutputChunk: emitToolOutputChunk,
        })
        result = execResult.result
        executionFacts = execResult.executionFacts || []
        if (execResult.writeArtifactTool) {
          const resolvedArtifacts = await resolveApplyPatchArtifactChanges({
            tc: { name: execResult.writeArtifactTool.toolName },
            projectFolder,
            toolInput: execResult.writeArtifactTool.toolInput,
            execResult: execResult.writeArtifactTool.execResult,
            applyPreviewContent,
            sendArtifactsUpdated,
            expectedBaseRevId,
            threadId: activeThreadId,
            turnId: activeTurnId,
            resolveToolWriteArtifactMeta,
          })
          writeArtifactMeta = resolvedArtifacts.writeArtifactMeta
          writeArtifactChanges = resolvedArtifacts.writeArtifactChanges
        }
      } else {
        toolExecutionPath = 'addom_native'
        const execResult = await executeTool(
          projectFolder,
          executionToolName || tc.name,
          toolInput,
          {
            signal: loop.abortController.signal,
            commandSafety: approvalEffectiveCommandSafety,
            commandSafetyOverride: approvalCommandSafetyOverride,
            fileSystemHostFullAccess,
            fileRevisionContext,
            supportsVision,
            browserFileUploadApproval,
            browserActionApproval,
            automationCall,
            threadId: activeThreadId,
            turnId: activeTurnId,
            toolCallId: String(tc?.id || ''),
            gitRenamePairs: loop.gitRenamePairs,
            mode,
            planAction: loop?.planAction,
            onOutputChunk: emitToolOutputChunk,
            errorDiagnostics: loop?.errorDiagnostics,
            // The result is budgeted under the model-facing name, as the turn event does.
            toolResultBudgetChars: resolveRouteToolResultBudgetChars({ providerId, model, toolName: tc?.name, promptBudgetProfile }),
          },
        )
        result = execResult.result
        toolResultMedia = boundedToolImage(execResult.toolResultMedia)
        executionFacts = execResult.executionFacts || []
        if (execResult.toolResultMedia && !toolResultMedia) {
          result = `${String(result || '').trim()}\nImage omitted from model input because it is invalid or exceeds the media limit.`.trim()
        }
        if (String(tc?.name || '').trim().toLowerCase() === 'apply_patch') {
          const resolvedArtifacts = await resolveApplyPatchArtifactChanges({
            tc,
            projectFolder,
            toolInput,
            execResult,
            applyPreviewContent,
            sendArtifactsUpdated,
            expectedBaseRevId,
            threadId: activeThreadId,
            turnId: activeTurnId,
            resolveToolWriteArtifactMeta,
          })
          writeArtifactMeta = resolvedArtifacts.writeArtifactMeta
          writeArtifactChanges = resolvedArtifacts.writeArtifactChanges
        } else {
          writeArtifactMeta = await resolveToolWriteArtifactMeta({
            tc,
            projectFolder,
            toolInput,
            execResult,
            applyPreviewContent,
            sendArtifactsUpdated,
            expectedBaseRevId,
            threadId: activeThreadId,
            turnId: activeTurnId,
          })
        }
      }
    
    }
  } catch (err) {
    if (loop.cancelled || isAbortError(err)) throw err
    toolErrorCode = String(err.code || '')
    stateLine = typeof err.addomState === 'string' ? err.addomState : ''
    if (err.shellErrorStream === true) shellErrorFacts = { source: 'powershell_clixml', errorStream: true,
      ...(Number.isInteger(err.exitCode) ? { exitCode: err.exitCode } : {}) }
    if (['file_revision_stale', 'file_inspection_required', 'file_not_text'].includes(err.code)) fileRevisionError = { code: err.code }
    const installHint = executionToolName === 'run_command' || executionToolName === 'local_shell'
      ? buildMissingDependencyInstallHint(toolInput, err)
      : ''
    missingDependencySuspected = !!installHint
    result = installHint
      ? `Tool error: ${err.message}\n\n${installHint}`
      : `Tool error: ${err.message}`
    isError = true
  }

  if (shouldTrackShellFileEffects && shellWriteSnapshotBefore) {
    const shellWriteOutcome = await detectShellWriteArtifactChanges({
      projectFolder,
      beforeSnapshot: shellWriteSnapshotBefore,
      commandText: shellTrackingInput.command,
      source: executionToolName === 'local_shell' ? 'local_shell' : 'run_command',
      threadId: activeThreadId,
      turnId: activeTurnId,
    })
    writeArtifactChanges = Array.isArray(shellWriteOutcome?.changes) ? shellWriteOutcome.changes : []
    shellWriteDiagnostics = shellWriteOutcome?.diagnostics && typeof shellWriteOutcome.diagnostics === 'object'
      ? shellWriteOutcome.diagnostics
      : null
    for (const fileChange of writeArtifactChanges) {
      const filePath = String(fileChange?.filePath || '').trim()
      if (filePath) sendArtifactsUpdated(filePath)
      const renamedFrom = String(fileChange?.renamedFrom || '').trim()
      if (renamedFrom) sendArtifactsUpdated(renamedFrom)
    }
    if (!writeArtifactMeta && Array.isArray(writeArtifactChanges) && writeArtifactChanges.length > 0) {
      writeArtifactMeta = writeArtifactChanges[0]
    }
  }

  return {
    result,
    executionFacts,
    isError,
    missingDependencySuspected,
    writeArtifactMeta,
    writeArtifactChanges,
    shellWriteDiagnostics,
    terminalSessionActivityMeta,
    toolResultMedia,
    lintResult,
    inputValidationError: null,
    fileRevisionError,
    toolErrorCode,
    shellErrorFacts,
    stateLine,
    modeCapability,
    canonicalToolName: executionToolName,
    toolExecutionPath,
  }
}
