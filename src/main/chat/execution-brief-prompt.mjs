import { hasVisibleDelegationTool } from './delegation-tool-surface.mjs'
import { WEB_FIGURE_EVIDENCE_GUIDANCE } from '../moa/agent-output-contract.mjs'
import { listBuiltinSkills } from '../tools/builtin-skills.mjs'
import { formatSkillListingLines } from '../tools/discovered-skills.mjs'
import { listDeferredToolFamilies } from './deferred-tool-surface.mjs'
import {
  buildRecentTerminalSessionInsights,
  buildRecentExecutionBriefContextFromFacts,
  summarizeToolContextFacts,
} from './tool-context-facts.mjs'

const START_MARKER = '[ADDOM EXECUTION BRIEF]'
const END_MARKER = '[ADDOM EXECUTION BRIEF END]'
const DELEGATION_DISABLED_RULES = [
  'Agent delegation is off in Settings > Agents by the user\'s setting. A request to use agents does not override it.',
  'Do not start agents through shell commands, terminal sessions, provider APIs or any other route. Do not ask for command approval to bypass this setting.',
  'If the user requested agents, briefly explain that this setting prevented delegation and, if you did the work yourself, say so in the answer\'s language.',
  'Attribute your own reads and findings to yourself, never to agents that did not run.',
]

const EXECUTE_TOOL_ORDER = [
  'read_file',
  'file_outline',
  'grep_file',
  'search_code',
  'find_files',
  'list_directory',
  'write_file',
  'edit_file',
  'delete_file',
  'rename_file',
  'create_directory',
  'rollback_file',
  'git_status',
  'git_diff',
  'git_log',
  'git_commit',
  'git_checkout_file',
  'fetch_page',
  'browser_action',
  'run_command',
  'terminal_session_list',
  'terminal_session_open',
  'terminal_session_read_snapshot',
  'terminal_session_wait_for_output',
  'terminal_session_attach',
  'terminal_session_write',
  'terminal_session_resize',
  'terminal_session_signal',
  'terminal_session_close',
  'list_curated_skills',
  'install_curated_skill',
  'agent_catalog',
  'delegate_tasks',
  'wait_agents',
  'send_message',
  'interrupt_agent',
  'read_artifact_revision',
  'apply_artifact_revision',
]

// Terminal session tools: any of them brings the visible-session rules into the brief.
const TERMINAL_SESSION_TOOL_NAMES = [
  'terminal_session_list',
  'terminal_session_open',
  'terminal_session_read_snapshot',
  'terminal_session_wait_for_output',
  'terminal_session_write',
  'terminal_session_attach',
]
const FILE_CONTEXT_TOOL_NAMES = new Set([
  'read_file',
  'file_outline',
  'write_file',
  'edit_file',
  'apply_patch',
  'rename_file',
  'delete_file',
])

const FILE_WRITE_TOOL_NAMES = new Set([
  'write_file',
  'edit_file',
  'apply_patch',
  'rename_file',
  'delete_file',
  'create_directory',
  'rollback_file',
  'apply_artifact_revision',
])

function normalizeLower(value) {
  return String(value || '').trim().toLowerCase()
}

function formatToolCallingStatus(modelSupportsTools = true, modelCapabilities = null) {
  const source = String(modelCapabilities?.source || '').trim()
  const mode = String(modelCapabilities?.toolSupportMode || '').trim().toLowerCase()
  const supportsAnyToolSurface = modelCapabilities?.supportsAnyToolSurface === true
  if (modelSupportsTools !== false) {
    if (mode && mode !== 'local_tool_calls' && mode !== 'unknown') {
      return source ? `available (${mode}; ${source})` : `available (${mode})`
    }
    return 'available'
  }
  if (mode === 'provider_owned_runtime_only') {
    return source
      ? `provider-owned runtime only (${source})`
      : 'provider-owned runtime only'
  }
  if (supportsAnyToolSurface) {
    return source
      ? `non-local tool surface only (${source})`
      : 'non-local tool surface only'
  }
  return source ? `unavailable (${source})` : 'unavailable'
}

