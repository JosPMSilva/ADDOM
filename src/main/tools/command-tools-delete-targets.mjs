import os from 'node:os'
import path from 'node:path'
import { getUserDataPath } from '../platform/electron-app.mjs'
import { unquoteToken } from './command-tools-intent-analysis.mjs'
import { HERE_STRING, innerQuotedValues, isLikelyWindowsSwitch, withoutScriptCommentMarks } from './command-tools-path-refs.mjs'
import { resolveCommandPathStatements } from './command-tools-path-variables.mjs'
import {
  REMOVAL_API_PATTERN,
  DELETE_VERBS,
  MOVE_VERBS,
  commandArgumentValue,
  commandProgramName,
  invokedVerb,
  isDeleteWord,
  isInterpreterWord,
  splitCommandStatements,
  wordCallsRemovalApi,
} from './command-tools-statements.mjs'
import { buildProtectedPlaces, canonicalRemovalPath, findProtectedPlace, isInTempFolder, resolveRemovalGlobPaths, resolveTargetPath } from './protected-paths.mjs'

// What a shell command deletes or moves away. Protected places are refused in every mode, other places outside
// the project ask once, and a target that cannot be known before the command runs asks too.

const DIRECTORY_CHANGES = new Set(['cd', 'chdir', 'set-location', 'sl', 'pushd', 'push-location'])
const DIRECTORY_RETURNS = new Set(['popd', 'pop-location'])
// Commands whose output names paths, so a later pipeline stage deletes what they list.
const PATH_LISTERS = new Set(['ls', 'dir', 'gci', 'get-childitem', 'find', 'fd', 'get-item', 'gi', 'resolve-path', 'rvpa',
  'echo', 'write-output', 'printf'])
// Listers that list the current folder when they name no path.
const CWD_LISTERS = new Set(['ls', 'dir', 'gci', 'get-childitem', 'find', 'fd'])
// Stages that pass on only some of what they receive.
const FILTER_STAGES = new Set(['where', 'where-object', '?', 'grep', 'egrep', 'fgrep', 'rg', 'select-string', 'sls',
  'findstr', 'head', 'tail', 'select-object', 'select'])
