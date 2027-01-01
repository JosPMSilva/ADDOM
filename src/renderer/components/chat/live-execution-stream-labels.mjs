import i18n from '../../i18n/init.mjs'
import { resolveToolDisplayPath } from '../../../common/chat/tool-identity.mjs'

const ACTIVE_STATES = new Set(['queued', 'active', 'running', 'pending'])
const SUCCESS_STATES = new Set(['succeeded', 'done', 'completed', 'success'])
const FAILED_STATES = new Set(['failed', 'error'])
const CANCELLED_STATES = new Set(['cancelled', 'canceled'])
const INTERRUPTED_STATE = 'interrupted'
const GIT_OPERATION_LABELS = Object.freeze({ git_status: ['gitStatus', 'Git status'], git_diff: ['gitDiff', 'Git diff'], git_log: ['gitLog', 'Git history'] })
/** Operations named by their own verb, so they never read as a generic "Ran tool" or "Edited file". */
const OPERATION_VERBS = Object.freeze({
  file_save_attachment: { active: 'Saving attachment', completed: 'Saved attachment', failed: 'Failed to save attachment' },
  file_rename: { active: 'Renaming', completed: 'Renamed', failed: 'Failed to rename' },
  file_rollback: { active: 'Rolling back', completed: 'Rolled back', failed: 'Failed to roll back' },
  file_show: { active: 'Showing', completed: 'Showed', failed: 'Failed to show' },
  image_generate: { active: 'Generating an image', completed: 'Generated an image', failed: 'Image generation failed' },
  agent_start: { active: 'Starting an agent', completed: 'Started an agent', failed: 'Agent did not start' },
  agent_wait: { active: 'Waiting for an agent', completed: 'Waited for an agent', failed: 'Waiting for an agent failed' },
  agent_message: { active: 'Sending a message to an agent', completed: 'Sent a message to an agent', failed: 'Message to an agent failed' },
  agent_message_received: { active: 'Receiving a message from an agent', completed: 'Received a message from an agent', failed: 'Message from an agent failed' },
  agent_stop: { active: 'Stopping an agent', completed: 'Stopped an agent', failed: 'Could not stop agent' },
  agent_change: { active: 'Applying an agent’s change', completed: 'Applied an agent’s change', failed: 'Could not apply an agent’s change' },
  agent_list: { active: 'Checking on agents', completed: 'Checked on agents', failed: 'Could not check on agents' },
  agent_catalog: { active: 'Checking available agents', completed: 'Checked available agents', failed: 'Could not check available agents' },
  git_commit: { active: 'Committing', completed: 'Committed', failed: 'Commit failed' },
  git_restore: { active: 'Restoring', completed: 'Restored', failed: 'Failed to restore' },
})

/** Pictures and recordings the app names by the time they were made; the row says what they are. */
const MADE_FILE = /(?:^|[\\/_])(screenshot|print|recording)-\d{10,}(?:-[0-9a-f]{8})?\.[a-z0-9]{2,5}$/i
const MADE_FILE_LABELS = Object.freeze({
  screenshot: { active: 'Showing a screenshot', completed: 'Showed a screenshot', failed: 'Failed to show a screenshot' },
  print: { active: 'Showing the printed page', completed: 'Showed the printed page', failed: 'Failed to show the printed page' },
  recording: { active: 'Showing a recording', completed: 'Showed a recording', failed: 'Failed to show a recording' },
})

function madeFileKind(value) {
  return MADE_FILE.exec(normalizeIdentity(value))?.[1].toLowerCase()
}

/** The same steps when the run recorded which agent they acted on ("Started Autodoc scout"). */
const NAMED_AGENT_VERBS = Object.freeze({
  agent_start: { active: 'Starting {{name}}', completed: 'Started {{name}}', failed: '{{name}} did not start' },
  agent_wait: { active: 'Waiting for {{name}}', completed: 'Waited for {{name}}', failed: 'Waiting for {{name}} failed' },
  agent_message: { active: 'Sending a message to {{name}}', completed: 'Sent a message to {{name}}', failed: 'Message to {{name}} failed' },
  agent_message_received: { active: 'Receiving a message from {{name}}', completed: 'Received a message from {{name}}', failed: 'Message from {{name}} failed' },
  agent_stop: { active: 'Stopping {{name}}', completed: 'Stopped {{name}}', failed: 'Could not stop {{name}}' },
})

