import { resolveToolIdentity } from '../tools/tool-identity-registry.mjs'

const RESEARCH_FAMILIES = new Set(['file_read', 'web_fetch', 'image_view'])
const READ_ONLY_GIT_TOOL_NAMES = new Set(['git_status', 'git_diff', 'git_log'])
const QUESTION_TOOL_NAMES = new Set(['question_user'])
// Showing the user a project image or PDF reads it only, in every mode.
const SHOW_FILE_TOOL_NAMES = new Set(['show_file'])
// The chart format is fixed text from ADDOM, and a chart is part of a reply in every mode.
const REPLY_GUIDE_TOOL_NAMES = new Set(['chart_guide', 'mockup_guide'])
const PLAN_READ_TOOL_NAMES = new Set(['plan_read'])
const PLAN_UPDATE_TOOL_NAMES = new Set(['plan_direction_update', 'plan_direction_finalize'])
const PLAN_DOCUMENT_TOOL_NAMES = new Set(['plan_document_write'])
const PLANNING_SKILL_TOOL_NAMES = new Set(['planning_skill_read'])
// A lasting rule the user states while planning is saved then, not only once Execute starts;
// otherwise it goes into the plan but into no instruction file. It writes only the user's
// instruction files, and its own approval rule still applies.
const PLAN_INSTRUCTION_TOOL_NAMES = new Set(['update_instructions'])
// Execute only: approves the plan under review when the user orders it implemented in chat (todo-tools.mjs).
const PLAN_IMPLEMENT_TOOL_NAMES = new Set(['plan_implement'])
// Leaving a plan changes only ADDOM's plan state, so every mode allows it. Deleting the dropped
// plan's files with delete_plan_id asks the user every time (tool-approval-rules.mjs).
const PLAN_DROP_TOOL_NAMES = new Set(['plan_drop'])
// The managed-plan workflow runs only in plan mode; Execute records progress with task_list_write,
// whose list Turn State shows on every request.
const PLAN_MODE_ONLY_TOOL_NAMES = new Set([
  'plan_read', 'plan_direction_update', 'plan_direction_finalize', 'plan_document_write', 'planning_skill_read',
])
// Every plan tool stays on the fixed list in all modes; the mode ceiling decides per call.
export const PLAN_WORKFLOW_TOOL_NAMES = Object.freeze([...new Set([
  ...PLAN_READ_TOOL_NAMES, ...PLAN_UPDATE_TOOL_NAMES, ...PLAN_DOCUMENT_TOOL_NAMES, ...PLANNING_SKILL_TOOL_NAMES, ...PLAN_IMPLEMENT_TOOL_NAMES,
  ...PLAN_DROP_TOOL_NAMES,
])])

export function isPlanModeOnlyTool(toolName = '') {
  return PLAN_MODE_ONLY_TOOL_NAMES.has(String(toolName || '').trim())
}

function normalizeMetadata(metadata = {}) {
  return metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {}
}

/**
 * Resolve the mode ceiling for one canonical tool identity. This policy is
 * deliberately independent of permission profiles: profiles refine Execute,
 * but cannot widen Thinking or Plan.
 */
