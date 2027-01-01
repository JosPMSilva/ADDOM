import path from 'node:path'
import { extractDeleteTargets } from './command-tools-delete-targets.mjs'
import { canonicalRemovalPath, resolveTargetPath } from './protected-paths.mjs'
import { resolveCommandPathStatements } from './command-tools-path-variables.mjs'
import { commandArgumentValue, commandProgramName, invokedVerb, quotedCommandTokenEnd, splitCommandStatements } from './command-tools-statements.mjs'
import { DATA_SHELL_CONSENT_HINT } from './command-tools-data-access.mjs'
import { readProcessStopTargets } from './command-tools-process-stop.mjs'

const SERVICES = new Set(['create', 'config', 'delete', 'start', 'stop', 'restart', 'enable', 'disable', 'reload', 'mask', 'unmask'])
const REGISTRY_WRITES = new Set(['add', 'import', 'copy', 'save', 'load', 'restore'])
const TASK_ACTIONS = new Set(['/create', '/delete', '/change', '/run', '/end'])
const HOST_CMDLETS = new Set(['register-scheduledtask', 'unregister-scheduledtask', 'set-scheduledtask', 'start-scheduledtask', 'stop-scheduledtask',
  'enable-scheduledtask', 'disable-scheduledtask', 'new-service', 'set-service', 'remove-service', 'start-service', 'stop-service', 'restart-service', 'suspend-service', 'resume-service', 'sasv', 'spsv'])
const REGISTRY_CMDLETS = new Set(['set-item', 'si', 'set-itemproperty', 'sp', 'new-item', 'ni', 'new-itemproperty', 'rename-item', 'rni', 'rename-itemproperty', 'copy-item', 'cpi', 'copy-itemproperty', 'move-item', 'mi', 'move-itemproperty'])
const PACKAGE_TOOLS = new Set(['npm', 'yarn', 'pnpm', 'bun', 'cargo'])
const PACKAGE_VALUE_FLAGS = new Set(['--workspace', '-w', '--cwd', '--dir', '-c', '--prefix', '--registry', '--config', '--manifest-path'])
const GIT_VALUE_FLAGS = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--config-env'])
const SERVICE_VALUE_FLAGS = new Set(['--host', '-H', '--machine', '-M', '--root', '--image', '--type', '-t'])

