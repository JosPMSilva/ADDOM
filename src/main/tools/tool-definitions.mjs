/**
 * tool-definitions.mjs - tool schemas for the Vercel AI SDK.
 *
 * AI SDK v6 expects inputSchema on each tool definition.
 * Using parameters as the top-level tool key creates invalid schemas.
 *
 * Format: { [toolName]: { description: string, inputSchema: jsonSchema({...}) } }
 */

import { jsonSchema } from 'ai'
import { TOOL_LABELS } from './tool-definition-meta.mjs'
import { sealObjectSchema, stripRequiredOnlyAlternatives } from './tool-definition-schema-utils.mjs'
import { getToolMetaFromIdentity } from './tool-identity-registry.mjs'
import { BASE_TOOLS } from './tool-definitions-base.mjs'
import { TERMINAL_SESSION_TOOLS } from './tool-definitions-terminal.mjs'
import { ToolInputValidationError, validateToolInput } from './tool-input-validator.mjs'
import { resolveAvailablePolicyTerminalShellIds } from './terminal-session-policy.mjs'

const FOREGROUND_RUN_COMMAND_DESCRIPTION = 'Execute a shell command in the foreground in your workspace for builds, tests, scripts, and project-local installs. Adapt syntax to the runtime context. The call returns when the command exits or timeout_ms passes; for a long suite, build, or install, set timeout_ms high enough (up to 3600000). Servers, watchers, and background runs are not available to you: report them so the main chat can run them. Follow runtime policy if it blocks a command.'

/**
 * Return tools in AI SDK format:
 *   { [toolName]: { description, inputSchema } }
 */
export function toAISDKTools(_permissionMode = 'ask', delegationAvailable = false, options = {}) {
  void _permissionMode
  const includeTerminalSessionTools = options?.includeTerminalSessionTools !== false
  const result = {}
  const toolList = includeTerminalSessionTools
    ? [...BASE_TOOLS, ...TERMINAL_SESSION_TOOLS]
    : BASE_TOOLS
  const terminalRuntime = options?.terminalSessionRuntimeHealth
  const terminalShellIds = resolveAvailablePolicyTerminalShellIds({
    platform: terminalRuntime?.platform || process.platform,
    availableShells: terminalRuntime?.availableShells,
  })
  for (const t of toolList) {
    const stateOnlyDelegation = t.name === 'delegate_tasks' && options?.agentsEnabled === false
    if (t.name === 'delegate_tasks' && !delegationAvailable && !stateOnlyDelegation) continue
    if (t.name === 'agent_catalog' && (!delegationAvailable || options?.agentsEnabled === false)) continue
    if (t.name === 'wait_agents' && (!delegationAvailable || options?.agentsEnabled === false)) continue
    if (t.name === 'send_message' && (!delegationAvailable || options?.agentsEnabled === false)) continue
    if (t.name === 'interrupt_agent' && (!delegationAvailable || options?.agentsEnabled === false)) continue
    if (t.name === 'apply_artifact_revision' && (!delegationAvailable || options?.agentsEnabled === false)) continue
    if (t.name === 'read_artifact_revision' && (!delegationAvailable || options?.agentsEnabled === false)) continue
    if (t.name === 'terminal_session_open' && terminalShellIds.length === 0) continue
    // Only the ChatGPT plan route with a saved OpenAI API key generates images through ADDOM.
    if (t.name === 'generate_image' && options?.imageGeneration !== true) continue
    if (t.name === 'task_list_write' && options?.taskList === false) continue
    // Helpers run commands in the foreground only (helper-command-gate.mjs), so their schema offers
    // no background or wake fields and their description says how to run a long command.
    const foregroundCommand = t.name === 'run_command' && options?.foregroundCommandsOnly === true
    const parameters = foregroundCommand
      ? { ...t.parameters, properties: Object.fromEntries(Object.entries(t.parameters.properties)
        .filter(([key]) => key !== 'background' && key !== 'wake_on_exit')) }
      : t.name === 'terminal_session_open'
      ? { ...t.parameters, properties: { ...t.parameters.properties, shell: {
          ...t.parameters.properties.shell,
          enum: terminalShellIds,
          description: `Requested interactive shell. Available shells: ${terminalShellIds.join(', ')}. default and auto select ${terminalRuntime?.availableShells?.find((choice) => choice.id === 'default')?.shellKind || (process.platform === 'win32' ? 'cmd' : process.env.SHELL || 'the runtime default')}.`,
        } } }
      : t.parameters
    // Executable tools validate the source schema, including hidden alternatives.
    // A disabled-state query accepts an object without planning or executing its task arguments.
    const inputSchema = stateOnlyDelegation ? { type: 'object', properties: {}, additionalProperties: false }
      : t.name === 'apply_patch'
      ? t.parameters
      : sealObjectSchema(stripRequiredOnlyAlternatives(parameters), { requireAllProperties: false })
    result[t.name] = {
      description: stateOnlyDelegation
        ? 'Agent delegation is off in Settings > Agents; a call returns that state and starts nothing. Call with no arguments. Do not start agents through commands or other tools.'
        : foregroundCommand ? FOREGROUND_RUN_COMMAND_DESCRIPTION
        : t.description + (t.name === 'terminal_session_open' && (terminalRuntime?.platform || process.platform) === 'win32'
        ? ' Windows default is cmd. Windows PowerShell 5.1 does not support && or ||; choose powershell explicitly and use separate commands or explicit exit-code checks.' : ''),
      inputSchema: jsonSchema(inputSchema, {
        validate: (value) => {
          if (stateOnlyDelegation && value && typeof value === 'object' && !Array.isArray(value)) return { success: true, value }
          const validated = validateToolInput(t.name, value)
          if (validated.success && t.name === 'terminal_session_open' && validated.value.shell !== undefined && !terminalShellIds.includes(validated.value.shell)) {
            return { success: false, error: new ToolInputValidationError(t.name, [{ instancePath: '/shell', keyword: 'enum', params: { allowedValues: terminalShellIds } }]) }
          }
          return validated
        },
      }),
    }
  }
  return result
}

export function getToolMeta(toolName) {
  return TOOL_LABELS[toolName] ?? getToolMetaFromIdentity(toolName)
}
