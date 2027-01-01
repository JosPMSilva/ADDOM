import { isConfirmEachTimePolicy } from '../chat/tool-approval-rules.mjs'
import { normalizeRunCommandLikeToolInput } from '../chat/run-command-approval-policy.mjs'
import { commandInvocations, detectCommandConsentClasses } from '../tools/command-tools-consent-classes.mjs'

const PROTECTED_CLASSES = new Set(['outward_publish', 'project_wipe_or_history_rewrite', 'host_configuration_mutation'])
const INSTRUCTION_FILE = /(?:^|[\s"'\\/=:])(?:agents|addom)\.md(?=$|[\s"';)|&>])/i
// Skills are instructions too: later runs would follow one that was added here.
const PROTECTED_TOOLS = new Set(['install_curated_skill'])

const has = (args, ...names) => args.some((arg) => names.includes(arg.toLowerCase()))

function reachesBeyondProject({ program, args }) {
  const [first = '', second = ''] = args.filter((arg) => !arg.startsWith('-')).map((arg) => arg.toLowerCase())
  if (program === 'git') return gitSubcommand(args) === 'push' || (first === 'subtree' && second === 'push')
  if (program === 'gh') return (first === 'pr' && second === 'merge') || (first === 'release' && ['upload', 'edit', 'delete'].includes(second))
  if (program === 'yarn') return (first === 'npm' && second === 'publish') || (first === 'global' && second === 'add')
  if (program === 'dotnet') return first === 'tool' && second === 'install' && has(args, '-g', '--global')
  return (program === 'scoop' && first === 'install') || program === 'install-module'
}

function gitSubcommand(args) {
  for (let index = 0; index < args.length; index += 1) {
    if (['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--config-env'].includes(args[index])) index += 1
    else if (!args[index].startsWith('-')) return args[index].toLowerCase()
  }
  return ''
}

// Commands inside ( ), $( ), { } or an assignment run too. Outside quotes those marks become separators.
function ungroup(command) {
  let quote = ''
  let text = ''
  for (const char of command) {
    if (quote) quote = char === quote ? '' : quote
    else if (char === '"' || char === "'") quote = char
    text += !quote && '(){}'.includes(char) ? ' ; ' : char
  }
  return text.replace(/(^|[;\n])\s*\$[\w:]+\s*=(?!=)/g, '$1').replace(/\$\s*;/g, ';')
}

/**
 * Whether an automation must leave this action to the user, in every permission mode: what asks each time
 * anyway, and what reaches other people, rewrites history, changes the computer or changes the instructions
 * every later run follows. Only commands ADDOM recognises are caught; a script can hide one.
 */
export function needsUserAtComputer({ toolName = '', approvalPolicy = null, toolInput = null } = {}) {
  // What is refused anyway, or only lists versions, changes nothing.
  if (approvalPolicy?.policyDecision === 'deny' || approvalPolicy?.changesNothing === true) return false
  if (toolName === 'rollback_file' && !toolInput?.revisionId && !toolInput?.revision_id) return false
  if (PROTECTED_TOOLS.has(toolName) || isConfirmEachTimePolicy(approvalPolicy) || approvalPolicy?.instructionFileWrite === true) return true
  if (toolName === 'git_checkout_file') return INSTRUCTION_FILE.test(String(toolInput?.path || toolInput?.file_path || ''))
  const submitted = approvalPolicy?.submittedCommand
  if ([approvalPolicy, submitted].some((policy) => policy?.commandClass === 'dependency_install_global_or_system')) return true
  if (approvalPolicy?.consentClasses?.some((name) => PROTECTED_CLASSES.has(name))) return true
  const command = String(submitted?.command || normalizeRunCommandLikeToolInput(toolName, toolInput || {})?.command || '')
  if (!command) return false
  if (INSTRUCTION_FILE.test(command) && (submitted || approvalPolicy)?.commandClass !== 'project_readonly_shell') return true
  return [command, ungroup(command)].some((text) => detectCommandConsentClasses(text).some((name) => PROTECTED_CLASSES.has(name))
    || commandInvocations(text).some(reachesBeyondProject))
}