// find options that take a value and narrow what it matches; PowerShell's -Filter and -Include narrow the same way.
const FIND_FILTER_FLAGS = /^-(?:name|iname|path|ipath|wholename|iwholename|regex|iregex|newer\w*|[acm]min|[acm]time|size|user|group|perm|empty)$/i
const FIND_VALUE_FLAGS = /^-(?:name|iname|path|ipath|wholename|iwholename|regex|iregex|newer\w*|[acm]min|[acm]time|size|user|group|perm|x?type|maxdepth|mindepth|printf|fprintf?)$/i
const FILTER_FLAGS = /^-(?:filter|include)$/i
// PowerShell options whose next word is a value, not a target.
const VALUE_FLAGS = /^-(?:filter|include|exclude|erroraction|ea|warningaction|wa|informationaction|infa|depth|stream|credential)$/i
const DESTINATION_FLAGS = /^-(?:destination|newname|t|-target-directory)$/i
const PIPELINE_ITEM = /^\$(?:_|psitem)\b/i
const BENIGN_VALUE = /^(?:\$(?:true|false|null)|\{\}|\+|\\?;|[)}\]]+)$/i
const CONDITION_WORDS = /^(?:exist|not|defined|errorlevel|in|do)$/i
const ENCODED_FLAG = /^-e(?:c|n\w*)?$/i
const DYNAMIC_RUNNERS = new Set(['iex', 'invoke-expression', 'eval'])
// A quote escaped with \ or ` inside a nested shell payload hides where that payload ends from the splitter.
const ESCAPED_QUOTE = /\\["']|`["']/
const NESTED_PAYLOAD = /\b(?:bash|sh|zsh|dash|ksh|fish|cmd|powershell|pwsh)(?:\.exe)?\b[^\n]*?\s(?:-c|\/c|\/k|-com\w*)(?=\s)/i

const pathFor = (platform) => (platform === 'win32' ? path.win32 : path.posix)
// Any word that may delete or move, read loosely: the general rule below does not depend on the parser.
// An option such as docker's --rm is not a delete; find -delete and rsync --delete are read by the parser.
const REMOVAL_WORD = /(?:^|[^a-z-])(?:rm|rmdir|rd|del|erase|rimraf|unlink|rmtree|delete\w*|remove\w*|clean|purge|mir|mv|move\w*|ren|rename\w*)(?![a-z])/i
// Words of a sentence ("the dot moves again") and JavaScript's delete of a property (delete cache[key]) run no removal.
const REMOVAL_IN_PROSE = /\b(?:(?:delete|remove|move|rename)[sd]|(?:delet|remov|mov|renam)ing)\b|\bdelete\s+[\w$.]+\[/gi
// Slashes given to a text method (.Replace('\\', '/'), .split('/')) or to -replace are characters, not the
// root of a drive. A slash beside any other argument still counts.
const SLASH = String.raw`(?:'[\\/]{1,2}'|"[\\/]{1,2}")`
const SLASH_ARGUMENTS = new RegExp(String.raw`(\.(?:replace(?:all)?|split|trim(?:start|end)?|(?:last)?indexof|startswith|endswith|contains|includes)\(\s*|-c?replace\s+)${SLASH}(?:\s*,\s*${SLASH})?(?=\s*\)|[\s;|)]|$)`, 'gi')
const NAME_SPLIT = /[\s"'`(),;|&<>]+/
const programOf = (token = '') => commandProgramName(token).replace(/\.exe$/, '')
const flagName = (token = '') => String(token).split(':')[0]
// ${HOME} and ${env:USERPROFILE} keep their braces: they are variables, not groups.
const stripGrouping = (token = '') => (/^\$\{[^{}]*\}/.test(String(token))
  ? String(token).replace(/[)\],;]+$/, '')
  : String(token).replace(/^[([{,]+/, '').replace(/[)\]},;]+$/, ''))

function isFilterFlag(word) {
  if (word.part !== word.token) return false
  return programOf(word.owner) === 'find' ? FIND_FILTER_FLAGS.test(word.token) : FILTER_FLAGS.test(flagName(word.token))
}

// A listing selects entries, which can include protected directories. Only a readable name restriction narrows it.
// Unknown predicates stay broad; e.g. a compound Where-Object can still select Documents via its other branch.
function listingPatterns(words, stages, platform) {
  let patterns = null
  const recursive = programOf(words[0]?.token) === 'find' || words.some(word => /^-(?:recurse|r)$/i.test(word.token))
  if (programOf(words[0]?.token) === 'find' && words.some(word => word.part === word.token && /^(?:-o|-or|-not|!|,)$/.test(word.token))) return [['**', '*']]
  const narrow = values => { patterns = patterns ? patterns.filter(pattern => values.includes(pattern)) : values }
  const foldName = value => value.includes('[') || value.includes(']') ? '*' : value.replace(/[a-z]/gi, char => `[${char.toLowerCase()}${char.toUpperCase()}]`)
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]
    if (!isFilterFlag(word) || !/^(?:-filter|-include|-name|-iname)$/i.test(flagName(word.token))) continue
    const inline = word.token.match(/^[^:]+:(.*)$/s)?.[1]
    let value = unquoteToken(inline ?? words[index + 1]?.part ?? '')
    // Win32 filters also match missing extensions, trailing question marks and 8.3 aliases. Broaden only these.
    if (platform === 'win32' && /^-filter$/i.test(flagName(word.token))) {
      value = /[[\]~\d]/.test(value) ? '*' : value.replace(/\?/g, '*').replace(/\.[.*]*$/, '') || '*'
    }
    if (value && !/[$`{};,\\/]/.test(value)) narrow([/^-iname$/i.test(word.token) ? foldName(value) : value])
  }
  for (const stage of stages) {
    const verb = programOf(stage.words[0]?.token)
    if (!['where-object', 'where', '?'].includes(verb)) continue
    const predicate = stage.words.slice(1).map(word => word.part).join(' ')
    const match = predicate.match(/^\{\s*\$(?:_|psitem)\.Name\s+-(?:i?like|eq)\s+(["'])([^"']*)\1\s*\}$/i)
    if (match && !/[$`{};,\\/]/.test(match[2])) narrow([foldName(match[2])])
  }
  // Distinct intersecting wildcard restrictions need a full evaluator; retaining either is conservative.
  if (!patterns?.length) patterns = ['*']
  return patterns.map(pattern => recursive ? ['**', pattern] : [pattern])
}

