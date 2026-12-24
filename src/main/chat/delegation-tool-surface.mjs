export const RAW_DELEGATION_TOOL_NAME = 'delegate_to_agents'
export const COMPACT_DELEGATION_TOOL_NAME = 'delegate_tasks'
export const COMPACT_DELEGATION_TOOL_NAMES = Object.freeze([COMPACT_DELEGATION_TOOL_NAME])

function clean(value = '') {
  return String(value || '').trim()
}

export function isCompactDelegationToolName(toolName = '') {
  return clean(toolName) === COMPACT_DELEGATION_TOOL_NAME
}

export function isDelegationToolName(toolName = '') {
  const normalized = clean(toolName)
  return normalized === RAW_DELEGATION_TOOL_NAME || isCompactDelegationToolName(normalized)
}

export function hasVisibleDelegationTool(activeTools = {}) {
  const tools = activeTools && typeof activeTools === 'object' ? activeTools : {}
  return Object.keys(tools).some((toolName) => isDelegationToolName(toolName))
}

export function hasVisibleRawDelegationTool(activeTools = {}) {
  return Boolean(activeTools && typeof activeTools === 'object' && activeTools[RAW_DELEGATION_TOOL_NAME])
}
