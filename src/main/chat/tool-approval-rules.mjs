import { normalizePermissionMode } from '../../common/chat/permission-mode.mjs'
import { isNetworkApprovalAction } from './network-approval-state.mjs'
import {
  buildRiskyActionSessionCandidate,
  hasApprovedRiskyActionSession,
} from './risky-action-session-state.mjs'

const RUN_COMMAND_ASK_AUTO_ALLOW_HOST = new Set([
  'project_readonly_shell',
  'project_build_test',
  'project_mutation',
  'process_control',
])

const APP_MANAGED_PLAN_TOOLS = new Set([
  'task_list_write', 'plan_read', 'plan_direction_update', 'plan_direction_finalize', 'plan_implement',
  'plan_document_write', 'planning_skill_read', 'plan_drop',
])
const READ_ONLY_GIT_TOOLS = new Set(['git_status', 'git_diff', 'git_log'])
// Tools that only read ADDOM's own local catalog or guides (no project files, network or processes).
// read_artifact_revision reads a staged helper revision from ADDOM's own store and writes nothing.
const APP_STATE_READ_TOOLS = new Set(['agent_catalog', 'chart_guide', 'mockup_guide', 'read_artifact_revision'])
// Root agent coordination tools: live wait/steer/interrupt run locally; finished-agent follow-ups
// run their own delegation start/cost approval flow in root-agent-tools.mjs.
const ROOT_AGENT_CONTROL_TOOLS = new Set(['wait_agents', 'send_message', 'interrupt_agent'])
// Asking the user a question has no side effect; the question card is the user's step.
const USER_QUESTION_TOOLS = new Set(['question_user'])
// show_file only reads an image, PDF or video in the project, or a browser-tool capture, to show it to the user.
const USER_SHOW_TOOLS = new Set(['show_file'])
// generate_image touches no project file or process, but it spends on the user's OpenAI API key, which
// need not be what the chat itself runs on. So it asks in Ask mode.
const IMAGE_GENERATION_TOOLS = new Set(['generate_image'])

const FILE_TOOL_ASK_AUTO_ALLOW = new Set([
  'read_file',
  'file_outline',
  'read_tool_result',
  'read_source',
  'search_conversation',
  'list_directory',
  'search_code',
  'grep_file',
  'find_files',
  'write_file',
  'save_attachment',
  'edit_file',
  'create_directory',
  'rollback_file',
])

const FILE_TOOL_AUTONOMY_SAFE_READS = new Set([
  'read_file',
  'file_outline',
  'read_tool_result',
  'read_source',
  'search_conversation',
  'list_directory',
  'search_code',
  'grep_file',
  'find_files',
])

const FILE_TOOL_HOST_ACCESS_CAPABLE = new Set([
  ...FILE_TOOL_ASK_AUTO_ALLOW,
  'delete_file',
  'rename_file',
  'apply_patch',
  'file_change',
  'apply_artifact_revision',
])

function isRunCommandLikeTool(toolName = '') {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  return normalizedToolName === 'run_command' || normalizedToolName === 'local_shell'
}

function isBrowserActionTool(toolName = '') {
  return String(toolName || '').trim().toLowerCase() === 'browser_action'
}

function isFileTool(toolName = '') {
  return FILE_TOOL_HOST_ACCESS_CAPABLE.has(String(toolName || '').trim().toLowerCase())
}

function isTerminalSessionTool(toolName = '') {
  return String(toolName || '').trim().toLowerCase().startsWith('terminal_session_')
}

// An approval that is never remembered: no turn, session or project grant reuses it.
export function isConfirmEachTimePolicy(approvalPolicy = null) {
  const policy = approvalPolicy && typeof approvalPolicy === 'object' ? approvalPolicy : null
  if (!policy || String(policy.policyDecision || '').trim().toLowerCase() === 'deny') return false
  if (policy.confirmEachTime === true) return true
  const submitted = policy.submittedCommand
  return submitted?.confirmEachTime === true && String(submitted.policyDecision || '').trim().toLowerCase() !== 'deny'
}

