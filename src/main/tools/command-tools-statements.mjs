export function unquoteToken(token) {
  const value = String(token ?? '')
  if (
    (value.startsWith('"') && value.endsWith('"'))
    || (value.startsWith("'") && value.endsWith("'"))
    || (value.startsWith('`') && value.endsWith('`'))
  ) {
    return value.slice(1, -1)
  }
  return value
}

// Words that run the command after them (sudo rm x, xargs rm, npx rimraf x): that command is still in command position.
const COMMAND_RUNNERS = new Set(['sudo', 'doas', 'xargs', 'exec', 'nohup', 'time', 'nice', 'command', 'env', 'timeout',
  'npx', 'pnpx', 'bunx', 'wsl'])
// Options of a runner that take a value (sudo -u root rm, xargs -I {} rm, npx -p rimraf rimraf x).
const RUNNER_VALUE_FLAGS = {
  sudo: /^-[ughpCDrtTU]$|^--(?:user|group|host|prompt|chdir)$/,
  doas: /^-[uC]$/,
  xargs: /^-[IdELnPsa]$/,
  env: /^-[uC]$|^--(?:unset|chdir)$/,
  timeout: /^-[sk]$|^--(?:signal|kill-after)$/,
  nice: /^-n$/,
  npx: /^-p$|^--package$/,
  wsl: /^-[du]$|^--(?:distribution|user|cd)$/,
}
// What a runner takes before its command: an env assignment (env X=1 rm) or a duration (timeout 5 rm).
const RUNNER_PREFIX_WORD = /^(?:[A-Za-z_]\w*=.*|\d+(?:\.\d+)?[smhd]?)$/
// $(...), @(...), (...) and { start a group; ${name} is a variable.
const GROUP_OPENER = /^(?:[$@]?[({])+/
const BRACED_VARIABLE = /^\$\{[^{}()\s]+\}/
// A group that holds only quoted literals is a value: ('C:\x') or @('a', 'b').
const LITERAL_GROUP = /^[@$]?\(\s*((?:(["'])(?:(?!\2).)*\2\s*,?\s*)+)\)$/s
// A quoted argument after these is a command of its own (cmd /c "...", pwsh -Command "...", bash -c "...").
const NESTED_COMMAND_RUNNERS = new Set(['iex', 'invoke-expression'])
const SHELL_INTERPRETERS = new Set(['cmd', 'powershell', 'pwsh', 'sh', 'bash', 'zsh', 'fish'])
const FIND_EXEC_FLAGS = new Set(['-exec', '-execdir', '-ok', '-okdir'])
const MAX_NESTED_DEPTH = 2

const isQuoted = (part = '', shell = 'powershell') => shell === 'cmd' ? part.startsWith('"') : /^["']/.test(part)
// The grammar a run_command shell value is read with: cmd, powershell or posix.
export const shellGrammar = (shell, platform = process.platform) => {
  if (shell === 'cmd') return 'cmd'
  if (['powershell', 'pwsh'].includes(shell) || (shell === 'auto' && platform === 'win32')) return 'powershell'
  return 'posix'
}

// Program name of a command word: no call operator, group opener, folder or module qualifier.
export function commandProgramName(token = '') {
  return String(token || '').replace(/^[&.$@({]+/, '').split(/[\\/]/).pop().toLowerCase()
}

export function commandArgumentValue(word) {
  if (!word.inCmd) {
    if (word.grammar === 'posix') return posixArgumentValue(word.part)
    if (word.grammar !== 'powershell' || word.part.startsWith("'")) return word.token
    const escapes = { '0': '\0', a: '\x07', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' }
    return word.token.replace(/`(.)/gs, (_match, char) => escapes[char] ?? char)
  }
  // cmd removes quotes and honours ^ only outside them.
  let value = ''
  let quoted = false
  for (let index = 0; index < word.part.length; index += 1) {
    const char = word.part[index]
    if (char === '"') quoted = !quoted
    else if (char === '^' && !quoted && index + 1 < word.part.length) value += word.part[++index]
    else value += char
  }
  return value
}

function posixArgumentValue(text) {
  let value = ''
  let quote = ''
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if ((char === '"' || char === "'") && (!quote || quote === char)) quote = quote ? '' : char
    else if (quote !== "'" && char === '\\' && index + 1 < text.length) {
      const next = text[++index]
      if (next !== '\n') value += !quote || /[$`"\\]/.test(next) ? next : char + next
    } else value += char
  }
  return value
}

// Return the first index after a quoted span, including multiline strings and escaped quotes.
export function quotedCommandTokenEnd(text, start, shell = 'powershell') {
  const quote = text[start]
  for (let index = start + 1; index < text.length; index += 1) {
    // cmd has no backtick escape; PowerShell paths have literal backslashes.
    const escape = shell === 'powershell' ? '`' : shell === 'posix' ? '\\' : null
    // In POSIX a backslash also escapes inside backticks, where \` starts a nested substitution.
    if ((quote === '"' || (quote === '`' && shell === 'posix')) && text[index] === escape && index + 1 < text.length) { index += 1; continue }
    // A $( ) inside double quotes is code: its own quotes do not end the string ("a $(Get-Item 'b"c') d").
    if (quote === '"' && shell !== 'cmd' && text[index] === '$' && text[index + 1] === '(') {
      const close = closingParen(text, index + 1, shell)
      if (close < 0) return text.length
      index = close
      continue
    }
    if (text[index] !== quote) continue
    if (shell === 'powershell' && text[index + 1] === quote) { index += 1; continue }
    return index + 1
  }
  return text.length
}

// A POSIX here-document redirection: <<WORD, <<-WORD, <<'WORD', <<"WORD" or <<\\WORD (not the <<< here-string).
// A quoted delimiter, or one with a backslash, keeps the body literal; otherwise the shell expands it.
const HEREDOC_REDIRECT = /^<<(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|(\\?)([^\s;&|<>()'"]+))/

// Where a comment that starts at `index` ends: a line comment at its line break (kept), a PowerShell block
// comment <# … #> after its #>. -1 when a block comment never closes. statementParts and closingParen share it.
function commentEnd(text, index) {
  if (text[index] === '<') {
    const close = text.indexOf('#>', index + 2)
    return close < 0 ? -1 : close + 2
  }
  const lineBreak = text.slice(index).search(/[\r\n]/)
  return lineBreak < 0 ? text.length : index + lineBreak
}

// Whether a # (or PowerShell <#) at `index` starts a comment, as the statement splitter reads it: in POSIX at
// the start of a word, in PowerShell where a token starts (after a space, = ( ) { } , ; | or a closed quote).
function startsComment(text, index, grammar, first) {
  const char = text[index]
  const previous = index > first ? text[index - 1] : ''
  if (grammar === 'powershell') {
    if (char !== '#' && !(char === '<' && text[index + 1] === '#')) return false
    return !previous || /[\s=(){},;|'"]/.test(previous)
  }
  return grammar === 'posix' && char === '#' && (!previous || /[\s;&|()<>]/.test(previous))
}

// The index of the ) that closes the ( at `open`, past quotes, escapes, comments and here-document bodies,
// or -1. PowerShell escapes with a backtick, so a path ending in \ (C:\dir\) does not escape the ). A ) in a
// comment or a body closes nothing: "$(# )<newline>rm x)" and "$(cat <<E<newline>)<newline>E<newline>rm x)"
// run rm x, so the substitution ends at the last ). A body whose delimiter line never comes is not understood.
function closingParen(text, open, grammar = 'posix') {
  const escape = grammar === 'powershell' ? '`' : '\\'
  const pendingHeredocs = []
  let depth = 0
  for (let index = open; index < text.length; index += 1) {
    const char = text[index]
    const heredoc = grammar === 'posix' && char === '<' && text[index - 1] !== '<' && text[index + 1] === '<' && text[index + 2] !== '<'
      ? text.slice(index).match(HEREDOC_REDIRECT) : null
    if (char === escape) index += 1
    else if (heredoc) {
      pendingHeredocs.push({ delimiter: heredoc[2] ?? heredoc[3] ?? heredoc[5], stripTabs: heredoc[1] === '-', body: '' })
      index += heredoc[0].length - 1
    } else if (char === '\n' && pendingHeredocs.length > 0) {
      const markers = [...pendingHeredocs]
      const end = readHeredocBodies(text, index, pendingHeredocs)
      if (markers.some((marker) => !marker.closed)) return -1
      index = end
    } else if (index > open && startsComment(text, index, grammar, open + 1)) {
      const end = commentEnd(text, index)
      if (end < 0) return -1
      index = end - 1
    } else if (char === "'" || char === '"') index = quotedCommandTokenEnd(text, index, grammar) - 1
    else if (char === '(') depth += 1
    else if (char === ')' && (depth -= 1) === 0) return index
  }
  return -1
}

// Whether a command holds code that runs inside a word, outside quoted text: a POSIX `...` substitution
// (literal only in single quotes) or a PowerShell ( right after another character (dir a(rm x), @(...)).
// Quoted PowerShell text is literal apart from $( ), which callers refuse on its own. cmd runs no code
// inside a word.
export function hasInWordCode(text = '', grammar = 'posix') {
  if (grammar === 'cmd') return false
  const powershell = grammar === 'powershell'
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (powershell ? char === '`' : char === '\\') { index += 1; continue }
    if (char === "'" || (powershell && char === '"')) { index = quotedCommandTokenEnd(text, index, grammar) - 1; continue }
    if (powershell ? char === '(' && index > 0 && /\S/.test(text[index - 1]) : char === '`') return true
  }
  return false
}

// Whether a command holds a group that runs code outside quoted text: in PowerShell any ( group, which is
// evaluated as an argument (dir (node -e 1)); in POSIX a process substitution <( ) or >( ).
export function hasUnquotedGroup(text = '', grammar = 'posix') {
  if (grammar === 'cmd') return false
  const powershell = grammar === 'powershell'
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (powershell ? char === '`' : char === '\\') { index += 1; continue }
    if (char === "'" || char === '"') { index = quotedCommandTokenEnd(text, index, grammar) - 1; continue }
    if (char === '(' && (powershell || text[index - 1] === '<' || text[index - 1] === '>')) return true
  }
  return false
}

// Splits text at the given operators where they stand outside quoted text, so a quoted '|' or ';' stays in
// its word. Operators are tried longest first. Each grammar keeps its own quotes and escape: cmd quotes
// only with " (no escape inside it) and escapes with ^ outside quotes.
const ESCAPE_OUTSIDE_QUOTES = { powershell: '`', posix: '\\', cmd: '^' }
export function splitOutsideQuotes(text = '', grammar = 'posix', operators = []) {
  const escape = ESCAPE_OUTSIDE_QUOTES[grammar] || '\\'
  const ordered = [...operators].sort((a, b) => b.length - a.length)
  const parts = []
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === escape) { index += 1; continue }
    if (char === '"' || (char === "'" && grammar !== 'cmd')) { index = quotedCommandTokenEnd(text, index, grammar) - 1; continue }
    const operator = ordered.find((candidate) => text.startsWith(candidate, index))
    if (!operator) continue
    parts.push(text.slice(start, index))
    start = index + operator.length
    index = start - 1
  }
  parts.push(text.slice(start))
  return parts
}

// A backtick payload as the shell runs it: a backslash before \, ` or $ is dropped (Bash Reference Manual,
// Command Substitution, read 2026-11-23).
const backtickPayload = (text) => text.replace(/\\([\\`$])/g, '$1')
// A case pattern's ) would close a substitution early, so code holding case is not read as a whole.
const CASE_WORD = /(?:^|[\s;&|(])case\s/

// Where a group starts inside a bare PowerShell word: the first unescaped ( after its first character, with an
// unescaped $ or @ just before it, or -1. A method call's own parentheses ($p.Kill(), [IO.File]::Exists('x'))
// hold arguments, not a group, and quoted text is skipped.
function powershellGroupStart(part = '') {
  for (let index = 0; index < part.length; index += 1) {
    const char = part[index]
    if (char === '`') { index += 1; continue }
    if (char === '"' || char === "'") { index = quotedCommandTokenEnd(part, index, 'powershell') - 1; continue }
    if (char !== '(' || index === 0) continue
    if (/(?:\.|::)[A-Za-z_]\w*$/.test(part.slice(0, index))) continue
    const sigil = (part[index - 1] === '$' || part[index - 1] === '@') && part[index - 2] !== '`'
    return sigil ? index - 1 : index
  }
  return -1
}

// The commands a shell runs while it expands text: $(...) and `...`. Double-quoted text and an unquoted
// here-document body are expanded this way, quotes in a body being plain characters (Bash Reference
// Manual, Here Documents and Double Quotes, read 2026-11-23). $(( )) is arithmetic, but a command
// inside it still runs. PowerShell expands only $( ) subexpressions, escapes with a backtick and has no
// arithmetic $(( )) (about_Quoting_Rules). Returns null when a substitution does not close.
function commandSubstitutions(text = '', grammar = 'posix') {
  const posix = grammar !== 'powershell'
  const found = []
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === (posix ? '\\' : '`')) {
      index += 1
    } else if (posix && char === '`') {
      let end = index + 1
      while (end < text.length && text[end] !== '`') end += text[end] === '\\' ? 2 : 1
      if (end >= text.length) return null
      found.push(backtickPayload(text.slice(index + 1, end)))
      index = end
    } else if (char === '$' && text[index + 1] === '(') {
      const end = closingParen(text, index + 1, grammar)
      if (end < 0) return null
      // $(( is arithmetic only when it closes with )); $((a); b) is a substitution starting with a subshell.
      // Arithmetic is scanned on for the commands inside it.
      if (posix && text[index + 2] === '(' && closingParen(text, index + 2) === end - 1) continue
      const code = text.slice(index + 2, end)
      if (posix && CASE_WORD.test(code)) return null
      found.push(code)
      index = end
    }
  }
  return found
}

// The substitutions in one word: in its double-quoted spans and, in POSIX, its backtick spans. Single-quoted
// spans are literal, and an unquoted $( starts a group the splitter already reads as a command.
function wordSubstitutions(part = '', grammar = 'posix') {
  const posix = grammar !== 'powershell'
  const found = []
  for (let index = 0; index < part.length; index += 1) {
    const char = part[index]
    if (char === (posix ? '\\' : '`')) { index += 1; continue }
    if (char !== "'" && char !== '"' && !(posix && char === '`')) continue
    const end = quotedCommandTokenEnd(part, index, grammar)
    if (part[end - 1] !== char || end - 1 === index) return null
    if (char === '"') {
      const inner = commandSubstitutions(part.slice(index + 1, end - 1), grammar)
      if (inner === null) return null
      found.push(...inner)
    } else if (char === '`') found.push(backtickPayload(part.slice(index + 1, end - 1)))
    index = end - 1
  }
  return found
}

// The lines after a here-document's command line, up to its delimiter line, are its body: input text, not
// command words. Returns the index of the newline that ends the last delimiter line. A body without its
// delimiter line is not taken: its lines stay commands, so a misread redirection never hides a command.
function readHeredocBodies(text, newlineIndex, pending) {
  let index = newlineIndex
  for (const heredoc of pending.splice(0)) {
    const lines = []
    for (let cursor = index; cursor < text.length;) {
      const lineEnd = text.indexOf('\n', cursor + 1)
      const next = lineEnd < 0 ? text.length : lineEnd
      const line = text.slice(cursor + 1, next).replace(/\r$/, '')
      if ((heredoc.stripTabs ? line.replace(/^\t+/, '') : line) === heredoc.delimiter) {
        heredoc.body = lines.join('\n')
        heredoc.closed = true
        index = next
        break
      }
      lines.push(line)
      cursor = next
    }
  }
  return index
}

// Keep quoted spans intact before interpreting whitespace, newlines and statement separators.
function statementParts(text, shell) {
  const parts = []
  const pendingHeredocs = []
  // Inside $(( )) or (( )), << shifts bits. Counted here, where quotes are already skipped.
  let arithmetic = 0
  let word = ''
  let start = 0
  // PowerShell starts a comment or here-string only where a token starts: after a space, a closed quote, or
  // = ( ) { } , (PowerShell's own parser: echo a#b is one word, echo 'x'#c ends in a comment).
  let quoteEnded = false
  const flush = () => { if (word) parts.push({ part: word, start, end: start + word.length }); word = '' }
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (!word) start = index
    const psTokenStart = shell === 'powershell' && (!word || quoteEnded || /[=(){},]$/.test(word))
    quoteEnded = false
    if (psTokenStart && (char === '#' || (char === '<' && text[index + 1] === '#'))) {
      // A line comment runs to the end of its line, a block comment to #>; an unclosed one stops PowerShell from
      // running anything, so the rest is marked unparsed rather than read.
      const end = commentEnd(text, index)
      flush()
      if (end < 0) parts.push({ part: '', start: index, end: text.length, unclosed: true })
      index = (end < 0 ? text.length : end) - 1
      continue
    }
    const hereString = psTokenStart && char === '@' && /^@(["'])[ \t]*\r?\n/.exec(text.slice(index))
    if (hereString) {
      // A here-string ends at a line that starts with its quote and @, with nothing before them.
      const quote = hereString[1]
      const bodyStart = index + hereString[0].length
      const footer = new RegExp(`(^|\\n)${quote}@`).exec(text.slice(bodyStart))
      flush()
      const end = footer ? bodyStart + footer.index + footer[0].length : text.length
      const body = footer ? text.slice(bodyStart, bodyStart + footer.index).replace(/\r$/, '') : text.slice(bodyStart)
      parts.push({ part: text.slice(index, end), start: index, end, hereString: { expands: quote === '"', body }, unclosed: !footer })
      index = end - 1
      quoteEnded = true
      continue
    }
    const heredoc = shell === 'posix' && char === '<' && text[index - 1] !== '<' && text[index + 1] === '<' && text[index + 2] !== '<'
      && arithmetic === 0 ? text.slice(index).match(HEREDOC_REDIRECT) : null
    if (heredoc) {
      flush()
      const marker = { delimiter: heredoc[2] ?? heredoc[3] ?? heredoc[5], stripTabs: heredoc[1] === '-', body: '',
        expands: heredoc[2] === undefined && heredoc[3] === undefined && !heredoc[4] }
      parts.push({ part: heredoc[0], start: index, end: index + heredoc[0].length, heredoc: marker })
      pendingHeredocs.push(marker)
      index += heredoc[0].length - 1
    } else if (char === '\n' && pendingHeredocs.length > 0) {
      flush()
      parts.push({ part: '\n', start: index, end: index + 1 })
      index = readHeredocBodies(text, index, pendingHeredocs)
    } else if (shell === 'posix' && char === '#' && !word) {
      // A comment runs to the end of its line; nothing in it is a command or a redirection.
      const lineEnd = text.indexOf('\n', index)
      index = (lineEnd < 0 ? text.length : lineEnd) - 1
    } else if (shell === 'posix' && (char === '(' || char === ')') && text[index + 1] === char) {
      if (char === '(') arithmetic += 1
      else if (arithmetic > 0) arithmetic -= 1
      word += char + char
      index += 1
    } else if (char === '"' || (char === "'" && shell !== 'cmd') || (char === '`' && shell === 'posix')) {
      const end = quotedCommandTokenEnd(text, index, shell)
      const standalone = !word
      word += text.slice(index, end)
      if (standalone && shell === 'powershell') flush()
      index = end - 1
      quoteEnded = true
    } else if (char === (shell === 'cmd' ? '^' : shell === 'powershell' ? '`' : '\\') && index + 1 < text.length) {
      word += text.slice(index, index + 2)
      index += 1
    } else if (/\s/.test(char)) {
      flush()
      if (char === '\n' || char === '\r') parts.push({ part: '\n', start: index, end: index + 1 })
    } else if (/[;|&]/.test(char) && !(/[|&]/.test(char) && text[index - 1] === '>') && !(char === '&' && text[index + 1] === '>')) {
      flush()
      const separatorStart = index
      const separator = (char === '&' || char === '|') && text[index + 1] === char ? char + text[++index] : char
      parts.push({ part: separator, start: separatorStart, end: index + 1 })
    } else word += char
  }
  flush()
  return parts
}

function isShellCodeFlag(token, interpreter) {
  if (['powershell', 'pwsh'].includes(interpreter)) return /^-(?:c|command)$/i.test(token)
  return ['sh', 'bash', 'zsh', 'fish'].includes(interpreter) && /^-[a-z]*c[a-z]*$/.test(token)
}

// The command argument belongs to the interpreter, not a program that merely has
// a -c option. POSIX shells consume one code argument; PowerShell's unquoted
// -Command consumes the remaining arguments. Later outer statements stay outer.
function shellCodePayload(source, end, grammar, interpreter) {
  const remainder = source.slice(end)
  const parts = statementParts(remainder, grammar)
  const separator = parts.find(part => /^(?:&&|\|\||;|\||&|\n)$/.test(part.part))
  const boundary = separator?.start ?? remainder.length
  const first = parts[0]
  if (!first || first.start >= boundary) return { code: '', rest: remainder.slice(boundary), missing: true }
  const consumesRemainder = ['powershell', 'pwsh'].includes(interpreter) && !isQuoted(first.part, grammar)
  const code = consumesRemainder ? remainder.slice(0, boundary).trim()
    : commandArgumentValue({ part: first.part, token: unquoteToken(first.part), grammar, inCmd: grammar === 'cmd' })
  return { code, arguments: consumesRemainder ? [] : parts.filter(part => part.start >= first.end && part.start < boundary), rest: remainder.slice(boundary) }
}

/**
 * Splits a shell command into statements (one per line and per ; & | && || part) and tells, for every word,
 * the command that owns it. A group ( { $( @( starts a new owner within the statement, as do the word after
 * cmd /c and the word after a runner such as sudo or xargs. A quoted command after cmd /c, -Command, -c or
 * Invoke-Expression is split as statements of its own.
 */
export function splitCommandStatements(commandText = '', {
  shell = 'powershell',
  platform = process.platform,
  depth = 0,
  scopeId,
  // Shared across nested payloads: pipeline numbers each word, and `unparsed` is set when a payload is nested
  // too deeply to be split, or quotes do not yield a readable command word.
  state = { pipeline: 0, unparsed: false },
} = {}) {
  const grammar = shellGrammar(shell, platform)
  const scope = scopeId ?? (state.scopes = (state.scopes || 0) + 1)
  const inCmd = grammar === 'cmd'
  const statements = []
  let words = []
  let owner = ''
  let atStart = true
  let explicitCall = false
  let afterRunner = false
  let runnerValueNext = false
  let cmdContext = inCmd
  // Last interpreter word in the statement, also after a launcher: start /b cmd /c "...".
  let interpreter = ''
  let interpreterOptions = true
  let interpreterValueNext = false
  const finish = () => {
    if (words.length > 0) statements.push(words.map(word => ({ ...word, scope })))
    words = []
    owner = ''
    atStart = true
    explicitCall = false
    afterRunner = false
    runnerValueNext = false
    cmdContext = inCmd
    interpreter = ''
    interpreterOptions = true
    interpreterValueNext = false
  }
  state.pipeline += 1
  const source = String(commandText ?? '')
  // Here-document bodies of this line, read once its statements are done: the body goes to the whole
  // pipeline (cat <<EOF | bash runs it). Programs that only read data leave it data; an interpreter runs it
  // as code, like a -c argument; anything else (a shell, ssh, xargs, a loop) may run it as commands.
  // Commands the shell runs while it expands a word or a here-document body, split once their line is done.
  const expandedCode = []
  const addExpandedCode = (found, nestedShell = 'bash') => {
    if (found === null) state.unparsed = true
    else expandedCode.push(...found.map(code => ({ code, shell: nestedShell })))
  }
  const heredocBodies = []
  const splitNested = (code, nestedShell = 'bash') => {
    if (depth >= MAX_NESTED_DEPTH) { state.unparsed = true; return }
    statements.push(...splitCommandStatements(code, { shell: nestedShell, platform, depth: depth + 1, state }))
    state.pipeline += 1
  }
  const readHeredocs = () => {
    for (const { body, pipeline, expands } of heredocBodies.splice(0)) {
      if (expands) addExpandedCode(commandSubstitutions(body))
      const programs = statements.flat().filter(word => word.pipeline === pipeline && word.isCommand)
        .map(word => commandProgramName(word.token).replace(/\.exe$/, ''))
      if (programs.length > 0 && programs.every(program => HEREDOC_DATA_READERS.has(program))) continue
      const interpreter = programs.find(program => CODE_INTERPRETERS.has(program))
      if (interpreter && programs.every(program => HEREDOC_DATA_READERS.has(program) || CODE_INTERPRETERS.has(program))) {
        // The body is the interpreter's code as written: a literal word, never read through shell quoting.
        statements.push([{ part: `'${body}'`, token: body, owner: interpreter, inCmd: false, grammar: 'literal', isCommand: false, pipeline, scope }])
      } else {
        splitNested(body)
      }
    }
    for (const { code, shell: nestedShell } of expandedCode.splice(0)) splitNested(code, nestedShell)
  }
  for (const { part, start, end, heredoc, hereString, unclosed } of statementParts(source, grammar)) {
    // An unclosed PowerShell block comment or here-string is a parse error: what follows is not read as understood.
    if (unclosed) state.unparsed = true
    if (!part) continue
    if (/^(?:&&|\|\||;|\||&|\n)$/.test(part)) {
      finish()
      if (part === '\n') readHeredocs()
      explicitCall = grammar === 'powershell' && part === '&'
      if (part !== '|') state.pipeline += 1
      continue
    }
    if (heredoc) {
      words.push({ part, token: part, owner, inCmd: cmdContext, grammar, isCommand: false, pipeline: state.pipeline })
      if (heredoc.body) heredocBodies.push({ body: heredoc.body, pipeline: state.pipeline, expands: heredoc.expands })
      continue
    }
    if (hereString) {
      // A here-string is a value; an expandable one (@"...") runs its $( ) subexpressions.
      words.push({ part, token: hereString.body, owner, inCmd: cmdContext, grammar, isCommand: false, pipeline: state.pipeline })
      if (hereString.expands) addExpandedCode(commandSubstitutions(hereString.body, 'powershell'), 'powershell')
      continue
    }
    if (grammar === 'posix' && /["`]/.test(part)) addExpandedCode(wordSubstitutions(part))
    if (grammar === 'powershell' && part.includes('"')) addExpandedCode(wordSubstitutions(part, 'powershell'), 'powershell')
    let text = part
    const literalGroup = !isQuoted(part, grammar) && grammar === 'powershell' ? part.match(LITERAL_GROUP) : null
    if (literalGroup && !atStart) {
      for (const [literal] of literalGroup[1].matchAll(/(["'])(?:(?!\1).)*\1/gs)) {
        words.push({ part: literal, token: unquoteToken(literal), owner, inCmd: cmdContext, isCommand: false, pipeline: state.pipeline })
      }
      continue
    }
    // An unquoted $( inside a word (foo$(rm x)) starts a command too: the text before it stays an argument.
    // In PowerShell any unescaped ( inside a bare word starts a group that runs (foo(rm x), `$(rm x)), with $ or @
    // before it (a$(...), a@(...)) belonging to the group (PowerShell's own parser, checked 2026-11-24).
    const midSubstitution = isQuoted(part, grammar) ? -1
      : grammar === 'posix' ? (/['"`\\]/.test(part.slice(0, Math.max(0, part.indexOf('$(')))) ? -1 : part.indexOf('$('))
        : grammar === 'powershell' ? powershellGroupStart(part) : -1
    // A group of quoted literals runs nothing ($a=@('src/a.txt')): the word stays whole for the splat reader.
    if (midSubstitution > 0 && !(grammar === 'powershell' && LITERAL_GROUP.test(part.slice(midSubstitution)))) {
      const before = part.slice(0, midSubstitution)
      words.push({ part: before, token: before, owner, inCmd: cmdContext, grammar, isCommand: false, pipeline: state.pipeline })
      text = part.slice(midSubstitution)
    }
    // {} is the placeholder of find -exec and xargs -I, not a group.
    if (!isQuoted(text, grammar) && !BRACED_VARIABLE.test(text) && text !== '{}') {
      const opener = text.match(GROUP_OPENER)
      if (opener) {
        text = text.slice(opener[0].length)
        atStart = true
        afterRunner = false
      }
    }
    // PowerShell runs r`m as rm: outside quotes a backtick only makes the next character literal.
    const bareword = grammar === 'powershell' && !isQuoted(text, grammar) && text.includes('`')
    const token = isQuoted(text, grammar) ? unquoteToken(text) : bareword ? text.replace(/`\r?\n/g, '').replace(/`(.)/g, '$1') : text
    const previous = words.length > 0 ? words[words.length - 1] : null
    const nested = isQuoted(part, grammar) && previous?.isCommand && NESTED_COMMAND_RUNNERS.has(commandProgramName(previous.token))
    if (nested && depth >= MAX_NESTED_DEPTH) state.unparsed = true
    if (nested && depth < MAX_NESTED_DEPTH) {
      const nestedShell = interpreter || grammar
      statements.push(...splitCommandStatements(token, { shell: nestedShell, platform, depth: depth + 1, state }))
      state.pipeline += 1
      continue
    }
    const pipeline = state.pipeline
    if (!token) {
      if (atStart && grammar === 'cmd') state.unparsed = true
      if (part) words.push({ part, token: '', owner, inCmd: cmdContext, grammar, isCommand: false, pipeline })
      continue
    }
    if (atStart && afterRunner && (runnerValueNext || !isQuoted(part, grammar))) {
      const runnerValue = runnerValueNext
      runnerValueNext = token.startsWith('-') && !!RUNNER_VALUE_FLAGS[commandProgramName(owner).replace(/\.exe$/, '')]?.test(token)
      if (runnerValue || RUNNER_PREFIX_WORD.test(token)) {
        words.push({ part, token, owner, inCmd: cmdContext, grammar, isCommand: false, pipeline })
        continue
      }
    }
    let isCommand = false
    const program = commandProgramName(commandArgumentValue({ part, token, grammar, inCmd: cmdContext })).replace(/\.exe$/, '')
    const commandPosition = atStart && !(afterRunner && token.startsWith('-'))
    // An interpreter counts unquoted, or quoted where it is run (& 'cmd.exe' /c "..."), not as quoted data.
    const interpreterInvocation = SHELL_INTERPRETERS.has(program) && (commandPosition || invokedVerb({ part, token, owner }, words.length, words))
    if (interpreterInvocation) { interpreter = program; interpreterOptions = true; interpreterValueNext = false }
    if (commandPosition) {
      owner = token
      isCommand = true
      atStart = false
      // Windows has its own timeout (timeout /t 3), which waits and runs nothing.
      afterRunner = COMMAND_RUNNERS.has(commandProgramName(token)) && !(program === 'timeout' && grammar !== 'posix')
      if (afterRunner) atStart = true
      if (SHELL_INTERPRETERS.has(program)) cmdContext = program === 'cmd'
    } else if (interpreter === 'cmd' && /^\/[ck]/i.test(token)) {
      // /c and /k take the raw remainder, not an argv string. cmd removes an outer
      // quote pair before parsing a wrapper such as ""program" "argument"".
      let payload = source.slice(token.length > 2 && !isQuoted(part, grammar) ? start + 2 : end).trimStart()
      if (payload.startsWith('"')) {
        const firstEnd = quotedCommandTokenEnd(payload, 0, 'cmd')
        const firstValue = payload.slice(1, firstEnd - 1)
        const lastQuote = payload.lastIndexOf('"')
        if (firstEnd === payload.length || !firstValue.trim()) {
          payload = payload.slice(1, lastQuote) + payload.slice(lastQuote + 1)
        } else if (payload.indexOf('"', firstEnd) >= 0) {
          // The executable-preservation exception depends on native lookup. Keep
          // the readable form and require approval rather than claiming certainty.
          state.unparsed = true
        }
        // Repeated wrapper pairs are ambiguous to native executable lookup.
        // Retain readable inner commands for safety checks and require review.
        while (payload.startsWith('""') && payload.endsWith('"')) {
          state.unparsed = true
          payload = payload.slice(1, -1)
        }
      }
      words.push({ part, token, owner, inCmd: true, isCommand: false, pipeline })
      finish()
      if (depth >= MAX_NESTED_DEPTH) state.unparsed = true
      else statements.push(...splitCommandStatements(payload, { shell: 'cmd', platform, depth: depth + 1, state }))
      readHeredocs()
      return statements
    } else if (interpreterOptions && !interpreterValueNext && isShellCodeFlag(token, interpreter)) {
      const payload = shellCodePayload(source, end, grammar, interpreter)
      const nestedShell = interpreter
      words.push({ part, token, owner, inCmd: cmdContext, grammar, isCommand: false, pipeline })
      for (const argument of payload.arguments || []) words.push({ part: argument.part, token: unquoteToken(argument.part), owner,
        inCmd: cmdContext, grammar, isCommand: false, pipeline })
      finish()
      if (depth >= MAX_NESTED_DEPTH || payload.missing) state.unparsed = true
      else statements.push(...splitCommandStatements(payload.code, { shell: nestedShell, platform, depth: depth + 1, state }))
      if (payload.rest) statements.push(...splitCommandStatements(payload.rest, { shell, platform, depth, state, scopeId: scope }))
      readHeredocs()
      return statements
    } else if (FIND_EXEC_FLAGS.has(token.toLowerCase()) && commandProgramName(owner) === 'find') {
      // find -exec rm {} ;  runs the word after -exec as a command.
      atStart = true
      afterRunner = false
    }
    if (interpreter && !isCommand && !interpreterInvocation) {
      if (interpreterValueNext) interpreterValueNext = false
      else if (token === '--' || !token.startsWith('-') || /^-file$/i.test(token)) interpreterOptions = false
      else if (/^-(?:o|O|executionpolicy|windowstyle|workingdirectory|inputformat|outputformat)$|^--(?:rcfile|init-file)$/i.test(token)) interpreterValueNext = true
    }
    words.push({ part, token, owner, inCmd: cmdContext, grammar, isCommand, explicitCall: isCommand && explicitCall, pipeline })
    if (isCommand) explicitCall = false
  }
  finish()
  readHeredocs()
  return statements
}

export const DELETE_VERBS = new Set(['remove-item', 'ri', 'rm', 'rmdir', 'rd', 'del', 'erase', 'unlink', 'shred', 'trash',
  'trash-put', 'rimraf'])
export const MOVE_VERBS = new Set(['mv', 'move', 'move-item', 'mi', 'ren', 'rename', 'rename-item', 'rni'])
// Words that run a later word of their statement: call del x, if exist x del x, for ... do del, then rm x.
const CONTROL_WORDS = new Set(['call', 'start', 'if', 'for', 'then', 'else', 'elif', 'do', 'while', 'until'])
const FS_API_RECEIVER = String.raw`\b(?:fs|require\(\s*['"](?:node:)?fs(?:/promises)?['"]\s*\))(?:\.promises)?\.`
export const DELETE_API_PATTERN = new RegExp(String.raw`\]::delete\s*\(|\.delete\(\s*(?:\$true|\))|\bshutil\.rmtree\b|\bos\.(?:remove|unlink|rmdir|removedirs)\b|${FS_API_RECEIVER}(?:rm|rmdir|unlink)(?:sync)?\b|\b(?:rm|rmdir|unlink)sync\(`, 'i')
const MOVE_API_PATTERN = new RegExp(String.raw`\[(?:system\.)?io\.(?:directory|file)\]::move\s*\(|\bshutil\.move\b|\bos\.(?:rename|renames|replace)\b|${FS_API_RECEIVER}rename(?:sync)?\b|\brenamesync\(`, 'i')
export const REMOVAL_API_PATTERN = new RegExp(`${DELETE_API_PATTERN.source}|${MOVE_API_PATTERN.source}`, 'i')
// Programs that delete through a switch: find -delete, rsync --delete, robocopy /MIR /PURGE /MOVE.
const DELETE_SWITCHES = { find: /^-delete$/i, rsync: /^--(?:delete|remove-source-files)/i, robocopy: /^\/(?:mir|purge|move|mov)$/i }

const verbName = (token = '') => commandProgramName(token).replace(/\.exe$/, '')

// The verb a word runs in its statement: as a command (Remove-Item x, & 'Remove-Item' x, ...Management\Remove-Item
// x, cmd /c del x, xargs rm, find -exec rm) or as a bare word after a control word. A path argument or quoted text
// that merely ends in rm or del runs nothing.
export function invokedVerb(word, index, words) {
  if (word.isCommand) return verbName(word.inCmd ? commandArgumentValue(word) : word.token)
  if (word.part !== word.token) return ''
  const bare = word.token.toLowerCase().replace(/\.exe$/, '')
  return [word.owner, words[index - 1]?.token].some((control) => CONTROL_WORDS.has(commandProgramName(control))) ? bare : ''
}

// Programs whose argument is code, where a removal API named without a call (map(os.remove, ...)) still runs.
// Programs that only read their input as data: a here-document fed to them alone runs nothing.
// sed, awk, less and more can run commands, so they are not here.
const HEREDOC_DATA_READERS = new Set(['cat', 'tee', 'head', 'tail', 'wc', 'sort', 'uniq', 'grep', 'egrep', 'fgrep', 'cut',
  'tr', 'base64', 'md5sum', 'sha1sum', 'sha256sum', 'column', 'jq', 'printf', 'echo'])
const CODE_INTERPRETERS = new Set(['python', 'python3', 'py', 'node', 'nodejs', 'deno', 'bun', 'ruby', 'perl', 'php',
  'powershell', 'pwsh'])
const REMOVAL_API_CALL = new RegExp(`(?:${REMOVAL_API_PATTERN.source})\\s*\\(?`, 'gi')

/**
 * True when text calls a removal API: the name followed by an argument list, or any mention inside code an
 * interpreter runs. A name in a search pattern or a commit message (git grep "fs.rename") is only text.
 */
export function hasRemovalApiCall(text = '', { interpreter = false } = {}) {
  for (const match of String(text || '').matchAll(REMOVAL_API_CALL)) {
    if (interpreter || match[0].includes('(')) return true
  }
  return false
}

export function isInterpreterWord(word) {
  return CODE_INTERPRETERS.has(verbName(word.owner))
}

// A removal API call in a word: unquoted code, or a quoted argument that an interpreter runs. A quoted argument of
// another program is data (git grep "fs.unlink(", sed "s/fs.rm(x)/y/").
export function wordCallsRemovalApi(word) {
  const interpreter = isInterpreterWord(word)
  if (word.part !== word.token && /^["']/.test(word.part) && !interpreter) return false
  return hasRemovalApiCall(word.part, { interpreter })
}

// True when a word of a statement deletes: a delete verb, a delete switch of its owner or a delete API call.
export function isDeleteWord(word, index, words) {
  if (DELETE_VERBS.has(invokedVerb(word, index, words))) return true
  if (DELETE_SWITCHES[verbName(word.owner)]?.test(word.token)) return true
  return wordCallsRemovalApi(word)
}

export function hasDeleteInvocation(commandText = '', options = {}) {
  if (hasRemovalApiCall(commandText)) return true
  return splitCommandStatements(commandText, options).some((words) => words.some((word, index) => isDeleteWord(word, index, words)))
}