const VERBS_BY_TOOL_KIND = Object.freeze({
  command: { active: 'Running', completed: 'Ran', failed: 'Failed' },
  file_read: { active: 'Reading', completed: 'Read', failed: 'Failed to read' },
  file_outline: { active: 'Outlining', completed: 'Outlined', failed: 'Failed to outline' },
  file_list: { active: 'Listing', completed: 'Listed', failed: 'Failed to list' },
  file_write: { active: 'Writing', completed: 'Wrote', failed: 'Failed to write' },
  folder_create: { active: 'Creating folder', completed: 'Created folder', failed: 'Failed to create folder' },
  file_edit: { active: 'Editing', completed: 'Edited', failed: 'Failed to edit' },
  file_delete: { active: 'Deleting', completed: 'Deleted', failed: 'Failed to delete' },
  search: { active: 'Searching', completed: 'Searched', failed: 'Search failed' },
  conversation_search: { active: 'Searching earlier conversation for', completed: 'Searched earlier conversation for', failed: 'Conversation search failed' },
  conversation_read: { active: 'Reopening an earlier source', completed: 'Reopened an earlier source', failed: 'Failed to reopen an earlier source' },
  tool_lookup: { active: 'Looking up tools', completed: 'Looked up tools', failed: 'Tool lookup failed' },
  guide_read: { active: 'Reading a design guide', completed: 'Read a design guide', failed: 'Failed to read the design guide' },
  automation_read: { active: 'Checking automations', completed: 'Checked automations', failed: 'Could not check automations' },
  automation_change: { active: 'Updating an automation', completed: 'Updated an automation', failed: 'Automation was not updated' },
  command_check: { active: 'Checking background commands', completed: 'Checked background commands', failed: 'Failed to check background commands' },
  saved_output_read: { active: 'Reading saved output', completed: 'Read saved output', failed: 'Failed to read saved output' },
  plan: { active: 'Updating plan', completed: 'Updated plan', failed: 'Plan update failed' },
  plan_read: { active: 'Reading plan', completed: 'Read plan', failed: 'Failed to read plan' },
  question: { active: 'Asking for your input', completed: 'Asked for your input', failed: 'Could not ask for your input' },
  task_list: { active: 'Updating task list', completed: 'Updated task list', failed: 'Task list update failed' },
  web_search: { active: 'Searching the web for', completed: 'Searched the web for', failed: 'Web search failed' },
  web: { active: 'Fetching', completed: 'Fetched', failed: 'Fetch failed' },
  browser: { active: 'Using browser', completed: 'Used browser', failed: 'Browser action failed' },
  agent: { active: 'Running agent', completed: 'Ran agent', failed: 'Agent failed' },
  tool: { active: 'Running tool', completed: 'Ran tool', failed: 'Tool failed' },
})

const FALLBACK_BY_TOOL_KIND = Object.freeze({
  command: { active: 'Running command', completed: 'Ran command', failed: 'Command failed' },
  file_read: { active: 'Reading file', completed: 'Read file', failed: 'Failed to read file' },
  file_outline: { active: 'Outlining file', completed: 'Outlined file', failed: 'Failed to outline file' },
  file_list: { active: 'Listing folder', completed: 'Listed folder', failed: 'Failed to list folder' },
  file_write: { active: 'Writing file', completed: 'Wrote file', failed: 'Failed to write file' },
  folder_create: { active: 'Creating folder', completed: 'Created folder', failed: 'Failed to create folder' },
  file_edit: { active: 'Editing file', completed: 'Edited file', failed: 'Failed to edit file' },
  file_delete: { active: 'Deleting file', completed: 'Deleted file', failed: 'Failed to delete file' },
  search: { active: 'Searching files', completed: 'Searched files', failed: 'Search failed' },
  conversation_search: { active: 'Searching earlier conversation', completed: 'Searched earlier conversation', failed: 'Conversation search failed' },
  conversation_read: { active: 'Reopening an earlier source', completed: 'Reopened an earlier source', failed: 'Failed to reopen an earlier source' },
  tool_lookup: { active: 'Looking up tools', completed: 'Looked up tools', failed: 'Tool lookup failed' },
  guide_read: { active: 'Reading a design guide', completed: 'Read a design guide', failed: 'Failed to read the design guide' },
  automation_read: { active: 'Checking automations', completed: 'Checked automations', failed: 'Could not check automations' },
  automation_change: { active: 'Updating an automation', completed: 'Updated an automation', failed: 'Automation was not updated' },
  command_check: { active: 'Checking background commands', completed: 'Checked background commands', failed: 'Failed to check background commands' },
  saved_output_read: { active: 'Reading saved output', completed: 'Read saved output', failed: 'Failed to read saved output' },
  plan: { active: 'Updating plan', completed: 'Updated plan', failed: 'Plan update failed' },
  plan_read: { active: 'Reading plan', completed: 'Read plan', failed: 'Failed to read plan' },
  question: { active: 'Asking for your input', completed: 'Asked for your input', failed: 'Could not ask for your input' },
  task_list: { active: 'Updating task list', completed: 'Updated task list', failed: 'Task list update failed' },
  web_search: { active: 'Searching the web', completed: 'Searched the web', failed: 'Web search failed' },
  web: { active: 'Fetching page', completed: 'Fetched page', failed: 'Fetch failed' },
  browser: { active: 'Using browser', completed: 'Used browser', failed: 'Browser action failed' },
  agent: { active: 'Running agent', completed: 'Ran agent', failed: 'Agent failed' },
  tool: { active: 'Running tool', completed: 'Ran tool', failed: 'Tool failed' },
})

