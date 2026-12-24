import { normalizeCommandPolicyText } from './command-tools-policy.mjs'
import { commandArgumentValue, commandProgramName, invokedVerb, splitCommandStatements } from './command-tools-statements.mjs'

// Existing privileged-operation classes, matched at executable positions rather
// than in raw command text (quoted cmd payloads have their own shell grammar).
const PROGRAM_REASONS = new Map([
  ...['sudo', 'runas'].map(name => [name, 'elevation_invocation']),
  ...['set-executionpolicy', 'bcdedit', 'mountvol', 'diskutil'].map(name => [name, 'host_configuration_change']),
  ...['netsh', 'iptables', 'ufw', 'route'].map(name => [name, 'network_stack_change']),
])
const SERVICE_ACTIONS = new Set(['start', 'stop', 'restart'])
const SC_ACTIONS = new Set(['create', 'config', 'delete', 'start', 'stop'])
const SYSTEMCTL_ACTIONS = new Set([...SERVICE_ACTIONS, 'enable', 'disable'])
const REG_ACTIONS = new Set(['add', 'import', 'copy', 'save', 'load'])

function argumentValue(word) {
  return commandArgumentValue(word).toLowerCase()
}

export function detectPrivilegedHostOperation(commandText = '', options = {}) {
  const reasons = new Set()
  for (const words of splitCommandStatements(normalizeCommandPolicyText(commandText), options)) {
    words.forEach((word, index) => {
      const invoked = invokedVerb(word, index, words)
      if (!invoked) return
      const program = commandProgramName(argumentValue(word)).replace(/\.exe$/, '')
      const reason = PROGRAM_REASONS.get(program)
      if (reason) reasons.add(reason)
      // Arguments end at the next executable, including runner-owned children.
      const nextCommand = words.findIndex((candidate, next) => next > index && candidate.isCommand)
      const args = words.slice(index + 1, nextCommand < 0 ? undefined : nextCommand).map(argumentValue)
      if (['start-process', 'saps', 'start'].includes(program) && args.some((arg, i) =>
        arg === '-verb:runas' || (arg === '-verb' && args[i + 1] === 'runas'))) reasons.add('elevation_invocation')
      if ((program === 'sc' && SC_ACTIONS.has(args[0]))
        || (program === 'systemctl' && SYSTEMCTL_ACTIONS.has(args[0]))
        || (program === 'service' && SERVICE_ACTIONS.has(args[1]))) reasons.add('service_control')
      if (program === 'reg' && REG_ACTIONS.has(args[0])) reasons.add('registry_mutation')
    })
  }
  return { detected: reasons.size > 0, reasons: [...reasons] }
}
