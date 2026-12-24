import { normalizeCommandPolicyText } from './command-tools-policy.mjs'
import { commandArgumentValue, commandProgramName, invokedVerb, splitCommandStatements } from './command-tools-statements.mjs'

const GLOBAL_VALUE_OPTIONS = new Set(['-C', '--git-dir', '--work-tree', '--namespace', '--exec-path'])
const CONFIG_VALUE_OPTIONS = new Set(['--file', '-f', '--blob', '--type', '--default'])
const READ_ACTIONS = new Set(['get', 'list', '--list', '-l', '--get', '--get-all', '--get-regexp', '--get-urlmatch'])
const READ_OPTIONS = new Set(['--local', '--global', '--system', '--worktree', '--includes', '--no-includes',
  '--show-origin', '--show-scope', '--null', '-z', '--name-only', '--names', '--bool', '--int', '--bool-or-int',
  '--path', '--expiry-date', '--all', '--regexp', '--fixed-value', '--no-pager', '--no-type'])

function configWrites(args) {
  let readAction = false
  const positional = []
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index]
    if (CONFIG_VALUE_OPTIONS.has(value)) { index += 1; continue }
    if ([...CONFIG_VALUE_OPTIONS].some(option => value.startsWith(`${option}=`))) continue
    if (READ_ACTIONS.has(value) && positional.length === 0) { readAction = true; continue }
    if (value === '--') { positional.push(...args.slice(index + 1)); break }
    if (READ_OPTIONS.has(value)) continue
    if (value.startsWith('-')) return true // Unknown operations require review, never inferred safe.
    positional.push(value)
  }
  return !readAction && positional.length !== 1
}

// Changing Git configuration can install executable aliases, hooks, fsmonitor,
// filters or external helpers. Use the same approval boundary as .git/config writes.
export function changesGitConfiguration(commandText, options = {}) {
  for (const words of splitCommandStatements(normalizeCommandPolicyText(commandText), options)) {
    for (let index = 0; index < words.length; index += 1) {
      if (!invokedVerb(words[index], index, words)
        || commandProgramName(commandArgumentValue(words[index])).replace(/\.exe$/, '') !== 'git') continue
      const next = words.findIndex((word, position) => position > index && word.isCommand)
      const args = words.slice(index + 1, next < 0 ? undefined : next).map(commandArgumentValue)
      for (let position = 0; position < args.length; position += 1) {
        const arg = args[position]
        // Command-scoped configuration can execute a helper immediately, too.
        if (arg === '-c' || arg.startsWith('-c') || arg === '--config-env' || arg.startsWith('--config-env=')) return true
        if (GLOBAL_VALUE_OPTIONS.has(arg)) { position += 1; continue }
        if (arg.startsWith('-')) continue
        if (commandProgramName(arg) === 'config' && configWrites(args.slice(position + 1))) return true
        break
      }
    }
  }
  return false
}
