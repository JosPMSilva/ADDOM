const BASE_SLASH_COMMANDS = Object.freeze([
  {
    id: 'compact',
    label: '/compact',
    description: 'Summarize this conversation.',
    category: 'Context',
    aliases: ['compact', 'manual compact', 'summarize context'],
    insertText: '/compact ',
    example: '/compact :: Continue the task with the compressed context',
  },
  {
    id: 'auto-compact',
    label: '/auto-compact',
    description: 'Set when this provider compacts the conversation.',
    category: 'Context',
    aliases: ['auto compact', 'compact at', 'compaction trigger'],
    insertText: '/auto-compact ',
    example: '/auto-compact 300k',
  },
  {
    id: 'agent',
    label: '/agent',
    description: 'Give a task to one saved agent.',
    category: 'Agents',
    aliases: ['single agent', 'delegate one agent'],
    insertText: '/agent <role> :: ',
    example: '/agent Security Reviewer :: Audit the auth flow',
  },
  {
    id: 'agents',
    label: '/agents',
    description: 'Give a task to several saved agents.',
    category: 'Agents',
    aliases: ['fanout agents', 'multi agent', 'delegate many agents'],
    insertText: '/agents <role1>, <role2> :: ',
    example: '/agents Security Reviewer, Performance Analyst :: Review this module',
  },
  {
    id: 'pipeline',
    label: '/pipeline',
    description: 'List or run a saved workflow.',
    category: 'Automation',
    aliases: ['pipeline list', 'run pipeline', 'workflow'],
    insertText: '/pipeline ',
    example: '/pipeline list',
  },
  {
    id: 'council',
    label: '/council',
    description: 'Compare answers from several models.',
    category: 'Agents',
    aliases: ['council', 'consensus', 'multi model'],
    insertText: '/council ',
    example: '/council Review the auth module for vulnerabilities',
  },
  {
    id: 'review',
    label: '/review',
    description: 'Run a code review.',
    category: 'Review',
    aliases: ['code review', 'audit', 'review project'],
    insertText: '/review ',
    example: '/review auth module security',
  },
  {
    id: 'shortcuts',
    label: '/shortcuts',
    description: 'Show the keyboard shortcuts.',
    category: 'Help',
    aliases: ['keys', 'keyboard', 'keybindings', 'hotkeys'],
    insertText: '/shortcuts',
    example: '/shortcuts',
  },
])

/** True when the text starts with one of these commands, so a chat without them can say so. */
export function startsWithSlashCommand(text = '') {
  const first = String(text ?? '').trim().split(/\s/, 1)[0].toLowerCase()
  return BASE_SLASH_COMMANDS.some((command) => command.label === first)
}

function cleanString(value) {
  return String(value ?? '')
}

function cleanQuery(value) {
  return cleanString(value).trim().toLowerCase()
}