/** Noun used when a user stop or interruption ended a tool before it settled. */
const STOPPED_NOUN_BY_TOOL_KIND = Object.freeze({
  command: 'Command',
  file_read: 'File read',
  file_outline: 'File outline',
  file_list: 'Folder listing',
  file_write: 'File write',
  folder_create: 'Folder creation',
  file_edit: 'File edit',
  file_delete: 'File delete',
  search: 'Search',
  conversation_search: 'Conversation search',
  conversation_read: 'Source lookup',
  tool_lookup: 'Tool lookup',
  guide_read: 'Design guide read',
  automation_read: 'Automation check',
  automation_change: 'Automation update',
  command_check: 'Background command check',
  saved_output_read: 'Saved output read',
  plan: 'Plan update',
  plan_read: 'Plan read',
  question: 'Question',
  task_list: 'Task list update',
  web_search: 'Web search',
  web: 'Fetch',
  browser: 'Browser action',
  agent: 'Agent',
  agent_start: 'Agent start',
  agent_wait: 'Wait for an agent',
  agent_message: 'Message to an agent',
  agent_message_received: 'Message from an agent',
  agent_stop: 'Agent stop',
  agent_change: 'Agent change',
  agent_list: 'Agent check',
  agent_catalog: 'Agent lookup',
  tool: 'Tool',
})

function normalizeState(value = '') {
  return String(value || '').trim().toLowerCase()
}

