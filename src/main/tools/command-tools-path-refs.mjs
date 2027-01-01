import path from 'path'
import { resolveTargetPath, canonicalRemovalPath } from './protected-paths.mjs'
import { looksLikeUrlToken } from './command-tools-intent-analysis.mjs'
import { commandProgramName, splitCommandStatements } from './command-tools-statements.mjs'
import { commandPathWords } from './command-tools-path-variables.mjs'

// A script handed to a program as text: PowerShell's here-string or a shell heredoc.
export const HERE_STRING = /@['"]\r?\n|<<-?\s*['"]?\w/
// A // that opens a comment line in such a script, or follows the end of a statement, is not the root of a
// drive. Only the mark goes: the words after it are still read, since a shell would run what follows a ;.
const COMMENT_MARK = /(^|[;{}])([ \t]*)\/\/(?=[ \t]+\S)/gm
export const withoutScriptCommentMarks = (text = '') => (HERE_STRING.test(text) ? text.replace(COMMENT_MARK, '$1$2') : text)

// Paths a shell command names, for the run_command policy.
function looksLikePathToken(token) {
  const value = String(token || '')
  if (!value) return false
  if (value.startsWith('-')) return false
  if (looksLikeUrlToken(value)) return false
  if (/^~|\$(?:\{[^}]+\}|(?:env:)?[A-Za-z_]\w*)|%[A-Za-z_][\w()]*%/.test(value)) return true
  if (value === '.' || value === '..') return true
  if (/^[a-zA-Z]:[\\/]/.test(value)) return true
  if (/^\\\\[^\\]/.test(value)) return true
  if (/^[.]{1,2}[\\/]/.test(value)) return true
  if (/[\\/]/.test(value)) return true
  if (/\.[A-Za-z0-9]{1,8}$/.test(value)) return true
  return false
}

// Native Windows programs that take switches such as /t, /PID or /F:value. In PowerShell any other command
// (Get-Content, Remove-Item, del, copy) reads /name as a path at the drive root, so only these programs get switches.
const WINDOWS_SWITCH_PROGRAMS = new Set([
  'attrib', 'certutil', 'chcp', 'choice', 'cmd', 'cscript', 'dir', 'fc', 'find', 'findstr', 'forfiles', 'icacls',
  'ipconfig', 'msbuild', 'msiexec', 'netstat', 'reg', 'robocopy', 'schtasks', 'shutdown', 'signtool', 'systeminfo',
  'taskkill', 'tasklist', 'timeout', 'tree', 'wmic', 'wscript', 'xcopy', 'sc.exe', 'sort.exe', 'where.exe',
])
// cmd built-ins read /name as a switch too, but only when cmd runs them (the cmd shell, or after cmd /c).
const CMD_BUILTIN_COMMANDS = new Set([
  'call', 'copy', 'del', 'echo', 'erase', 'md', 'mkdir', 'mklink', 'move', 'popd', 'pushd', 'rd', 'ren', 'rename',
  'rmdir', 'set', 'start', 'type',
])

function windowsProgramName(token = '') {
  const name = commandProgramName(token)
  return WINDOWS_SWITCH_PROGRAMS.has(name) ? name : name.replace(/\.exe$/, '')
}

// Off Windows, PowerShell and auto (bash/sh) read /name as a path; only dir keeps its earlier switch reading.
export function isLikelyWindowsSwitch(token, owner, shell, { inCmd = false, platform = process.platform } = {}) {
  const selectedShell = String(shell || '').trim().toLowerCase()
  if (!/^\/[a-z?][a-z0-9?_-]*(?::[^\\/\s]*)?$/i.test(String(token || '').trim())) return false
  if (!['cmd', 'powershell', 'pwsh', 'auto'].includes(selectedShell)) return false
  const program = windowsProgramName(owner)
  if (platform !== 'win32') return selectedShell !== 'cmd' && program === 'dir'
  return WINDOWS_SWITCH_PROGRAMS.has(program) || (inCmd && CMD_BUILTIN_COMMANDS.has(program))
}

export function isPathWithinRootPath(targetPath, rootPath) {
  try {
    const target = canonicalRemovalPath(path.resolve(String(targetPath || '.')))
    const root = canonicalRemovalPath(path.resolve(String(rootPath || '.')))
    const rel = path.relative(root, target)
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
  } catch {
    return false
  }
}

export function resolvePathRefForPolicy(rawToken, { projectRoot = '', resolvedCwd = '', ...options } = {}) {
  const token = String(rawToken || '').trim()
  if (!token) return ''
  const platform = options.platform || process.platform
  const resolved = resolveTargetPath(token, { ...options, platform, cwd: resolvedCwd || projectRoot })
  return resolved ? canonicalRemovalPath(resolved.path, platform) : ''
}