function statementRoles(words) {
  const roles = { deletes: false, moves: false, api: false }
  words.forEach((word, index) => {
    if (wordCallsRemovalApi(word)) roles.api = true
    else if (isDeleteWord(word, index, words)) roles.deletes = true
    else if (MOVE_VERBS.has(invokedVerb(word, index, words))) roles.moves = true
  })
  return roles
}

// The words of one statement that name its targets: no program, verb, option, option value or move destination.
function statementTargets(words, { shell, platform, moves = false } = {}) {
  const positional = []
  let destination = false
  let skipNext = false
  let optionsEnded = false
  let verb = ''
  words.forEach((word, index) => {
    if (!word.token || word.isCommand) return
    if (skipNext) { skipNext = false; return }
    const token = word.grammar === 'posix' || word.inCmd ? commandArgumentValue(word) : word.token
    const quoted = word.part !== token
    if (!quoted && (isDeleteWord(word, index, words) || MOVE_VERBS.has(invokedVerb(word, index, words)))) {
      // if exist x del /q x: the switches after the verb belong to it, not to the control word.
      if (word.owner !== token) verb = token
      return
    }
    if (!optionsEnded && !quoted && token === '--') { optionsEnded = true; return }
    // cd - returns to the previous folder.
    if (!quoted && token === '-') { positional.push(token); return }
    if (!optionsEnded && !quoted && token.startsWith('-')) {
      const [flag, value] = token.split(/:(.*)/s)
      if (value) {
        const inner = innerQuotedValues(value)
        const values = inner.length > 0 ? inner : [unquoteToken(value)]
        if (!FILTER_FLAGS.test(flag)) positional.push(...values.filter((item) => !BENIGN_VALUE.test(item)))
        return
      }
      if (DESTINATION_FLAGS.test(flag)) destination = true
      else if (programOf(word.owner) === 'find' ? FIND_VALUE_FLAGS.test(flag) : VALUE_FLAGS.test(flag)) skipNext = true
      return
    }
    if (!quoted && isLikelyWindowsSwitch(token, verb || word.owner, shell, { inCmd: word.inCmd, platform })) return
    if (destination) { destination = false; return }
    const value = quoted ? token : stripGrouping(token)
    if (!value || BENIGN_VALUE.test(value) || PIPELINE_ITEM.test(value)) return
    if (!quoted && CONDITION_WORDS.test(value)) return
    positional.push(value)
  })
  // A move keeps its last positional word as the destination unless an option named it.
  if (moves && !words.some((word) => DESTINATION_FLAGS.test(flagName(word.token)))) positional.pop()
  return positional
}