function splitSlashLabel(label = '') {
  return cleanString(label).replace(/^\//, '').toLowerCase()
}

function getSlashTokenMatch(text = '') {
  return cleanString(text).match(/^\/([^\s]*)$/)
}

function getSlashCommandScore(command, query = '') {
  const normalizedQuery = cleanQuery(query)
  if (!normalizedQuery) return 10_000 - cleanString(command.label).length

  const label = splitSlashLabel(command.label)
  const aliases = Array.isArray(command.aliases)
    ? command.aliases.map((value) => cleanQuery(value))
    : []

  if (label === normalizedQuery) return 9_000
  if (label.startsWith(normalizedQuery)) return 8_000 - label.length
  if (label.includes(normalizedQuery)) return 7_000 - label.length

  for (const alias of aliases) {
    if (!alias) continue
    if (alias === normalizedQuery) return 6_000
    if (alias.startsWith(normalizedQuery)) return 5_000 - alias.length
    if (alias.includes(normalizedQuery)) return 4_000 - alias.length
  }

  const description = cleanQuery(command.description)
  if (description.includes(normalizedQuery)) return 3_000 - description.length

  return -1
}

export const SLASH_COMMANDS = Object.freeze(BASE_SLASH_COMMANDS.map((command) => Object.freeze({ ...command })))

export function resolveSlashCommandQuery({
  draftText = '',
  selectionStart = null,
  selectionEnd = null,
  slashCommandsEnabled = true,
} = {}) {
  if (!slashCommandsEnabled) return null
  const text = cleanString(draftText)
  const match = getSlashTokenMatch(text)
  if (!match) return null

  const tokenEnd = text.length
  const start = Number.isFinite(selectionStart) ? Number(selectionStart) : tokenEnd
  const end = Number.isFinite(selectionEnd) ? Number(selectionEnd) : start
  if (start !== end) return null
  if (start < 0 || start > tokenEnd) return null

  return {
    token: text,
    query: cleanQuery(match[1]),
    selectionStart: start,
    selectionEnd: end,
  }
}

export function filterSlashCommands(query = '', commands = SLASH_COMMANDS) {
  return (Array.isArray(commands) ? commands : [])
    .map((command) => ({
      ...command,
      _score: getSlashCommandScore(command, query),
    }))
    .filter((command) => command._score >= 0)
    .sort((a, b) => {
      if (b._score !== a._score) return b._score - a._score
      return cleanString(a.label).localeCompare(cleanString(b.label))
    })
    .map((entry) => {
      const command = { ...entry }
      delete command._score
      return command
    })
}

// "/pipeline " opens the saved workflows in the same menu; picking one inserts its command.
const WORKFLOW_QUERY = /^\/pipeline\s+([^\s]*)$/i

function resolveWorkflowQuery({ draftText = '', selectionStart = null, selectionEnd = null, slashCommandsEnabled = true } = {}) {
  if (!slashCommandsEnabled) return null
  const text = cleanString(draftText)
  const match = text.match(WORKFLOW_QUERY)
  if (!match) return null
  const start = Number.isFinite(selectionStart) ? Number(selectionStart) : text.length
  const end = Number.isFinite(selectionEnd) ? Number(selectionEnd) : start
  return start === end && start === text.length ? { token: text, query: cleanQuery(match[1]) } : null
}

export function workflowMenuItems(workflows = [], query = '') {
  const list = Array.isArray(workflows) ? workflows : []
  const needle = cleanQuery(query)
  // A finished id is a command ready to send, not a choice left to make.
  if (needle && list.some((workflow) => cleanQuery(workflow?.id) === needle)) return []
  return list
    .filter((workflow) => cleanString(workflow?.id))
    .filter((workflow) => !needle || [workflow.id, workflow.name].some((value) => cleanQuery(value).includes(needle)))
    .map((workflow) => ({
      id: `workflow:${cleanString(workflow.id)}`,
      label: cleanString(workflow.name) || cleanString(workflow.id),
      workflowId: cleanString(workflow.id),
      stepCount: Array.isArray(workflow.steps) ? workflow.steps.length : 0,
      description: cleanString(workflow.description),
      insertText: `/pipeline ${cleanString(workflow.id)} `,
    }))
}

/** The "/word" the caret stands at the end of, anywhere in the message. */
export function resolveSkillQuery(text = '', start = null, end = start) {
  const value = cleanString(text)
  const caret = Number.isFinite(start) ? Number(start) : value.length
  if (Number.isFinite(end) && Number(end) !== caret) return null
  if (/^\S/.test(value.slice(caret))) return null
  const match = value.slice(0, caret).match(/(?:^|\s)\/([^\s/]*)$/)
  return match ? { query: match[1], start: caret - match[1].length - 1, end: caret } : null
}

/** Skills by name only: their descriptions are long, and any word in a path would match one. */
export function skillMenuItems(skills = [], query = '', commands = SLASH_COMMANDS) {
  const needle = cleanQuery(query)
  const taken = new Set(commands.map((command) => splitSlashLabel(command.label)))
  return (Array.isArray(skills) ? skills : [])
    .map((skill) => ({ name: cleanString(skill?.name), description: cleanString(skill?.description) }))
    .filter(({ name }) => name && !taken.has(name.toLowerCase()) && name.toLowerCase().includes(needle))
    .sort((a, b) => Number(b.name.toLowerCase().startsWith(needle)) - Number(a.name.toLowerCase().startsWith(needle))
      || a.name.localeCompare(b.name))
    .map(({ name, description }) => ({ id: `skill:${name}`, label: `/${name}`, skill: true, description, insertText: `/${name}` }))
}

export function resolveSlashCommandMenuState({
  draftText = '',
  selectionStart = null,
  selectionEnd = null,
  slashCommandsEnabled = true,
  commands = SLASH_COMMANDS,
  workflows = [],
  skills = [],
} = {}) {
  const trigger = resolveSlashCommandQuery({
    draftText,
    selectionStart,
    selectionEnd,
    slashCommandsEnabled,
  })
  const workflowTrigger = trigger ? null : resolveWorkflowQuery({ draftText, selectionStart, selectionEnd, slashCommandsEnabled })
  if (workflowTrigger) {
    const items = workflowMenuItems(workflows, workflowTrigger.query)
    return { open: items.length > 0, query: workflowTrigger.query, token: workflowTrigger.token, items }
  }
  if (!trigger) {
    // Commands start a message; a skill can be named anywhere in it.
    const skillTrigger = resolveSkillQuery(draftText, selectionStart, selectionEnd)
    const items = skillTrigger ? skillMenuItems(skills, skillTrigger.query) : []
    if (items.length) return { open: true, query: skillTrigger.query, token: `${skillTrigger.start}:${skillTrigger.query}`, items }
    return {
      open: false,
      query: '',
      token: '',
      items: [],
    }
  }

  // With the caret inside the name there is no word to complete. A skill typed in full comes first.
  const skillItems = resolveSkillQuery(draftText, selectionStart, selectionEnd) ? skillMenuItems(skills, trigger.query) : []
  const isNamed = (item) => splitSlashLabel(item.label) === trigger.query
  const items = [...skillItems.filter(isNamed), ...filterSlashCommands(trigger.query, commands), ...skillItems.filter((item) => !isNamed(item))]
  return {
    open: items.length > 0,
    query: trigger.query,
    token: trigger.token,
    items,
  }
}

export function applySlashCommandSelection({
  draftText = '',
  command = null,
  selectionStart = null,
  selectionEnd = null,
  slashCommandsEnabled = true,
} = {}) {
  const trigger = resolveSlashCommandQuery({
    draftText,
    selectionStart,
    selectionEnd,
    slashCommandsEnabled,
  })
  const insertText = cleanString(command?.insertText)
  const workflowTrigger = command?.workflowId ? resolveWorkflowQuery({ draftText, selectionStart, selectionEnd, slashCommandsEnabled }) : null
  if ((!trigger && !workflowTrigger) || !insertText) return cleanString(draftText)
  return insertText
}