function orderedEnabledToolNames(activeTools = {}) {
  const source = activeTools && typeof activeTools === 'object' ? activeTools : {}
  const names = Object.keys(source).filter(Boolean)
  if (names.length === 0) return []
  const priority = new Map(EXECUTE_TOOL_ORDER.map((name, index) => [name, index]))
  return names.sort((left, right) => {
    const leftRank = priority.has(left) ? priority.get(left) : Number.MAX_SAFE_INTEGER
    const rightRank = priority.has(right) ? priority.get(right) : Number.MAX_SAFE_INTEGER
    if (leftRank !== rightRank) return leftRank - rightRank
    return left.localeCompare(right)
  })
}

function normalizeContentParts(message = {}) {
  if (Array.isArray(message?.content)) return message.content
  if (typeof message?.content === 'string' && message.content) {
    return [{ type: 'text', text: message.content }]
  }
  return []
}

function extractPathFromToolCall(part = {}) {
  const input = part?.input && typeof part.input === 'object' ? part.input : {}
  const candidate = String(
    input.path
    || input.old_path
    || input.new_path
    || input.target_path
    || input.file_path
    || '',
  ).trim()
  return candidate
}

function summarizeRecentContext(recentContext = null) {
  if (!recentContext || typeof recentContext !== 'object') return 'none'
  const segments = []
  const lastFilePath = String(recentContext.lastFilePath || '').trim()
  if (lastFilePath) segments.push(`last file=${lastFilePath}`)
  const lastFailedToolName = String(recentContext.lastFailedToolName || '').trim()
  if (lastFailedToolName) {
    const lastFailureClass = String(recentContext.lastFailureClass || '').trim()
    segments.push(lastFailureClass
      ? `recent failure=${lastFailedToolName} (${lastFailureClass})`
      : `recent failure=${lastFailedToolName}`)
  }
  const lastToolFamily = String(recentContext.lastToolFamily || '').trim()
  if (lastToolFamily && !segments.some((row) => row.startsWith('recent failure='))) {
    segments.push(`recent tool family=${lastToolFamily}`)
  }
  const lastTerminalSessionId = String(recentContext.lastTerminalSessionId || '').trim()
  if (lastTerminalSessionId) {
    const lastTerminalAction = String(recentContext.lastTerminalAction || '').trim()
    const lastTerminalCommand = String(recentContext.lastTerminalCommand || '').trim()
    const terminalSummary = [
      `recent terminal=${lastTerminalSessionId}`,
      lastTerminalAction ? `action=${lastTerminalAction}` : '',
      lastTerminalCommand ? `command=${lastTerminalCommand}` : '',
    ].filter(Boolean).join(' ')
    segments.push(terminalSummary)
  }
  return segments.length > 0 ? segments.join('; ') : 'none'
}

function summarizeRecentFactContext(toolContextFacts = []) {
  const summaries = summarizeToolContextFacts(toolContextFacts, { maxItems: 4 })
  return summaries.length > 0 ? summaries.join('; ') : 'none'
}

