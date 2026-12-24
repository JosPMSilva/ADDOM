import {
  resolveAdapterToolSurfaceKind,
  resolveAdapterToolSurfaceMode,
} from '../../common/api-clients/provider-model-adapters.mjs'
import {
  RAW_DELEGATION_TOOL_NAME,
  COMPACT_DELEGATION_TOOL_NAMES,
} from './delegation-tool-surface.mjs'
import {
  buildBaseSelection,
  normalizeAdapterProfile,
  normalizeToolMap,
  normalizeToolNames,
  omitToolsByName,
  removeVisibleTools,
} from './tool-surface-selection-helpers.mjs'
export { applyProviderPromptBudgetToolSurface } from './tool-surface-budget-policy.mjs'

const ADDOM_OVERLAPPING_COMMAND_TOOL_NAMES = new Set([
  'run_command',
])
const OPENAI_LOCAL_SKILL_TOOL_NAMES = new Set([
  'list_curated_skills',
  'install_curated_skill',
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

function applyReliabilityWeightedWriteGatingToSelection(
  selection,
  {
    reliabilityProfile = null,
    addomTools = {},
  } = {},
) {
  const source = selection && typeof selection === 'object' ? selection : buildBaseSelection({})
  const patchExposure = String(reliabilityProfile?.patchExposure || '').trim().toLowerCase()
  const tools = normalizeToolMap(source.tools)
  if (!tools.apply_patch) return source
  if (!['restricted', 'disabled'].includes(patchExposure)) return source
  const hasSaferWritePath = Boolean(tools.edit_file || tools.write_file)
  if (!hasSaferWritePath && patchExposure !== 'disabled') return source
  // Dedicated mutation tools preserve move/delete support without parsing user prose.
  if (!(tools.rename_file && tools.delete_file)) return source

  const nextTools = { ...tools }
  delete nextTools.apply_patch

  const addomToolNames = new Set(Object.keys(normalizeToolMap(addomTools)))
  const removedAddomToolNames = addomToolNames.has('apply_patch')
    ? normalizeToolNames([...(source.removedAddomToolNames || []), 'apply_patch'])
    : normalizeToolNames(source.removedAddomToolNames || [])

  return {
    ...source,
    tools: nextTools,
    removedAddomToolNames,
    excludedToolsWithReasons: [
      ...(Array.isArray(source.excludedToolsWithReasons) ? source.excludedToolsWithReasons : []),
      {
        toolName: 'apply_patch',
        reason: 'excluded_due_to_reliability_weighted_patch_gating',
      },
    ],
  }
}

function shouldExposeLocalSkillTools(adapterProfile = {}) {
  const profile = normalizeAdapterProfile(adapterProfile)
  const providerId = String(profile?.providerId || '').trim().toLowerCase()
  const toolSurfaceMode = resolveAdapterToolSurfaceMode(profile)
  if (toolSurfaceMode === 'addom_native') return true
  return providerId === 'openai'
    && toolSurfaceMode === 'openai_hosted'
}

function applyOpenAILocalSkillToolGating(selection = {}, {
  adapterProfile = {},
  addomTools = {},
} = {}) {
  const source = selection && typeof selection === 'object' ? selection : buildBaseSelection(addomTools)
  if (shouldExposeLocalSkillTools(adapterProfile)) {
    return source
  }
  return removeVisibleTools(source, {
    blockedToolNames: OPENAI_LOCAL_SKILL_TOOL_NAMES,
    addomTools,
    exclusionReason: 'excluded_due_to_local_skill_parity_gate',
  })
}

export function terminalSessionToolsListed(terminalSessionRuntimeHealth = null) {
  return String(terminalSessionRuntimeHealth?.status || '').trim().toLowerCase() !== 'disabled'
}

export function applyTerminalSessionRuntimeGating(selection = {}, {
  addomTools = {},
  terminalSessionRuntimeHealth = null,
} = {}) {
  const source = selection && typeof selection === 'object' ? selection : buildBaseSelection(addomTools)
  const runtime = terminalSessionRuntimeHealth && typeof terminalSessionRuntimeHealth === 'object'
    ? terminalSessionRuntimeHealth
    : null
  const status = String(runtime?.status || '').trim().toLowerCase()
  // Only configuration (platform, rollout, env switch) removes the tools. A failed probe keeps
  // them listed, so the list stays fixed, and the executor reports the unavailable runtime.
  if (!terminalSessionToolsListed(runtime)) {
    return removeVisibleTools(source, {
      blockedToolNames: TERMINAL_SESSION_TOOL_NAMES,
      addomTools,
      exclusionReason: `excluded_due_to_terminal_runtime_${status}`,
    })
  }
  return source
}

export function applyConservativeIntentNarrowing(selection = {}, {
  shadowIntent = null,
  addomTools = {},
} = {}) {
  const source = selection && typeof selection === 'object' ? selection : buildBaseSelection(addomTools)
  const confidence = String(shadowIntent?.confidence || '').trim().toLowerCase()
  const intent = String(shadowIntent?.intent || '').trim().toLowerCase()
  if (confidence !== 'medium' || !intent || intent === 'mixed') return source

  const policyByIntent = {
    exploration_only: [],
    targeted_edit: [],
    full_rewrite: [],
    command_execution: [],
    web_research: [],
    browser_interaction: [],
    delegation: [],
  }
  const blockedToolNames = new Set(policyByIntent[intent] || [])

  const preferredByIntent = {
    exploration_only: ['read_file', 'file_outline', 'grep_file', 'search_code', 'find_files', 'list_directory'],
    targeted_edit: ['read_file', 'file_outline', 'edit_file', 'write_file'],
    full_rewrite: ['read_file', 'file_outline', 'write_file'],
    command_execution: ['run_command'],
    web_research: ['fetch_page'],
    browser_interaction: ['browser_action'],
    delegation: [RAW_DELEGATION_TOOL_NAME, ...COMPACT_DELEGATION_TOOL_NAMES],
  }
  const preferredVisible = (preferredByIntent[intent] || []).some((toolName) => Object.prototype.hasOwnProperty.call(source.tools || {}, toolName))
  if (!preferredVisible) return source

  return removeVisibleTools(source, {
    blockedToolNames,
    addomTools,
    exclusionReason: `excluded_due_to_conservative_intent_narrowing_${intent}`,
  })
}

export function applyDelegationEntryPointCollapse(selection = {}, {
  addomTools = {},
} = {}) {
  const source = selection && typeof selection === 'object' ? selection : buildBaseSelection(addomTools)
  const tools = normalizeToolMap(source.tools)
  const addom = normalizeToolMap(addomTools)
  const rawVisible = Boolean(tools[RAW_DELEGATION_TOOL_NAME])
  const availableAliases = COMPACT_DELEGATION_TOOL_NAMES.filter((toolName) => Boolean(tools[toolName] && addom[toolName]))
  if (!rawVisible && availableAliases.length === 0) return source
  const nextTools = { ...tools }
  const nextExecutionMap = {
    ...(source.toolExecutionMap && typeof source.toolExecutionMap === 'object' ? source.toolExecutionMap : {}),
  }
  const excludedToolsWithReasons = [
    ...(Array.isArray(source.excludedToolsWithReasons) ? source.excludedToolsWithReasons : []),
  ]
  const removedToolNames = [...(source.removedAddomToolNames || [])]

  for (const toolName of availableAliases) {
    nextExecutionMap[toolName] = RAW_DELEGATION_TOOL_NAME
  }
  delete nextTools[RAW_DELEGATION_TOOL_NAME]
  if (Object.prototype.hasOwnProperty.call(addom, RAW_DELEGATION_TOOL_NAME)) {
    removedToolNames.push(RAW_DELEGATION_TOOL_NAME)
    excludedToolsWithReasons.push({
      toolName: RAW_DELEGATION_TOOL_NAME,
      reason: 'excluded_due_to_compact_delegation_entry_point',
    })
  }

  return {
    ...source,
    tools: nextTools,
    removedAddomToolNames: normalizeToolNames(removedToolNames),
    excludedToolsWithReasons,
    toolExecutionMap: nextExecutionMap,
  }
}

function resolveProviderShellAlias(providerTools = {}) {
  const provider = normalizeToolMap(providerTools)
  if (provider.shell) {
    return {
      visibleToolName: 'run_command',
      backendToolName: 'shell',
      definition: provider.shell,
      exclusionReason: 'excluded_due_to_provider_hosted_shell_alias',
    }
  }
  return null
}

function resolveOpenAISurface(addomTools = {}, providerTools = {}, toolSurfaceKind = 'openai_hosted') {
  const addom = normalizeToolMap(addomTools)
  const provider = normalizeToolMap(providerTools)
  const providerToolNames = Object.keys(provider)
  if (providerToolNames.length === 0) {
    return buildBaseSelection(addom)
  }

  const providerToolSet = new Set(providerToolNames.map((name) => String(name || '').trim().toLowerCase()))
  const hasLocalShell = providerToolSet.has('local_shell')
  const shellAlias = resolveProviderShellAlias(provider)

  let blockedToolNames = new Set()
  if (hasLocalShell) {
    for (const toolName of ADDOM_OVERLAPPING_COMMAND_TOOL_NAMES) {
      blockedToolNames.add(toolName)
    }
  } else if (shellAlias) {
    for (const toolName of ADDOM_OVERLAPPING_COMMAND_TOOL_NAMES) {
      blockedToolNames.add(toolName)
    }
  }

  const filteredAddom = omitToolsByName(addom, blockedToolNames)
  const normalizedProvider = { ...provider }
  const toolExecutionMap = {}
  if (shellAlias) {
    delete normalizedProvider[shellAlias.backendToolName]
    normalizedProvider[shellAlias.visibleToolName] = shellAlias.definition
    toolExecutionMap[shellAlias.visibleToolName] = shellAlias.backendToolName
  }
  const excludedToolsWithReasons = filteredAddom.removedToolNames.map((toolName) => ({
    toolName,
    reason: hasLocalShell && ADDOM_OVERLAPPING_COMMAND_TOOL_NAMES.has(toolName)
      ? 'excluded_due_to_openai_local_shell_overlap'
      : shellAlias && ADDOM_OVERLAPPING_COMMAND_TOOL_NAMES.has(toolName)
        ? shellAlias.exclusionReason
        : 'excluded_due_to_openai_local_runtime_overlap',
  }))
  return {
    tools: {
      ...filteredAddom.tools,
      ...normalizedProvider,
    },
    toolSurfaceKind,
    toolSurfaceComponents: [
      toolSurfaceKind,
    ],
    mixedToolSurfaceDetected: false,
    removedAddomToolNames: normalizeToolNames(filteredAddom.removedToolNames),
    excludedToolsWithReasons,
    toolExecutionMap,
  }
}

function resolveProviderOwnedRuntimeSurface(addomTools = {}, toolSurfaceKind = 'provider_owned_runtime') {
  const base = buildBaseSelection(addomTools)
  return {
    ...base,
    toolSurfaceKind,
    toolSurfaceComponents: [toolSurfaceKind],
    toolExecutionMap: {},
  }
}


export function resolveProviderToolSurface({
  adapterProfile = {},
  addomTools = {},
  providerTools = {},
} = {}) {
  const profile = normalizeAdapterProfile(adapterProfile)
  const providerToolNames = Object.keys(normalizeToolMap(providerTools))
  const surfaceMode = resolveAdapterToolSurfaceMode(profile)
  const toolSurfaceKind = resolveAdapterToolSurfaceKind(profile, providerToolNames)

  let selection = null
  if (surfaceMode === 'openai_hosted') {
    selection = resolveOpenAISurface(addomTools, providerTools, toolSurfaceKind)
  } else if (surfaceMode === 'provider_owned_runtime' && toolSurfaceKind !== 'addom_native') {
    selection = resolveProviderOwnedRuntimeSurface(addomTools, toolSurfaceKind)
  } else {
    selection = buildBaseSelection(addomTools)
  }
  return applyOpenAILocalSkillToolGating(selection, {
    adapterProfile: profile,
    addomTools,
  })
}

export function applyReliabilityWeightedWriteGating(selection, options = {}) {
  return applyReliabilityWeightedWriteGatingToSelection(selection, options)
}
