import path from 'node:path'

import { normalizeApplyPatchInput } from './apply-patch-core.mjs'
import { isCapabilityCatalogVirtualPath } from './file-tools-path-utils.mjs'
import { createAddomDataProtectedError, isAddomDataPath, resolveAddomDataGuard } from './addom-data-paths.mjs'

const PATH_KEYS = ['path', 'old_path', 'new_path', 'file_path', 'target_path']
const DIRECTORY_DEFAULT_TOOLS = new Set(['list_directory', 'search_code', 'find_files', 'git_status', 'git_diff', 'git_log'])
const COMMAND_TOOLS = new Set(['run_command', 'local_shell', 'terminal_session_open'])
const pathApi = process.platform === 'win32' ? path.win32 : path.posix

/** The filesystem paths a tool call names, relative to the project root as written. */
export function collectAgentToolPaths(toolName = '', toolInput = {}) {
  const name = String(toolName || '').trim().toLowerCase()
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {}
  if (COMMAND_TOOLS.has(name)) {
    const action = input.action && typeof input.action === 'object' ? input.action : null
    return [String(input.cwd || input.workdir || action?.workingDirectory || '.').trim() || '.']
  }
  if (name === 'fetch_page' || name === 'planning_skill_read') return []
  const paths = PATH_KEYS.map((key) => input[key]).filter((value) => typeof value === 'string' && value.trim())
  if (Array.isArray(input.paths)) paths.push(...input.paths.filter((value) => typeof value === 'string' && value.trim()))
  if (name === 'git_commit' && paths.length === 0) paths.push('.')
  if (DIRECTORY_DEFAULT_TOOLS.has(name) && !String(input.path || '').trim()) paths.push('.')
  if (name === 'apply_patch') {
    try {
      for (const entry of normalizeApplyPatchInput({ toolInput: input }).operations) {
        paths.push(...[entry.path, entry.newPath].filter(Boolean))
      }
    } catch {
      // A malformed patch fails in its own validation and writes nothing.
    }
  }
  return [...new Set(paths.map((value) => value.trim()))].filter((value) => !isCapabilityCatalogVirtualPath(value))
}

/** The protected absolute targets of a tool call, or an empty list. */
export function findAddomDataToolTargets(projectRoot, toolName, toolInput, { guard = resolveAddomDataGuard() } = {}) {
  // Shell operands are checked by the shared command policy. An approved log/settings cwd is
  // permitted; the vault is still refused at execution.
  if (COMMAND_TOOLS.has(String(toolName || '').trim().toLowerCase())) return []
  if (!guard?.roots?.length) return []
  const root = String(projectRoot || '').trim() || '.'
  return collectAgentToolPaths(toolName, toolInput)
    .map((value) => pathApi.resolve(root, value))
    .filter((target) => isAddomDataPath(target, { guard, toolName }))
}

/** Throws the protected-folder error when a tool call names a path in ADDOM's data folder. */
export function assertAgentToolOutsideAddomData(projectRoot, toolName, toolInput, options = {}) {
  if (findAddomDataToolTargets(projectRoot, toolName, toolInput, options).length > 0) {
    throw createAddomDataProtectedError()
  }
}
