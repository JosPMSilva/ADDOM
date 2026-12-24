import { executeTool } from '../tools/fs-tools.mjs'
import {
  resolveApplyPatchPreview,
} from '../tools/apply-patch-core.mjs'

const OPENAI_LOCAL_RUNTIME_TOOL_NAMES = new Set(['local_shell', 'apply_patch'])

function normalizeId(value = '') {
  return String(value || '').trim()
}

function quoteShellArgument(value = '') {
  const text = String(value || '')
  if (!text) return '""'
  if (/^[A-Za-z0-9_./:=+-]+$/.test(text)) return text
  return `"${text.replace(/(["`$\\])/g, '`$1')}"`
}

function buildCommandString(parts = []) {
  const command = Array.isArray(parts) ? parts : []
  if (command.length === 0) {
    throw new Error('OpenAI local shell requires at least one command token.')
  }
  return command.map((part) => quoteShellArgument(part)).join(' ')
}

export function resolveOpenAIApplyPatchPreview({
  projectRoot = '',
  toolInput = null,
  fileSystemHostFullAccess = false,
} = {}) {
  return resolveApplyPatchPreview({
    projectRoot,
    toolInput,
    fileSystemHostFullAccess,
  })
}

async function executeOpenAILocalShell({
  projectRoot = '',
  toolInput = {},
  signal = undefined,
  commandSafety = null,
  commandSafetyOverride = null,
  onOutputChunk = null,
} = {}) {
  const action = toolInput?.action && typeof toolInput.action === 'object'
    ? toolInput.action
    : null
  if (!action || String(action.type || '').trim().toLowerCase() !== 'exec') {
    throw new Error('Unsupported OpenAI local_shell action.')
  }
  if (
    action.env
    && typeof action.env === 'object'
    && !Array.isArray(action.env)
    && Object.keys(action.env).length > 0
  ) {
    throw new Error('Environment overrides are blocked by shared shell policy.')
  }
  const command = buildCommandString(action.command)
  const cwd = normalizeId(action.workingDirectory) || '.'
  const execResult = await executeTool(
    projectRoot,
    'run_command',
    {
      command,
      cwd,
      timeout_ms: Number(action.timeoutMs || 0) > 0 ? Number(action.timeoutMs) : undefined,
      background: false,
    },
    {
      signal,
      commandSafety,
      commandSafetyOverride,
      onOutputChunk,
    },
  )
  return {
    result: {
      output: String(execResult?.result || ''),
    },
    isError: false,
    writeArtifactTool: null,
  }
}

async function executeOpenAIApplyPatch({
  projectRoot = '',
  toolInput = {},
  signal = undefined,
  fileSystemHostFullAccess = false,
  fileRevisionContext,
} = {}) {
  const execResult = await executeTool(projectRoot, 'apply_patch', toolInput, {
    signal, fileSystemHostFullAccess, fileRevisionContext,
  })
  return {
    result: {
      status: 'completed',
      output: String(execResult?.result || ''),
    },
    isError: false,
    writeArtifactTool: {
      execResult,
      toolName: 'apply_patch',
      toolInput,
    },
  }
}

export function isOpenAILocalRuntimeToolName(toolName = '') {
  return OPENAI_LOCAL_RUNTIME_TOOL_NAMES.has(String(toolName || '').trim().toLowerCase())
}

export async function executeOpenAILocalRuntimeTool({
  projectRoot = '',
  toolName = '',
  toolInput = {},
  signal = undefined,
  commandSafety = null,
  commandSafetyOverride = null,
  fileSystemHostFullAccess = false,
  fileRevisionContext,
  onOutputChunk = null,
} = {}) {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  if (normalizedToolName === 'local_shell') {
    return executeOpenAILocalShell({
      projectRoot,
      toolInput,
      signal,
      commandSafety,
      commandSafetyOverride,
      onOutputChunk,
    })
  }
  if (normalizedToolName === 'apply_patch') {
    return executeOpenAIApplyPatch({
      projectRoot,
      toolInput,
      signal,
      fileSystemHostFullAccess,
      fileRevisionContext,
    })
  }
  throw new Error(`Unsupported OpenAI local runtime tool: ${normalizedToolName || 'unknown'}`)
}
