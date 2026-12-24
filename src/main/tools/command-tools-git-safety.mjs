import { mayCarryOption } from './command-tools-readonly-checks.mjs'
import { commandArgumentValue, commandProgramName, splitCommandStatements } from './command-tools-statements.mjs'

const READING_SUBCOMMANDS = new Set(['status', 'diff', 'log', 'show', 'rev-list', 'grep', 'ls-files', 'blame'])
// Git accepts any unambiguous start of a long option, and short options can be joined (-nO).
const OUTPUT_FILE_OPTION = /--ou/
const GREP_PAGER_OPTION = /--op|\s-[a-zA-Z]*O/

const BRANCH_FLAGS = new Set(['--list', '--all', '--remotes', '--verbose', '--show-current', '--ignore-case',
  '--color', '--column', '--no-color', '--no-column', '--omit-empty', '--quiet', '-q'])
const BRANCH_VALUES = new Set(['--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--format', '--sort', '--color', '--column'])
const OPTIONAL_BRANCH_VALUES = new Set(['--contains', '--no-contains', '--merged', '--no-merged', '--color', '--column'])

function branchLists(args) {
  let explicitList = false
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--list') explicitList = true
    if (BRANCH_FLAGS.has(arg) || /^-[arvi]+$/.test(arg)) continue
    const [option] = arg.split('=')
    if (BRANCH_VALUES.has(option)) {
      if (arg.includes('=')) continue
      if (args[index + 1] && !args[index + 1].startsWith('-')) index += 1
      else if (!OPTIONAL_BRANCH_VALUES.has(option)) return false
      continue
    }
    if (arg === '--') return explicitList
    // Without --list, a positional argument creates/updates a branch.
    if (arg.startsWith('-') || !explicitList) return false
  }
  return true
}

// null means a different program; an empty class means Git needs review (Ask prompts;
// Autonomy and Full access remain governed by their own rules).
// Use the shell parser so quoted switches remain switches, and data remains data.
export function classifyGitSafeCommand(segment, { shell = 'auto' } = {}) {
  const statements = splitCommandStatements(segment, { shell })
  const words = statements[0] || []
  const index = words.findIndex(word => word.isCommand)
  if (index < 0 || commandProgramName(commandArgumentValue(words[index])).replace(/\.exe$/, '') !== 'git') return null
  if (statements.length !== 1 || words.slice(index + 1).some(word => word.isCommand)) return ''
  const args = words.slice(index + 1).map(commandArgumentValue)
  while (args[0]?.startsWith('-')) {
    const arg = args.shift()
    if (['--no-pager', '--paginate', '--no-optional-locks'].includes(arg)) continue
    if (arg === '-C' && args[0] !== undefined) {
      args.shift()
      continue
    }
    if (['--version', '-v', '--help'].includes(arg) && args.length === 0) return 'project_readonly_shell'
    return ''
  }
  const subcommand = args.shift()
  if (READING_SUBCOMMANDS.has(subcommand)) {
    // --output writes a file; grep's -O starts a program.
    return mayCarryOption(segment, subcommand === 'grep' ? GREP_PAGER_OPTION : OUTPUT_FILE_OPTION) ? '' : 'project_readonly_shell'
  }
  if (subcommand === 'branch') return branchLists(args) ? 'project_readonly_shell' : ''
  // Mutating Git subcommands (including apply, checkout, and switch) require review in Ask.
  return ''
}
