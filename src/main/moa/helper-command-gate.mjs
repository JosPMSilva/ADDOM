import path from 'node:path'
import { getSettings } from '../settings.mjs'
import { resolveThreadPermissionMode } from '../chat/thread-permission-mode.mjs'
import { buildApprovalPolicyForTool } from '../chat/run-command-approval-policy.mjs'
import { resolveRunCommandApprovalExecution } from '../chat/run-command-approval-execution.mjs'
import { isConfirmEachTimePolicy, resolveToolApprovalPromptDecision } from '../chat/tool-approval-rules.mjs'

// Helper commands. In Full access, a helper or subagent with a local workspace runs foreground
// commands in that same workspace, where it reads and stages its edits, as the main chat would
// without asking. Every call is checked when it starts, after any wait in the queue, against the
// live permission mode and the command policy, and fails closed: a helper never shows an approval
// card for a command; anything that would ask or be refused is left to the main chat.

const HELPER_COMMAND_WORKSPACES = new Set(['local_shared_read', 'local_overlay', 'local_worktree'])

function livePermissionMode(runtime = {}) {
  const read = runtime.readPermissionMode
  // Without the turn's reader (a helper still at work after its turn), the parent thread's mode.
  const mode = typeof read === 'function' ? read() : resolveThreadPermissionMode(runtime.threadId)
  return String(mode || '').trim().toLowerCase()
}

/** True for a helper or subagent that may ever run commands: one with a local workspace. */
export function helperMayRunCommands(runtime = {}) {
  return HELPER_COMMAND_WORKSPACES.has(String(runtime.agentWorkspace?.mode || '').trim())
}

/** True when this helper is offered run_command: one that may run commands, while the mode is Full access. */
export function helperCanRunCommands(runtime = {}) {
  return helperMayRunCommands(runtime) && livePermissionMode(runtime) === 'full_access'
}

function refusal(reason) {
  const error = new Error(`run_command did not run: ${reason} Do not retry it; report the command so the main chat can run it.`)
  error.code = 'helper_command_refused'
  return error
}

/**
 * Checks one helper command before it starts. Returns the run options the main chat would use for
 * an approved command, or throws a refusal (code helper_command_refused) without running anything.
 */
export async function gateHelperCommand(toolInput = {}, runtime = {}, { projectFolder = '', threadId = '', turnId = '' } = {}) {
  const mode = livePermissionMode(runtime)
  if (mode !== 'full_access') throw refusal('helpers run commands only while the permission mode is Full access.')
  if (toolInput?.background === true || toolInput?.wake_on_exit === true) {
    throw refusal('helpers run commands in the foreground only.')
  }
  const settings = getSettings() || {}
  const commandSafetySettings = { ...settings.commandSafety, agentDelegationEnabled: settings.agentSettings?.enabled !== false }
  const approvalPolicy = await buildApprovalPolicyForTool({
    toolName: 'run_command', toolInput, projectFolder, commandSafetySettings, permissionMode: mode, threadId, turnId,
  })
  const decision = resolveToolApprovalPromptDecision({
    toolName: 'run_command', projectFolder, approvalPolicy, permissionMode: mode, toolInput,
  })
  if (decision?.action !== 'approve' || isConfirmEachTimePolicy(approvalPolicy)) {
    throw refusal(decision?.action === 'deny'
      ? 'the command policy refuses this command.'
      : 'this command needs the user\'s approval, which only the main chat can ask for.')
  }
  const execution = resolveRunCommandApprovalExecution({
    toolName: 'run_command',
    approvalPolicy,
    approvalMeta: decision.approvalMeta || null,
    approvalPromptSource: String(decision.source || ''),
    approvalPromptAction: 'approve',
    approvalPromptShown: false,
    approvalDecision: 'approved',
    commandSafetySettings,
    permissionMode: mode,
  })
  return { commandSafety: execution.effectiveCommandSafety, commandSafetyOverride: execution.commandSafetyOverride }
}

/** One helper command at a time per folder: helpers sharing the project folder take turns, while
 * helpers in their own workspaces never wait for each other. */
const folderQueues = new Map()

function folderKey(folder = '') {
  const resolved = path.resolve(String(folder || '').trim() || '.')
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export function queueHelperCommand(folder = '', run) {
  const key = folderKey(folder)
  const previous = folderQueues.get(key) || Promise.resolve()
  const next = previous.catch(() => {}).then(run)
  const settled = next.catch(() => {})
  folderQueues.set(key, settled)
  settled.then(() => { if (folderQueues.get(key) === settled) folderQueues.delete(key) })
  return next
}