function summarizeVisibleTerminalSessions(visibleTerminalSessions = []) {
  const rows = Array.isArray(visibleTerminalSessions) ? visibleTerminalSessions : []
  if (rows.length <= 0) return 'none'
  return rows
    .slice(0, 6)
    .map((session) => {
      const sessionId = String(session?.sessionId || '').trim()
      if (!sessionId) return ''
      const cwd = String(session?.cwd || '').trim()
      // shellKind names the real shell; shell can be the launch choice "default".
      const shell = String(session?.shellKind || session?.shell || '').trim()
      const owner = String(session?.owner || session?.controlOwner || '').trim()
      const focusedSurface = String(session?.focusedSurface || '').trim()
      const access = String(session?.access || '').trim()
      const suggestedUse = String(session?.suggestedUse || '').trim()
      const outputSequence = Number(session?.outputSequence || 0) || 0
      const details = [
        cwd ? `cwd=${cwd}` : '',
        shell ? `shell=${shell}` : '',
        owner ? `owner=${owner}` : '',
        focusedSurface ? `surface=${focusedSurface}` : '',
        access ? `access=${access}` : '',
        outputSequence > 0 ? `next=${outputSequence}` : '',
        suggestedUse ? `use=${suggestedUse}` : '',
      ].filter(Boolean).join(', ')
      return details ? `${sessionId} (${details})` : sessionId
    })
    .filter(Boolean)
    .join('; ')
}

function summarizeRecentTerminalInsights(terminalInsights = {}) {
  const recentSessionId = String(terminalInsights?.recentSessionId || '').trim()
  if (!recentSessionId) return 'none'
  const parts = [recentSessionId]
  const recentAction = String(terminalInsights?.recentAction || '').trim()
  const recentCommandPreview = String(terminalInsights?.recentCommandPreview || '').trim()
  const recentOutputSequence = Number(terminalInsights?.recentOutputSequence || 0) || 0
  const reusableSessionId = String(terminalInsights?.reusableSessionId || '').trim()
  const loopRisk = String(terminalInsights?.loopRisk || '').trim()
  if (recentAction) parts.push(`action=${recentAction}`)
  if (recentCommandPreview) parts.push(`command=${recentCommandPreview}`)
  if (recentOutputSequence > 0) parts.push(`next=${recentOutputSequence}`)
  if (reusableSessionId) parts.push(`reusable=${reusableSessionId}`)
  if (loopRisk) parts.push(`loop_risk=${loopRisk}`)
  return parts.join(', ')
}

function inferWriteStrategy(activeTools = {}, recentContext = null) {
  const names = new Set(orderedEnabledToolNames(activeTools))
  const hasWriteFile = names.has('write_file')
  const hasEditFile = names.has('edit_file')
  const hasApplyPatch = names.has('apply_patch')
  const lastFailureClass = normalizeLower(recentContext?.lastFailureClass)
  if (![...names].some((name) => FILE_WRITE_TOOL_NAMES.has(name))) return 'read_only'
  // Only a patch-syntax failure changes the mechanism; an inspection refusal asks for a read and the same retry.
  if (lastFailureClass === 'malformed_patch_syntax') {
    return hasEditFile ? 'prefer_edit_file_or_write_file' : 'prefer_write_file'
  }
  if (hasEditFile && hasApplyPatch) return 'edit_file_or_apply_patch_preferred'
  if (hasApplyPatch) return 'apply_patch_preferred'
  if (hasEditFile) return 'edit_file_preferred'
  if (hasWriteFile) return 'full_rewrite_preferred'
  return 'mixed_file_mutation'
}

// The patch rules follow the resolved tool list; without apply_patch, name the tools that do its jobs.
function buildEditToolRules(activeTools = {}) {
  const names = new Set(orderedEnabledToolNames(activeTools))
  if (names.has('apply_patch')) {
    return [
      'Use edit_file for exact-text replacements and apply_patch for targeted diffs, multi-file edits, or file moves/deletes.',
      'When you use apply_patch, send one canonical patch string with "*** Begin Patch" ... "*** End Patch".',
      'Never invoke apply_patch inside run_command, bash, or PowerShell. apply_patch is a tool call, not a shell binary.',
    ]
  }
  const uses = [
    names.has('edit_file') && 'edit_file for exact-text replacements',
    names.has('rename_file') && 'rename_file to move a file',
    names.has('delete_file') && 'delete_file to remove one',
  ].filter(Boolean)
  if (uses.length === 0) return []
  const list = uses.length === 1 ? uses[0] : `${uses.slice(0, -1).join(', ')} and ${uses.at(-1)}`
  return [`Use ${list}.`]
}