function environmentCallPersists(invocation) {
  const prefix = invocation.match(/^\[(?:system\.)?environment\]::setenvironmentvariable\(/i)
  if (!prefix) return false
  const args = []
  let start = prefix[0].length
  let depth = 0
  for (let index = start; index < invocation.length; index += 1) {
    const char = invocation[index]
    if (char === '"' || char === "'") index = quotedCommandTokenEnd(invocation, index, 'powershell') - 1
    else if (char === '(') depth += 1
    else if ((char === ',' && depth === 0) || (char === ')' && depth-- === 0)) {
      args.push(invocation.slice(start, index).trim())
      start = index + 1
      if (char === ')') break
    }
  }
  if (args.length < 3) return false // The two-argument overload is process-local.
  // Unknown third arguments ask too; only the known Process target is local.
  return !/^(?:["']?Process["']?|0|\[(?:system\.)?environmentvariabletarget\]::Process)$/i.test(args[2])
}

// Read a subcommand after global options; option values are never subcommands.
function operands(args, valueFlags = new Set()) {
  const result = []
  let ended = false
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (!ended && arg === '--') { ended = true; continue }
    if (!ended && arg.startsWith('-')) {
      if (valueFlags.has(arg)) index += 1
      continue
    }
    result.push(arg.toLowerCase())
  }
  return result
}

function hostMutation(program, args) {
  const lower = args.map(arg => arg.toLowerCase())
  if (program === 'setx' || HOST_CMDLETS.has(program)) return true
  if ((program === 'sc' && SERVICES.has(lower[0]))
    || (program === 'systemctl' && SERVICES.has(operands(args, SERVICE_VALUE_FLAGS)[0]))
    || (program === 'service' && SERVICES.has(lower[1]))
    || (program === 'net' && ['start', 'stop', 'continue', 'pause'].includes(lower[0]))
    || (program === 'launchctl' && ['bootstrap', 'bootout', 'kickstart', 'enable', 'disable'].includes(lower[0]))
    || (program === 'reg' && REGISTRY_WRITES.has(lower[0]))
    || (program === 'schtasks' && lower.some(arg => TASK_ACTIONS.has(arg)))) return true
  if (program === 'wmic' && lower.includes('call') && lower.includes('create')) return true
  if (REGISTRY_CMDLETS.has(program) && lower.some(arg => /^(?:-(?:literalpath|path):)?(?:hkey_|hkcu:|hklm:|hkcr:|hku:|hkcc:|registry::)/.test(arg))) return true
  return false
}

function publishing(program, args) {
  const lower = args.map(arg => arg.toLowerCase())
  if (PACKAGE_TOOLS.has(program) && operands(args, PACKAGE_VALUE_FLAGS)[0] === 'publish') return true
  if (['npx', 'pnpx', 'bunx'].includes(program) && operands(args, new Set(['-p', '--package']))[0] === 'np') return true
  if (program === 'npm' && operands(args, PACKAGE_VALUE_FLAGS).slice(0, 2).join(' ') === 'exec np') return true
  if (['pnpm', 'yarn'].includes(program) && operands(args, PACKAGE_VALUE_FLAGS).slice(0, 2).join(' ') === 'dlx np') return true
  if (program === 'gh') {
    const [entity, action] = operands(args, new Set(['--repo', '-R', '--hostname']))
    return ['release', 'pr'].includes(entity) && action === 'create'
  }
  if (program === 'docker') return operands(args, new Set(['--context', '-c', '--host', '-H', '--config']))[0] === 'push'
  if (program === 'twine') return lower[0] === 'upload'
  return ['python', 'python3', 'py'].includes(program) && lower.some((arg, index) => arg === '-m' && lower[index + 1] === 'twine' && lower[index + 2] === 'upload')
}

function gitRewrite(program, args) {
  if (program !== 'git') return false
  const [action] = operands(args, GIT_VALUE_FLAGS)
  const flags = args.map(arg => arg.toLowerCase())
  if (action === 'reset') return flags.some(arg => ['--hard', '--soft', '--mixed', '--merge', '--keep'].includes(arg) || arg.startsWith('--hard='))
  if (action === 'clean') {
    if (flags.includes('--dry-run') || flags.some(arg => /^-[^-]*n/.test(arg))) return false
    return flags.includes('--force') || flags.some(arg => /^-[^-]*f/.test(arg))
  }
  if (action === 'commit' && flags.includes('--amend')) return true
  if (action === 'branch' && flags.some(arg => ['-f', '--force'].includes(arg))) return true
  if (action === 'checkout' && args.includes('-B')) return true
  if (action === 'push') return flags.some(arg => ['--force', '-f', '--force-with-lease', '--force-if-includes'].includes(arg) || arg.startsWith('--force-with-lease='))
  return ['rebase', 'filter-branch', 'filter-repo', 'update-ref'].includes(action)
}

function removesProject(command, options) {
  if (!options.projectRoot) return false
  const root = canonicalRemovalPath(path.resolve(options.projectRoot))
  const git = canonicalRemovalPath(path.join(root, '.git'))
  const fold = value => process.platform === 'win32' || process.platform === 'darwin' ? value.toLowerCase() : value
  for (const target of extractDeleteTargets(command, options).targets) {
    let cwd = options.resolvedCwd || root
    if (target.cwdChain === null) continue
    for (const step of target.cwdChain || []) cwd = resolveTargetPath(step, { cwd })?.path || ''
    const resolved = cwd && resolveTargetPath(target.token, { cwd })
    if (!resolved) continue
    const actual = canonicalRemovalPath(resolved.path)
    // Wildcards rooted here can wipe its contents just as deleting the folder can.
    const coversRoot = !resolved.glob || resolved.glob.every(part => /^[*.?]*\*[*.?]*$/.test(part))
    if (coversRoot && [root, git].some(place => fold(place) === fold(actual))) return true
  }
  return false
}

/** Every program a command line starts, with its arguments. */
export function commandInvocations(command, options = {}) {
  return resolveCommandPathStatements(splitCommandStatements(command, options)).flatMap((words) => words.flatMap((word, index) => {
    if (!invokedVerb(word, index, words)) return []
    const next = words.findIndex((candidate, at) => at > index && candidate.isCommand)
    return [{
      program: commandProgramName(commandArgumentValue(word)).replace(/\.(?:exe|cmd|bat)$/, ''),
      args: words.slice(index + 1, next < 0 ? undefined : next).map(commandArgumentValue),
    }]
  }))
}

export function detectCommandConsentClasses(command, options = {}) {
  const reasons = new Set()
  const statements = splitCommandStatements(command, options)
  // Retain call punctuation: binding resolution quotes whole words, including
  // the closing parenthesis in $scope). An unknown persistent target still asks.
  for (const words of statements) words.forEach((word, index) => {
    if (invokedVerb(word, index, words) && environmentCallPersists(words.slice(index).map(arg => arg.part).join(' '))) reasons.add('host_configuration_mutation')
  })
  for (const words of resolveCommandPathStatements(statements)) {
    words.forEach((word, index) => {
      if (!invokedVerb(word, index, words)) return
      const program = commandProgramName(commandArgumentValue(word)).replace(/\.(?:exe|cmd|bat)$/, '')
      const next = words.findIndex((candidate, at) => at > index && candidate.isCommand)
      const argumentWords = words.slice(index + 1, next < 0 ? undefined : next)
      const args = argumentWords.map(commandArgumentValue)
      if (hostMutation(program, args)) reasons.add('host_configuration_mutation')
      const runnerArgs = ['npx', 'pnpx', 'bunx'].includes(program) ? words.slice(index + 1).map(commandArgumentValue) : args
      if (publishing(program, runnerArgs)) reasons.add('outward_publish')
      if (gitRewrite(program, args)) reasons.add('project_wipe_or_history_rewrite')
    })
  }
  if (removesProject(command, options)) reasons.add('project_wipe_or_history_rewrite')
  if (readProcessStopTargets(command, options).stops) reasons.add('process_termination')
  return [...reasons]
}

export const COMMAND_CONSENT_HINTS = Object.freeze({
  host_configuration_mutation: 'This changes persistent host configuration, services or scheduled tasks. Ask and Autonomy require approval for each action.',
  outward_publish: 'This publishes content outside the project. Ask and Autonomy require approval for each action.',
  project_wipe_or_history_rewrite: 'This can remove project data or rewrite Git history. Ask and Autonomy require approval for each action; turn grants never cover it.',
  process_termination: 'This stops a running process, which may not be one ADDOM started. Ask and Autonomy require approval for each action. For a job ADDOM started, use stop_background_command.',
})

export function commandConsentDecision(policy, hostFullAccessApproved) {
  const reasons = hostFullAccessApproved ? [] : [...(policy.consentClasses || [])]
  const hints = reasons.map(reason => COMMAND_CONSENT_HINTS[reason])
  if (!hostFullAccessApproved && policy.dataFolderAccess?.dataAccess === true) {
    reasons.push('addom_data_access')
    hints.push(DATA_SHELL_CONSENT_HINT)
  }
  return { reasons, hints }
}
