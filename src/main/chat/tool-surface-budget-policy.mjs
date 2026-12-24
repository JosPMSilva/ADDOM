import {
  RAW_DELEGATION_TOOL_NAME,
  COMPACT_DELEGATION_TOOL_NAMES,
} from './delegation-tool-surface.mjs'
import { TOOL_SURFACE_ACTIVATION_STATE, consumePrimedToolSurfaceActivation } from './tool-surface-activation.mjs'
import {
  normalizeToolMap,
  normalizeToolNames,
} from './tool-surface-selection-helpers.mjs'
import { buildBuiltInCapabilityEntries } from '../tools/capability-catalog-builtins.mjs'
import { DEFAULT_EXECUTE_TOOL_NAMES } from '../tools/default-execute-tools.mjs'
import { resolveToolIdentity } from '../tools/tool-identity-registry.mjs'
import { PLAN_WORKFLOW_TOOL_NAMES } from './turn-mode.mjs'

const GIT_TOOL_NAMES = new Set([
  'git_status',
  'git_diff',
  'git_log',
  'git_commit',
  'git_checkout_file',
])
const TERMINAL_SESSION_TOOL_NAMES = new Set([
  'terminal_session_list',
  'terminal_session_open',
  'terminal_session_read_snapshot',
  'terminal_session_wait_for_output',
  'terminal_session_attach',
  'terminal_session_write',
  'terminal_session_resize',
  'terminal_session_signal',
  'terminal_session_close',
])
const DELEGATION_TOOL_NAMES = new Set([
  RAW_DELEGATION_TOOL_NAME,
  ...COMPACT_DELEGATION_TOOL_NAMES,
])
const LOCAL_SKILL_TOOL_NAMES = new Set([
  'list_curated_skills',
  'install_curated_skill',
])
const OPTIONAL_FILE_MUTATION_TOOL_NAMES = new Set([
  'apply_patch',
  'delete_file',
  'rename_file',
  'create_directory',
  'rollback_file',
  'apply_artifact_revision',
])

const BUDGETED_SURFACE_KINDS = new Set([
  'addom_native',
  'openai_hosted',
  'perplexity_search',
])

function normalizeLower(value = '') {
  return String(value || '').trim().toLowerCase()
}

function hasTool(tools = {}, toolName = '') {
  return Object.prototype.hasOwnProperty.call(tools, toolName)
}

function normalizeActivationRecords(input = []) {
  if (Array.isArray(input)) return input.filter(Boolean)
  if (!input || typeof input !== 'object') return []
  return Object.values(input).filter(Boolean)
}

function resolveCapabilityToolNamesById() {
  const out = new Map()
  for (const entry of buildBuiltInCapabilityEntries()) {
    const capabilityId = String(entry?.id || '').trim()
    if (!capabilityId) continue
    out.set(capabilityId, normalizeToolNames(entry.toolsAfterActivation || []))
  }
  return out
}

const CAPABILITY_TOOL_NAMES_BY_ID = resolveCapabilityToolNamesById()

function classifyBudgetToolFamily(toolName = '') {
  const name = normalizeLower(toolName)
  if (!name) return ''
  if (TERMINAL_SESSION_TOOL_NAMES.has(name)) return 'terminal_session'
  if (GIT_TOOL_NAMES.has(name)) return 'git'
  if (DELEGATION_TOOL_NAMES.has(name) || name === 'apply_artifact_revision' || name === 'read_artifact_revision') return 'delegation'
  if (LOCAL_SKILL_TOOL_NAMES.has(name)) return 'local_skill'
  if (name === 'browser_action') return 'browser'
  if (name === 'fetch_page') return 'web_fetch'
  if (name === 'run_command') return 'shell'
  if (OPTIONAL_FILE_MUTATION_TOOL_NAMES.has(name)) return 'file_mutation_extra'
  const identityFamily = normalizeLower(resolveToolIdentity(name).family)
  return identityFamily || 'other'
}

