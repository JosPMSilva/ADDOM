import { commandArgumentValue, splitCommandStatements } from './command-tools-statements.mjs'

const LOCAL_LOOKUP_PROGRAMS = new Set(['get-item', 'gi', 'test-path', 'resolve-path', 'get-command', 'gcm', 'get-process', 'gps', 'tasklist', 'netstat', 'get-nettcpconnection'])

/**
 * Whether a command may carry an option that `pattern` names. A shell drops quotes and escapes anywhere in a
 * word (--pr''e) and Bash builds words from braces and $'...', so this reads the text without them and gives up
 * on built words. It may see an option that is only text: the command then asks, which is the safe side.
 */
export function mayCarryOption(segment, pattern) {
  const outsideQuotes = segment.replace(/'[^']*'|"[^"]*"/g, (quoted) => quoted[0] + quoted[0])
  if (/\$['"]/.test(outsideQuotes) || /\{[^}]*(?:,|\.\.)/.test(outsideQuotes)) return true
  return pattern.test(segment.replace(/['"`\\^]/g, ''))
}

// ripgrep options that start a program of the caller's choice.
const RIPGREP_PROGRAM_OPTION = /--(?:pre(?!-glob)|hostname-bin)/

export function classifyAdditionalReadonlyCheck(segment, options) {
  const program = segment.trim().split(/\s+/)[0].toLowerCase()
  if (/^rg(?:\.exe)?$/.test(program)) return mayCarryOption(segment, RIPGREP_PROGRAM_OPTION) ? '' : 'project_readonly_shell'
  const nodeCheck = /^node\s+(--check|-c)(?:\s|$)/i.test(segment)
  if (!nodeCheck && !LOCAL_LOOKUP_PROGRAMS.has(program)) return null
  // Parenthesized expressions and script blocks can run another command while producing an
  // argument. Only a single invocation qualifies as a local lookup.
  const words = splitCommandStatements(segment, options).flat()
  if (words.filter((word) => word.isCommand).length !== 1) return ''
  // Node loads --require/--import preloads even in check mode. Accept only one file argument.
  if (nodeCheck) return words.length === 3 && !commandArgumentValue(words[2]).startsWith('-')
    ? 'project_build_test' : ''
  return 'project_readonly_shell'
}
