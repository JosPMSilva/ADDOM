import fs from 'node:fs'
import path from 'node:path'
import { toAISDKTools } from '../tools/tool-definitions.mjs'
import { renderLocalTimeLine } from '../chat/local-time-line.mjs'
import { markHostInstructions } from '../chat/host-context-rows.mjs'
import { buildAgentOutputContractHint, resolveAgentOutputContractType, WEB_FIGURE_EVIDENCE_GUIDANCE } from './agent-output-contract.mjs'

// True when folderPath does not exist on disk (synthetic tests) or lies inside a Git repo.
export function hasGitRepository(folderPath = '') {
  const raw = String(folderPath || '').trim()
  if (!raw) return true
  try {
    let current = path.resolve(raw)
    if (!fs.existsSync(current)) return true
    for (let depth = 0; depth < 32; depth += 1) {
      if (fs.existsSync(path.join(current, '.git'))) return true
      const parent = path.dirname(current)
      if (parent === current) break
      current = parent
    }
    return false
  } catch {
    return true
  }
}

export function agentRateLimitRetryDelay(attempt, retryAfterSeconds) {
  const delayMs = Math.max(attempt * 2000, Number(retryAfterSeconds || 0) * 1000)
  if (delayMs > 30_000) return null
  return delayMs
}

function requestsJsonOutput(value = '', formatHint = false) {
  return String(value).split(/[.!;\n]/).some(clause => /\bjson\b/i.test(clause)
    && !/\b(?:not|never|without|no|não|nao|sem)\b[^;]*\bjson\b/i.test(clause)
    && (formatHint || /\b(?:return|respond|output|format|produce)\b[^.\n]{0,100}\bjson\b/i.test(clause)))
}

// A follow-up answers in prose unless its expected format asks for JSON.
export function followupOutputPresentation(expectedOutputFormat = '') {
  return requestsJsonOutput(expectedOutputFormat, true) ? 'structured' : 'natural'
}

export function isNaturalAgentOutput(task = {}, role = {}) {
  return String(task?.outputPresentation || task?.output_presentation || '').trim().toLowerCase() === 'natural'
    || (role?.agentDefinition?.kind === 'ad_hoc' && !requestsJsonOutput(task?.expected_output_format, true)
      && !requestsJsonOutput(`${task?.instruction || ''}\n${role?.systemPrompt || ''}`))
}

export function normalizeOpenAIExecutionAuthSnapshot(snapshot = null) {
  if (!snapshot || typeof snapshot !== 'object') return null
  const authMethod = String(snapshot.authMethod || 'api_key').trim().toLowerCase() === 'chatgpt_plan'
    ? 'chatgpt_plan'
    : 'api_key'
  return {
    ok: snapshot.ok === true,
    authMethod,
    apiKey: String(snapshot.apiKey || '').trim(),
    blockedReason: String(snapshot.blockedReason || '').trim(),
    blockedMessage: String(snapshot.blockedMessage || '').trim(),
    canonicalErrorClass: String(snapshot.canonicalErrorClass || '').trim(),
    userFacingBlockedReason: String(snapshot.userFacingBlockedReason || '').trim(),
    userFacingBlockedMessage: String(snapshot.userFacingBlockedMessage || '').trim(),
    availability: snapshot.availability && typeof snapshot.availability === 'object'
      ? { ...snapshot.availability }
      : null,
    sessionSummary: snapshot.sessionSummary && typeof snapshot.sessionSummary === 'object'
      ? { ...snapshot.sessionSummary }
      : null,
    activeLogin: snapshot.activeLogin && typeof snapshot.activeLogin === 'object'
      ? { ...snapshot.activeLogin }
      : null,
  }
}