// Tools do not come and go with the user's wording, earlier tool prose or the chat mode.
// Runtime and provider gates have already selected what can be offered.
// Keep skill installation catalog-activated; it is unrelated to ordinary execution.
function resolveAllowedToolNames({ tools = {} } = {}) {
  // The plan workflow stays listed in every mode too; Execute refuses its plan-only tools per call.
  const stable = new Set([...DEFAULT_EXECUTE_TOOL_NAMES, ...PLAN_WORKFLOW_TOOL_NAMES])
  return new Set(Object.keys(normalizeToolMap(tools)).filter((name) => stable.has(name)))
}

// The same pruning in every chat mode, so a mode switch keeps the tool list.
function shouldApplyPromptBudgetPolicy(selection = {}) {
  return BUDGETED_SURFACE_KINDS.has(normalizeLower(selection?.toolSurfaceKind))
}

function removeToolsFromExecutionMap(toolExecutionMap = {}, removedToolNames = []) {
  const next = {
    ...(toolExecutionMap && typeof toolExecutionMap === 'object' ? toolExecutionMap : {}),
  }
  for (const toolName of removedToolNames) delete next[toolName]
  return next
}

export function applyProviderPromptBudgetToolSurface(selection = {}, {
  providerId = '',
  promptBudgetProfile = null,
  addomTools = {},
} = {}) {
  const source = selection && typeof selection === 'object'
    ? selection
    : {
        tools: normalizeToolMap(addomTools),
        removedAddomToolNames: [],
        excludedToolsWithReasons: [],
        toolExecutionMap: {},
      }
  const normalizedProviderId = normalizeLower(providerId || promptBudgetProfile?.providerId)
  if (!shouldApplyPromptBudgetPolicy(source)) return source

  const tools = normalizeToolMap(source.tools)
  const allowedToolNames = resolveAllowedToolNames({
    tools,
  })
  const addomToolNames = new Set(Object.keys(normalizeToolMap(addomTools)))
  const nextTools = {}
  const removedToolNames = []
  const hiddenFamilies = new Set()
  for (const [toolName, definition] of Object.entries(tools)) {
    // Provider-hosted tools are enabled one by one in settings and have no catalog activation path,
    // so pruning them would remove them for every turn.
    if (allowedToolNames.has(toolName) || !addomToolNames.has(toolName)) {
      nextTools[toolName] = definition
      continue
    }
    removedToolNames.push(toolName)
    const family = classifyBudgetToolFamily(toolName)
    if (family) hiddenFamilies.add(family)
  }

  const profileId = String(promptBudgetProfile?.id || '').trim()
  if (removedToolNames.length === 0) {
    return {
      ...source,
      toolSurfaceBudgetProvider: normalizedProviderId,
      toolSurfaceBudgetProfile: profileId,
      toolSurfaceBudgetPolicy: 'stable_execute',
      toolSurfaceVisibleCount: Object.keys(tools).length,
      toolSurfaceHiddenFamilies: [],
    }
  }

  return {
    ...source,
    tools: nextTools,
    removedAddomToolNames: normalizeToolNames([
      ...(source.removedAddomToolNames || []),
      ...removedToolNames.filter((toolName) => addomToolNames.has(toolName)),
    ]),
    excludedToolsWithReasons: [
      ...(Array.isArray(source.excludedToolsWithReasons) ? source.excludedToolsWithReasons : []),
      ...removedToolNames.map((toolName) => ({
        toolName,
        reason: 'excluded_due_to_catalog_first_prompt_budget',
      })),
    ],
    toolExecutionMap: removeToolsFromExecutionMap(source.toolExecutionMap, removedToolNames),
    toolSurfaceBudgetProvider: normalizedProviderId,
    toolSurfaceBudgetProfile: profileId,
    toolSurfaceBudgetPolicy: 'stable_execute',
    toolSurfaceVisibleCount: Object.keys(nextTools).length,
    toolSurfaceHiddenFamilies: [...hiddenFamilies].sort(),
  }
}