function normalizeIdentity(value = '') {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

/** Browser-safe basename (never import node:path in renderer). */
function basenameIdentity(value = '') {
  const normalized = normalizeIdentity(value)
  if (!normalized) return ''
  const cleaned = normalized.replace(/^(?:path|file|cwd):\s*/i, '').replace(/\\/g, '/')
  const base = cleaned.split('/').filter(Boolean).pop() || cleaned
  return base || cleaned
}

function truncateIdentity(value = '', maxLength = 64) {
  const normalized = normalizeIdentity(value)
  if (!normalized) return ''
  if (normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`
}

function stripMatchingOuterQuotes(value = '') {
  const text = String(value || '').trim()
  if (text.length < 2) return text
  const first = text[0]
  const last = text[text.length - 1]
  return (first === last && (first === '"' || first === "'"))
    ? text.slice(1, -1).trim()
    : text
}

/** Keeps launch mechanics out of the row's label; fullIdentity and the step's details hold the
   exact command. */
function unwrapCommandLauncher(value = '') {
  const command = String(value || '').trim()
  if (!command) return ''
  const launchers = [
    /^(?:"[^"]*(?:powershell|pwsh)\.exe"|(?:[^\s"]*[\\/])?(?:powershell|pwsh)(?:\.exe)?)\s+-(?:command|c)\s+([\s\S]+)$/i,
    /^(?:"[^"]*cmd\.exe"|(?:[^\s"]*[\\/])?cmd(?:\.exe)?)\s+\/(?:c|k)\s+([\s\S]+)$/i,
    /^(?:"[^"]*(?:bash|sh)(?:\.exe)?"|(?:[^\s"]*[\\/])?(?:bash|sh)(?:\.exe)?)\s+-lc\s+([\s\S]+)$/i,
  ]
  for (const pattern of launchers) {
    const match = command.match(pattern)
    if (match?.[1]) return stripMatchingOuterQuotes(match[1])
  }
  return command
}

function isUsefulIdentity(value = '', toolKind = '') {
  const normalized = normalizeIdentity(value)
  if (!normalized) return false
  if (/^approvalId\s*:/i.test(normalized)) return false
  if (/^collecting provider tool input/i.test(normalized)) return false
  if (/^running tool$/i.test(normalized)) return false
  if (/^\.+$/.test(normalized)) return false
  // A pattern that matches every file ("*", "**/*") names nothing.
  if (/^(?:pattern:\s*)?[./\\]*\*[*./\\]*$/i.test(normalized)) return false
  if (toolKind.startsWith('file_') && /\s{2,}/.test(normalized) && !/[\\/]/.test(normalized)) {
    return false
  }
  return true
}

const RANGE_HEADER_RE = /^.+ \(lines (\d+)-(\d+) of \d+(?:, line \d+ from column (\d+))?\)/

/**
 * Compact suffix and navigation line/column for targeted read_file and file_outline rows
 * (e.g. "L1–225", "· SqliteEventStore", "L1:65535"). Whole-file reads return an empty suffix.
 */
export function resolveReadTargetQualifier({ toolKind = '', toolInput = null, result = '' } = {}) {
  const kind = String(toolKind || '').trim().toLowerCase()
  if (kind !== 'file_read' && kind !== 'file_outline') {
    return { suffix: '', line: undefined, column: undefined }
  }
  const raw = toolInput && typeof toolInput === 'object' && !Array.isArray(toolInput) ? toolInput : null
  const args = raw?.args && typeof raw.args === 'object' && !Array.isArray(raw.args) ? raw.args : raw
  const firstLine = String(result || '').split('\n', 1)[0] || ''
  const headerMatch = kind === 'file_read' ? RANGE_HEADER_RE.exec(firstLine) : null
  const headerStart = headerMatch ? Number(headerMatch[1]) : 0
  const headerEnd = headerMatch ? Number(headerMatch[2]) : 0
  const headerCol = headerMatch?.[3] ? Number(headerMatch[3]) : 0

  const symbol = normalizeIdentity(args?.symbol || '')
  if (symbol) {
    return {
      suffix: `· ${truncateIdentity(symbol, 32)}`,
      line: headerStart > 0 ? headerStart : undefined,
      column: undefined,
    }
  }
  if (kind === 'file_outline') {
    return { suffix: '', line: undefined, column: undefined }
  }

  const hasStart = args?.start_line != null && Number.isFinite(Number(args.start_line))
  const hasEnd = args?.end_line != null && Number.isFinite(Number(args.end_line))
  const hasAnchor = args?.anchor_line != null && Number.isFinite(Number(args.anchor_line))
  const col = args?.start_column != null && Number.isFinite(Number(args.start_column)) && Number(args.start_column) > 1
    ? Math.round(Number(args.start_column))
    : (headerCol > 1 ? headerCol : 0)

  if (hasStart || hasEnd) {
    const start = Math.max(1, Math.round(Number(args?.start_line || 1)))
    const end = hasEnd ? Math.max(start, Math.round(Number(args.end_line))) : (headerEnd >= start ? headerEnd : 0)
    const colPart = col > 1 ? `:${col}` : ''
    const suffix = end > start ? `L${start}–${end}${colPart}` : (end === start ? `L${start}${colPart}` : `L${start}+${colPart}`)
    return { suffix, line: start, column: col > 1 ? col : undefined }
  }
  if (hasAnchor) {
    const anchor = Math.max(1, Math.round(Number(args.anchor_line)))
    const suffix = headerStart > 0 && headerEnd > headerStart ? `L${headerStart}–${headerEnd}` : `L${anchor}`
    return { suffix, line: anchor, column: undefined }
  }
  if (col > 1) {
    return { suffix: `L1:${col}`, line: 1, column: col }
  }
  if (headerStart > 0 && headerEnd >= headerStart) {
    const suffix = headerEnd > headerStart ? `L${headerStart}–${headerEnd}` : `L${headerStart}`
    return { suffix, line: headerStart, column: undefined }
  }
  return { suffix: '', line: undefined, column: undefined }
}

export function resolveShortToolIdentity(toolKind = '', inputDetail = '') {
  const kind = String(toolKind || 'tool').trim().toLowerCase()
  const detail = normalizeIdentity(inputDetail)
  if (!isUsefulIdentity(detail, kind)) return ''
  // Delegation evidence belongs in the expandable tool detail and Agents group.
  // Treating planner counters as an identity produces labels such as
  // "Ran agent requested_tasks: 1", which leaks transport metadata into the stream.
  if (kind === 'agent' || kind.startsWith('agent_')) return ''
  // A plan step's result carries the plan record, whose stored paths are not what the step changed.
  if (kind === 'plan' || kind === 'plan_read' || kind === 'question' || kind === 'task_list') return ''
  // The image is the result; the prompt the model wrote is not a useful name for the step.
  if (kind === 'image_generate') return ''
  if (kind === 'file_rename') {
    return detail.split(' → ').map((part) => truncateIdentity(basenameIdentity(resolveToolDisplayPath(part)), 32)).join(' → ')
  }
  if (kind === 'git_commit') return truncateIdentity(detail, 56)

  // The project root (".") has no name worth showing; "Listed folder" says it.
  if (kind === 'file_list') {
    const folder = basenameIdentity(resolveToolDisplayPath(detail))
    return folder === '.' || folder === './' ? '' : truncateIdentity(folder, 48)
  }
  if (kind.startsWith('file_') || kind === 'folder_create') return truncateIdentity(basenameIdentity(resolveToolDisplayPath(detail)), 48)
  // A safety cap only: the step row ellipsizes at its own width, so a wide window shows where two
  // similar commands differ instead of a fixed 56-character cut.
  if (kind === 'command') return truncateIdentity(unwrapCommandLauncher(detail), 400)
  // A source id (chat_event:123) or a list of tool ids means nothing to the reader; the row names what was done.
  if (kind === 'conversation_read' || kind === 'tool_lookup' || kind === 'saved_output_read' || kind === 'command_check' || kind.startsWith('automation_')) return ''
  if (kind === 'search' || kind === 'web' || kind === 'web_search' || kind === 'conversation_search') {
    // A query, pattern or url is shown as written: a regex such as "write\(" has a backslash that is
    // not a folder separator, and shortening it left "Searched (".
    const searchText = /^(?:query|pattern|url):\s*/i.test(detail)
    const withoutPrefix = detail.replace(/^(?:query|pattern|url|path):\s*/i, '')
    // Absolute search roots are noisy; keep the leaf folder/file name. A root is a drive, a Unix root
    // or a UNC share: one leading backslash starts a regex escape ("\.append\(" read as a path left "(").
    const short = !searchText && /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(withoutPrefix)
      ? basenameIdentity(withoutPrefix)
      : withoutPrefix
    return truncateIdentity(short, 56)
  }
  return truncateIdentity(detail, 56)
}

let pinnedLabelLanguage = ''

/** Builds labels in one language for the duration of a synchronous call, whatever the UI language is. */
export function withExecutionLabelLanguage(language, build) {
  const previous = pinnedLabelLanguage
  pinnedLabelLanguage = String(language || '')
  try {
    return build()
  } finally {
    pinnedLabelLanguage = previous
  }
}

export function executionLabelLanguage() {
  return pinnedLabelLanguage || (i18n?.isInitialized ? String(i18n.language || '') : '') || 'en'
}

export function translateExecutionLabel(key, defaultValue, options = {}) {
  return i18n?.isInitialized
    ? i18n.t(`core:executionStream.${key}`, { defaultValue, ...(pinnedLabelLanguage ? { lng: pinnedLabelLanguage } : {}), ...options })
    : defaultValue
}

function resolveVerbSet(kind = 'tool') {
  const resolvedKind = VERBS_BY_TOOL_KIND[kind] ? kind : 'tool'
  return Object.fromEntries(Object.entries(VERBS_BY_TOOL_KIND[resolvedKind]).map(([state, label]) => (
    [state, translateExecutionLabel(`toolLabels.verbs.${resolvedKind}.${state}`, label)]
  )))
}

function resolveFallbackSet(kind = 'tool') {
  const resolvedKind = FALLBACK_BY_TOOL_KIND[kind] ? kind : 'tool'
  return Object.fromEntries(Object.entries(FALLBACK_BY_TOOL_KIND[resolvedKind]).map(([state, label]) => (
    [state, translateExecutionLabel(`toolLabels.fallbacks.${resolvedKind}.${state}`, label)]
  )))
}

/** 'cancelled' | 'interrupted' | '' — stops are not failures and must not read as one. */
export function resolveStoppedToolState(state = '') {
  const normalizedState = normalizeState(state)
  if (CANCELLED_STATES.has(normalizedState)) return 'cancelled'
  if (normalizedState === INTERRUPTED_STATE) return 'interrupted'
  return ''
}

function resolveStoppedLabelParts(kind = 'tool', stopped = '', identity = '') {
  const noun = STOPPED_NOUN_BY_TOOL_KIND[kind] || STOPPED_NOUN_BY_TOOL_KIND.tool
  const verb = translateExecutionLabel(`status.${stopped}`, stopped === 'cancelled' ? 'Cancelled' : 'Interrupted')
  if (!identity) {
    const resolvedKind = STOPPED_NOUN_BY_TOOL_KIND[kind] ? kind : 'tool'
    const label = translateExecutionLabel(`toolLabels.stopped.${resolvedKind}.${stopped}`, `${noun} ${stopped}`)
    return { label, verb: label, identity: '' }
  }
  return { label: `${verb} ${identity}`, verb, identity }
}

const TERMINAL_ACTION_LABELS = Object.freeze({
  open: { key: 'terminalOpen', active: 'Opening terminal', completed: 'Opened terminal' },
  read_snapshot: { key: 'terminalRead', active: 'Reading terminal output', completed: 'Read terminal output' },
  attach: { key: 'terminalAttach', active: 'Reusing terminal session', completed: 'Reused terminal session in chat terminal dock' },
  write: { key: 'terminalWrite', active: 'Writing to terminal', completed: 'Wrote to terminal' },
  wait_for_output: { key: 'terminalWait', active: 'Waiting for terminal output', completed: 'Waited for terminal output' },
  resize: { key: 'terminalResize', active: 'Resizing terminal session', completed: 'Terminal session resized' },
  signal: { key: 'terminalSignal', active: 'Signaling terminal session', completed: 'Terminal session signaled' },
  close: { key: 'terminalClose', active: 'Closing terminal session', completed: 'Closed terminal' },
})

/**
 * The agent's own words for a command, when it gave any, name the row as they name it in the Commands
 * panel. They already read as an action, so only an outcome that needs a word is put before them.
 */
export function resolveCommandReasonLabelParts({ toolKind = '', toolInput = null, state = '', parts = null, startedInBackground = false } = {}) {
  if (toolKind !== 'command' || !parts?.identity) return null
  const args = toolInput?.args && typeof toolInput.args === 'object' ? toolInput.args : toolInput
  const reason = truncateIdentity(String(args?.reason ?? '').replace(/\s+/g, ' ').trim().replace(/(?<!\.)\.$/, ''), 200)
  if (!reason) return null
  const normalizedState = normalizeState(state)
  const plain = ACTIVE_STATES.has(normalizedState) || SUCCESS_STATES.has(normalizedState)
  const generic = !startedInBackground && plain && Object.values(resolveVerbSet('command')).includes(parts.verb)
  if (generic) return { label: reason, verb: reason, identity: '' }
  return { label: `${parts.verb} · ${reason}`, verb: `${parts.verb} ·`, identity: reason }
}

/** A command left running in the background was started; it has not run yet. */
export function resolveBackgroundStartLabelParts({ state = '', inputDetail = '' } = {}) {
  if (!SUCCESS_STATES.has(normalizeState(state))) return null
  const identity = resolveShortToolIdentity('command', inputDetail)
  if (!identity) return null
  const verb = translateExecutionLabel('result.backgroundStart', 'Started')
  return { label: `${verb} ${identity}`, verb, identity }
}

/** Stopping a background command is named by what it did; the command's own id stays out of the row. */
export function resolveBackgroundStopLabelParts({ toolName = '', state = '', inputDetail = '' } = {}) {
  if (toolName !== 'stop_background_command') return null
  const normalizedState = normalizeState(state)
  const verb = ACTIVE_STATES.has(normalizedState) ? translateExecutionLabel('progress.backgroundStop', 'Stopping background command')
    : SUCCESS_STATES.has(normalizedState) ? translateExecutionLabel('result.backgroundStop', 'Stopped background command') : ''
  if (!verb) return null
  const identity = resolveShortToolIdentity('command', String(inputDetail || '').replace(/\s*\(?bg-\d[\w-]*\)?/g, ''))
  return { label: identity ? `${verb} · ${identity}` : verb, verb: identity ? `${verb} ·` : verb, identity }
}

/**
 * Terminal actions other than a submitted command have no command to show, so
 * they are named by what they did. Failed and stopped rows keep the shared wording.
 */
export function resolveTerminalActionLabel(terminalAction = '', state = '') {
  const entry = TERMINAL_ACTION_LABELS[String(terminalAction || '').trim().toLowerCase()]
  if (!entry) return ''
  const normalizedState = normalizeState(state)
  if (ACTIVE_STATES.has(normalizedState)) return translateExecutionLabel(`progress.${entry.key}`, entry.active)
  if (SUCCESS_STATES.has(normalizedState)) return translateExecutionLabel(`result.${entry.key}`, entry.completed)
  return ''
}

export function formatExecutionToolLabel({
  toolKind = 'tool',
  state = '',
  inputDetail = '',
  denyReason = '',
} = {}) {
  const parts = resolveExecutionToolLabelParts({ toolKind, state, inputDetail, denyReason })
  return parts.label
}

/**
 * Split step labels into verb + identity so the stream can shade them differently (dimmer verbs,
 * mid-tone paths and commands; reasoning stays brighter).
 */
export function resolveExecutionToolLabelParts({
  toolKind = 'tool',
  state = '',
  inputDetail = '',
  denyReason = '',
  category = '',
  agentName = '',
  awaitingApproval = false,
  failureReasonCode = '',
} = {}) {
  const kind = String(toolKind || 'tool').trim().toLowerCase()
  const normalizedState = normalizeState(state)
  const active = ACTIVE_STATES.has(normalizedState)
  const failed = FAILED_STATES.has(normalizedState)
  const verbs = resolveVerbSet(kind)
  const fallback = resolveFallbackSet(kind)
  const identity = resolveShortToolIdentity(kind, inputDetail)
  if (denyReason) {
    const verb = resolveDeniedToolLabel(denyReason, category)
    // A delegation has no name to show, so the row says what did not happen ("Agents not started · Denied by you").
    if (!identity && kind === 'agent') {
      const noun = translateExecutionLabel('toolLabels.agentsNotStarted', 'Agents not started')
      return { label: `${noun} · ${verb}`, verb, identity: '' }
    }
    return { label: identity ? `${verb} · ${identity}` : verb, verb, identity }
  }
  // A delegation the tool's schema refused never started an agent; the model usually retries it.
  if (kind === 'agent' && failed && !identity && failureReasonCode === 'schema_rejected') {
    const noun = translateExecutionLabel('toolLabels.agentsNotStarted', 'Agents not started')
    const verb = translateExecutionLabel('toolLabels.incompleteRequest', 'Incomplete request')
    return { label: `${noun} · ${verb}`, verb, identity: '' }
  }
  if (kind === 'agent' && failed && !identity && failureReasonCode === 'request_agent_limit_exceeded') {
    const noun = translateExecutionLabel('toolLabels.agentsNotStarted', 'Agents not started')
    const verb = translateExecutionLabel('toolLabels.agentLimitExceeded', 'Over the agent limit')
    return { label: `${noun} · ${verb}`, verb, identity: '' }
  }
  // Nothing runs while its approval is open ("Waiting for approval · app.js", not "Writing app.js").
  if (awaitingApproval && active) {
    const verb = translateExecutionLabel('toolLabels.waitingForApproval', 'Waiting for approval')
    return { label: identity ? `${verb} · ${identity}` : verb, verb, identity }
  }
  const stopped = active ? '' : resolveStoppedToolState(normalizedState)
  if (GIT_OPERATION_LABELS[kind]) {
    const [key, fallbackName] = GIT_OPERATION_LABELS[kind]
    const name = translateExecutionLabel(`toolLabels.${key}`, fallbackName)
    const readVerbs = resolveVerbSet('file_read')
    const verb = stopped
      ? translateExecutionLabel(`status.${stopped}`, stopped === 'cancelled' ? 'Cancelled' : 'Interrupted')
      : active ? readVerbs.active : failed ? readVerbs.failed : readVerbs.completed
    const operation = identity ? `${name} · ${identity}` : name
    return { label: `${verb} ${operation}`, verb, identity: operation }
  }
  const name = String(agentName || '').trim()
  if (name && NAMED_AGENT_VERBS[kind] && !stopped) {
    const state = active ? 'active' : failed ? 'failed' : 'completed'
    const label = translateExecutionLabel(`toolLabels.operations.${kind}.named.${state}`, NAMED_AGENT_VERBS[kind][state], { name })
    return { label, verb: label, identity: '' }
  }
  const made = kind === 'file_show' && !stopped && madeFileKind(inputDetail)
  if (made) {
    const state = active ? 'active' : failed ? 'failed' : 'completed'
    const label = translateExecutionLabel(`toolLabels.operations.file_show.made.${made}.${state}`, MADE_FILE_LABELS[made][state])
    return { label, verb: label, identity: '' }
  }
  // A stopped step with nothing to name still says which step stopped ("Wait for an agent interrupted").
  if (OPERATION_VERBS[kind] && stopped && !identity && STOPPED_NOUN_BY_TOOL_KIND[kind]) return resolveStoppedLabelParts(kind, stopped, '')
  if (OPERATION_VERBS[kind]) {
    const state = active ? 'active' : failed ? 'failed' : 'completed'
    const verb = stopped
      ? translateExecutionLabel(`status.${stopped}`, stopped === 'cancelled' ? 'Cancelled' : 'Interrupted')
      : translateExecutionLabel(`toolLabels.operations.${kind}.${state}`, OPERATION_VERBS[kind][state])
    return identity ? { label: `${verb} ${identity}`, verb, identity } : { label: verb, verb, identity: '' }
  }
  if (stopped) return resolveStoppedLabelParts(kind, stopped, identity)
  const verb = active ? verbs.active : (failed ? verbs.failed : verbs.completed)
  const fallbackLabel = active ? fallback.active : (failed ? fallback.failed : fallback.completed)

  if (!identity) {
    return { label: fallbackLabel, verb: fallbackLabel, identity: '' }
  }

  let label = `${verb} ${identity}`
  if (kind === 'plan' || kind === 'plan_read' || kind === 'task_list' || kind === 'browser' || kind === 'agent' || kind === 'tool') {
    label = `${fallbackLabel} ${identity}`.trim()
  }

  const verbPart = label.endsWith(identity)
    ? label.slice(0, Math.max(0, label.length - identity.length)).trimEnd()
    : label
  return {
    label,
    verb: verbPart || label,
    identity: verbPart && verbPart !== label ? identity : '',
  }
}

export function resolveToolStatusPresentation(state = '') {
  const normalizedState = normalizeState(state)
  const active = ACTIVE_STATES.has(normalizedState)
  const succeeded = SUCCESS_STATES.has(normalizedState)
  const stopped = resolveStoppedToolState(normalizedState)
  const interrupted = stopped === 'interrupted'
  const cancelled = stopped === 'cancelled'
  return {
    statusMark: active ? '…' : (succeeded ? '✓' : (stopped ? '–' : '×')),
    accessibleStatus: active
      ? translateExecutionLabel('status.running', 'Running')
      : (succeeded
        ? translateExecutionLabel('status.succeeded', 'Succeeded')
        : (interrupted
          ? translateExecutionLabel('status.interrupted', 'Interrupted')
          : (cancelled
            ? translateExecutionLabel('status.cancelled', 'Cancelled')
            : translateExecutionLabel('status.failed', 'Failed')))),
  }
}
// ADDOM's own refusals say what stopped the step; only the user's choice reads as a denial.
const REFUSAL_LABELS = Object.freeze({
  budget_exceeded: ['budgetReached', 'Budget reached'],
  tool_unavailable: ['notAvailable', 'Not available to this agent'],
})

// A delegation the user's "Agent delegation" setting stopped: no one denied it, so the row and the
// summaries name the setting instead.
export const DELEGATION_OFF_REASON = 'delegation_disabled'
export function isDelegationOffItem(item = {}) {
  return item?.denyReason === DELEGATION_OFF_REASON
}

export function resolveDeniedToolLabel(denyReason = '', category = '') {
  if (denyReason === DELEGATION_OFF_REASON) return translateExecutionLabel('status.delegationOff', 'Agent delegation off')
  const refusal = denyReason !== 'user_denied' && denyReason !== 'timeout' ? REFUSAL_LABELS[category] : null
  if (refusal) return translateExecutionLabel(`status.${refusal[0]}`, refusal[1])
  const key = denyReason === 'user_denied' ? 'deniedByYou' : denyReason === 'timeout' ? 'approvalExpired' : 'actionDenied'
  const fallback = key === 'deniedByYou' ? 'Denied by you' : key === 'approvalExpired' ? 'Approval expired' : 'Action denied'
  return translateExecutionLabel(`status.${key}`, fallback)
}
