import { agentToolResultBudgetChars, budgetAgentToolResult, readAgentSource, readAgentToolResult, searchAgentConversation } from './agent-tool-results.mjs'
import { normalizeMoaPolicy } from './moa-policy.mjs'
import { resolveAgentFileScope } from './agent-file-scope.mjs'
import { buildAgentTools } from './agent-runtime-helpers.mjs'
import { helperTaskListEnabled } from './agent-task-list.mjs'
import path from 'node:path'
import { withFileMutationLocks } from '../tools/file-revision-context.mjs'
import { normalizeApplyPatchInput } from '../tools/apply-patch-core.mjs'
import { executeTool } from '../tools/fs-tools.mjs'
import { stageAgentPatch, stageAgentWrite, toStageError } from './staged-write-pipeline.mjs'
import {
  buildAgentCollaborationTools,
} from '../agents/tools/agent-collaboration-tools.mjs'
import {
  executeAgentCollaborationTool,
  isAgentCollaborationTool,
} from '../agents/tools/agent-collaboration-tool-executor.mjs'
import { isHelperApprovalTool } from '../chat/helper-tool-approval.mjs'
import { gateHelperCommand, helperCanRunCommands, helperMayRunCommands, queueHelperCommand } from './helper-command-gate.mjs'
import { normalizeAgentToolOutcome, refusedAgentTool } from '../../common/agents/agent-tool-outcome.mjs'

const stagedFileEvidence = change => ({ version: 1, type: 'file_change', payload: {
  filePath: change.filePath, changeType: change.changeType, newRevId: change.revisionId,
  prevRevId: change.prevRevisionId, ...(change.renamedFrom ? { oldPath: change.renamedFrom } : {}), applied: false, staged: true,
} })

// A gated tool runs only after the user approves it in the parent turn; without a live parent
// turn to ask, the call is refused.
async function requireHelperToolApproval({ toolCall, toolCallId, taskId, agentRole, runtime, abortSignal }) {
  if (typeof runtime.requestHelperToolApproval !== 'function') {
    return refusedAgentTool(`${toolCall.name} needs the user's approval, and this helper has no active turn to ask. Report what you could not check.`, {
      code: 'approval_unavailable', category: 'approval_unavailable', failureStage: 'approval' })
  }
  const approval = await runtime.requestHelperToolApproval({
    toolName: toolCall.name,
    toolInput: toolCall.input ?? toolCall.args ?? {},
    toolCallId,
    taskId,
    agentRole,
    delegationId: runtime.delegationId,
    stepId: runtime.stepId,
    stepSequence: runtime.stepSequence,
    signal: abortSignal,
  })
  if (approval?.recordedDecision) runtime.contextSources?.captureApprovalDecision(approval.recordedDecision)
  if (approval?.decision === 'approved') return
  const reason = String(approval?.denyReason || 'approval_unavailable')
  const message = reason === 'cancelled'
    ? `${toolCall.name} did not run: the approval was interrupted.`
    : reason === 'network_denied_for_turn'
      ? `Network action blocked for this turn: ${toolCall.name} did not run and no approval was shown. The user declined an earlier network action in this turn, so ADDOM blocks network actions until the turn ends, including local addresses. Do not retry or route around this; report what still needs network.`
    : `${toolCall.name} was not approved (${reason}); it did not run. Do not retry it this turn; report what you could not check.`
  const cancelled = ['cancelled', 'turn_ended'].includes(reason)
  const denied = ['user_denied', 'timeout'].includes(reason)
  return refusedAgentTool(message, { code: 'helper_approval_refused', failureStage: 'approval', denyReason: reason,
    decision: cancelled ? 'cancelled' : denied ? 'denied' : 'blocked',
    category: cancelled ? 'cancelled' : denied ? 'approval_denied'
      : ['approval_unavailable', 'turn_ended'].includes(reason) ? 'approval_unavailable' : 'policy_blocked' })
}

function throwIfStopped(abortSignal) {
  if (abortSignal?.aborted) throw Object.assign(new Error('run_command did not run: the helper was stopped.'), { name: 'AbortError' })
}