// Helpers get the root chat's read and recall tools and its task list, never the managed plan: the
// plan is the user's reviewed contract and belongs to the root chat.
export function buildAgentTools(canWriteFiles = false, additionalTools = {}, { canFetchPages = false, taskList = true, canRunCommands = false } = {}) {
  const all = toAISDKTools('ask', false, { foregroundCommandsOnly: true })
  const tools = {
    read_file: all.read_file,
    file_outline: all.file_outline,
    read_tool_result: all.read_tool_result,
    read_source: all.read_source,
    search_conversation: all.search_conversation,
    grep_file: all.grep_file,
    find_files: all.find_files,
    git_status: all.git_status,
    git_diff: all.git_diff,
    git_log: all.git_log,
    list_directory: all.list_directory,
    search_code: all.search_code,
  }
  if (taskList && all.task_list_write) tools.task_list_write = all.task_list_write
  if (canFetchPages && all.fetch_page) {
    tools.fetch_page = all.fetch_page
  }
  // Helpers and subagents in Full access run foreground commands in their own workspace (helper-command-gate.mjs).
  if (canRunCommands && all.run_command) tools.run_command = all.run_command
  if (canWriteFiles && all.edit_file) tools.edit_file = all.edit_file
  if (canWriteFiles && all.write_file) {
    tools.write_file = all.write_file
  }
  if (canWriteFiles && all.apply_patch) {
    tools.apply_patch = all.apply_patch
  }
  if (canWriteFiles && all.create_directory) {
    tools.create_directory = all.create_directory
  }
  return { ...tools, ...additionalTools }
}

function normalizeToolNameList(toolNames = [], fallback = []) {
  const source = Array.isArray(toolNames) && toolNames.length > 0 ? toolNames : fallback
  const seen = new Set()
  const out = []
  for (const value of source) {
    const normalized = String(value || '').trim()
    if (!normalized) continue
    const key = normalized.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(normalized)
  }
  return out
}