function inferShellTarget(toolSurfaceKind = '', activeTools = {}) {
  if (!Object.prototype.hasOwnProperty.call(activeTools || {}, 'run_command')) return 'not_available'
  const normalizedToolSurfaceKind = normalizeLower(toolSurfaceKind)
  if (!normalizedToolSurfaceKind || normalizedToolSurfaceKind === 'none') return 'workspace_shell'
  if (normalizedToolSurfaceKind === 'addom_native') return 'addom_native'
  return normalizedToolSurfaceKind
}

function buildApprovalOutlook(permissionMode = 'ask', activeTools = {}) {
  const normalizedPermissionMode = normalizeLower(permissionMode) || 'ask'
  const hasRunCommand = Object.prototype.hasOwnProperty.call(activeTools || {}, 'run_command')
  if (normalizedPermissionMode === 'full_access') {
    return hasRunCommand
      ? 'file tools direct; shell commands run directly when policy allows; helpers run foreground commands in their own workspaces'
      : 'file and browser tools run directly when selected'
  }
  if (normalizedPermissionMode === 'autonomy') {
    return hasRunCommand
      ? 'file tools direct; shell commands may still elevate or be blocked by policy'
      : 'safe tool calls can proceed without interactive approval'
  }
  return hasRunCommand
    ? 'safe tool calls can proceed; shell and install-like commands may require approval'
    : 'safe tool calls can proceed; sensitive operations may require approval'
}

function buildVisibleToolFamilyMode(activeTools = {}) {
  const names = new Set(orderedEnabledToolNames(activeTools))
  const families = []
  const hasFileRead = ['read_file', 'file_outline', 'grep_file', 'search_code', 'find_files', 'list_directory']
    .some((name) => names.has(name))
  const hasFileWrite = [...FILE_WRITE_TOOL_NAMES].some((name) => names.has(name))
  if (hasFileRead || hasFileWrite) {
    families.push(hasFileWrite ? 'files(read/write)' : 'files(read-only)')
  }
  if (names.has('run_command')) families.push('shell')
  if (names.has('fetch_page') || names.has('browser_action')) {
    families.push(
      names.has('fetch_page') && names.has('browser_action')
        ? 'web(fetch+browser)'
        : (names.has('browser_action') ? 'web(browser)' : 'web(fetch)')
    )
  }
  if (names.has('list_curated_skills') || names.has('install_curated_skill')) families.push('skills')
  if (hasVisibleDelegationTool(activeTools)) families.push('delegation')
  if (families.length === 0) return 'none'
  return families.join(', ')
}

function formatEnabledToolsLine(activeTools = {}) {
  const enabled = orderedEnabledToolNames(activeTools)
  // OpenAI shows the model its own web search under another name, so a model told only "web_search"
  // looks for it with tool_search first.
  const shown = enabled.map(name => activeTools[name]?.id === 'openai.web_search'
    ? `${name} (your built-in web search under any name; never through tool_search or call_tool)` : name)
  return shown.length > 0 ? shown.join(', ') : 'none'
}

function formatCapabilityCatalogLine(activeTools = {}) {
  const tools = activeTools && typeof activeTools === 'object' ? activeTools : {}
  const canReadCatalog = Object.prototype.hasOwnProperty.call(tools, 'read_file')
  const canSearchCatalog = Object.prototype.hasOwnProperty.call(tools, 'search_code')
  if (!canReadCatalog && !canSearchCatalog) return 'unavailable'
  const actions = [
    canReadCatalog ? 'read addom://capabilities/index.md' : '',
    canSearchCatalog ? 'search addom://capabilities' : '',
  ].filter(Boolean).join(' or ')
  return `${actions} before assuming a hidden capability is unavailable`
}

