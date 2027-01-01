import { listBackgroundCommands } from '../tools/command-tools-background.mjs'
import { ownJobsNamedByStop } from '../tools/command-tools-process-stop.mjs'
import { requiresPlaywrightCommandConfirmation } from './tool-call-linter.mjs'
import { SKILL_READ_TOOL_NAMES, isMissingSkillBesideReadRoots, isPathWithinSkillReadRoots } from './skill-read-policy.mjs'
import {
  buildRunCommandPolicySummary,
  evaluateRunCommandPolicyDecision,
} from '../tools/command-tools-core.mjs'
import {
  normalizeApplyPatchInput,
} from '../tools/apply-patch-core.mjs'
import {
  buildInstallSandboxSpec,
  detectInstallSandboxBackend,
} from '../tools/command-tools-sandbox.mjs'
import { resolveBrowserActionApprovalContext } from '../tools/browser-tool.mjs'
import {
  buildTerminalSessionPolicy,
  isTerminalSessionTool,
} from '../tools/terminal-session-policy.mjs'
import {
  resolvePendingModelTerminalInputForChat,
  resolveTerminalSessionForChat,
} from './terminal-session-events.mjs'
import { normalizeRunCommandPolicyDecisionResult } from './run-command-policy-contract.mjs'
import { PERMISSION_MODE_FULL_ACCESS, normalizePermissionMode } from '../../common/chat/permission-mode.mjs'
import { classifyPathAccess } from '../tools/path-guards.mjs'
import { isGitMetadataPath } from '../tools/git-metadata-paths.mjs'
import { commandProgramName } from '../tools/command-tools-statements.mjs'
import { commandLengthRefusal } from '../tools/command-tools-policy.mjs'
import { analyzeFileToolRemovals, normalizeFileMutationKind } from './file-tool-removal-scope.mjs'
import { isCurrentThreadPlanDocument, isManagedPlanStoragePath } from './managed-plan-storage-paths.mjs'
import { resolveArtifactRevisionApplyContext } from '../tools/artifact-apply-tool.mjs'
import { buildFetchPagePolicy } from './fetch-page-approval-policy.mjs'
import { DELEGATION_APPROVAL_TOOL, buildDelegationApprovalPolicy } from './delegation-approval.mjs'
import { ADDOM_DATA_PROTECTED_REASON, applyAddomDataRefusal, isAddomDataPath } from '../tools/addom-data-paths.mjs'
import { validateToolInput } from '../tools/tool-input-validator.mjs'
import { isProjectInstructionFilePath } from './project-context.mjs'
import { buildBrowserPolicyFailure, buildPolicyFailure } from './approval-policy-failures.mjs'

const FILE_TOOL_NAMES = new Set([
  'git_status', 'git_diff', 'git_log', 'git_commit',
  'read_file',
  'file_outline',
  'write_file',
  'save_attachment',
  'edit_file',
  'delete_file',
  'rename_file',
  'list_directory',
  'create_directory',
  'search_code',
  'grep_file',
  'rollback_file',
  'find_files',
  'apply_artifact_revision',
  'apply_patch',
  'file_change',
])

function normalizeCommandSafetySettings(input = {}) {
  const src = input && typeof input === 'object' ? input : {}
  const normalizeNetworkEnforcementMode = (value) => {
    const v = String(value || '').trim().toLowerCase()
    return v === 'strict' ? 'strict' : 'best_effort'
  }
  return {
    agentDelegationEnabled: src.agentDelegationEnabled !== false,
    installSandboxEnabled: src.installSandboxEnabled === true,
    installSandboxIgnoreScriptsFirstPass:
      src.installSandboxIgnoreScriptsFirstPass === true || src.ignoreScriptsFirstPass === true,
    preferredBackend: String(src.preferredBackend || 'auto').trim() || 'auto',
    sandboxNetworkEnforcementMode: normalizeNetworkEnforcementMode(
      src.sandboxNetworkEnforcementMode ?? src.networkEnforcementMode ?? src.installSandboxNetworkEnforcement ?? 'strict',
    ),
    registryAllowlist: Array.isArray(src.registryAllowlist)
      ? src.registryAllowlist.map((v) => String(v || '').trim()).filter(Boolean)
      : [],
    cacheDirs: Array.isArray(src.cacheDirs)
      ? src.cacheDirs.map((v) => String(v || '').trim()).filter(Boolean)
      : [],
    allowGlobalSystemInstalls: src.allowGlobalSystemInstalls === true,
    allowOutsideWorkspaceMutation: src.allowOutsideWorkspaceMutation === true,
    allowPrivilegedHostOps: src.allowPrivilegedHostOps === true,
    allowPrivateNetworkTargets: src.allowPrivateNetworkTargets === true,
  }
}