export function resolveModeCapability(toolName = '', mode = 'execute', metadata = {}) {
  const normalizedMode = normalizeChatMode(mode)
  const details = normalizeMetadata(metadata)
  const identity = resolveToolIdentity(String(toolName || '').trim(), {
    backendToolNameOverride: String(details.backendToolName || '').trim(),
  })
  const canonicalToolName = String(identity?.canonicalToolName || toolName || '').trim()
  const visibleToolName = String(identity?.visibleToolName || toolName || '').trim()
  const family = String(identity?.family || '').trim().toLowerCase()
  const trustedReadOnly = details.trustedReadOnly === true
    || details?.mcp?.trustedReadOnly === true
    || details?.dynamic?.trustedReadOnly === true

  if (normalizedMode === 'execute') {
    if (PLAN_MODE_ONLY_TOOL_NAMES.has(canonicalToolName) || PLAN_MODE_ONLY_TOOL_NAMES.has(visibleToolName)) {
      return { allowed: false, reason: 'plan_workflow_plan_mode_only', identity }
    }
    return { allowed: true, reason: 'execute_permission_governed', identity }
  }
  if (QUESTION_TOOL_NAMES.has(canonicalToolName) || QUESTION_TOOL_NAMES.has(visibleToolName)) {
    return { allowed: true, reason: 'structured_question_allowed', identity }
  }
  if (SHOW_FILE_TOOL_NAMES.has(canonicalToolName) || SHOW_FILE_TOOL_NAMES.has(visibleToolName)) {
    return { allowed: true, reason: 'show_file_allowed', identity }
  }
  if (REPLY_GUIDE_TOOL_NAMES.has(canonicalToolName) || REPLY_GUIDE_TOOL_NAMES.has(visibleToolName)) {
    return { allowed: true, reason: 'reply_guide_allowed', identity }
  }
  if (PLAN_READ_TOOL_NAMES.has(canonicalToolName) || PLAN_READ_TOOL_NAMES.has(visibleToolName)) {
    return { allowed: true, reason: 'plan_read_allowed', identity }
  }
  if (PLAN_DROP_TOOL_NAMES.has(canonicalToolName) || PLAN_DROP_TOOL_NAMES.has(visibleToolName)) {
    return { allowed: true, reason: 'plan_exit_allowed', identity }
  }
  if (normalizedMode === 'plan' && (
    PLAN_UPDATE_TOOL_NAMES.has(canonicalToolName)
    || PLAN_UPDATE_TOOL_NAMES.has(visibleToolName)
    || PLAN_DOCUMENT_TOOL_NAMES.has(canonicalToolName)
    || PLAN_DOCUMENT_TOOL_NAMES.has(visibleToolName)
    || PLANNING_SKILL_TOOL_NAMES.has(canonicalToolName)
    || PLANNING_SKILL_TOOL_NAMES.has(visibleToolName)
    || PLAN_INSTRUCTION_TOOL_NAMES.has(canonicalToolName)
    || PLAN_INSTRUCTION_TOOL_NAMES.has(visibleToolName)
  )) {
    return { allowed: true, reason: 'plan_write_allowed', identity }
  }
  if (RESEARCH_FAMILIES.has(family)) {
    return { allowed: true, reason: 'research_allowed', identity }
  }
  if (canonicalToolName === 'list_background_commands') {
    return { allowed: true, reason: 'background_command_read_allowed', identity }
  }
  if (family === 'git' && READ_ONLY_GIT_TOOL_NAMES.has(canonicalToolName)) {
    return { allowed: true, reason: 'git_read_allowed', identity }
  }
  if (trustedReadOnly) {
    return { allowed: true, reason: 'trusted_read_only_tool_allowed', identity }
  }
  return { allowed: false, reason: 'mode_capability_denied', identity }
}

export function normalizeChatMode(mode) {
  if (mode === 'plan') return 'plan'
  if (mode === 'thinking') return 'thinking'
  return 'execute'
}

// The mode's tool ceiling in words, from the same sets resolveModeCapability
// applies, so the Turn State cannot name a tool the executor would refuse.
export function describeModeToolCeiling(mode = 'execute') {
  const normalizedMode = normalizeChatMode(mode)
  if (normalizedMode === 'execute') return ''
  const named = [...QUESTION_TOOL_NAMES, ...SHOW_FILE_TOOL_NAMES, ...REPLY_GUIDE_TOOL_NAMES, ...PLAN_READ_TOOL_NAMES,
    ...(normalizedMode === 'plan'
      ? [...PLAN_UPDATE_TOOL_NAMES, ...PLAN_DOCUMENT_TOOL_NAMES, ...PLANNING_SKILL_TOOL_NAMES, ...PLAN_INSTRUCTION_TOOL_NAMES]
      : []),
    ...PLAN_DROP_TOOL_NAMES, 'list_background_commands', ...READ_ONLY_GIT_TOOL_NAMES]
  return `Allowed tools: file read, web fetch and image view tools, trusted read-only MCP tools, ${named.join(', ')}. `
    + (normalizedMode === 'plan'
      ? 'Project files are read-only apart from instruction files: no edits, mutating commands or image generation.'
      : 'No file changes, plan updates, commands or image generation.')
}