// A quoted path inside a word, as in [IO.File]::Delete('C:\x') or -LiteralPath:'C:\x'.
export const innerQuotedValues = (part = '') => (/^["']/.test(part) ? [] : [...part.matchAll(/'([^']*)'|"([^"]*)"/g)].map((match) => match[1] ?? match[2]))

const MATCH_OPERATOR = /^-[ci]?(?:not)?(?:match|like)$/i
const LITERAL_TEXT = /^(?:'[^']*'|"[^"$`]*")[)}]*$/
const FILTER_COMMANDS = new Set(['where-object', 'where', '?'])

// The text PowerShell compares with, as in $_.FullName -notmatch '\\dist\\' or Select-String -Pattern '\\b':
// nothing opens it. After a program or a cmdlet, -match is only an argument and its value stays a path.
function comparedTexts(statements) {
  const found = new Set()
  for (const words of statements) {
    let command = null
    words.forEach((word, index) => {
      if (word.isCommand) command = word
      const before = words[index - 1]?.token || ''
      if (word.grammar !== 'powershell' || !command || command.explicitCall || !LITERAL_TEXT.test(word.part)) return
      const program = commandProgramName(command.token)
      const compares = MATCH_OPERATOR.test(before) && (FILTER_COMMANDS.has(program) || /^\??[({]*\$[A-Za-z_]/.test(command.token))
      if (compares || (/^-pattern$/i.test(before) && ['select-string', 'sls'].includes(program))) found.add(word)
    })
  }
  return found
}

export function extractCommandPathRefs(commandText, { shell = 'auto', platform = process.platform, maxRefs = 20, skipValueOnlyPaths = false, skipComparedText = false } = {}) {
  const raw = withoutScriptCommentMarks(String(commandText ?? '').trim())
  if (!raw) {
    return {
      rawRefs: [],
      bareNames: [],
      hasAbsolutePathRef: false,
      hasTraversalRef: false,
      externalPathHints: [],
    }
  }

  const rawRefs = []
  const unresolvedRefs = []
  const bareNames = new Set()
  const externalPathHints = new Set()
  let hasAbsolutePathRef = false
  let hasTraversalRef = false

  const statements = splitCommandStatements(raw, { shell, platform })
  const valueCommands = new Set(['echo', 'write-output', 'write-host', 'printf'])
  const valueOnlyPipelines = new Set(statements.filter(words => words.every(word =>
    valueCommands.has(commandProgramName(word.owner)))).map(words => words[0]?.pipeline))
  for (const words of statements) if (words.some(word => !valueCommands.has(commandProgramName(word.owner)))) valueOnlyPipelines.delete(words[0]?.pipeline)
  const compared = skipComparedText ? comparedTexts(statements) : new Set()
  const words = commandPathWords(statements)
    .filter(word => !compared.has(word.sourceWord))
    .filter(word => !skipValueOnlyPaths || !valueOnlyPipelines.has(word.pipeline))
    .flatMap((word) => [word, ...innerQuotedValues(word.part).map((token) => ({ ...word, token }))])
  for (const { token, owner, inCmd, unknown } of words) {
    if (!token) continue
    if (isLikelyWindowsSwitch(token, owner, shell, { inCmd, platform })) continue
    if (!looksLikePathToken(token)) {
      if (/^[^-\\/:*?"<>|][^\\/:*?"<>|]*$/.test(token) && !valueCommands.has(commandProgramName(owner))) bareNames.add(token)
      continue
    }
    rawRefs.push(token)
    if (unknown) unresolvedRefs.push(token)

    if (/^[a-zA-Z]:[\\/]/.test(token) || /^\\\\[^\\]/.test(token) || (/^\//.test(token) && !/^\/[a-z0-9]+$/i.test(token))) {
      hasAbsolutePathRef = true
    }
    if (token === '..' || token.includes('..\\') || token.includes('../')) {
      hasTraversalRef = true
    }
    if (/^[a-zA-Z]:\\users\\|^\/(users|home|etc|usr|var)\b/i.test(token)) {
      externalPathHints.add(token)
    }
  }

  return {
    rawRefs: Array.from(new Set(rawRefs)).slice(0, maxRefs),
    unresolvedRefs: Array.from(new Set(unresolvedRefs)),
    // Words that name a file or folder only if one is there, such as `linked` in `cat linked`.
    bareNames: Array.from(bareNames),
    hasAbsolutePathRef,
    hasTraversalRef,
    externalPathHints: Array.from(externalPathHints).slice(0, 10),
  }
}
