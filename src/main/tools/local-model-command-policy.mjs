import { resolveCommandPathStatements } from './command-tools-path-variables.mjs'
import { commandArgumentValue, commandProgramName, invokedVerb, splitCommandStatements } from './command-tools-statements.mjs'

export const LOCAL_MODEL_COMMAND_REFUSAL = 'Agent delegation is off in Settings > Agents. This known model-execution command did not run. Enable delegation and use ADDOM agents so their limits apply. This check covers known model CLIs; it does not authorize alternate agent starts through scripts or HTTP.'
const DELEGATION_OFF_FACT = 'Agent delegation is off in Settings > Agents. ADDOM delegation tools start no agents for this turn; a model CLI is not a substitute. Answer yourself, explain that the setting prevented delegation, and do not label your own work as agents.'

export function appendModelCliDelegationFact(result, delegationDisabled) {
  if (delegationDisabled !== true) return result
  const append = text => `${text}\n\n[ADDOM delegation state]\n${DELEGATION_OFF_FACT}`
  return result && typeof result === 'object' && typeof result.output === 'string'
    ? { ...result, output: append(result.output) } : append(String(result ?? ''))
}

// Inspect parsed executable/argument positions, never a mention in an echo, prompt or file.
export function localModelCommandFacts(command, options = {}) {
  let localModelCli = false
  for (const words of resolveCommandPathStatements(splitCommandStatements(command, options))) {
    for (const [index, word] of words.entries()) {
      if (!invokedVerb(word, index, words)) continue
      const program = commandProgramName(commandArgumentValue(word)).replace(/\.(?:exe|cmd|bat)$/, '')
      if (!['ollama', 'lms', 'llama-server', 'llama-cli', 'llamafile'].includes(program)) continue
      localModelCli = true
      const next = words.findIndex((candidate, at) => at > index && candidate.isCommand)
      const args = words.slice(index + 1, next < 0 ? undefined : next).map(commandArgumentValue)
      if (['llama-server', 'llama-cli', 'llamafile'].includes(program)) {
        if (!args.some(arg => ['--help', '-h', '--version'].includes(arg.toLowerCase()))) return { localModelCli, localModelExecution: true }
        continue
      }
      const operands = []
      for (let at = 0; at < args.length; at++) {
        const arg = args[at].toLowerCase()
        if (['--host', '--port', '--config', '--log-level'].includes(arg)) { at++; continue }
        if (!arg.startsWith('-')) operands.push(arg)
      }
      if (program === 'ollama' && ['run', 'serve', 'launch'].includes(operands[0])) return { localModelCli, localModelExecution: true }
      if (program === 'lms' && (['chat', 'load'].includes(operands[0])
        || operands.slice(0, 2).join(' ') === 'server start')) return { localModelCli, localModelExecution: true }
    }
  }
  return { localModelCli, localModelExecution: false }
}