// Mirrors what run_command runs without asking in the same permission mode.
function isSubmittedCommandAutoAllowed(submittedCommand = null, mode = 'ask') {
  const submitted = submittedCommand && typeof submittedCommand === 'object' ? submittedCommand : {}
  const policyDecision = String(submitted.policyDecision || '').trim().toLowerCase()
  const commandClass = String(submitted.commandClass || '').trim().toLowerCase()
  if (
    submitted.elevationRequired === true
    || String(submitted.executionTarget || 'host').trim().toLowerCase() !== 'host'
    || policyDecision === 'deny'
    || policyDecision === 'require_elevation'
  ) return false
  if (mode === 'autonomy') return commandClass !== 'dependency_install_global_or_system'
  return RUN_COMMAND_ASK_AUTO_ALLOW_HOST.has(commandClass)
}

export function resolveToolApprovalCanonicalErrorClass({
  action = '',
  denyReason = '',
} = {}) {
  const normalizedAction = String(action || '').trim().toLowerCase()
  const normalizedDenyReason = String(denyReason || '').trim().toLowerCase()
  if (normalizedAction === 'approve') return ''
  if (normalizedAction === 'prompt') return 'permission_prompt_required'
  if (normalizedAction !== 'deny') return ''
  if (normalizedDenyReason === 'scope_denied') return 'scope_denied'
  if (normalizedDenyReason) return 'permission_denied'
  return 'permission_denied'
}

function withCanonicalErrorClass(decision = null) {
  const source = decision && typeof decision === 'object' ? decision : {}
  return {
    ...source,
    canonicalErrorClass: resolveToolApprovalCanonicalErrorClass(source),
  }
}