function applyPermissionModeOverrides(commandSafety = {}, permissionMode = '') {
  if (normalizePermissionMode(permissionMode) !== 'full_access') return commandSafety
  return {
    ...commandSafety,
    allowHostFullAccessForThisCommand: true,
    hostFullAccessApproved: true,
    allowGlobalSystemInstalls: true,
    allowOutsideWorkspaceMutation: true,
    allowPrivilegedHostOps: true,
    allowPrivateNetworkTargets: true,
  }
}

function isRunCommandLikeTool(toolName = '') {
  const normalized = String(toolName || '').trim().toLowerCase()
  return normalized === 'run_command' || normalized === 'local_shell'
}

function isBrowserActionTool(toolName = '') {
  return String(toolName || '').trim().toLowerCase() === 'browser_action'
}

function isFileTool(toolName = '') {
  return FILE_TOOL_NAMES.has(String(toolName || '').trim().toLowerCase())
}

function extractApplyPatchOperationRefs(toolInput = {}) {
  try {
    const normalized = normalizeApplyPatchInput({ toolInput })
    return Array.isArray(normalized?.operations)
      ? normalized.operations.flatMap((entry) => {
          const operationType = String(entry?.type || '').trim().toLowerCase()
          const sourcePath = String(entry?.path || '').trim()
          const targetPath = String(entry?.newPath || entry?.path || '').trim()
          return [
            ...(operationType === 'move_file' && sourcePath
              ? [{ role: 'source', path: sourcePath }]
              : []),
            ...(targetPath ? [{ role: 'target', path: targetPath }] : []),
          ]
        })
      : []
  } catch {
    return []
  }
}

function extractFileChangeRefs(changes = []) {
  return (Array.isArray(changes) ? changes : [])
    .flatMap((change) => {
      const source = change && typeof change === 'object' ? change : {}
      const targetPath = String(
        source.path
        || source.filePath
        || source.targetPath
        || source.filename
        || source.file
        || '',
      ).trim()
      const oldPath = String(
        source.oldPath
        || source.renamedFrom
        || source.previousPath
        || '',
      ).trim()
      return [
        ...(oldPath ? [{ role: 'source', path: oldPath }] : []),
        ...(targetPath ? [{ role: 'target', path: targetPath }] : []),
      ]
    })
}

function extractFileToolChangeKinds(toolName, toolInput = {}) {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {}
  if (normalizedToolName === 'delete_file') return ['delete']
  if (normalizedToolName === 'rename_file') return ['rename']
  if (normalizedToolName === 'save_attachment') return ['create']
  if (normalizedToolName === 'write_file' || normalizedToolName === 'edit_file') return ['modify']
  if (normalizedToolName === 'create_directory') return ['create']
  if (normalizedToolName === 'rollback_file') return ['rollback']
  if (normalizedToolName === 'apply_artifact_revision') {
    return [input.operation_type === 'delete_file' ? 'delete' : input.operation_type === 'move_file' ? 'rename'
      : input.operation_type === 'create_file' ? 'create' : 'modify']
  }
  if (normalizedToolName === 'file_change') {
    return Array.from(new Set(
      (Array.isArray(input.changes) ? input.changes : [])
        .map((change) => normalizeFileMutationKind(
          change?.kind
          ?? change?.type
          ?? change?.action
          ?? change?.op
          ?? change?.operation
          ?? '',
        ))
        .filter(Boolean),
    ))
  }
  if (normalizedToolName === 'apply_patch') {
    try {
      const normalized = normalizeApplyPatchInput({ toolInput: input })
      return Array.from(new Set(
        (Array.isArray(normalized?.operations) ? normalized.operations : [])
          .map((entry) => {
            const operationType = String(entry?.type || '').trim().toLowerCase()
            if (operationType === 'create_file') return 'create'
            if (operationType === 'delete_file') return 'delete'
            if (operationType === 'move_file') return 'rename'
            if (operationType === 'update_file') return 'modify'
            return ''
          })
          .filter(Boolean),
      ))
    } catch {
      return ['modify']
    }
  }
  return []
}

