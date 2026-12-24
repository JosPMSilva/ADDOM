import { canonicalRemovalPath, resolveTargetPath } from './protected-paths.mjs'
import { extractShellWriteTargets } from './command-tools-shell-writes.mjs'
import { resolveCommandPathStatements } from './command-tools-path-variables.mjs'
import { innerQuotedValues } from './command-tools-path-refs.mjs'
import { commandArgumentValue, commandProgramName, invokedVerb, splitCommandStatements } from './command-tools-statements.mjs'

export const REFUSED_OPERATION_MESSAGES = {
  disk_formatting: 'Refusing disk formatting commands.',
  host_shutdown: 'Refusing host shutdown/reboot commands.',
  registry_delete: 'Refusing Windows registry delete commands.',
}
const DISK_PROGRAMS = new Set(['format', 'diskpart', 'format-volume', 'clear-disk', 'initialize-disk', 'remove-partition',
  'new-partition', 'wipefs', 'fdisk', 'sfdisk', 'gdisk', 'sgdisk', 'parted'])
const SHUTDOWN_PROGRAMS = new Set(['shutdown', 'reboot', 'halt', 'poweroff', 'stop-computer', 'restart-computer',
  'pm-suspend', 'pm-hibernate'])
const POWER_ACTIONS = new Set(['poweroff', 'reboot', 'halt', 'kexec', 'soft-reboot', 'suspend', 'hibernate',
  'hybrid-sleep', 'suspend-then-hibernate'])
const DISKUTIL_ACTIONS = new Set(['erasedisk', 'erasevolume', 'partitiondisk', 'splitpartition', 'mergepartitions',
  'zerodisk', 'randomdisk', 'secureerase'])
const REGISTRY_REMOVERS = new Set(['remove-item', 'ri', 'rm', 'del', 'erase', 'rd', 'rmdir', 'remove-itemproperty', 'rp',
  'clear-item', 'clri', 'clear-itemproperty', 'clp'])
const MANAGER_VALUE_FLAGS = new Set(['--host', '-h', '--machine', '-m', '--root', '--image', '--type', '-t', '--property', '-p'])

function managerAction(args) {
  for (let index = 0; index < args.length; index += 1) {
    if (MANAGER_VALUE_FLAGS.has(args[index])) { index += 1; continue }
    if (!args[index].startsWith('-')) return args[index]
  }
  return ''
}

function diskRead(program, args) {
  if (['fdisk', 'sfdisk'].includes(program)) {
    const flags = program === 'fdisk' ? ['-l', '--list'] : ['-l', '--list', '--dump', '-d']
    return args.some(arg => flags.includes(arg)) && args.every(arg => flags.includes(arg) || arg.startsWith('/dev/'))
  }
  return false
}

function diskOutput(target, options) {
  const isDevice = value => /^\/dev\/(?:r?disk\d|disk\/|[sh]d[a-z]|x?vd[a-z]|nvme\d|mmcblk\d|mapper\/|md\d|dm-\d|loop\d|zvol\/)/i.test(value)
    || /^(?:\\\\[?.]\\)(?:physicaldrive\d|[a-z]:|volume\{)/i.test(value)
  if (isDevice(target)) return true
  const resolved = resolveTargetPath(target, { cwd: options.cwd, platform: options.platform || process.platform })
  return resolved ? isDevice(canonicalRemovalPath(resolved.path, options.platform)) : false
}

// The prohibited classes apply whatever the mode, one-shot elevation and advanced
// privileged-operation overrides. Classify executable/argument roles, never report prose, search
// patterns or formatting flags of other programs.
export function detectRefusedHostOperation(commandText, options = {}) {
  const reasons = new Set()
  if (extractShellWriteTargets(commandText, options).targets.some(target => diskOutput(target, options))) reasons.add('disk_formatting')
  const registryPipelines = new Set()
  const registryPath = value => /^(?:-(?:literalpath|path):)?(?:hk(?:lm|cu|cr|u|cc):|(?:[^:]*[\\/])?registry::)/i.test(value)
  for (const words of resolveCommandPathStatements(splitCommandStatements(commandText, options))) {
    words.forEach((word, index) => {
      if (!invokedVerb(word, index, words)) return
      const program = commandProgramName(commandArgumentValue(word)).replace(/\.(?:exe|com)$/, '')
      const next = words.findIndex((candidate, position) => position > index && candidate.isCommand)
      const args = words.slice(index + 1, next < 0 ? undefined : next).map(commandArgumentValue)
      const lower = args.map(arg => arg.toLowerCase())
      const registryTargets = lower.some(arg => registryPath(arg)
        || (/^@?\(\s*['"]/.test(arg) && innerQuotedValues(arg).some(registryPath)))
        || (word.grammar === 'powershell' && words.slice(index + 1).some(candidate =>
          /^@?\(\s*['"]/.test(candidate.part) && innerQuotedValues(candidate.part).some(registryPath)))
      if (word.grammar === 'powershell' && registryTargets) registryPipelines.add(word.pipeline)
      if ((DISK_PROGRAMS.has(program) && !diskRead(program, lower)) || /^mkfs(?:\.[a-z0-9_]+)?$/.test(program)
        || (program === 'diskutil' && (DISKUTIL_ACTIONS.has(lower[0])
          || (lower[0] === 'apfs' && ['deletecontainer', 'deletevolume', 'erasevolume'].includes(lower[1]))))
        || (program === 'dd' && args.some(arg => arg.startsWith('of=') && diskOutput(arg.slice(3), options)))) reasons.add('disk_formatting')
      if (SHUTDOWN_PROGRAMS.has(program)
        || (['systemctl', 'loginctl', 'launchctl'].includes(program) && POWER_ACTIONS.has(managerAction(lower)))
        || (program === 'wmic' && (lower.find(arg => !arg.startsWith('/')) === 'os'
          || lower.some((arg, position) => arg === 'path' && lower[position + 1] === 'win32_operatingsystem'))
          && lower.some((arg, position) => arg === 'call' && ['shutdown', 'reboot', 'win32shutdown', 'win32shutdowntracker'].includes(lower[position + 1])))
        || (program === 'rundll32' && ['powrprof.dll,setsuspendstate', 'user32.dll,exitwindowsex'].includes(
          commandProgramName(lower[0] || '') + ((lower[0] || '').endsWith(',') ? lower[1] || '' : '')))) reasons.add('host_shutdown')
      if ((program === 'reg' && ['delete', 'unload'].includes(lower[0]))
        || (!word.inCmd && word.grammar === 'powershell' && REGISTRY_REMOVERS.has(program)
          && (registryTargets || (registryPipelines.has(word.pipeline)
            && !lower.some(arg => /^-(?:literalpath|path)(?::|$)/.test(arg)))))) reasons.add('registry_delete')
    })
  }
  return { detected: reasons.size > 0, reasons: [...reasons] }
}