// First/source argument of each removal API call: shutil.rmtree('/x'), shutil.move('/x', '/y') and .NET Delete/Move.
// Literals identify the source; os.remove(p) or $dir.Delete($true) give null, known only when the code runs.
function apiCallTargets(text, { interpreter = false } = {}) {
  const targets = []
  for (const match of String(text).matchAll(new RegExp(REMOVAL_API_PATTERN.source, 'gi'))) {
    let index = match.index + match[0].length
    if (!match[0].endsWith('(')) {
      while (/\s/.test(text[index] || '')) index += 1
      // Named without a call: a reference passed on inside code, or only text (git grep "fs.rename").
      if (text[index] !== '(') { if (interpreter) targets.push(null); continue }
      index += 1
    } else if (/\$true$/i.test(match[0])) { targets.push(null); continue }
    let depth = 0
    let end = index
    for (; end < text.length; end += 1) {
      const char = text[end]
      if (char === "'" || char === '"') end = Math.max(end, text.indexOf(char, end + 1))
      else if ('([{'.includes(char)) depth += 1
      else if (')]}'.includes(char) && depth-- === 0) break
      else if (char === ',' && depth === 0) break
    }
    // One whole literal only: 'C:\x' + suffix is known only when the code runs.
    const literal = text.slice(index, end).trim().match(/^(["'])((?:(?!\1).)*)\1$/s)
    targets.push(literal ? literal[2] : null)
  }
  return targets
}

/**
 * The tokens a command deletes or moves away, each with the directory changes made before it in the same command
 * (null when popd or cd - makes the directory unknown). A listing piped into a delete (ls ~ | xargs rm) names the
 * targets; readable name filters narrow the listing globs. `unresolved` holds
 * deletes whose targets come from elsewhere: a file's content, a variable or a delete API call with no literal.
 */
export function extractDeleteTargets(commandText, { shell = 'auto', platform = process.platform } = {}) {
  const state = { pipeline: 0, unparsed: false }
  const statements = resolveCommandPathStatements(splitCommandStatements(commandText, { shell, platform, state }))
  const targets = []
  const unresolved = []
  const chainAt = []
  let cwdChain = []
  statements.forEach((words, order) => {
    chainAt[order] = cwdChain === null ? null : [...cwdChain]
    const program = words[0]?.isCommand ? programOf(words[0].token) : ''
    if (DIRECTORY_RETURNS.has(program)) cwdChain = null
    else if (DIRECTORY_CHANGES.has(program)) {
      // cmd's cd /d D:\x changes the drive too.
      const [next] = statementTargets(words, { shell, platform }).filter((token) => !(words[0].inCmd && /^\/d$/i.test(token)))
      if (next === '-') cwdChain = null
      // A bare cd goes home, except in cmd, where it prints the folder.
      else if (cwdChain !== null && !(next === undefined && words[0].inCmd)) cwdChain.push(next ?? '~')
    }
  })
  const pipelines = new Map()
  statements.forEach((words, order) => {
    const id = words[0]?.pipeline ?? `s${order}`
    if (!pipelines.has(id)) pipelines.set(id, [])
    pipelines.get(id).push({ words, order, roles: statementRoles(words) })
  })
  for (const stages of pipelines.values()) {
    const acting = stages.map(({ roles }) => roles.deletes || roles.moves || roles.api)
    const lastActing = acting.lastIndexOf(true)
    if (lastActing < 0) continue
    let ownTargets = false
    stages.slice(0, lastActing + 1).forEach(({ words, order, roles }, index) => {
      const add = (token, listingGlobs = null) => targets.push({ token, cwdChain: chainAt[order], listingGlobs })
      if (roles.api && !roles.deletes && !roles.moves) {
        const statement = words.map(word => word.part).join(' ')
        for (const token of apiCallTargets(statement, { interpreter: words.some(isInterpreterWord) })) {
          if (token === null) unresolved.push(statement)
          else add(token)
        }
        ownTargets = true
        return
      }
      if (acting[index]) {
        const tokens = statementTargets(words, { shell, platform, moves: roles.moves && !roles.deletes })
        if (tokens.length > 0) ownTargets = true
        const isFind = programOf(words[0]?.token) === 'find'
        tokens.forEach((token) => add(token, isFind ? listingPatterns(words, stages, platform) : null))
      } else if (PATH_LISTERS.has(programOf(words[0]?.token))) {
        const filtered = stages.some(stage => FILTER_STAGES.has(programOf(stage.words[0]?.token)) || stage.words.some(isFilterFlag))
        const listed = statementTargets(words, { shell, platform })
        // A listing with no path lists the folder the command runs in: cd ~; Get-ChildItem | Remove-Item.
        if (listed.length === 0 && CWD_LISTERS.has(programOf(words[0]?.token))) listed.push('.')
        listed.forEach((token) => add(token, filtered ? listingPatterns(words, stages, platform) : null))
      }
    })
    // Piped input with no target of its own: only a listing names the paths; cat list.txt | xargs rm does not.
    const source = stages[0]
    if (!ownTargets && !acting[0] && !(source.words[0]?.isCommand && PATH_LISTERS.has(programOf(source.words[0].token)))) {
      unresolved.push(source.words[0]?.token || '')
    }
  }
  return { targets, unresolved, unparsed: state.unparsed }
}

// Fallback reading for quoting the splitter cannot follow: quotes are dropped and each delete or move verb takes
// the words after it, up to the next separator, as its targets. It may find more than runs, never less.
function flattenedTargets(commandText) {
  const flat = String(commandText || '').replace(/[\\`]*["']/g, ' ')
  const targets = []
  for (const segment of flat.split(/[;&|\n()]/)) {
    const words = segment.trim().split(/\s+/).filter(Boolean)
    const at = words.findIndex((word) => DELETE_VERBS.has(programOf(word)) || MOVE_VERBS.has(programOf(word)))
    if (at < 0) continue
    const rest = words.slice(at + 1).filter((word) => !word.startsWith('-') && !/^\/[a-z?]$/i.test(word))
    if (MOVE_VERBS.has(programOf(words[at]))) rest.pop()
    targets.push(...rest)
  }
  return targets
}

/** Code a policy cannot read before it runs: encoded commands, eval of non-literal text, too deeply nested shells. */
export function detectUnreadableCode(commandText, { shell = 'auto', platform = process.platform } = {}) {
  const text = String(commandText || '')
  const reasons = new Set()
  if (/frombase64string|\bbase64\s+(?:-d|--decode)\b/i.test(text)) reasons.add('encoded_command')
  if (/\[scriptblock\]::create|\$executioncontext\.invokecommand/i.test(text)) reasons.add('dynamic_code')
  const state = { pipeline: 0, unparsed: false }
  for (const words of splitCommandStatements(text, { shell, platform, state })) {
    words.forEach((word, index) => {
      if (!word.isCommand && ['powershell', 'pwsh'].includes(programOf(word.owner)) && ENCODED_FLAG.test(word.token)) {
        reasons.add('encoded_command')
      }
      const next = words[index + 1]
      // A quoted payload is split and read as statements; a variable or subexpression is not.
      if (word.isCommand && DYNAMIC_RUNNERS.has(programOf(word.token)) && next && next.part === next.token) reasons.add('dynamic_code')
    })
  }
  if (state.unparsed) reasons.add('shell_parse_uncertain')
  return Array.from(reasons)
}

const placesCache = { key: '', places: [] }
function protectedPlacesFor({ platform, env, homedir, userDataPath }) {
  const key = JSON.stringify([platform, homedir, userDataPath, Object.entries(env || {}).sort()])
  if (placesCache.key !== key) {
    placesCache.key = key
    placesCache.places = buildProtectedPlaces({ platform, env, homedir, userDataPath })
  }
  return placesCache.places
}

function defaultUserDataPath() {
  try {
    return getUserDataPath()
  } catch {
    return ''
  }
}

/** The protected place an absolute path a file tool deletes or moves away is or holds, or null. */
export function findProtectedRemoval(absolutePath, {
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
  userDataPath = defaultUserDataPath(),
} = {}) {
  const places = protectedPlacesFor({ platform, env, homedir, userDataPath })
  return findProtectedPlace(absolutePath, { platform, places })
}

/**
 * Resolves what a command deletes or moves away. `protectedTargets` are refused in every mode; `outsideTargets`
 * (outside the project and the temp folder) and `unresolvedTargets` ask, Full access included; `tempTargets` lie in
 * the system temp folder.
 */
export function analyzeDeleteTargets(commandText, {
  shell = 'auto',
  platform = process.platform,
  projectRoot = '',
  cwd = '',
  env = process.env,
  homedir = os.homedir(),
  tmpdir = os.tmpdir(),
  userDataPath = defaultUserDataPath(),
} = {}) {
  const p = pathFor(platform)
  const extracted = extractDeleteTargets(commandText, { shell, platform })
  const { targets, unresolved } = extracted
  const text = String(commandText || '')
  const unparsed = extracted.unparsed || (ESCAPED_QUOTE.test(text) && NESTED_PAYLOAD.test(text))
  if (unparsed) targets.push(...flattenedTargets(text).map((token) => ({ token, cwdChain: [] })))
  const places = protectedPlacesFor({ platform, env, homedir, userDataPath })
  const result = { protectedTargets: [], outsideTargets: [], tempTargets: [], unresolvedTargets: [...unresolved], namedProtected: [], unparsed }
  const fold = (value) => (platform === 'win32' || platform === 'darwin' ? value.toLowerCase() : value)
  const root = projectRoot ? canonicalRemovalPath(p.resolve(projectRoot), platform) : ''
  const inProject = (target) => {
    if (!root) return false
    const rel = p.relative(fold(root), fold(target))
    return rel === '' || (!rel.startsWith('..') && !p.isAbsolute(rel))
  }
  for (const target of targets) {
    let base = target.cwdChain === null ? '' : canonicalRemovalPath(cwd || root, platform)
    for (const step of target.cwdChain || []) {
      const next = base ? resolveTargetPath(step, { platform, env, homedir, cwd: base }) : null
      base = next && !next.glob ? canonicalRemovalPath(next.path, platform) : ''
    }
    const resolved = resolveTargetPath(target.token, { platform, env, homedir, cwd: base })
    if (!resolved) {
      result.unresolvedTargets.push(target.token)
      continue
    }
    const pathGlob = resolved.glob || []
    // A listing filter applies to the path's own matches or to their children: keep both readings.
    const globs = target.listingGlobs
      ? target.listingGlobs.flatMap((listing) => (pathGlob.length > 0 ? [[...pathGlob.slice(0, -1), ...listing], [...pathGlob, ...listing]] : [listing]))
      : [resolved.glob]
    const hit = globs.map(glob => findProtectedPlace(resolved.path, { platform, places, glob })).find(Boolean)
    if (hit) {
      result.protectedTargets.push({ token: target.token, path: resolved.path, place: hit.place, label: hit.label })
      continue
    }
    const actualBase = canonicalRemovalPath(resolved.path, platform)
    const actualPaths = new Set()
    for (const glob of globs) {
      const matches = resolveRemovalGlobPaths(resolved.path, glob, platform)
      if (matches.unresolved) result.unresolvedTargets.push(target.token)
      for (const actual of matches.paths) actualPaths.add(actual)
    }
    // A wildcard removes its matches, not the folder it starts in (rm -rf $TMPDIR/*); with no match read, the
    // folder stands in for them.
    if (actualPaths.size === 0) actualPaths.add(actualBase)
    for (const actualPath of actualPaths) {
      const actualHit = actualPath !== actualBase
        ? findProtectedPlace(actualPath, { platform, places }) : null
      if (actualHit) result.protectedTargets.push({ token: target.token, path: actualPath, place: actualHit.place, label: actualHit.label })
      else if (inProject(actualPath)) continue
      else if (isInTempFolder(actualPath, { platform, tmpdir })) result.tempTargets.push(actualPath)
      else result.outsideTargets.push(actualPath)
    }
  }
  const code = HERE_STRING.test(text) ? withoutScriptCommentMarks(text).replace(REMOVAL_IN_PROSE, ' ') : text
  if (result.protectedTargets.length === 0 && REMOVAL_WORD.test(code)) {
    result.namedProtected = namedProtectedPlaces(code, { platform, env, homedir, cwd: cwd || root, places })
  }
  for (const key of Object.keys(result)) if (Array.isArray(result[key])) result[key] = [...new Set(result[key])].slice(0, 10)
  return result
}

/**
 * General rule: a command that may delete or move and names a protected place asks once in every mode, even
 * when the parser did not find that place among its targets. Paths are read word by word, with variables expanded.
 */
function namedProtectedPlaces(text, { platform, env, homedir, cwd, places }) {
  const named = []
  for (const word of text.replace(SLASH_ARGUMENTS, '$1').split(NAME_SPLIT)) {
    if (!/[\\/~%$!]/.test(word)) continue
    // cmd's delayed (!VAR!) and edited (%VAR:~0%) variables name the same folder as %VAR%.
    const token = word.replace(/!([A-Za-z_][\w()]*)!/g, '%$1%').replace(/%([A-Za-z_][\w()]*):[^%]*%/g, '%$1%')
    const resolved = resolveTargetPath(token, { platform, env, homedir, cwd })
    if (!resolved) continue
    const hit = findProtectedPlace(resolved.path, { platform, places, glob: resolved.glob })
    if (hit) named.push(`${hit.place} (${hit.label})`)
  }
  return named
}
