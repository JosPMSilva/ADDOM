import fs from 'node:fs'
import path from 'node:path'
import { extractShellWriteTargets } from './command-tools-shell-writes.mjs'
import { extractDeleteTargets } from './command-tools-delete-targets.mjs'
import { commandArgumentValue, commandProgramName, invokedVerb, splitCommandStatements } from './command-tools-statements.mjs'
import { resolveCommandPathStatements } from './command-tools-path-variables.mjs'
import { resolvePathRefForPolicy, isPathWithinRootPath } from './command-tools-path-refs.mjs'
import { canonicalRemovalPath } from './protected-paths.mjs'

export const MAX_TRACKED_SHELL_FILE_BYTES = 1_048_576
export const MAX_TRACKED_SHELL_PATHS = 64

// Capture only literal, resolved mutation targets. Never infer a pre-image from
// an after-the-fact changed-path list or read the whole project's file contents.
export function resolveShellMutationTrackingPaths(commandText, { projectRoot, resolvedCwd = projectRoot, shell = 'auto' } = {}) {
  const writes = extractShellWriteTargets(commandText, { shell })
  const removals = extractDeleteTargets(commandText, { shell })
  const candidates = new Set()
  const renames = []
  const statements = resolveCommandPathStatements(splitCommandStatements(commandText, { shell }))
  const backupWrites = statements.some(words => words.some((word, index) => {
    if (!['cp', 'mv'].includes(invokedVerb(word, index, words))) return false
    return words.slice(index + 1).some(argument => {
      const option = commandArgumentValue(argument)
      return /^--(?:backup|suffix)(?:=|$)/.test(option) || /^-[^-]*[bS]/.test(option)
    })
  }))
  let untrackable = writes.unresolved || (writes.changesDirectory && writes.targets.length > 0)
    || backupWrites
  let overwrites = false
  // Targets resolve to their real path, so the root does too: a root given by a short (8.3) or linked
  // name would otherwise put every target outside it.
  const realRoot = canonicalRemovalPath(path.resolve(String(projectRoot || '.')))
  let externalTarget = false
  const add = (target, isWrite = false) => {
    if (candidates.size > MAX_TRACKED_SHELL_PATHS) { untrackable = true; return '' }
    if (!target || /[*?[\]{}]/.test(target)) { untrackable = true; return '' }
    const absolute = resolvePathRefForPolicy(target, { projectRoot, resolvedCwd })
    if (!absolute || !isPathWithinRootPath(absolute, projectRoot)) {
      if (absolute) externalTarget = true
      untrackable = true; return ''
    }
    const relative = path.relative(realRoot, absolute).replaceAll('\\', '/')
    if (!relative) { untrackable = true; return '' }
    candidates.add(relative)
    if (candidates.size > MAX_TRACKED_SHELL_PATHS) { untrackable = true; return relative }
    try {
      const stat = fs.lstatSync(absolute)
      if (isWrite) overwrites = true
      if (!stat.isFile() || stat.size > MAX_TRACKED_SHELL_FILE_BYTES) { untrackable = true; return relative }
      const bytes = fs.readFileSync(absolute)
      if (bytes.includes(0)) untrackable = true
      else new TextDecoder('utf8', { fatal: true }).decode(bytes)
    } catch (error) { if (error.code !== 'ENOENT') untrackable = true }
    return relative
  }
  writes.targets.forEach(target => add(target, true))
  // Moves need both the destination pre-image and the removed source revision.
  removals.targets.forEach(target => {
    if (target.cwdChain?.length || target.cwdChain === null) untrackable = true
    else add(target.token)
  })
  const hasMove = statements.some(words => words.some((word, index) => ['move-item', 'mi', 'move', 'mv'].includes(invokedVerb(word, index, words))))
  if (hasMove && writes.targets.length === 1 && removals.targets.length === 1 && !untrackable) {
    const from = add(removals.targets[0].token)
    const to = add(writes.targets[0])
    if (from && to && from !== to && !fs.existsSync(path.resolve(projectRoot, to))) renames.push({ from, to })
  }
  for (const words of statements) {
    const verb = commandProgramName(commandArgumentValue(words[0] || { part: '', token: '' }))
    if (!['rename-item', 'rni', 'ren', 'rename'].includes(verb)) continue
    let source = ''
    let destination = ''
    const positional = []
    for (let index = 1; index < words.length; index += 1) {
      const value = commandArgumentValue(words[index])
      if (['-path', '-literalpath'].includes(value.toLowerCase())) source = commandArgumentValue(words[++index] || { part: '', token: '' })
      else if (value.toLowerCase() === '-newname') destination = commandArgumentValue(words[++index] || { part: '', token: '' })
      else if (!value.startsWith('-')) positional.push(value)
    }
    source ||= positional[0]
    destination ||= positional[1]
    const from = add(source)
    const absolute = source ? resolvePathRefForPolicy(source, { projectRoot, resolvedCwd }) : ''
    const to = add(absolute && destination ? path.resolve(path.dirname(absolute), destination) : '', true)
    if (from && to && !fs.existsSync(path.resolve(projectRoot, to))) renames.push({ from, to })
  }
  const broadCommand = splitCommandStatements(commandText, { shell }).some(words => {
    const verb = commandProgramName(words[0]?.token || '')
    const action = commandArgumentValue(words[1] || { part: '', token: '' }).toLowerCase()
    return ['prettier', 'eslint', 'stylelint', 'black', 'ruff', 'isort', 'goimports', 'gofmt', 'rustfmt'].includes(verb)
      || (['npm', 'pnpm', 'yarn', 'bun', 'pip', 'pip3', 'poetry', 'composer', 'cargo', 'dotnet', 'go'].includes(verb)
        && ['install', 'add', 'update', 'upgrade', 'restore', 'sync', 'vendor'].includes(action))
  })
  return { candidatePaths: [...candidates], renames, broadCommand,
    suppressionReason: broadCommand ? 'broad_command' : backupWrites ? 'unbounded_path_set' : '', untrackable: untrackable || candidates.size > MAX_TRACKED_SHELL_PATHS, overwrites, externalTarget }
}