export function buildAgentMessages(task, role, { canWriteFiles = false, toolNames = null, agentIdentity = null, isGitRepo = true } = {}) {
  const fallbackTools = canWriteFiles
    ? ['read_file', 'file_outline', 'read_tool_result', 'read_source', 'search_conversation', 'grep_file', 'find_files', 'git_status', 'git_diff', 'git_log', 'list_directory', 'search_code', 'edit_file', 'apply_patch', 'create_directory', 'write_file']
    : ['read_file', 'file_outline', 'read_tool_result', 'read_source', 'search_conversation', 'grep_file', 'find_files', 'git_status', 'git_diff', 'git_log', 'list_directory', 'search_code']
  const resolvedToolNames = Array.isArray(toolNames)
    ? normalizeToolNameList(toolNames, [])
    : normalizeToolNameList([], fallbackTools)
  const toolList = resolvedToolNames.length > 0 ? resolvedToolNames.join(', ') : 'none'
  const hasWriteTool = resolvedToolNames.includes('write_file')
    || resolvedToolNames.includes('edit_file')
    || resolvedToolNames.includes('apply_patch')
  const hasShellTool = resolvedToolNames.includes('run_command')
    || resolvedToolNames.includes('shell')
    || resolvedToolNames.includes('local_shell')
  const outputContractType = resolveAgentOutputContractType(task)
  const naturalOutput = isNaturalAgentOutput(task, role)
  const outputInstruction = naturalOutput
    ? [
        'Write a normal user-facing Markdown final response, not JSON or an internal transport payload.',
        'Lead with the outcome. Include only the evidence, file references, changes, or limitations needed to make the result useful.',
        WEB_FIGURE_EVIDENCE_GUIDANCE,
        'Do not narrate that you are about to answer, and do not expose orchestration metadata.',
      ].join('\n')
    : buildAgentOutputContractHint(task)
  const agentSystemPrompt = [
    `You are a specialized background agent AI. Your role: ${role.name}.`,
    role.systemPrompt ? role.systemPrompt : '',
    `You have tool access to: ${toolList}.`,
    isGitRepo === false ? 'This project folder is not a Git repository.' : '',
    resolvedToolNames.includes('edit_file') ? 'Use edit_file for a unique exact replacement after reading the file. Its changes are staged suggestions, not applied to the project.' : '',
    resolvedToolNames.includes('apply_patch')
      ? [
          'If you use apply_patch, your file changes are staged suggestions only (not directly applied to disk), including create, update, move, and delete operations.',
          'To move or rename a file use apply_patch, not write_file: "*** Begin Patch\\n*** Update File: old/path\\n*** Move to: new/path\\n*** End Patch" (add @@ hunks only to change its content too).',
          'To delete a file: "*** Begin Patch\\n*** Delete File: path\\n*** End Patch". Never empty or overwrite a file to imitate a move or delete.',
        ].join('\n')
      : hasWriteTool
        ? 'If you use write_file, your writes are staged suggestions only (not directly applied to disk).'
        // Read-only: no file tools, and the shell is not a way around them.
        : hasShellTool
          ? 'You are read-only: do not create, change, move or delete any file, and never use a command to do so (no scripts, redirects, formatters, code generators or installs that write). Use commands only to read and check. Describe any change you would make so the main chat can apply it.'
          : 'You are read-only: do not create, change, move or delete any file. Describe any change you would make so the main chat can apply it.',
    resolvedToolNames.includes('fetch_page')
      ? 'fetch_page reads public web pages. Each fetch is checked under the permission mode of the parent chat, so it may run directly or ask the user. If a fetch is denied, do not retry it. If a site blocks you or fetches are throttled, tell your parent what you could not check; never start another agent to get around it.'
      : '',
    resolvedToolNames.includes('send_message')
      ? 'Collaboration tools take agent_id values from your turn prompt, spawn_agent and list_agents, not display names.'
      : '',
    resolvedToolNames.includes('run_command')
      ? hasWriteTool
        ? 'In Full access, run_command runs in the foreground in your own workspace, where your reads and staged edits are, so a check tests your edits. A command that needs approval is refused, never asked; report it for the main chat. Keep commands scoped to the assigned task.'
        : 'In Full access, run_command runs in the foreground in your workspace. A command that needs approval is refused, never asked; report it for the main chat. Keep commands scoped to the assigned task.'
      : hasShellTool
      ? 'If a shell tool is listed, keep commands tightly scoped to the assigned task and workspace guardrails.'
      : 'You do NOT run commands unless a listed tool explicitly allows it.',
  ].filter(Boolean).join('\n')

  // System message 0 and the tool list form the cached prefix of every turn of a helper
  // conversation, so they hold only what stays the same for its whole life. What a task asks for
  // (answer language, output form) changes from one task to the next and goes in that task's
  // user message, with the per-attempt agent_id/parentNodeId.
  const taskRules = [
    task?.response_language
      ? `Write your final answer in ${task.response_language}, the language the user writes in, even when this task is written in another language. Keep code, file paths, commands and quoted sources as they are. Do not use the operating system locale for your output language.`
      : 'Always respond in the same language as the task instruction. If the task is in English, respond in English. Do not use the operating system locale for your output language.',
    outputInstruction,
    naturalOutput ? '' : `Resolved output contract: ${outputContractType}.`,
    `Output format required: ${task.expected_output_format}`,
  ].filter(Boolean).join('\n')
  const selfId = agentIdentity?.shortId || agentIdentity?.nodeId
  const parentId = agentIdentity?.parentShortId || agentIdentity?.parentNodeId
  const identityLine = resolvedToolNames.includes('send_message') && selfId
    ? `Your agent_id is ${selfId}${parentId ? ` and your parent's is ${parentId}` : ''}. Collaboration tools take agent_id values from here, spawn_agent and list_agents, not display names.`
    : ''

  const agentUserPrompt = [
    ...(identityLine ? [identityLine, ''] : []),
    renderLocalTimeLine(),
    '',
    `Task: ${task.instruction}`,
    '',
    'Context provided:',
    task.injected_context,
    '',
    taskRules,
  ].join('\n')

  return [
    markHostInstructions({ role: 'system', content: agentSystemPrompt }),
    { role: 'user', content: agentUserPrompt },
  ]
}

export function truncateOutput(text, maxChars) {
  const source = String(text ?? '')
  if (source.length <= maxChars) {
    return { output: source, truncated: false, originalChars: source.length }
  }
  return {
    output: `${source.slice(0, maxChars)}\n... [truncated]`,
    truncated: true,
    originalChars: source.length,
  }
}

export function sleep(ms, signal = null) {
  if (signal?.aborted) return Promise.resolve()
  return new Promise(resolve => {
    const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', finish); resolve() }
    const timer = setTimeout(finish, ms)
    signal?.addEventListener('abort', finish, { once: true })
  })
}