export function resolveToolApprovalPromptDecision({
  toolName,
  projectFolder,
  approvalPolicy,
  permissionMode,
  toolInput,
  networkApprovalState = null,
  ownBackgroundJob = false,
} = {}) {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  const mode = normalizePermissionMode(permissionMode)
  if (networkApprovalState?.networkDeniedForTurn === true && isNetworkApprovalAction({ toolName, toolInput, approvalPolicy })) {
    return withCanonicalErrorClass({ action: 'deny', source: 'network_denial', permissionMode: mode, denyReason: 'network_denied_for_turn' })
  }
  if (isBrowserActionTool(normalizedToolName) && (approvalPolicy?.policyDecision === 'deny' || ['browser_file_upload', 'browser_download'].includes(approvalPolicy?.approvalClass))) {
    const denied = approvalPolicy?.policyDecision === 'deny'
    return withCanonicalErrorClass({
      action: denied ? 'deny' : mode === 'full_access' ? 'approve' : 'prompt',
      source: denied ? 'policy' : mode === 'full_access' ? 'permission_mode_full_access' : 'prompt',
      permissionMode: mode, approvalMeta: null,
      ...(denied ? { denyReason: 'policy_denied' } : {}),
    })
  }
  // Preserve the submitted command's refusal, including mode-specific restrictions,
  // before confirmation prompts or remembered grants can permit terminal input.
  if ((approvalPolicy?.hardRefusal === true && approvalPolicy.policyDecision === 'deny')
    || (isTerminalSessionTool(normalizedToolName) && (approvalPolicy?.submittedCommand?.hardRefusal === true
      || approvalPolicy?.submittedCommand?.policyDecision === 'deny'))) {
    return withCanonicalErrorClass({ action: 'deny', source: 'policy', permissionMode: mode, approvalMeta: null, denyReason: 'policy_denied' })
  }
  // Deleting a dropped plan's files asks every time, in every mode, Full access included.
  if (normalizedToolName === 'plan_drop' && String(toolInput?.delete_plan_id || '').trim()) {
    return withCanonicalErrorClass({ action: 'prompt', source: 'confirm_each_time', permissionMode: mode, approvalMeta: null, confirmEachTime: true })
  }
  // An instruction-file change runs directly in Full access, and so does a call that changes nothing;
  // elsewhere its policy asks each time (below).
  if (normalizedToolName === 'update_instructions' && (mode === 'full_access' || approvalPolicy?.policyDecision === 'allow')) {
    return withCanonicalErrorClass({ action: 'approve', source: 'permission_mode_full_access', permissionMode: mode, approvalMeta: null })
  }
  // What needs a card asks in every mode (below); listing, or a run ending its own automation, does not.
  if (normalizedToolName === 'automations' && approvalPolicy?.policyDecision === 'allow') {
    return withCanonicalErrorClass({ action: 'approve', source: `permission_mode_${mode}`, permissionMode: mode, approvalMeta: null })
  }
  // Outside deletes and moves ask in every mode, Full access included, and only for this one action.
  if (isConfirmEachTimePolicy(approvalPolicy)) {
    return withCanonicalErrorClass({ action: 'prompt', source: 'confirm_each_time', permissionMode: mode, approvalMeta: null, confirmEachTime: true })
  }
  if (APP_STATE_READ_TOOLS.has(normalizedToolName) || ROOT_AGENT_CONTROL_TOOLS.has(normalizedToolName)
    || USER_QUESTION_TOOLS.has(normalizedToolName)
    || USER_SHOW_TOOLS.has(normalizedToolName) || (IMAGE_GENERATION_TOOLS.has(normalizedToolName) && mode !== 'ask')
    || normalizedToolName === 'list_background_commands'
    || (normalizedToolName === 'stop_background_command' && (mode !== 'ask' || ownBackgroundJob === true))) { // The user approved starting it.
    return withCanonicalErrorClass({ action: 'approve', source: `permission_mode_${mode}`, permissionMode: mode, approvalMeta: null })
  }
  if (IMAGE_GENERATION_TOOLS.has(normalizedToolName)) {
    return withCanonicalErrorClass({ action: 'prompt', source: 'prompt', permissionMode: mode, approvalMeta: null })
  }
  if (mode !== 'full_access' && toolInput?.networkApprovalContext) {
    return withCanonicalErrorClass({ action: 'prompt', source: 'prompt', permissionMode: mode, approvalMeta: null })
  }
  if (mode !== 'full_access' && isRunCommandLikeTool(normalizedToolName) && approvalPolicy?.longRunning === true && approvalPolicy.policyDecision !== 'deny') {
    return withCanonicalErrorClass({ action: 'prompt', source: 'prompt', permissionMode: mode, approvalMeta: null })
  }
  if (APP_MANAGED_PLAN_TOOLS.has(normalizedToolName) && approvalPolicy?.policyDecision !== 'deny') {
    return withCanonicalErrorClass({ action: 'approve', source: 'app_managed_plan', permissionMode: mode, approvalMeta: null })
  }
  if (approvalPolicy?.type === 'file_tool_policy_v1' && approvalPolicy.managedPlanDocumentRead === true && approvalPolicy.policyDecision !== 'deny') {
    return withCanonicalErrorClass({
      action: 'approve', source: 'current_thread_plan_document', permissionMode: mode,
      approvalMeta: { fileSystem: { hostFullAccess: true } },
    })
  }
  if (approvalPolicy?.type === 'file_tool_policy_v1' && approvalPolicy.currentThreadAttachmentRead === true
    && ['read_file', 'file_outline', 'grep_file'].includes(normalizedToolName) && approvalPolicy.policyDecision !== 'deny') {
    return withCanonicalErrorClass({
      action: 'approve', source: 'current_thread_attachment', permissionMode: mode,
      approvalMeta: { fileSystem: { hostFullAccess: true } },
    })
  }
  // The account runtime opening its own skill and plugin files, read-only.
  if (approvalPolicy?.type === 'file_tool_policy_v1' && approvalPolicy.trustedSkillRead === true && approvalPolicy.policyDecision !== 'deny') {
    return withCanonicalErrorClass({
      action: 'approve', source: 'account_skill_read', permissionMode: mode,
      approvalMeta: { fileSystem: { hostFullAccess: true } },
    })
  }
  const riskyActionSessionCandidate = buildRiskyActionSessionCandidate({
    toolName: normalizedToolName,
    projectFolder,
    approvalPolicy,
  })

  if (hasApprovedRiskyActionSession(riskyActionSessionCandidate)) {
    const approvalMeta = {
      riskyActionSession: {
        autoApprovedBy: 'project_session',
        sessionKey: String(riskyActionSessionCandidate?.sessionKey || ''),
        candidateKey: String(riskyActionSessionCandidate?.key || ''),
      },
    }
    return withCanonicalErrorClass({
      action: 'approve',
      source: 'risky_action_session',
      permissionMode: mode,
      approvalMeta,
      riskyActionSessionCandidate,
    })
  }

  const browserPolicy = approvalPolicy && typeof approvalPolicy === 'object' ? approvalPolicy : null
  const browserPolicyDecision = String(browserPolicy?.policyDecision || '').trim().toLowerCase()
  const terminalPolicy = approvalPolicy && typeof approvalPolicy === 'object' && String(approvalPolicy?.type || '').trim() === 'terminal_session_policy_v1'
    ? approvalPolicy
    : null
  const terminalPolicyDecision = String(terminalPolicy?.policyDecision || '').trim().toLowerCase()
  const terminalAction = String(terminalPolicy?.action || '').trim().toLowerCase()
  if (isTerminalSessionTool(normalizedToolName) && terminalPolicyDecision === 'deny') {
    return withCanonicalErrorClass({
      action: 'deny',
      source: 'policy',
      permissionMode: mode,
      approvalMeta: null,
      denyReason: 'policy_denied',
      riskyActionSessionCandidate,
    })
  }

  if (isTerminalSessionTool(normalizedToolName) && mode !== 'full_access') {
    if (terminalPolicyDecision === 'require_elevation') {
      return withCanonicalErrorClass({
        action: 'prompt',
        source: 'prompt',
        permissionMode: mode,
        approvalMeta: null,
        riskyActionSessionCandidate,
      })
    }
    // A command the model submits to a terminal asks first unless run_command
    // would run the same command on its own in this mode.
    if (terminalPolicy?.submittedCommand && !isSubmittedCommandAutoAllowed(terminalPolicy.submittedCommand, mode)) {
      return withCanonicalErrorClass({
        action: 'prompt',
        source: 'prompt',
        permissionMode: mode,
        approvalMeta: null,
        riskyActionSessionCandidate,
      })
    }
    if (terminalAction && terminalAction !== 'open') {
      return withCanonicalErrorClass({
        action: 'approve',
        source: `terminal_session_${mode}`,
        permissionMode: mode,
        approvalMeta: null,
        riskyActionSessionCandidate,
      })
    }
    return withCanonicalErrorClass({
      action: 'prompt',
      source: 'prompt',
      permissionMode: mode,
      approvalMeta: null,
      riskyActionSessionCandidate,
    })
  }

  if (isBrowserActionTool(normalizedToolName) && browserPolicyDecision === 'deny') {
    return withCanonicalErrorClass({
      action: 'deny',
      source: 'policy',
      permissionMode: mode,
      approvalMeta: null,
      denyReason: 'policy_denied',
      riskyActionSessionCandidate,
    })
  }

  if (isBrowserActionTool(normalizedToolName) && browserPolicyDecision === 'approve') {
    return withCanonicalErrorClass({
      action: 'approve',
      source: `browser_policy_${mode}`,
      permissionMode: mode,
      approvalMeta: null,
      riskyActionSessionCandidate,
    })
  }

  if (
    isRunCommandLikeTool(normalizedToolName)
    && approvalPolicy?.type === 'run_command_policy_v1'
    && String(approvalPolicy?.policyDecision || '').trim().toLowerCase() === 'deny'
  ) {
    return withCanonicalErrorClass({
      action: 'deny',
      source: 'policy',
      permissionMode: mode,
      approvalMeta: null,
      denyReason: 'policy_denied',
      riskyActionSessionCandidate,
    })
  }

  if (mode !== 'full_access' && (READ_ONLY_GIT_TOOLS.has(normalizedToolName) || normalizedToolName === 'apply_artifact_revision')) {
    const verifiedProjectScope = approvalPolicy?.type === 'file_tool_policy_v1'
      && approvalPolicy.policyDecision === 'allow'
      && approvalPolicy.hostAccessRequired !== true
      && Array.isArray(approvalPolicy.pathRefs) && approvalPolicy.pathRefs.length > 0
    return withCanonicalErrorClass({
      action: approvalPolicy?.policyDecision === 'deny' ? 'deny' : verifiedProjectScope ? 'approve' : 'prompt',
      source: verifiedProjectScope ? `permission_mode_${mode}` : approvalPolicy?.policyDecision === 'deny' ? 'policy' : 'prompt', permissionMode: mode,
      approvalMeta: null, riskyActionSessionCandidate,
      ...(approvalPolicy?.policyDecision === 'deny' ? { denyReason: 'policy_denied' } : {}),
    })
  }

  const verifiedProjectEditPatch = ['apply_patch', 'file_change'].includes(normalizedToolName)
    && approvalPolicy?.type === 'file_tool_policy_v1' && approvalPolicy.policyDecision === 'allow'
    && approvalPolicy.hostAccessRequired !== true && approvalPolicy.pathRefs?.length > 0
    && approvalPolicy.changeKinds?.length > 0
    && approvalPolicy.changeKinds.every(kind => ['create', 'modify'].includes(kind))
  if (mode !== 'full_access' && verifiedProjectEditPatch) {
    return withCanonicalErrorClass({ action: 'approve', source: `permission_mode_${mode}`, permissionMode: mode,
      approvalMeta: null, riskyActionSessionCandidate })
  }

  if (mode === 'ask' && FILE_TOOL_ASK_AUTO_ALLOW.has(normalizedToolName)) {
    if (approvalPolicy?.type === 'file_tool_policy_v1' && approvalPolicy?.hostAccessRequired === true) {
      return withCanonicalErrorClass({
        action: 'prompt',
        source: 'prompt',
        permissionMode: mode,
        approvalMeta: null,
        riskyActionSessionCandidate,
      })
    }
    return withCanonicalErrorClass({
      action: 'approve',
      source: 'permission_mode_ask',
      permissionMode: mode,
      approvalMeta: null,
      riskyActionSessionCandidate,
    })
  }

  const runCommandClass = String(approvalPolicy?.commandClass || '').trim().toLowerCase()
  const runCommandExecutionTarget = String(approvalPolicy?.executionTarget || 'host').trim().toLowerCase()
  const runCommandIsSafeHostClass = (
    isRunCommandLikeTool(normalizedToolName)
    && approvalPolicy?.elevationRequired !== true
    && runCommandExecutionTarget === 'host'
    && RUN_COMMAND_ASK_AUTO_ALLOW_HOST.has(runCommandClass)
  )
  if (mode === 'ask' && runCommandIsSafeHostClass) {
    return withCanonicalErrorClass({
      action: 'approve',
      source: 'permission_mode_ask',
      permissionMode: mode,
      approvalMeta: null,
      riskyActionSessionCandidate,
    })
  }

  if (mode === 'autonomy') {
    const isScopedMutation = (['rename_file', 'git_commit', 'apply_artifact_revision'].includes(normalizedToolName)
      || (normalizedToolName === 'file_change' && approvalPolicy?.changeKinds?.length > 0
        && approvalPolicy.changeKinds.every((kind) => kind === 'rename')))
      && approvalPolicy?.type === 'file_tool_policy_v1' && approvalPolicy.policyDecision === 'allow'
      && approvalPolicy.hostAccessRequired !== true && approvalPolicy.pathRefs?.length > 0
    // Autonomy must never ask for more than Ask does: the project file
    // actions Ask runs on its own run here too.
    const isWorkspaceFileTool = (
      (FILE_TOOL_AUTONOMY_SAFE_READS.has(normalizedToolName) || FILE_TOOL_ASK_AUTO_ALLOW.has(normalizedToolName))
      && !(approvalPolicy?.type === 'file_tool_policy_v1' && approvalPolicy?.hostAccessRequired === true)
    )
    const isSafeHostRunCommand = (
      isRunCommandLikeTool(normalizedToolName)
      && approvalPolicy?.elevationRequired !== true
      && runCommandExecutionTarget === 'host'
      && runCommandClass !== 'dependency_install_global_or_system'
      && !riskyActionSessionCandidate
    )
    if (isScopedMutation || isWorkspaceFileTool || isSafeHostRunCommand) {
      return withCanonicalErrorClass({
        action: 'approve',
        source: 'permission_mode_autonomy',
        permissionMode: mode,
        approvalMeta: null,
        riskyActionSessionCandidate,
      })
    }
  }

  if (mode === 'full_access') {
    let approvalMeta = null
    if (isRunCommandLikeTool(normalizedToolName)) {
      approvalMeta = {
        runCommand: {
          hostFullAccess: true,
          hostFullAccessThisTurn: true,
        },
      }
    } else if (isFileTool(normalizedToolName)) {
      approvalMeta = {
        fileSystem: {
          hostFullAccess: true,
        },
      }
    } else if (isTerminalSessionTool(normalizedToolName)) {
      approvalMeta = {
        terminalSession: {
          hostFullAccess: terminalPolicy?.hostAccessRequired === true,
        },
      }
    }
    return withCanonicalErrorClass({
      action: 'approve',
      source: 'permission_mode_full_access',
      permissionMode: mode,
      approvalMeta,
      riskyActionSessionCandidate,
    })
  }

  return withCanonicalErrorClass({
    action: 'prompt',
    source: 'prompt',
    permissionMode: mode,
    approvalMeta: null,
    riskyActionSessionCandidate,
  })
}