function buildZeroToolResponseOnlyBrief(agentsEnabled) {
  return [
    START_MARKER,
    'This block is authoritative for this turn.',
    'Execution state: response_only',
    ...(agentsEnabled === false ? ['Delegation state: disabled_by_setting'] : []),
    'Turn rules:',
    ...(agentsEnabled === false ? DELEGATION_DISABLED_RULES.map(rule => `- ${rule}`) : []),
    '- Respond as a normal assistant for this turn.',
    '- Provide code, edits, or other concrete output inline when helpful.',
    '- If the turn requests a strict structured contract such as "output only JSON", a role card payload, a dispatch payload, or another in-app card payload, follow that contract exactly instead of switching to prose.',
    '- Never propose saving ad hoc files, registering JSON manually, or taking external setup steps when the turn is asking for an in-app structured payload.',
    '- Do not claim that you ran tools, changed files, executed commands, or verified results you did not actually verify.',
    '- Mention tool unavailability only when it is necessary to answer accurately.',
    '- Keep commentary brief and focus on the user\'s requested outcome.',
    END_MARKER,
  ].join('\n')
}

// The brief carries no chat mode: it is the same in execute, plan and thinking so a mode switch
// keeps the request head. The mode and its tool ceiling travel only in the Turn State block.
export function buildExecutionBriefPrompt({
  permissionMode = 'ask',
  toolSurfaceKind = '',
  activeTools = {},
  deferredTools = {},
  deferredToolLoading = 'fallback',
  modelSupportsTools = true,
  modelCapabilities = null,
  delegationAvailable = false,
  agentsEnabled = true,
  readyAgentRouteNames = [],
  recentContext = null,
  toolContextFacts = [],
  visibleTerminalSessions = [],
  discoveredSkills = [],
  skillListingBudgetChars = Infinity,
  asParts = false,
} = {}) {
  const normalizedPermissionMode = String(permissionMode || 'ask').trim().toLowerCase() || 'ask'
  const normalizedToolSurfaceKind = String(toolSurfaceKind || '').trim().toLowerCase() || 'none'
  const enabledToolsLine = formatEnabledToolsLine(activeTools)
  if (enabledToolsLine === 'none') {
    const prompt = buildZeroToolResponseOnlyBrief(agentsEnabled)
    return asParts ? { prompt, stable: prompt.replace(START_MARKER, '[ADDOM EXECUTION RULES]').replace(END_MARKER, '[ADDOM EXECUTION RULES END]'), fields: {} } : prompt
  }
  const hasDelegateTool = hasVisibleDelegationTool(activeTools)
  const canDelegate = agentsEnabled !== false && delegationAvailable && hasDelegateTool
  const hasFetchPageTool = Object.prototype.hasOwnProperty.call(activeTools || {}, 'fetch_page')
  const hasBrowserActionTool = Object.prototype.hasOwnProperty.call(activeTools || {}, 'browser_action')
  // Deferred tools are callable once tool_search loads them, so rules and skills that need them still apply.
  const availableTools = { ...(activeTools || {}), ...(deferredTools || {}) }
  const deferredToolFamilies = listDeferredToolFamilies(deferredTools)
  const hasTerminalSessionTools = TERMINAL_SESSION_TOOL_NAMES.some((name) => Object.prototype.hasOwnProperty.call(availableTools, name))
  const hasReadFileTool = Object.prototype.hasOwnProperty.call(activeTools || {}, 'read_file')
  const skillLines = hasReadFileTool ? formatSkillListingLines({ builtinSkills: listBuiltinSkills(availableTools),
    discoveredSkills, budgetChars: skillListingBudgetChars }) : []
  const writeStrategyHint = inferWriteStrategy(activeTools, recentContext)
  const shellTarget = inferShellTarget(normalizedToolSurfaceKind, activeTools)
  const approvalOutlook = buildApprovalOutlook(normalizedPermissionMode, activeTools)
  const visibleToolFamilyMode = buildVisibleToolFamilyMode(activeTools)
  const capabilityCatalogLine = formatCapabilityCatalogLine(activeTools)
  const factDerivedRecentContext = buildRecentExecutionBriefContextFromFacts(toolContextFacts)
  const effectiveRecentContext = (
    (
      factDerivedRecentContext.lastFilePath
      || factDerivedRecentContext.lastFailedToolName
      || factDerivedRecentContext.lastToolFamily
      || factDerivedRecentContext.lastTerminalSessionId
    )
      ? factDerivedRecentContext
      : recentContext
  )
  const recentContextLine = summarizeRecentContext(effectiveRecentContext)
  const recentFactContextLine = summarizeRecentFactContext(toolContextFacts)
  const recentTerminalInsights = buildRecentTerminalSessionInsights(toolContextFacts, { visibleTerminalSessions })
  const recentTerminalInsightsLine = summarizeRecentTerminalInsights(recentTerminalInsights)
  const visibleTerminalSessionsLine = summarizeVisibleTerminalSessions(visibleTerminalSessions)
  const reusableIsOtherSession = Boolean(recentTerminalInsights.reusableSessionId)
    && Boolean(recentTerminalInsights.recentSessionId)
    && recentTerminalInsights.reusableSessionId !== recentTerminalInsights.recentSessionId
  const reusableShellNote = recentTerminalInsights.reusableSessionShell ? ` (shell=${recentTerminalInsights.reusableSessionShell})` : ''
  const terminalTurnRules = [
          ...(reusableIsOtherSession
            ? [
                `Your last terminal ${recentTerminalInsights.recentSessionId} ${recentTerminalInsights.recentSessionOpen ? 'is not available for AI reuse' : 'is no longer open'}. ${recentTerminalInsights.reusableSessionId} is a different session${reusableShellNote}; write commands for its shell, not the earlier one.`,
              ]
            : recentTerminalInsights.reusableSessionId
              ? [
                  `Prefer reusing ${recentTerminalInsights.reusableSessionId}${reusableShellNote} when continuing the same interactive workflow instead of opening another terminal.`,
                ]
              : []),
          ...(recentTerminalInsights.reusableSessionId && !reusableIsOtherSession && recentTerminalInsights.recentOutputSequence > 0
            ? [
                `When you continue ${recentTerminalInsights.reusableSessionId}, prefer sinceSequence=${recentTerminalInsights.recentOutputSequence} on the next snapshot or wait call so you only inspect new output.`,
              ]
            : []),
          ...(recentTerminalInsights.loopRisk === 'wait_timeout_streak'
            ? [
                'Recent terminal waits timed out repeatedly without output progress. Do not loop on the same wait pattern again; either inspect a fresh snapshot, change the command, or surface the blocker.',
              ]
            : []),
          ...(recentTerminalInsights.loopRisk === 'repeated_write_no_output_progress'
            ? [
                'Recent terminal writes repeated without new output. Do not resend the same command blindly; inspect the session state first or choose a different recovery action.',
              ]
            : []),
  ]
  const turnRules = [
    ...(Object.prototype.hasOwnProperty.call(availableTools, 'file_outline')
      ? ['For large files or specific sections, prefer file_outline, targeted read_file (symbol, anchor_line, or start_line/end_line), and search_code with context_lines.']
      : []),
    'Use write_file for whole-file creation or replacement.',
    ...buildEditToolRules(activeTools),
    'Follow strict structured output contracts (such as output-only JSON or in-app card payloads) exactly when requested.',
    'If a required capability is missing or no tools are enabled, explain the limitation and stay advisory without claiming execution.',
    ...(agentsEnabled === false ? DELEGATION_DISABLED_RULES : canDelegate
      ? [
          'Honor explicit user requests to delegate when a bounded task can be formed; otherwise delegate only when parallel or independent specialist work materially helps, and keep trivial or tightly serial work local.',
          'Define agents with custom instructions (presets are optional). They run on your own model; set another ready model only when the user or the project instructions name it, and honor user-named roles.',
          'Check cheap agent findings yourself or report them as unverified; if you did work an agent was asked to do, say so.',
        ]
      : ['Agent delegation is unavailable this turn. If the user requests agents in any language, explain the limitation; do not silently substitute local execution or claim delegation.']),
    ...((hasFetchPageTool || hasBrowserActionTool) ? [WEB_FIGURE_EVIDENCE_GUIDANCE] : []),
    ...(hasBrowserActionTool
      ? [
          ...(canDelegate
            ? ['Helpers have no browser: keep interaction, cookie choices and screenshots for yourself, and when a helper reports a site as blocked, check it with browser_action instead of delegating another fetch-only agent.']
            : []),
          'Before showing a screenshot, inspect it and verify that the requested detail is visible. Dismiss obstructing country dialogs and reject non-essential cookies where controls allow; if an overlay still hides the detail, say so.',
        ]
      : []),
    ...(hasTerminalSessionTools
      ? [
          'The execution brief may list visible terminal sessions for the active thread.',
          'If a listed terminal says access=locked_by_user, acknowledge it exists without claiming read or write access until the user hands it back. To the user it is "your terminal": never show them its id or this status.',
          'If a listed terminal says access=ai_reusable, reuse that sessionId directly instead of opening another terminal.',
          ...terminalTurnRules,
        ]
      : []),
  ]

  const prompt = [
    START_MARKER,
    'This block is authoritative for this turn.',
    `Permission mode: ${normalizedPermissionMode}`,
    `Tool surface: ${normalizedToolSurfaceKind}`,
    `Tool calling: ${formatToolCallingStatus(modelSupportsTools, modelCapabilities)}`,
    // Same in every mode: the list is fixed, the Turn State carries the mode and the executor refuses per call.
    'Execution state: the newest ADDOM Turn State sets the mode; plan and thinking refuse writes, commands, terminals and agents per call.',
    ...(agentsEnabled === false ? ['Delegation state: disabled_by_setting'] : []),
    `Enabled tools: ${enabledToolsLine}`,
    ...(canDelegate && readyAgentRouteNames.length
      ? [`Ready agent routes: ${readyAgentRouteNames.slice(0, 24).join('; ')}${readyAgentRouteNames.length > 24 ? '; more in agent_catalog' : ''}`] : []),
    `Capability catalog: ${capabilityCatalogLine}`,
    ...(skillLines.length
      ? ['Skills: before work a skill covers, read its file with read_file; read it again if its text is no longer in this conversation. /name in a user message names a listed skill: read its file first and follow it.', ...skillLines]
      : []),
    ...(deferredToolFamilies.length
      ? [deferredToolLoading === 'anthropic_native' || deferredToolLoading === 'openai_native'
          ? 'Deferred tools: load definitions with tool_search, then call them directly by name.'
          : 'Deferred tools: load definitions with tool_search, then run them with call_tool.',
          ...deferredToolFamilies.map((family) => `- ${family.title}: ${family.tools.join(', ')}${family.note ? ` (${family.note})` : ''}`)]
      : []),
    ...(Object.prototype.hasOwnProperty.call(availableTools, 'chart_guide')
      ? ['Charts: when asked to show, chart, plot or visualize figures, including headline KPIs, and no file or app is named, answer in this chat: call chart_guide first and create or edit no files. Never use text bars.']
      : []),
    ...(Object.prototype.hasOwnProperty.call(availableTools, 'mockup_guide')
      ? ['Mockups: when asked to mock up, sketch or preview a design, component or page, and not to build it in the project, answer in this chat: call mockup_guide first and create or edit no files, except pictures or fonts the mockup needs.']
      : []),
    `Write strategy: ${writeStrategyHint}`,
    `Shell target: ${shellTarget}`,
    `Approval outlook: ${approvalOutlook}`,
    `Visible tool families: ${visibleToolFamilyMode}`,
    `Recent context: ${recentContextLine}`,
    `Recent fact context: ${recentFactContextLine}`,
    `Recent terminal context: ${recentTerminalInsightsLine}`,
    `Visible terminal sessions: ${visibleTerminalSessionsLine}`,
    'Turn rules:',
    ...turnRules.map((rule) => `- ${rule}`),
    END_MARKER,
  ].join('\n')
  if (!asParts) return prompt
  // Only live host/permission/terminal state rides with the turn; redundant recaps of prior tool calls stay out of turn openers.
  const fields = { permissionMode: normalizedPermissionMode, approvalOutlook,
    recentTerminals: recentTerminalInsightsLine,
    visibleTerminals: visibleTerminalSessionsLine, terminalGuidance: terminalTurnRules }
  const dynamicLines = new Set([`Permission mode: ${normalizedPermissionMode}`, `Approval outlook: ${approvalOutlook}`,
    `Write strategy: ${writeStrategyHint}`, `Recent context: ${recentContextLine}`,
    `Recent fact context: ${recentFactContextLine}`, `Recent terminal context: ${recentTerminalInsightsLine}`,
    `Visible terminal sessions: ${visibleTerminalSessionsLine}`, ...terminalTurnRules.map(rule => `- ${rule}`)])
  const rules = prompt.split('\n').filter(line => !dynamicLines.has(line)).join('\n')
  const stable = rules.replace(START_MARKER, '[ADDOM EXECUTION RULES]').replace(END_MARKER, '[ADDOM EXECUTION RULES END]')
    .replace('This block is authoritative for this turn.', 'These execution rules apply until the configuration changes.')
  return { prompt, stable, fields }

}