export function resolveAgentRuntimeTooling(role = {}, runtime = {}) {
  const policy = normalizeMoaPolicy(runtime.policy)
  const fileScope = resolveAgentFileScope(role, { ...runtime, policy })
  const roleCanWriteFiles = fileScope === 'staged_changes'
  const collaborationTools = runtime.agentCollaborationContext
    ? buildAgentCollaborationTools(runtime.agentCollaborationContext)
    : {}
  const agentTools = buildAgentTools(roleCanWriteFiles, collaborationTools, {
    // Offered on every turn so a helper conversation keeps one tool list (and its provider cache)
    // whoever starts the turn; a turn with no parent turn to ask refuses the fetch when called.
    canFetchPages: true, taskList: helperTaskListEnabled(),
    canRunCommands: helperCanRunCommands(runtime),
  })
  return {
    policy,
    fileScope,
    roleCanWriteFiles,
    agentTools,
  }
}

// Approval can change while an agent is running. Keep provider tools intact,
// but rebuild collaboration offers from the ledger for each model request.
export function refreshAgentCollaborationTools(tools, runtime) {
  if (!runtime.agentCollaborationContext) return tools
  return { ...Object.fromEntries(Object.entries(tools).filter(([name]) => !isAgentCollaborationTool(name))),
    ...buildAgentCollaborationTools(runtime.agentCollaborationContext) }
}


// Helpers reach the web only through ADDOM's fetch_page, which the user approves per call.
// A provider-run search would skip that approval, so it is left off the helper's surface even when the user enabled it for the chat.
const PROVIDER_WEB_TOOL_NAMES = new Set(['web_search', 'web_search_preview'])

export function withoutProviderWebTools(resolvedToolSurface = {}) {
  const tools = { ...(resolvedToolSurface?.tools || {}) }
  for (const toolName of Object.keys(tools)) {
    const name = toolName.trim().toLowerCase()
    if (PROVIDER_WEB_TOOL_NAMES.has(name) || name.endsWith('__web_search__search')) delete tools[toolName]
  }
  return { tools, toolExecutionMap: { ...(resolvedToolSurface?.toolExecutionMap || {}) } }
}

