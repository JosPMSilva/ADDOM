import { resolveCommandPathStatements } from './command-tools-path-variables.mjs'
import { commandArgumentValue, commandProgramName, invokedVerb, splitCommandStatements } from './command-tools-statements.mjs'

const STOP_PROGRAMS = new Set(['stop-process', 'spps', 'kill', 'taskkill', 'pkill', 'killall', 'fuser', 'kill-port', 'fkill'])
const NO_EFFECT_FLAGS = new Set(['-whatif', '/?', '-?', '--help', '-h', '--version'])
// kill -l lists signals and kill -0 only checks that a process exists.
const KILL_QUERY_FLAGS = new Set(['-l', '-L', '--list', '--table', '-0'])
const NUMBER = /^\d{1,7}$/

function stopsProcess(program, args) {
  if (!STOP_PROGRAMS.has(program)) return false
  if (args.some(arg => NO_EFFECT_FLAGS.has(arg.toLowerCase()))) return false
  if (program === 'kill' && args.some(arg => KILL_QUERY_FLAGS.has(arg))) return false
  if (program === 'fuser') return args.some(arg => arg === '--kill' || /^-[a-z]*k/i.test(arg))
  // No arguments is still a stop: Get-Process node | Stop-Process.
  return true
}

// Adds the literal targets of one stop; returns how many it found.
function addTargets(program, args, pids, ports) {
  const values = args.flatMap(arg => arg.split(','))
  let found = 0
  const add = (set, value) => { set.add(Number(value)); found += 1 }
  values.forEach((value, index) => {
    const previous = String(values[index - 1] || '').toLowerCase()
    if (program === 'kill-port') {
      if (NUMBER.test(value)) add(ports, value)
    } else if (program === 'fuser') {
      const port = value.match(/^(\d{1,5})\/(?:tcp|udp)$/i)
      if (port) add(ports, port[1])
    } else if (program === 'fkill' && value.startsWith(':') && NUMBER.test(value.slice(1))) {
      add(ports, value.slice(1))
    } else if (NUMBER.test(value) && (program !== 'taskkill' || previous === '/pid')) {
      add(pids, value)
    }
  })
  return found
}

/**
 * What a command stops, read from its literal words. This is a consent tier, not a security
 * boundary: a stop hidden in a script or generated at run time is not seen here.
 */
export function readProcessStopTargets(command, options = {}) {
  const pids = new Set()
  const ports = new Set()
  const portPipelines = new Set()
  const stopTargets = []
  // Variables that hold a port lookup ($l = Get-NetTCPConnection -LocalPort 5000), and loop variables over them.
  const portVariables = new Set()
  let stops = false
  for (const words of resolveCommandPathStatements(splitCommandStatements(command, options))) {
    // A variable holds a port lookup only while Get-NetTCPConnection -LocalPort is what was last assigned to it:
    // any other assignment ($p = Get-Process explorer, $p += ...) replaces what it held.
    const assigned = String(words[0]?.token || '').match(/^\$([\w:]+)(?:([+\-*/]?=)(.*))?$/)
    const operator = assigned && (assigned[2] || (/^[+\-*/]?=$/.test(String(words[1]?.token || '')) ? words[1].token : ''))
    if (operator) {
      const name = assigned[1].toLowerCase()
      const source = assigned[2] ? assigned[3] : String(words[2]?.token || '')
      const portLookup = operator === '=' && /^get-nettcpconnection$/i.test(source)
        && words.some(word => /^-localport(?::\d{1,5})?$/i.test(String(word.token || '')))
      if (portLookup) portVariables.add(name)
      else portVariables.delete(name)
    }
    words.forEach((word, index) => {
      // A port lookup piped into the stop names the port: Get-NetTCPConnection -LocalPort 5173 | ...
      const portFlag = String(word.token || '').match(/^-localport(?::(\d{1,5}))?$/i)
      const portValue = portFlag && (portFlag[1] || String(words[index + 1]?.token || ''))
      if (portValue && NUMBER.test(portValue)) {
        ports.add(Number(portValue))
        portPipelines.add(word.pipeline)
      }
      if (!invokedVerb(word, index, words)) return
      const program = commandProgramName(commandArgumentValue(word)).replace(/\.(?:exe|cmd|bat)$/, '')
      const next = words.findIndex((candidate, at) => at > index && candidate.isCommand)
      const args = words.slice(index + 1, next < 0 ? undefined : next).map(commandArgumentValue)
      if (!stopsProcess(program, args)) return
      stops = true
      stopTargets.push({ pipeline: word.pipeline, found: addTargets(program, args, pids, ports),
        variables: args.flatMap(arg => [...String(arg).matchAll(/\$([\w:]+)/g)].map(match => match[1].toLowerCase())) })
    })
  }
  for (const [, item, source] of String(command ?? '').matchAll(/\bforeach\s*\(\s*\$([\w:]+)\s+in\s+\$([\w:]+)\s*\)/gi)) {
    if (portVariables.has(source.toLowerCase())) portVariables.add(item.toLowerCase())
  }
  // A stop with no literal target, and no port lookup piped into it or held in a variable it reads ($l =
  // Get-NetTCPConnection -LocalPort 5000; Stop-Process -Id $l.OwningProcess), may stop anything: Stop-Process -Name node.
  const untargeted = stopTargets.some(stop => stop.found === 0 && !portPipelines.has(stop.pipeline)
    && !stop.variables.some(name => portVariables.has(name)))
  return { stops, untargeted, pids: [...pids], ports: [...ports] }
}

const jobPids = job => [job.pid, ...(Array.isArray(job.processIds) ? job.processIds : [])].map(Number).filter(pid => pid > 0)

// The running ADDOM jobs a stop command names by process id or port. Only when every target it names is one of
// them: a command that may also stop another process gets none, so its approval keeps the general warning.
export function ownJobsNamedByStop(command, jobs = [], options = {}) {
  const { stops, untargeted, pids, ports } = readProcessStopTargets(command, options)
  if (!stops || untargeted || pids.length + ports.length === 0) return []
  const jobPorts = job => (Array.isArray(job.ports) ? job.ports : [])
  if (!pids.every(pid => jobs.some(job => jobPids(job).includes(pid)))) return []
  if (!ports.every(port => jobs.some(job => jobPorts(job).includes(port)))) return []
  return jobs.filter(job => jobPids(job).some(pid => pids.includes(pid)) || jobPorts(job).some(port => ports.includes(port)))
}