export function applyToolSurfaceActivation(selection = {}, {
  addomTools = {},
  toolSurfaceActivations = [],
} = {}) {
  const source = selection && typeof selection === 'object' ? selection : {}
  const addom = normalizeToolMap(addomTools)
  const tools = { ...normalizeToolMap(source.tools) }
  const nextExecutionMap = {
    ...(source.toolExecutionMap && typeof source.toolExecutionMap === 'object' ? source.toolExecutionMap : {}),
  }
  const removedToolNames = new Set(source.removedAddomToolNames || [])
  const excludedToolsWithReasons = [
    ...(Array.isArray(source.excludedToolsWithReasons) ? source.excludedToolsWithReasons : []),
  ]
  const consumedActivations = []
  const activatedCapabilityIds = new Set()
  const blockedCapabilityIds = new Set()

  for (const record of normalizeActivationRecords(toolSurfaceActivations)) {
    const consumed = consumePrimedToolSurfaceActivation(record)
    if (!consumed?.capabilityId) continue
    consumedActivations.push(consumed)
    const state = normalizeLower(consumed.state)
    if (state === TOOL_SURFACE_ACTIVATION_STATE.ACTIVE) activatedCapabilityIds.add(consumed.capabilityId)
    if (
      state === TOOL_SURFACE_ACTIVATION_STATE.BLOCKED
      || state === TOOL_SURFACE_ACTIVATION_STATE.UNAVAILABLE
    ) {
      activatedCapabilityIds.delete(consumed.capabilityId)
      blockedCapabilityIds.add(consumed.capabilityId)
    }
  }

  const activatedToolNames = []
  for (const capabilityId of activatedCapabilityIds) {
    for (const toolName of CAPABILITY_TOOL_NAMES_BY_ID.get(capabilityId) || []) {
      if (!hasTool(addom, toolName) || hasTool(tools, toolName)) continue
      tools[toolName] = addom[toolName]
      removedToolNames.delete(toolName)
      activatedToolNames.push(toolName)
      if (COMPACT_DELEGATION_TOOL_NAMES.includes(toolName) && hasTool(addom, RAW_DELEGATION_TOOL_NAME)) {
        nextExecutionMap[toolName] = RAW_DELEGATION_TOOL_NAME
      }
    }
  }

  const blockedToolNames = []
  for (const capabilityId of blockedCapabilityIds) {
    for (const toolName of CAPABILITY_TOOL_NAMES_BY_ID.get(capabilityId) || []) {
      if (!hasTool(tools, toolName)) continue
      delete tools[toolName]
      delete nextExecutionMap[toolName]
      blockedToolNames.push(toolName)
      if (hasTool(addom, toolName)) removedToolNames.add(toolName)
    }
  }

  if (activatedToolNames.length === 0 && blockedToolNames.length === 0 && consumedActivations.length === 0) {
    return source
  }

  if (blockedToolNames.length > 0) {
    for (const toolName of blockedToolNames) {
      excludedToolsWithReasons.push({
        toolName,
        reason: 'excluded_due_to_tool_surface_activation_status',
      })
    }
  }

  return {
    ...source,
    tools,
    toolExecutionMap: nextExecutionMap,
    removedAddomToolNames: normalizeToolNames([...removedToolNames]),
    excludedToolsWithReasons,
    toolSurfaceActivationRecords: consumedActivations,
    toolSurfaceActivatedCapabilities: [...activatedCapabilityIds].sort(),
    toolSurfaceBlockedCapabilities: [...blockedCapabilityIds].sort(),
    toolSurfaceActivationIncludedTools: normalizeToolNames(activatedToolNames),
    toolSurfaceVisibleCount: Object.keys(tools).length,
  }
}