export async function executeAgentToolCall({
  toolCall = {},
  toolCallId = '',
  roleCanWriteFiles = false,
  projectFolder = '',
  taskId = '',
  agentRoleId = '',
  agentRole = '',
  runtime = {},
  policy = {},
  emit = () => {},
  abortSignal = null,
  todoScopeKey = '',
  activeProviderId = '', activeModel = '',
  agentStagedChanges = [],
  fileRevisionContext = new Map(),
} = {}) {
  let result = ''
  runtime.contextSources?.captureToolCall({ id: toolCall.id || toolCallId, name: toolCall.name, input: toolCall.input ?? toolCall.args ?? {} },
    { providerId: activeProviderId, model: activeModel })
  let executionFacts = []
  let isToolError = false
  let errorMessage = ''
  // A plan tool error's state line: only the model's copy ends with it, not errorMessage.
  let stateLine = ''
  let targetNodeId = ''
  let toolOutcome = { decision: 'not_required', execution: 'unknown' }
  let failureStage = 'execution'
  const startExecution = () => runtime.contextSources?.captureExecutionStart({ id: toolCall.id || toolCallId, name: toolCall.name })
  try {
    if (isAgentCollaborationTool(toolCall.name)) {
      startExecution()
      const collaborationResult = await executeAgentCollaborationTool({
        toolCall,
        toolCallId,
        context: runtime.agentCollaborationContext,
        managedRuntime: runtime.managedAgentRuntime,
      })
      result = JSON.stringify(collaborationResult)
      targetNodeId = collaborationResult?.targetNodeId || (toolCall.name === 'spawn_agent' ? collaborationResult?.nodeId : '') || ''
      if (collaborationResult?.status === 'rejected') {
        const message = typeof collaborationResult.message === 'string' && collaborationResult.message.trim()
          ? collaborationResult.message : 'This agent action was not allowed.'
        const userDenied = collaborationResult.denyReason === 'user_denied'
        return { ...refusedAgentTool(message, { code: collaborationResult.code,
          decision: userDenied ? 'denied' : 'blocked', category: userDenied ? 'approval_denied' : 'policy_blocked',
          denyReason: collaborationResult.denyReason || collaborationResult.reason, failureStage: 'admission' }), result }
      }
    } else if (['write_file', 'edit_file'].includes(toolCall.name)) {
      if (!roleCanWriteFiles) {
        throw toStageError('agent_write_disabled', `${toolCall.name} is disabled for this agent role or MoA policy.`)
      }
      startExecution()
      const stagedChange = await withFileMutationLocks([path.resolve(projectFolder, (toolCall.input ?? toolCall.args)?.path || '')], () => stageAgentWrite({
        projectFolder,
        taskId,
        roleId: agentRoleId,
        role: agentRole,
        delegationId: runtime.delegationId,
        turnId: runtime.turnId,
        threadId: runtime.threadId,
        stepId: runtime.stepId,
        toolInput: toolCall.input ?? toolCall.args ?? {},
        ...(toolCall.name === 'edit_file' ? { editInput: toolCall.input ?? toolCall.args ?? {} } : {}),
        policy,
        runtime,
        emit,
        fileRevisionContext,
      }))
      agentStagedChanges.push(stagedChange)
      executionFacts.push(stagedFileEvidence(stagedChange))
      result = `Staged ${toolCall.name} for "${stagedChange.filePath}" as revision ${stagedChange.revisionId}.`
    } else if (toolCall.name === 'apply_patch') {
      if (!roleCanWriteFiles) {
        throw toStageError('agent_write_disabled', 'apply_patch is disabled for this agent role or MoA policy.')
      }
      const patchInput = toolCall.input ?? toolCall.args ?? {}
      startExecution()
      const targets = normalizeApplyPatchInput({ toolInput: patchInput }).operations
        .flatMap(entry => [entry.path, entry.newPath].filter(Boolean))
        .map(target => path.resolve(projectFolder, target))
      const stagedResult = await withFileMutationLocks(targets, () => stageAgentPatch({
        projectFolder,
        taskId,
        roleId: agentRoleId,
        role: agentRole,
        delegationId: runtime.delegationId,
        turnId: runtime.turnId,
        threadId: runtime.threadId,
        stepId: runtime.stepId,
        toolInput: toolCall.input ?? toolCall.args ?? {},
        policy,
        runtime,
        emit,
        fileRevisionContext,
      }))
      const stagedList = Array.isArray(stagedResult?.stagedChanges) ? stagedResult.stagedChanges : [stagedResult]
      for (const stagedChange of stagedList) {
        agentStagedChanges.push(stagedChange)
        executionFacts.push(stagedFileEvidence(stagedChange))
      }
      result = stagedList.length === 1
        ? `Staged apply_patch ${String(stagedList[0].changeType || 'change')} for "${stagedList[0].filePath}" as revision ${stagedList[0].revisionId}.`
        : `Staged apply_patch (${stagedList.length} files): ${stagedList.map(sc => `"${sc.filePath}" (${String(sc.changeType || 'change')}, revision ${sc.revisionId})`).join(', ')}.`
    } else if (toolCall.name === 'read_tool_result') {
      startExecution()
      result = await readAgentToolResult(runtime, toolCall.input ?? toolCall.args ?? {})
    } else if (toolCall.name === 'read_source') {
      startExecution()
      result = await readAgentSource(runtime, toolCall.input ?? toolCall.args ?? {})
    } else if (toolCall.name === 'search_conversation') {
      startExecution()
      result = await searchAgentConversation(runtime, toolCall.input ?? toolCall.args ?? {})
    } else if (toolCall.name === 'question_user') {
      throw new Error(
        'question_user is not available during background agent execution. '
        + 'Return the clarification request to the parent in normal output or with send_message instead.',
      )
    } else {
      if (toolCall.name === 'create_directory') {
        const workspaceMode = String(runtime?.agentWorkspace?.mode || '').trim()
        if (!roleCanWriteFiles) {
          throw toStageError('agent_write_disabled', 'create_directory is disabled for this agent role or MoA policy.')
        }
        if (!['local_overlay', 'local_worktree'].includes(workspaceMode)) {
          throw toStageError('workspace_not_locally_writable', 'create_directory requires an isolated writable agent workspace.')
        }
      }
      if (isHelperApprovalTool(toolCall.name)) {
        failureStage = 'approval'
        const refusal = await requireHelperToolApproval({ toolCall, toolCallId, taskId, agentRole, runtime, abortSignal })
        if (refusal) return refusal
        toolOutcome.decision = 'approved'
        failureStage = 'execution'
      }
      // The task list is kept against the project itself, not this attempt's workspace view, so a
      // later turn of the same conversation (another workspace) reads the same list. Everything
      // else, commands included, runs in the helper's own folder, where its reads and staged edits are.
      const runTool = (commandOptions = null) => executeTool(
        toolCall.name === 'task_list_write' ? runtime.sourceProjectFolder || projectFolder : projectFolder,
        toolCall.name,
        toolCall.input ?? toolCall.args ?? {},
        {
          signal: abortSignal,
          threadId: runtime.threadId,
          turnId: runtime.turnId,
          todoScopeKey,
          fileRevisionContext,
          toolResultBudgetChars: agentToolResultBudgetChars(runtime, { providerId: activeProviderId, model: activeModel, toolName: toolCall.name }),
          onFetchAdmission: timing => { failureStage = 'execution'; Object.assign(toolOutcome, normalizeAgentToolOutcome(timing)) },
          // The live Commands row uses the id the helper's agent events record, so the finished row replaces it.
          ...(commandOptions ? { ...commandOptions, toolCallId: toolCallId || toolCall.id } : {}),
        },
      )
      let execResult
      if (toolCall.name === 'run_command') {
        failureStage = 'policy'
        if (!helperMayRunCommands(runtime)) {
          throw Object.assign(new Error('run_command did not run: this helper cannot run commands. Report the command so the main chat can run it.'), { code: 'helper_command_refused' })
        }
        // A command waiting behind another in its folder is checked when its turn comes (live
        // mode, foreground, command policy), and a helper stopped while it waits never starts one.
        failureStage = 'queue'
        throwIfStopped(abortSignal)
        execResult = await queueHelperCommand(projectFolder, async () => {
          throwIfStopped(abortSignal)
          failureStage = 'policy'
          const commandOptions = await gateHelperCommand(toolCall.input ?? toolCall.args ?? {}, runtime, {
            projectFolder, threadId: runtime.threadId, turnId: runtime.turnId })
          throwIfStopped(abortSignal)
          toolOutcome.decision = 'approved'
          failureStage = 'execution'
          startExecution()
          return runTool(commandOptions)
        })
      } else {
        startExecution()
        if (toolCall.name === 'fetch_page') failureStage = 'queue'
        execResult = await runTool()
      }
      result = execResult.result
      executionFacts = execResult.executionFacts || []
    
    }
    toolOutcome.execution = isToolError ? 'failed' : 'completed'
    if (isToolError) Object.assign(toolOutcome, { category: 'execution_error', failureStage: 'execution' })
  } catch (error) {
    errorMessage = String(error?.message || 'Tool execution failed.')
    result = `Tool error: ${errorMessage}`
    stateLine = typeof error?.addomState === 'string' ? error.addomState : ''
    isToolError = true
    const facts = normalizeAgentToolOutcome(error)
    const validation = error?.code === 'invalid_tool_input'
    const policyBlocked = ['addom_data_protected', 'agent_write_disabled', 'helper_command_refused'].includes(error?.code)
    const queued = facts?.category === 'throttled'
    toolOutcome = { ...toolOutcome, ...facts, execution: validation || policyBlocked || queued ? 'not_started' : 'failed',
      category: facts?.category || (validation ? 'invalid_input' : policyBlocked ? 'policy_blocked' : 'execution_error'),
      failureStage: validation ? 'validation' : policyBlocked ? 'policy' : queued ? 'queue' : failureStage }
    if (policyBlocked) Object.assign(toolOutcome, { decision: 'blocked', denyReason: 'policy_denied' })
    if (abortSignal?.aborted) Object.assign(toolOutcome, { decision: 'cancelled', category: 'cancelled',
      execution: ['approval', 'queue', 'policy'].includes(failureStage) ? 'not_started' : 'cancelled' })
  }

  runtime.captureToolEvidence?.({ toolCallId: toolCall.id || toolCallId, toolName: toolCall.name, result, isError: isToolError, input: toolCall.input ?? toolCall.args ?? {},
    decision: toolOutcome.decision, executionFacts })
  const budgeted = budgetAgentToolResult(runtime, { providerId: activeProviderId, model: activeModel,
    toolName: toolCall.name, result, stateLine, isError: isToolError, decision: toolOutcome.decision })
  return {
    result: budgeted.resultText,
    toolResultBudget: budgeted.truncationMetadata,
    isToolError,
    errorMessage,
    ...(targetNodeId ? { targetNodeId } : {}),
    toolOutcome: normalizeAgentToolOutcome(toolOutcome),
  }
}