export function buildRecentExecutionBriefContext(history = []) {
  const messages = Array.isArray(history) ? history : []
  let lastFilePath = ''
  let lastFailedToolName = ''
  let lastFailureClass = ''
  let lastToolFamily = ''

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const parts = normalizeContentParts(messages[index])
    for (let partIndex = parts.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = parts[partIndex]
      const partType = normalizeLower(part?.type)
      if (!lastFilePath && partType === 'tool-call' && FILE_CONTEXT_TOOL_NAMES.has(normalizeLower(part?.toolName))) {
        const path = extractPathFromToolCall(part)
        if (path) lastFilePath = path
      }
      if (partType === 'tool-result') {
        const toolName = String(part?.toolName || '').trim()
        if (!lastToolFamily && toolName) lastToolFamily = toolName
        const typedFailureClass = String(part?.failureClass || '').trim()
        const typedIsError = part?.isError === true
        if (!lastFailedToolName && (typedFailureClass || typedIsError)) {
          lastFailedToolName = toolName
          if (typedFailureClass) lastFailureClass = typedFailureClass
        }
      }
      if (lastFilePath && lastFailedToolName && lastToolFamily) {
        return { lastFilePath, lastFailedToolName, lastFailureClass, lastToolFamily }
      }
    }
  }

  return { lastFilePath, lastFailedToolName, lastFailureClass, lastToolFamily }
}

export function upsertExecutionBriefPrompt(systemPrompt = '', executionBriefPrompt = '') {
  const content = String(systemPrompt ?? '')
  const block = String(executionBriefPrompt ?? '').trim()
  const escapedStart = START_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const escapedEnd = END_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Only a block on its own lines: the base prompt names the brief in prose.
  const pattern = new RegExp(`(?:^|\\n)${escapedStart}\\n[\\s\\S]*?\\n${escapedEnd}(?=\\n|$)\\n?`, 'g')
  const stripped = content.replace(pattern, '\n\n').replace(/\n{3,}/g, '\n\n').trim()
  if (!block) return stripped
  return stripped ? `${stripped}\n\n${block}` : block
}
