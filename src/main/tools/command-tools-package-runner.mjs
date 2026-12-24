import fs from 'node:fs'
import path from 'node:path'
import { commandArgumentValue, commandProgramName, splitCommandStatements } from './command-tools-statements.mjs'

// Package runners (`npx`, `npm exec`, `bunx`, `pnpm dlx`, `yarn dlx`) download a package from the
// registry and run it when it is not installed in the project. Such a command is network use and
// runs code from outside the project, so its approval must say so.
const RUNNERS = {
  npx: { runner: 'npx' }, npm: { runner: 'npm exec', verbs: ['exec', 'x'] }, bunx: { runner: 'bunx' },
  pnpm: { runner: 'pnpm dlx', verbs: ['dlx'], alwaysDownloads: true },
  yarn: { runner: 'yarn dlx', verbs: ['dlx'], alwaysDownloads: true },
  uvx: { runner: 'uvx', alwaysDownloads: true },
  pipx: { runner: 'pipx run', verbs: ['run'], alwaysDownloads: true },
}
const PREFIX_VALUE_FLAGS = new Set(['--prefix', '--cwd', '-C', '--directory', '--python', '--pip-args', '--registry', '--userconfig', '--cache'])

function commandSegments(commandText, shell) {
  return splitCommandStatements(commandText, { shell }).flatMap(words => words.flatMap((word, index) => {
    if (!word.isCommand) return []
    const program = commandProgramName(commandArgumentValue(word)).replace(/\.(?:exe|cmd|ps1)$/, '')
    return [{ program, args: words.slice(index + 1).map(commandArgumentValue) }]
  }))
}

function binNameForUnversionedPackage(spec = '') {
  // A .bin entry cannot establish that a requested version, tag, range or other spec is installed.
  const barePackage = spec.match(/^(?:@[^/@]+\/)?([^/@:]+)$/)
  return barePackage ? barePackage[1] : ''
}

function requestedPackages(tokens) {
  const packages = []
  let command = ''
  let runnerOptions = true
  let noInstall = false
  let offline = false
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token === '--') { runnerOptions = false; continue }
    if (runnerOptions) {
      // Once the command begins, flags can belong to that application rather than the runner.
      if (!command && ['--no-install', '--no'].includes(token)) noInstall = true
      if (!command && token === '--offline') offline = true
      const inline = token.match(/^--package=(.+)$/)
      if (inline) { packages.push(inline[1]); continue }
      if (token === '-p' || token === '--package') {
        packages.push(tokens[++index] || '')
        continue
      }
      if (token.startsWith('-')) continue
    }
    if (!command) command = token
  }
  return { noInstall, offline, packages: packages.length > 0 ? packages : command ? [command] : [] }
}

function isInstalledLocally(binName, { projectRoot = '', resolvedCwd = '' } = {}) {
  if (!projectRoot || !binName) return false
  const root = path.resolve(projectRoot)
  let dir = path.resolve(resolvedCwd || projectRoot)
  const withinRoot = value => {
    const relative = path.relative(root, value)
    return !relative.startsWith('..') && !path.isAbsolute(relative)
  }
  for (;;) {
    if (!withinRoot(dir)) return false
    const binDir = path.join(dir, 'node_modules', '.bin')
    if (['', '.cmd', '.ps1'].some(ext => {
      try {
        const bin = path.join(binDir, binName + ext)
        return fs.statSync(bin).isFile() && withinRoot(fs.realpathSync(bin))
      } catch { return false }
    })) return true
    const parent = path.dirname(dir)
    const relative = path.relative(root, parent)
    if (dir === root || parent === dir || relative.startsWith('..') || path.isAbsolute(relative)) return false
    dir = parent
  }
}

export function detectPackageRunnerDownload(commandText, { projectRoot = '', resolvedCwd = '', shell = 'auto' } = {}) {
  let cached = null
  for (const { program, args } of commandSegments(commandText, shell)) {
      const definition = RUNNERS[program]
      if (!definition) continue
      const { runner, verbs, alwaysDownloads } = definition
      let start = 0
      let redirectsLookup = false
      if (verbs) {
        while (args[start]?.startsWith('-')) {
          if (PREFIX_VALUE_FLAGS.has(args[start].split('=')[0])) redirectsLookup = true
          if (PREFIX_VALUE_FLAGS.has(args[start])) start += 1
          start += 1
        }
        if (!verbs.includes(args[start])) continue
        start += 1
      }
      const { noInstall, offline, packages } = requestedPackages(args.slice(start))
      // `--no` runs only what is already installed. `--offline` still fetches the package, from the
      // npm cache instead of the registry, so it still runs code the project does not have.
      if (noInstall && !alwaysDownloads) continue
      for (const packageSpec of packages) {
        if (!packageSpec) continue
        const binName = binNameForUnversionedPackage(packageSpec)
        if (!alwaysDownloads && !redirectsLookup && binName && isInstalledLocally(binName, { projectRoot, resolvedCwd })) continue
        if (offline) cached ||= { runner, packageName: packageSpec, fromCache: true }
        else return { runner, packageName: packageSpec }
      }
  }
  return cached
}
