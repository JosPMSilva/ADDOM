import { delegationDecisionTitle } from './delegation-approval-view.mjs'

export function automationCallTitle(policy, t) {
  if (policy?.type !== 'automation_call_v1' || !policy.proposal) return ''
  return t(`core:automations.card.title.${policy.action}`, { name: (policy.proposal.from || policy.proposal.to).name })
}

// The card's title, translated; screen readers hear the same words.
export function getDecisionTitle({ toolName, meta, policy = null, t }) {
  const name = asText(toolName)
  const delegationTitle = delegationDecisionTitle(policy, t)
  if (delegationTitle) return delegationTitle
  if (name === 'update_instructions') return instructionFileTitle(policy, t)
  const automationTitle = automationCallTitle(policy, t)
  if (automationTitle) return automationTitle
  const title = Object.hasOwn(DECISION_TITLES, name)
    ? DECISION_TITLES[name]
    : name.startsWith('terminal_session_') ? ['useTerminal', 'Use terminal'] : null
  if (title) return t(`core:toolApprovalOverlay.intent.${title[0]}`, { defaultValue: title[1] })
  return asText(meta?.label) || humanizeToolName(name)
}

// Which instruction file, and whether the change creates it: the decision in the user's words.
const INSTRUCTION_FILE_TITLES = Object.freeze({
  global: { change: 'Change your ADDOM.md for all projects?', create: 'Create your ADDOM.md for all projects?' },
  agents: { change: "Change this project's AGENTS.md?", create: "Create this project's AGENTS.md?" },
  project: { change: "Change this project's ADDOM.md?", create: "Create this project's ADDOM.md?" },
})
function instructionFileTitle(policy, t) {
  const target = Object.hasOwn(INSTRUCTION_FILE_TITLES, policy?.target) ? policy.target : 'project'
  const action = policy?.targetExists === false ? 'create' : 'change'
  return t(`core:toolApprovalOverlay.intent.instructionFile.${target}.${action}`, { defaultValue: INSTRUCTION_FILE_TITLES[target][action] })
}

// Every ADDOM tool that can ask has a plain, translated title. Tools that come from
// elsewhere (MCP servers, new provider tools) keep the name they arrive with.
export const DECISION_TITLES = Object.freeze({
  run_command: ['runCommand', 'Run command'],
  local_shell: ['localShell', 'Run local shell command'],
  terminal_session_open: ['openTerminal', 'Open terminal'],
  terminal_session_close: ['closeTerminal', 'Close terminal'],
  browser_action: ['useBrowser', 'Use browser'],
  file_change: ['reviewFileChanges', 'Review file changes'],
  create_directory: ['createDirectory', 'Create directory'],
  read_file: ['readFile', 'Read file'],
  file_outline: ['outlineFile', 'Outline file'],
  view_file_range: ['readFileLines', 'Read file lines'],
  grep_file: ['searchInFile', 'Search in file'],
  search_code: ['searchCode', 'Search code'],
  find_files: ['findFiles', 'Find files'],
  list_directory: ['listDirectory', 'List directory'],
  read_tool_result: ['readToolResult', 'Read saved tool output'],
  read_source: ['readSource', 'Reopen earlier source'],
  search_conversation: ['searchConversation', 'Search earlier conversation'],
  write_file: ['writeFile', 'Write file'],
  save_attachment: ['saveAttachment', 'Save attachment'],
  edit_file: ['editFile', 'Edit file'],
  apply_patch: ['editFiles', 'Edit files'],
  delete_file: ['deleteFile', 'Delete file'],
  // plan_drop asks only when it deletes a dropped plan's files.
  plan_drop: ['deletePlan', 'Delete plan'],
  rename_file: ['renameFile', 'Rename file'],
  rollback_file: ['restoreFileVersion', 'Restore file version'],
  apply_artifact_revision: ['applyAgentChange', 'Apply agent change'],
  git_status: ['gitStatus', 'Check Git status'],
  git_diff: ['gitDiff', 'View Git changes'],
  git_log: ['gitLog', 'View Git history'],
  git_commit: ['gitCommit', 'Commit changes'],
  git_checkout_file: ['gitRestoreFile', 'Restore file from Git'],
  fetch_page: ['fetchPage', 'Fetch web page'],
  generate_image: ['generateImage', 'Generate image'],
  web_search: ['webSearch', 'Search the web'],
  list_background_commands: ['listBackgroundJobs', 'List background jobs'],
  stop_background_command: ['stopBackgroundJob', 'Stop background job'],
  list_curated_skills: ['listSkills', 'List skills'],
  install_curated_skill: ['installSkill', 'Install skill'],
  delegate_to_agents: ['delegateToAgents', 'Delegate to agents'],
  delegate_tasks: ['delegateToAgents', 'Delegate to agents'],
  permission_request: ['grantAccess', 'Grant extra access'],
})

export function asText(value) {
  return String(value ?? '').trim()
}

export function humanizeToolName(value = '') {
  return asText(value)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (match) => match.toUpperCase())
}
