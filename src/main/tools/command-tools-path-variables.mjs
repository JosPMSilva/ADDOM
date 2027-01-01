import { commandArgumentValue, commandProgramName } from './command-tools-statements.mjs'
import { expandCommandPathSplats } from './command-tools-path-splats.mjs'

const VALUE_COMMANDS = new Set(['echo', 'write-output', 'write-host', 'printf', 'measure-object', 'select-object', 'format-table', 'format-list'])
const READERS = new Set(['wc', 'cat', 'head', 'tail', 'stat', 'get-content', 'gc', 'get-item', 'get-childitem', 'ls', 'dir'])
const PATH_FLAGS = /^-(?:literalpath|path|filepath|destination|newname|workingdirectory)$|^--(?:directory|cwd|file)$/i
const VARIABLE = /\$\{([^}]+)\}|\$((?:env:)?[A-Za-z_]\w*)|%([A-Za-z_][\w()]*)%/g
const PROPERTY = /^\$(?:[A-Za-z_]\w*|\{[^}]+\})(?:\.[A-Za-z_]\w*)+[)}]*$/
// A statement that only prints a variable or some of its items by number: $a, $a[0], $a[10..20].
export const PRINTED_VARIABLE = /^\$[A-Za-z_]\w*(?:\[[\d\s,.-]+\])?$/
const ITEMS_OF_GROUP = /\)\[[\d,.-]+\]$/
const CONTROL_FLOW = /^(?:if|while|until|case|select|try|catch|function|foreach|switch|for)(?:$|[({])/i
const MUTATORS = new Set(['set-variable', 'sv', 'clear-variable', 'clv', 'remove-variable', 'rv', 'set-item', 'si',
  'new-variable', 'nv', 'get-variable', 'gv',
  'invoke-expression', 'iex', 'eval', 'read', 'readarray', 'mapfile', 'unset', 'declare', 'typeset', 'local', 'export', 'let', 'source'])

function uncertainBindings(words, { allowLiteralLoop = false } = {}) {
  return words.some((word, index) => ((word.isCommand || ['do', 'then', 'else', 'call'].includes(words[index - 1]?.token))
    && ((CONTROL_FLOW.test(word.token) && !(allowLiteralLoop && word.token === 'for'))
    || MUTATORS.has(commandProgramName(word.token)) || word.token === '.'))
    || (word.grammar === 'posix' && (/^[A-Za-z_]\w*\+=|^\(\(/.test(word.part)
      || (word.token === 'printf' && words.some(argument => argument.token === '-v')))))
}

function literalValue(part, word) {
  if (!part || /[$`%(){};|&]/.test(part)) return null
  if (/^(['"]).*\1$/s.test(part)) return commandArgumentValue({ ...word, part, token: part.slice(1, -1) })
  return /^[^\s'"]+$/.test(part) ? part : null
}

// Only literal bindings are evaluated. Command results, mutations and dynamic
// expressions remain unknown. Child interpreter bindings never escape scope.
export function commandPathWords(statements, { includeValueVariables = false } = {}) {
  const bindings = new Map()
  const output = []
  // No control-flow evaluator: bindings from conditional bodies or variable
  // mutation cmdlets cannot establish a definite value for later path use.
  const uncertainScopes = new Set(statements.filter(words => uncertainBindings(words)).map(words => words[0]?.scope))
  statements = expandCommandPathSplats(statements, uncertainScopes)
  const uncertainLoopScopes = new Set(statements.filter(words => uncertainBindings(words, { allowLiteralLoop: true })).map(words => words[0]?.scope))
  for (const words of statements) {
    const first = words[0]
    if (!first) continue
    const key = name => `${first.scope}:${first.grammar === 'powershell' ? name.toLowerCase() : name}`
    const assignment = first.part.match(/^(\$?(?:env:)?[A-Za-z_]\w*)=(.*)$/s)
    const spaced = /^\$(?:env:)?[A-Za-z_]\w*$/.test(first.token) && words[1]?.token === '='
    const assigned = assignment?.[1] || (spaced ? first.token : '')
    const skip = new Set()
    if (assigned) {
      const rhs = assignment ? assignment[2] : words.slice(2).map(word => word.part).join(' ')
      const literal = first.grammar === 'powershell' && !/^['"]|^[+-]?\d+(?:\.\d+)?$/.test(rhs) ? null : literalValue(rhs, first)
      // POSIX assignments before a command are its environment, not a change to
      // the parent shell's variable. Never promote them to persistent bindings.
      if (!(assignment && first.grammar === 'posix' && words.length > 1)) {
        const reader = commandProgramName(rhs.match(/^([A-Za-z_.\\-]+)/)?.[1] || '')
        bindings.set(key(assigned.replace(/^\$/, '')), { value: uncertainScopes.has(first.scope) ? null : literal,
          collection: !uncertainScopes.has(first.scope) && READERS.has(reader) })
      }
      skip.add(0)
      if (spaced) { skip.add(1); if (words.length === 3) skip.add(2) }
    }
    if (/^\$(?:env:)?[A-Za-z_]\w*(?:\+\+|--)$/.test(first.part)
      || (/^\$(?:env:)?[A-Za-z_]\w*$/.test(first.token) && /^[+*/%-]=$/.test(words[1]?.token || ''))) {
      bindings.set(key(first.token.replace(/^\$/, '').replace(/(?:\+\+|--)$/, '')), { value: null })
      skip.add(0)
    }
    const text = words.map(word => word.part).join(' ')
    const loop = text.match(/^for\s+([A-Za-z_]\w*)\s+in\s+([^\s;]+)$/)
    if (loop) {
      const value = uncertainLoopScopes.has(first.scope) ? null : literalValue(loop[2], first)
      bindings.set(key(loop[1]), { value, loop: true })
    }
    let program = ''
    for (let index = 0; index < words.length; index += 1) {
      const word = words[index]
      if (skip.has(index)) continue
      if (word.isCommand || ['do', 'then', 'else', 'call', 'start'].includes(words[index - 1]?.token)) program = commandProgramName(commandArgumentValue(word)).replace(/\.exe$/, '')
      // (gc file.txt)[0..9] reads file.txt: the closing bracket and the line numbers are not part of its name.
      const original = word.grammar === 'powershell' && ITEMS_OF_GROUP.test(word.part)
        ? commandArgumentValue(word).replace(ITEMS_OF_GROUP, '') : commandArgumentValue(word)
      const variable = /\$|%[A-Za-z_]/.test(original)
      if (variable && word.grammar === 'powershell' && !word.explicitCall && word.isCommand && words.length === 1
        && (PRINTED_VARIABLE.test(original) || /^\$\{[^}]+\}$/.test(original))) continue
      const pathArgument = word.explicitCall || program === '.' || (word.isCommand && word.grammar === 'posix') || PATH_FLAGS.test(words[index - 1]?.token || '')
        || READERS.has(program) || ['copy-item', 'cp', 'set-content', 'add-content', 'out-file', 'tee', 'move-item', 'mv', 'remove-item', 'rm'].includes(program)
      // A status value, as in if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }: nothing opens it as a path.
      if (!includeValueVariables && !pathArgument && word.grammar === 'powershell' && !word.explicitCall
        && ((['exit', 'return'].includes(program) && !word.isCommand && /^\$[A-Za-z_]\w*$/.test(original))
          || (word.isCommand && /^\$lastexitcode$/i.test(original)))) continue
      if (!includeValueVariables && variable && !pathArgument && word.grammar === 'powershell') {
        // Count/Length of a reader result are values, even inside a concatenation
        // or an interpolated string. No arbitrary subexpression is evaluated.
        const valueOnly = original.replace(/\$\(\$([A-Za-z_]\w*)\.(?:Count|Length)\)|\$([A-Za-z_]\w*)\.(?:Count|Length)(?![\w.([\]])/gi,
          (match, grouped, bare) => bindings.get(key(grouped || bare))?.collection ? '0' : match)
        if (!/\$|%[A-Za-z_]/.test(valueOnly)) continue
      }
      if (!includeValueVariables && variable && !pathArgument && (VALUE_COMMANDS.has(program) || (word.isCommand && word.grammar === 'powershell' && PROPERTY.test(original))
        || (first.token.toLowerCase() === 'foreach' && /^\$[A-Za-z_]\w*[)}]*$/.test(original)))) continue
      let unknown = !!word.unknown
      const token = original.replace(VARIABLE, (match, braced, bare, percent) => {
        const binding = bindings.get(key(braced || bare || percent))
        if (!binding) return match
        if (binding.value === null || (binding.loop && !READERS.has(program))) { unknown = true; return match }
        return binding.value
      })
      output.push({ ...word, token, unknown, sourceWord: word })
    }
  }
  return output
}

export function resolveCommandPathStatements(statements) {
  statements = expandCommandPathSplats(statements, new Set(statements.filter(words => uncertainBindings(words)).map(words => words[0]?.scope)))
  const resolved = new Map(commandPathWords(statements, { includeValueVariables: true }).map(word => [word.sourceWord, word]))
  return statements.map(words => words.map(word => {
    const value = resolved.get(word)
    const original = commandArgumentValue(word)
    if (!value || value.unknown || value.token === original) return word
    const quote = text => word.grammar === 'cmd' ? `"${text}"` : `'${text.replaceAll("'", word.grammar === 'posix' ? "'\"'\"'" : "''")}'`
    const redirect = !/^['"]/.test(word.part) && value.token.match(/^(.*?)(\d*(?:>>?|<>|>\||<))(.+)$/)
    return { ...word, token: value.token, part: redirect ? (redirect[1] ? quote(redirect[1]) : '') + redirect[2] + quote(redirect[3]) : quote(value.token) }
  }))
}