export function normalizeRunCommandLikeToolInput(toolName, toolInput = {}) {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {}
  const requestedCwd = String(input.cwd || input.workdir || '.')
  if (normalizedToolName === 'local_shell') {
    const action = input.action && typeof input.action === 'object'
      ? input.action
      : null
    const actionType = String(action?.type || '').trim().toLowerCase()
    if (actionType !== 'exec') {
      throw new Error('OpenAI local_shell approval requires an exec action.')
    }
    const commandParts = Array.isArray(action?.command)
      ? action.command.map((part) => String(part ?? ''))
      : []
    if (commandParts.length === 0 || !commandParts[0]) {
      throw new Error('OpenAI local_shell approval requires command tokens.')
    }
    const program = commandProgramName(commandParts[0]).replace(/\.exe$/, '')
    const posix = ['sh', 'bash', 'zsh', 'fish'].includes(program) || process.platform !== 'win32'
    const quote = posix ? value => `'${value.replaceAll("'", "'\"'\"'")}'`
      : value => `"${value.replaceAll('`', '``').replaceAll('$', '`$').replaceAll('"', '`"')}"`
    return {
      // cmd consumes a raw command line; other exec argv must retain boundaries,
      // including an interpreter's single code argument and empty/data arguments.
      command: program === 'cmd' ? commandParts.join(' ') : commandParts.map(value => /^[A-Za-z0-9_./:-]+$/.test(value) ? value : quote(value)).join(' '),
      cwd: String(action?.workingDirectory || '.'),
      shell: program === 'cmd' ? 'auto' : posix ? 'bash' : 'powershell',
      env: action?.env && typeof action.env === 'object' && !Array.isArray(action.env)
        ? { ...action.env }
        : null,
      background: false,
    }
  }
  return {
    command: String(input.command || ''),
    cwd: requestedCwd,
    shell: String(input.shell || 'auto'),
    env: input.env && typeof input.env === 'object' && !Array.isArray(input.env)
      ? { ...input.env }
      : null,
    background: !!(input.background || input.wake_on_exit),
  }
}

// Paths a file action deletes or moves away: delete targets and rename or move sources.
function extractFileToolPathRefs(toolName, toolInput = {}) {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {}

  if (normalizedToolName === 'rename_file') {
    return [
      { role: 'source', path: String(input.old_path || '').trim() },
      { role: 'destination', path: String(input.new_path || '').trim() },
    ].filter((entry) => entry.path)
  }
  if (normalizedToolName === 'apply_artifact_revision') {
    return [
      ...(input.operation_type === 'move_file' ? [{ role: 'source', path: input.old_path }] : []),
      { role: 'destination', path: input.path },
    ]
  }

  if (normalizedToolName === 'git_commit') {
    const paths = Array.isArray(input.paths) && input.paths.length > 0 ? input.paths : ['.']
    return paths.map((value) => ({ role: 'path', path: String(value || '').trim() })).filter((entry) => entry.path)
  }

  if (normalizedToolName === 'apply_patch') {
    return extractApplyPatchOperationRefs(input)
      .map((entry) => ({ ...entry }))
      .filter((entry) => entry.path)
  }

  if (normalizedToolName === 'file_change') {
    return extractFileChangeRefs(input.changes)
      .map((entry) => ({ ...entry }))
      .filter((entry) => entry.path)
  }

  const directPath = (
    normalizedToolName === 'list_directory'
    || normalizedToolName === 'search_code'
    || normalizedToolName === 'find_files'
    || ['git_status', 'git_diff', 'git_log'].includes(normalizedToolName)
  )
    ? String(input.path || '.').trim() || '.'
    : String(input.path || '').trim()

  return directPath ? [{ role: 'path', path: directPath }] : []
}

async function buildFileToolPolicy({
  permissionMode = '',
  toolName,
  toolInput,
  projectFolder,
  threadId = '',
  trustedSkillReadRoots = [],
} = {}) {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  if (normalizedToolName === 'apply_artifact_revision') {
    try {
      const context = resolveArtifactRevisionApplyContext(projectFolder, toolInput)
      toolInput = { revision_id: context.revisionId, path: context.targetPath, old_path: context.sourcePath,
        operation_type: context.operationType }
    } catch (error) {
      return {
        type: 'file_tool_policy_v1', toolName: normalizedToolName, policyDecision: 'deny',
        denyReason: 'artifact_revision_scope_unverified', hostAccessRequired: false,
        changeKinds: [], pathRefs: [], externalPaths: [], hints: [String(error?.message || error)],
      }
    }
  }
  const referencedPaths = extractFileToolPathRefs(normalizedToolName, toolInput, projectFolder)
  const changeKinds = extractFileToolChangeKinds(normalizedToolName, toolInput)
  const requestedGrantRoot = (
    normalizedToolName === 'file_change'
      ? String(toolInput?.grantRoot || '').trim()
      : ''
  )
  const pathRefs = []
  let gitMetadataTargeted = false
  const externalPaths = []
  const hints = []

  for (const ref of referencedPaths) {
    try {
      const access = classifyPathAccess(projectFolder, ref.path)
      const absolutePath = String(access.absolutePath || '').trim()
      if (changeKinds.length > 0 && isGitMetadataPath(projectFolder, access)) gitMetadataTargeted = true
      const outsideWorkspace = access.escapesProjectRoot || access.escapesProjectRootViaSymlink
      pathRefs.push({
        role: String(ref.role || 'path'),
        requestedPath: String(ref.path || ''),
        absolutePath,
        realTargetPath: access.realTargetPath,
        outsideWorkspace,
      })
      if (outsideWorkspace && absolutePath) externalPaths.push(absolutePath)
    } catch (error) {
      if (changeKinds.length > 0) gitMetadataTargeted = true
      hints.push(String(error?.message || 'Unable to analyze file path access.'))
    }
  }

  let repositoryScopeUnresolved = false
  let commitBranch = ''
  if (normalizedToolName === 'git_commit' && externalPaths.length === 0) {
    const { resolveGitRepoForProject } = await import('../tools/git-tools-status.mjs')
    const { readGitHeadBranch } = await import('../tools/git-tools-core.mjs')
    const repository = await resolveGitRepoForProject(projectFolder)
    repositoryScopeUnresolved = !repository.ok
    if (repository.insideWorkTree) commitBranch = (await readGitHeadBranch(projectFolder)).branch
    if (repository.insideWorkTree && classifyPathAccess(projectFolder, repository.repoRoot).escapesProjectRoot) {
      externalPaths.push(repository.repoRoot)
      hints.push('The repository extends outside the selected project. A commit can include already-staged files elsewhere in that repository.')
    }
    if (repositoryScopeUnresolved) hints.push('The repository scope could not be verified; review this commit before approving it.')
  }
  const hostAccessRequired = externalPaths.length > 0 || !!requestedGrantRoot || repositoryScopeUnresolved || gitMetadataTargeted
  const { outsideRemovedPaths, protectedRemovedPaths, hints: removalHints } = analyzeFileToolRemovals(normalizedToolName, toolInput, projectFolder, { permissionMode })
  hints.push(...removalHints)
  const managedPlanStorageTargeted = changeKinds.length > 0
    && pathRefs.some((ref) => isManagedPlanStoragePath(ref.absolutePath))
  const managedPlanDocumentRead = ['read_file', 'file_outline'].includes(normalizedToolName)
    && changeKinds.length === 0 && pathRefs.length > 0
    && pathRefs.every((ref) => isCurrentThreadPlanDocument(ref.absolutePath, { projectFolder, threadId }))
  let currentThreadAttachmentRead = false
  if (['read_file', 'file_outline', 'grep_file'].includes(normalizedToolName) && pathRefs.length > 0 && externalPaths.length > 0) {
    const { resolveCurrentThreadAttachmentRead } = await import('../attachments/attachment-agent-mirror.mjs')
    const attachments = await Promise.all(pathRefs.map((ref) => resolveCurrentThreadAttachmentRead(ref.absolutePath, { projectFolder, threadId })))
    currentThreadAttachmentRead = attachments.every(Boolean)
  }
  const trustedSkillRead = SKILL_READ_TOOL_NAMES.includes(normalizedToolName)
    && changeKinds.length === 0 && externalPaths.length > 0 && !requestedGrantRoot
    && pathRefs.every((ref) => !ref.outsideWorkspace || isPathWithinSkillReadRoots(ref.absolutePath, trustedSkillReadRoots)
      || (normalizedToolName === 'read_file' && isMissingSkillBesideReadRoots(ref.absolutePath, trustedSkillReadRoots)))
  if (gitMetadataTargeted) hints.push('This action changes Git metadata, which can configure executable helpers and hooks. Review it before approval.')
  if (hostAccessRequired) {
    if (externalPaths.length > 0) {
      hints.push('This file action references path(s) outside the project root; ask/autonomy require explicit approval and full_access runs directly.')
    } else if (requestedGrantRoot) {
      hints.push('This file action is scoped by a granted host root; ask/autonomy require explicit approval and full_access runs directly.')
    }
  }

  // Changing the project's AGENTS.md or ADDOM.md changes what every later thread is told: outside Full access it
  // asks each time, with no turn or session grant, and runs directly in Full access.
  const instructionFileWrite = changeKinds.length > 0 && normalizedToolName !== 'git_commit'
    && pathRefs.some((ref) => isProjectInstructionFilePath(projectFolder, [ref.absolutePath, ref.realTargetPath]))
  const confirmInstructionFile = instructionFileWrite && permissionMode !== PERMISSION_MODE_FULL_ACCESS
  if (confirmInstructionFile) hints.push('This changes a project instruction file (AGENTS.md or ADDOM.md), which every later thread in this project reads.')
  const addomDataTargeted = pathRefs.some((ref) => isAddomDataPath(ref.absolutePath, { toolName: normalizedToolName }))
  const attachmentOutside = normalizedToolName === 'save_attachment' && externalPaths.length > 0
  return applyAddomDataRefusal({
    type: 'file_tool_policy_v1',
    toolName: normalizedToolName,
    hostAccessRequired,
    policyDecision: managedPlanStorageTargeted || protectedRemovedPaths.length > 0 || attachmentOutside ? 'deny' : (hostAccessRequired ? 'prompt' : 'allow'),
    denyReason: protectedRemovedPaths.length > 0
      ? 'protected_place_delete'
      : managedPlanStorageTargeted ? 'managed_plan_storage_reserved' : attachmentOutside ? 'attachment_save_project_only' : '',
    ...(protectedRemovedPaths.length > 0 || attachmentOutside ? { hardRefusal: true } : {}),
    ...(commitBranch ? { commitBranch } : {}),
    ...(managedPlanDocumentRead ? { managedPlanDocumentRead: true } : {}),
    ...(currentThreadAttachmentRead ? { currentThreadAttachmentRead: true } : {}),
    ...(trustedSkillRead ? { trustedSkillRead: true } : {}),
    ...(outsideRemovedPaths.length > 0 && !managedPlanStorageTargeted && protectedRemovedPaths.length === 0 ? { confirmEachTime: true } : {}),
    ...(instructionFileWrite ? { instructionFileWrite: true } : {}),
    ...(confirmInstructionFile && !managedPlanStorageTargeted && protectedRemovedPaths.length === 0 ? { confirmEachTime: true } : {}),
    pathScope: externalPaths.length > 0
      ? 'external_requested'
      : requestedGrantRoot
        ? 'granted_root'
        : 'root_only',
    changeKinds,
    pathRefs,
    externalPaths: Array.from(new Set(externalPaths)),
    hints: Array.from(new Set(hints)),
  }, addomDataTargeted && !managedPlanStorageTargeted && protectedRemovedPaths.length === 0)
}

/**
 * A terminal write that presses Enter runs a command just like run_command
 * does, so it carries the same command analysis for the approval decision.
 * Literal input that does not submit (keystrokes, partial text) is left alone,
 * but it is still on the command line: `pendingInput` is that text, and the
 * analysis covers it together with what is being submitted.
 */
export function attachSubmittedTerminalCommand(terminalPolicy, {
  toolInput = {},
  projectFolder = '',
  commandSafetySettings = null,
  permissionMode = '',
  pendingInput = '',
} = {}) {
  if (!terminalPolicy || terminalPolicy.action !== 'write' || terminalPolicy.actor !== 'model') return terminalPolicy
  if (terminalPolicy.policyDecision !== 'allow') return terminalPolicy
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {}
  const data = typeof input.data === 'string' ? input.data : ''
  if (input.submit !== true && !/[\r\n]/.test(data)) return terminalPolicy
  // Approval must analyse every byte that will be submitted, including risky
  // suffixes on long command lines. Only presentation may truncate the text.
  const command = `${String(pendingInput || '')}${data}`.trim()
  try {
    const summary = buildRunCommandPolicySummary(projectFolder, {
      command,
      cwd: terminalPolicy.resolvedCwd || '.',
      shell: 'auto',
      background: false,
    })
    const decision = normalizeRunCommandPolicyDecisionResult(
      evaluateRunCommandPolicyDecision(summary, applyPermissionModeOverrides(
        normalizeCommandSafetySettings(commandSafetySettings),
        permissionMode,
      )),
    )
    return {
      ...terminalPolicy,
      ...(decision.reasons.includes('agent_delegation_disabled') ? {
        policyDecision: 'deny', hardRefusal: true,
        reasons: decision.reasons, hints: decision.hints,
      } : {}),
      submittedCommand: {
        command,
        // Terminal commands do not have the bounded before/after snapshot that
        // run_command uses; Ask must review an existing-file overwrite here.
        commandClass: permissionMode === 'ask' && summary?.shellOverwriteDetected
          ? 'unknown_or_high_risk' : String(summary?.commandClass || 'unknown_or_high_risk'),
        policyDecision: decision.decision,
        executionTarget: decision.executionTarget,
        elevationRequired: decision.elevationRequired,
        ...(decision.confirmEachTime ? { confirmEachTime: true } : {}),
        ...(requiresPlaywrightCommandConfirmation(command) ? { confirmEachTime: true, playwrightCommandConfirmation: true } : {}),
        ...(decision.hardRefusal ? { hardRefusal: true } : {}),
        reasons: decision.reasons,
        hints: decision.hints,
      },
    }
  } catch {
    return {
      ...terminalPolicy,
      submittedCommand: {
        command,
        commandClass: 'unknown_or_high_risk',
        policyDecision: 'prompt',
        executionTarget: 'host',
        elevationRequired: false,
      },
    }
  }
}

async function buildBrowserActionPolicy({
  toolInput,
  projectFolder,
  threadId = '',
  turnId = '',
} = {}) {
  const context = await resolveBrowserActionApprovalContext(toolInput, {
    projectRoot: projectFolder,
    threadId,
    turnId,
  })
  const approvalClass = String(context?.approvalClass || '').trim()
  return {
    type: 'browser_action_policy_v1',
    action: String(context?.action || toolInput?.action || '').trim().toLowerCase(),
    targetClass: String(context?.targetClass || 'blocked').trim() || 'blocked',
    targetOrigin: String(context?.targetOrigin || '').trim(),
    targetHost: String(context?.targetHost || '').trim(),
    resolvedAddresses: Array.isArray(context?.resolvedAddresses)
      ? context.resolvedAddresses.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
    approvalClass,
    ...(context?.upload ? { upload: context.upload } : {}),
    ...(context?.element ? { element: context.element } : {}),
    ...(context?.point ? { point: context.point } : {}),
    ...(context?.form ? { form: context.form } : {}),
    ...(context?.fields ? { fields: context.fields } : {}),
    ...(context?.pageRequest ? { pageRequest: context.pageRequest } : {}),
    ...(context?.documentIdentity ? { documentIdentity: context.documentIdentity } : {}),
    policyDecision: String(context?.policyDecision || (approvalClass ? 'prompt' : 'approve')).trim() || 'approve',
    riskSignals: [
      ...(String(context?.targetClass || '') === 'private_network' ? ['private_network_target'] : []),
      ...(String(context?.policyDecision || '') === 'deny' ? ['browser_policy_denied'] : []),
      ...(approvalClass.includes('execute_js') ? ['browser_execute_js'] : []),
      ...(approvalClass === 'browser_recording' ? ['browser_recording'] : []),
      ...(approvalClass === 'browser_file_upload' ? ['browser_file_upload'] : []),
      ...(approvalClass === 'browser_download' ? ['browser_download'] : []),
    ],
    hints: Array.isArray(context?.hints)
      ? context.hints.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
    reason: String(context?.reason || '').trim(),
    elevated: approvalClass.includes('execute_js') || ['browser_recording', 'browser_file_upload', 'browser_download'].includes(approvalClass),
  }
}

export async function buildApprovalPolicyForTool({
  toolName,
  toolInput,
  projectFolder,
  commandSafetySettings,
  permissionMode = '',
  threadId = '',
  turnId = '',
  trustedSkillReadRoots = [],
} = {}) {
  // Judge the input the executor will run: strict schemas send absent
  // optionals as null, which the executor drops. An invalid input is left as
  // is; the executor rejects it with the schema message.
  const validated = validateToolInput(toolName, toolInput)
  if (validated.success) toolInput = validated.value
  if (isTerminalSessionTool(toolName)) {
    const terminalPolicy = attachSubmittedTerminalCommand(buildTerminalSessionPolicy({
      toolName,
      toolInput,
      projectFolder,
      permissionMode,
      resolveSession: resolveTerminalSessionForChat,
    }), {
      toolInput,
      projectFolder,
      commandSafetySettings,
      permissionMode,
      pendingInput: resolvePendingModelTerminalInputForChat(toolInput?.sessionId),
    })
    return terminalPolicy
  }
  if (String(toolName || '').trim().toLowerCase() === 'fetch_page') return buildFetchPagePolicy(toolInput)
  // An instruction-file change asks every time outside Full access, with no grant; the target is never a path,
  // so the data-folder refusal for file tools does not apply to the global file.
  if (String(toolName || '').trim().toLowerCase() === 'update_instructions') {
    const fullAccess = normalizePermissionMode(permissionMode) === PERMISSION_MODE_FULL_ACCESS
    // A call that cannot apply (bad input, or a file changed since this thread saw it) is refused before any
    // card, with the reason and the file's current text for the model.
    let checked
    try {
      const { checkInstructionUpdate } = await import('../tools/instruction-update-tool.mjs')
      checked = await checkInstructionUpdate(projectFolder, toolInput, { threadId })
    } catch (error) {
      return { type: 'instruction_update_v1', toolName: 'update_instructions', instructionFileWrite: true, policyDecision: 'deny',
        hardRefusal: true, reason: 'instruction_update_refused', code: String(error?.code || 'invalid_input'),
        hints: [String(error?.message || error)] }
    }
    return { type: 'instruction_update_v1', toolName: 'update_instructions', instructionFileWrite: true,
      target: checked.key, targetExists: checked.current.exists,
      // A call that changes nothing runs without asking; the tool says the file already says this.
      ...(fullAccess || (checked.current.exists && checked.next === checked.current.text)
        ? { policyDecision: 'allow', changesNothing: checked.current.exists && checked.next === checked.current.text } : { policyDecision: 'prompt', confirmEachTime: true }) }
  }
  if (toolName === DELEGATION_APPROVAL_TOOL) return buildDelegationApprovalPolicy(toolInput)
  if (isBrowserActionTool(toolName)) {
    try {
      return await buildBrowserActionPolicy({
        toolInput,
        projectFolder,
        threadId,
        turnId,
      })
    } catch (error) {
      return buildBrowserPolicyFailure(toolInput, error)
    }
  }
  if (isFileTool(toolName)) {
    return buildFileToolPolicy({
      permissionMode: normalizePermissionMode(permissionMode),
      toolName,
      toolInput,
      projectFolder,
      threadId,
      trustedSkillReadRoots,
    })
  }
  if (!isRunCommandLikeTool(toolName)) return null
  try {
    const input = normalizeRunCommandLikeToolInput(toolName, toolInput)
    const tooLong = commandLengthRefusal(input.command)
    if (tooLong) return { type: 'run_command_policy_v1', policyDecision: 'deny', hardRefusal: true, reason: 'command_too_long', policyReasons: ['command_too_long'], hints: [tooLong] }
    const policy = buildRunCommandPolicySummary(projectFolder, {
      command: input.command,
      cwd: input.cwd,
      shell: input.shell,
      env: input.env,
      background: !!(input.background || input.wake_on_exit),
    })
    const commandSafety = applyPermissionModeOverrides(
      normalizeCommandSafetySettings(commandSafetySettings),
      permissionMode,
    )
    const decision = normalizeRunCommandPolicyDecisionResult(
      evaluateRunCommandPolicyDecision(policy, commandSafety),
    )
    const enriched = {
      ...policy,
      ...(commandSafety.agentDelegationEnabled === false && policy.localModelCli ? { modelCliDelegationDisabled: true } : {}),
      policyReasons: decision.reasons,
      policyDecision: decision.decision,
      executionTarget: decision.executionTarget,
      elevationRequired: decision.elevationRequired,
      ...(decision.confirmEachTime ? { confirmEachTime: true } : {}),
      ...(requiresPlaywrightCommandConfirmation(input.command, { shell: input.shell }) ? { confirmEachTime: true, playwrightCommandConfirmation: true } : {}),
      ...(decision.hardRefusal ? { hardRefusal: true } : {}),
    }
    if (decision.reasons.includes('process_termination')) {
      const ownJobs = ownJobsNamedByStop(input.command, listBackgroundCommands({ projectRoot: projectFolder }), { shell: input.shell })
      if (ownJobs.length > 0) enriched.ownProcessJobs = ownJobs.map((job) => job.program || job.id)
    }
    if (Array.isArray(decision.hints) && decision.hints.length > 0) {
      enriched.hints = Array.from(new Set([...(Array.isArray(enriched.hints) ? enriched.hints : []), ...decision.hints]))
    }

    if (
      commandSafety.installSandboxEnabled
      && enriched.policyDecision === 'route_to_sandbox'
      && !enriched.install?.isGlobalOrSystemInstall
    ) {
      const backendStatus = await detectInstallSandboxBackend(commandSafety)
      const sandbox = {
        backend: String(backendStatus?.backend || 'none'),
        available: !!backendStatus?.available,
        reason: String(backendStatus?.reason || ''),
        fallbackHostAvailable: true,
        registryAllowlist: commandSafety.registryAllowlist,
        networkEnforcementMode: String(commandSafety.sandboxNetworkEnforcementMode || 'strict'),
        strictEgressSupported: backendStatus?.capabilities?.strictEgressEnforcement === true,
        strictEgressImplementationMode: String(backendStatus?.capabilities?.strictEgressImplementationMode || ''),
        requiresCompatibilityApproval: false,
        securityBoundary: !!backendStatus?.available,
        compatibilityMode: '',
      }
      if (backendStatus?.available) {
        const spec = buildInstallSandboxSpec(projectFolder, enriched, {
          backend: backendStatus.backend,
          cacheDirs: commandSafety.cacheDirs,
          registryAllowlist: commandSafety.registryAllowlist,
          sandboxNetworkEnforcementMode: commandSafety.sandboxNetworkEnforcementMode,
        })
        sandbox.cacheMountCount = Number(spec?.diagnostics?.cacheMountCount || 0) || 0
        sandbox.mountCount = Number(spec?.diagnostics?.mountCount || 0) || 0
        sandbox.registryAllowlist = Array.isArray(spec?.networkPolicy?.allowHosts)
          ? spec.networkPolicy.allowHosts
          : sandbox.registryAllowlist
        sandbox.networkPolicyMode = String(spec?.networkPolicy?.mode || 'registry_allowlist')
        sandbox.networkEnforcementMode = String(spec?.networkPolicy?.enforcementMode || sandbox.networkEnforcementMode || 'strict')
        if (sandbox.backend === 'wsl') {
          sandbox.requiresCompatibilityApproval = true
          sandbox.securityBoundary = false
          sandbox.compatibilityMode = 'wsl'
          enriched.hints = Array.from(new Set([
            ...(Array.isArray(enriched.hints) ? enriched.hints : []),
            'WSL is a compatibility backend with host filesystem reachability via /mnt. Explicit WSL compatibility approval is required for this sandbox-routed install.',
          ]))
        }
      } else {
        enriched.hints = Array.from(new Set([
          ...(Array.isArray(enriched.hints) ? enriched.hints : []),
          'Install sandbox is unavailable. You can deny, or explicitly allow a one-shot host fallback from the approval dialog.',
        ]))
      }
      if (sandbox.networkEnforcementMode === 'strict' && !sandbox.strictEgressSupported) {
        enriched.hints = Array.from(new Set([
          ...(Array.isArray(enriched.hints) ? enriched.hints : []),
          `Strict sandbox egress enforcement is requested, but the selected backend/adapter does not advertise strict enforcement support yet${sandbox.strictEgressImplementationMode ? ` (backend mode: ${sandbox.strictEgressImplementationMode})` : ''}. Sandbox installs will fail safe until a strict backend is configured.`,
        ]))
      }
      enriched.sandbox = sandbox
    }

    return enriched
  } catch (error) {
    return buildPolicyFailure(toolName, toolInput, error)
  }
}

export function shouldShortCircuitToolByPolicy({
  toolName,
  approvalPolicy,
} = {}) {
  if (
    approvalPolicy?.type === 'file_tool_policy_v1'
    && String(approvalPolicy?.policyDecision || '').trim().toLowerCase() === 'deny'
  ) {
    const denyReason = String(approvalPolicy?.denyReason || 'policy_denied')
    return {
      action: 'deny',
      // The data-folder refusal reaches the model with its hints, as a policy block.
      denyReason: denyReason === ADDOM_DATA_PROTECTED_REASON ? 'policy_denied' : denyReason,
      policyDecision: 'deny',
      reasons: denyReason === 'managed_plan_storage_reserved' ? ['reserved_managed_plan_storage'] : [denyReason],
      hints: Array.isArray(approvalPolicy?.hints) ? approvalPolicy.hints : [],
    }
  }
  if (approvalPolicy?.type === 'fetch_page_policy_v1' && approvalPolicy.policyDecision === 'deny') {
    return {
      action: 'deny',
      denyReason: 'policy_denied',
      policyDecision: 'deny',
      reasons: [String(approvalPolicy.denyReason || 'policy_denied')],
      hints: Array.isArray(approvalPolicy.hints) ? approvalPolicy.hints : [],
    }
  }
  if (isTerminalSessionTool(toolName)) {
    const policy = approvalPolicy && typeof approvalPolicy === 'object' ? approvalPolicy : null
    if (!policy || String(policy.type || '') !== 'terminal_session_policy_v1') return null
    if (String(policy.policyDecision || '').trim().toLowerCase() !== 'deny') return null
    return {
      action: 'deny',
      denyReason: 'policy_denied',
      policyDecision: 'deny',
      reasons: Array.isArray(policy.reasons) ? policy.reasons : [],
      hints: Array.isArray(policy.hints) ? policy.hints.map((v) => String(v || '').trim()).filter(Boolean) : [],
    }
  }
  if (isBrowserActionTool(toolName)) {
    const policy = approvalPolicy && typeof approvalPolicy === 'object' ? approvalPolicy : null
    if (!policy || String(policy.type || '') !== 'browser_action_policy_v1') return null
    if (String(policy.policyDecision || '').trim().toLowerCase() !== 'deny') return null
    return {
      action: 'deny',
      denyReason: 'policy_denied',
      policyDecision: 'deny',
      reasons: Array.isArray(policy.riskSignals) ? policy.riskSignals : [],
      hints: Array.isArray(policy.hints) ? policy.hints.map((v) => String(v || '').trim()).filter(Boolean) : [],
    }
  }
  if (!isRunCommandLikeTool(toolName)) return null
  const policy = approvalPolicy && typeof approvalPolicy === 'object' ? approvalPolicy : null
  if (!policy || String(policy.type || '') !== 'run_command_policy_v1') return null
  const policyDecision = String(policy.policyDecision || '').trim().toLowerCase()
  if (policyDecision !== 'deny') return null
  return {
    action: 'deny',
    denyReason: 'policy_denied',
    policyDecision,
    reasons: Array.isArray(policy.riskSignals) ? policy.riskSignals : [],
    hints: Array.isArray(policy.hints) ? policy.hints.map((v) => String(v || '').trim()).filter(Boolean) : [],
  }
}
