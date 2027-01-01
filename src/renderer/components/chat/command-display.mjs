// Splits a command into coloured lines for reading: the shell in its own colours, a script inside it
// in the script's language, and each chained statement on its own line. Only the display changes; the
// text of the tokens, joined, is always the command as it ran.
import { highlightCode } from './composer-highlight.mjs'
import { ensureHighlightLanguage } from '../../syntax/highlighter.mjs'
import { CHAT_SNIPPET_MAX_HIGHLIGHT_CHARS, CHAT_SNIPPET_MAX_HIGHLIGHT_LINES, shouldHighlightBlockText } from './code-block-rendering.mjs'

const POWERSHELL_TEXT = /@['"][ \t]*\r?\n|\$env:|\$_\b|\$LASTEXITCODE\b|\s-(?:eq|ne|like|match)\s|(?:^|[\s|;({])[A-Z][a-z]+-[A-Z][A-Za-z]+\b/u
const PROGRAM_LANGUAGES = [
  [/(?:^|[\s|&;/\\])(?:node|bun|deno|tsx)(?:\.exe)?(?=[\s;|&)]|$)/iu, 'javascript'],
  [/(?:^|[\s|&;/\\])(?:python[\d.]*|py|uv)(?:\.exe)?(?=[\s;|&)]|$)/iu, 'python'],
  [/(?:^|[\s|&;/\\])(?:psql|sqlite3|mysql)(?:\.exe)?(?=[\s;|&)]|$)/iu, 'sql'],
  [/(?:^|[\s|&;/\\])(?:pwsh|powershell)(?:\.exe)?(?=[\s;|&)]|$)/iu, 'powershell'],
  [/(?:^|[\s|&;/\\])(?:bash|sh|zsh)(?:\.exe)?(?=[\s;|&)]|$)/iu, 'bash'],
  [/(?:^|[\s|&;/\\])ruby(?:\.exe)?(?=[\s;|&)]|$)/iu, 'ruby'],
]
// What follows a redirect, or a program that writes the file its arguments name.
const WRITTEN_FILE = />[ \t]*["']?([^\s"'|;<>]*)|\b(?:tee|Set-Content|Out-File|Add-Content)\b([^|;\n]*)/giu
const HERE_STRING = /@(['"])[ \t]*\r?\n[\s\S]*?\r?\n\1@/gu
const HEREDOC = /<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n([\s\S]*?\n)??[ \t]*\2(?=\r?\n|$)/gu
const INLINE_SCRIPT = /(?:^|[\s|&;/\\])(?:node|bun|deno|python[\d.]*|py|pwsh|powershell|bash|sh)(?:\.exe)?(?:[ \t]+-[\w-]+)*?[ \t]+(?:-e|-p|-pe|--eval|-l?c|-Command)[ \t]+(?=['"])/giu
const DIMMED = /hljs-(?:comment|string|regexp|subst|doctag|quote)/u
const BLOCK_OPEN = new Set(['if', 'for', 'while', 'until', 'case', 'select'])
const BLOCK_CLOSE = new Set(['fi', 'done', 'esac'])
const HTML_ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" }

const onWindows = () => typeof navigator !== 'undefined' && /^win/iu.test(navigator.userAgentData?.platform || navigator.platform || '')

/** An unnamed shell is the system's own: PowerShell on Windows, unless the text can only be the other's. */
export function commandShellLanguage(command = '', shell = '', { windows = onWindows() } = {}) {
  if (/pwsh|powershell/iu.test(shell)) return 'powershell'
  if (/\b(?:bash|sh|zsh|wsl)\b/iu.test(shell)) return 'bash'
  if (command.search(HEREDOC) >= 0) return 'bash'
  return windows || POWERSHELL_TEXT.test(command) ? 'powershell' : 'bash'
}

function writtenExtension(context) {
  for (const [, target, args] of context.matchAll(WRITTEN_FILE)) {
    for (const word of (target ?? args).split(/[\s"'<>]+/u)) {
      const extension = word.includes('.') && word.split('.').at(-1).match(/^[a-z\d]+/iu)?.[0]
      if (extension) return extension.toLowerCase()
    }
  }
  return ''
}

/** The language of a script handed to a program or written to a file, else ''. */
function scriptLanguage(context) {
  const extension = writtenExtension(context)
  if (extension) return ensureHighlightLanguage(extension) ? extension : ''
  return PROGRAM_LANGUAGES.find(([pattern]) => pattern.test(context))?.[1] || ''
}

const lineBefore = (text, index) => text.slice(text.lastIndexOf('\n', index - 1) + 1, index)
const lineAfter = (text, index) => text.slice(index).split('\n', 1)[0]

/** Ranges of the command that hold a script: { start, bodyStart, bodyEnd, end, language }. */
function findScripts(text, shellLanguage) {
  const found = []
  if (shellLanguage === 'powershell') {
    for (const match of text.matchAll(HERE_STRING)) {
      const end = match.index + match[0].length
      const bodyStart = text.indexOf('\n', match.index) + 1
      found.push({ start: match.index, bodyStart, bodyEnd: Math.max(bodyStart, end - 2), end, language: scriptLanguage(`${lineBefore(text, match.index)} ${lineAfter(text, end)}`) })
    }
  } else {
    for (const match of text.matchAll(HEREDOC)) {
      const start = text.indexOf('\n', match.index) + 1
      const end = match.index + match[0].length
      const bodyEnd = start + (match[3] || '').length
      found.push({ start, bodyStart: start, bodyEnd, end, language: scriptLanguage(text.slice(text.lastIndexOf('\n', match.index - 1) + 1, start - 1)) })
    }
  }
  const escape = shellLanguage === 'powershell' ? '`' : '\\'
  for (const match of text.matchAll(INLINE_SCRIPT)) {
    const start = match.index + match[0].length
    const quote = text[start]
    let end = start + 1
    while (end < text.length && text[end] !== quote) end += text[end] === escape && quote === '"' ? 2 : 1
    if (end >= text.length) continue
    found.push({ start, bodyStart: start + 1, bodyEnd: end, end: end + 1, language: scriptLanguage(match[0]) })
  }
  found.sort((a, b) => a.start - b.start)
  return found.filter((range, index) => !found.slice(0, index).some((earlier) => range.start < earlier.end))
}

/** Highlighted text as [{ text, className }]. */
function highlightTokens(text, language) {
  if (!text) return []
  const html = language && ensureHighlightLanguage(language) ? highlightCode(text, language) : ''
  if (!html) return [{ text, className: '' }]
  const tokens = []
  const open = []
  for (const part of html.split(/(<[^>]+>)/u)) {
    if (!part) continue
    if (part.startsWith('</')) open.pop()
    else if (part.startsWith('<')) open.push(part.match(/class="([^"]*)"/u)?.[1] || '')
    else tokens.push({ text: part.replace(/&(?:amp|lt|gt|quot|#x27);/gu, (entity) => HTML_ENTITIES[entity]), className: open.at(-1) || '' })
  }
  return tokens.map((token) => token.text).join('') === text ? tokens : [{ text, className: '' }]
}

// The grammar colours a builtin's name anywhere, so `npm test` would read as two commands. Every
// program that starts a statement looks the same, builtin or not.
function wordClass(word, tokenClass) {
  const known = tokenClass === 'hljs-built_in' ? '' : tokenClass
  // A path such as my-file.txt is one word, whatever the grammar sees inside it.
  if (word.argument) return /keyword|number|variable/u.test(known) ? known : ''
  return word.option || !known ? word.className : known
}

/** Where statements end, and which words are the program and its options. */
function scanShell(text, scripts, shellLanguage) {
  const breaks = new Set()
  const words = []
  const escape = shellLanguage === 'powershell' ? '`' : '\\'
  let quote = ''
  let depth = 0
  let atStart = true
  let index = 0
  while (index < text.length) {
    const script = scripts.find((range) => range.start === index)
    if (script) {
      index = script.end
      atStart = false
      continue
    }
    const char = text[index]
    if (char === escape && quote !== "'") { index += 2; continue }
    if (quote) {
      if (char === quote) quote = ''
      index += 1
      continue
    }
    const wordStart = index === 0 || /[\s;|&(){}]/u.test(text[index - 1])
    if (char === '#' && wordStart) {
      const lineEnd = text.indexOf('\n', index)
      index = lineEnd < 0 ? text.length : lineEnd
      continue
    }
    if (char === '"' || char === "'") { quote = char; atStart = false } else if (char === '(' || char === '{') { depth += 1; atStart = true } else if (char === ')' || char === '}') { depth = Math.max(0, depth - 1); atStart = false } else if (char === '\n' || char === '|' || char === '&') atStart = true
    else if (char === ';') {
      atStart = true
      // `;;` ends a branch of a bash case; it is one mark, not two statements.
      if (depth === 0 && text[index - 1] !== ';' && text[index + 1] !== ';') breaks.add(index + 1)
    } else if (wordStart && /[\w./\\~-]/u.test(char)) {
      const word = text.slice(index).match(/^[\w./\\:~+-]+/u)[0]
      const end = index + word.length
      if (shellLanguage === 'bash' && atStart && BLOCK_OPEN.has(word)) depth += 1
      else if (shellLanguage === 'bash' && atStart && BLOCK_CLOSE.has(word)) depth = Math.max(0, depth - 1)
      else if (/^--?[A-Za-z]/u.test(word)) words.push({ start: index, end, className: 'hljs-attr', option: true })
      else if (atStart && text[end] !== '=') words.push({ start: index, end, className: 'hljs-title' })
      else if (!atStart) words.push({ start: index, end, className: '', argument: true })
      // An assignment before a command leaves the next word to be the program.
      if (text[end] === '=') { index = end + 1; while (index < text.length && !/[\s;"']/u.test(text[index])) index += 1; continue }
      atStart = false
      index = end
      continue
    } else if (!/\s/u.test(char)) atStart = false
    index += 1
  }
  return { breaks, words }
}

/**
 * The command as lines of tokens. With `layout`, each chained statement starts a line and the
 * space before it is dropped; without it the lines are exactly the command's own, for a decision about
 * what runs. Then nothing has the colour of a comment or a string: what counts as one is a guess here,
 * and a command written to mislead would look harmless.
 */
export function buildCommandLines(command = '', { shell = '', layout = true } = {}) {
  const text = String(command ?? '').replace(/\r\n/gu, '\n')
  if (!shouldHighlightBlockText(text, { maxChars: CHAT_SNIPPET_MAX_HIGHLIGHT_CHARS, maxLines: CHAT_SNIPPET_MAX_HIGHLIGHT_LINES })) {
    return text.split('\n').map((line) => [{ text: line, className: '' }])
  }
  const shellLanguage = commandShellLanguage(text, shell)
  const scripts = findScripts(text, shellLanguage)
  const { breaks, words } = scanShell(text, scripts, shellLanguage)
  const tokens = []
  let position = 0
  for (const script of [...scripts, null]) {
    const shellEnd = script ? script.start : text.length
    tokens.push(...highlightTokens(text.slice(position, shellEnd), shellLanguage))
    if (!script) break
    tokens.push({ text: text.slice(script.start, script.bodyStart), className: 'hljs-string' })
    const body = text.slice(script.bodyStart, script.bodyEnd)
    tokens.push(...(script.language ? highlightTokens(body, script.language) : [{ text: body, className: 'hljs-string' }]))
    tokens.push({ text: text.slice(script.bodyEnd, script.end), className: 'hljs-string' })
    position = script.end
  }

  const lines = [[]]
  const push = (value, tokenClass) => {
    const className = !layout && DIMMED.test(tokenClass) ? '' : tokenClass
    const last = lines.at(-1).at(-1)
    if (last && last.className === className) last.text += value
    else lines.at(-1).push({ text: value, className })
  }
  let offset = 0
  let wordIndex = 0
  let dropSpace = false
  for (const token of tokens) {
    for (const char of token.text) {
      while (words[wordIndex] && words[wordIndex].end <= offset) wordIndex += 1
      const word = words[wordIndex]
      const inWord = word && offset >= word.start
      if (char === '\n') {
        if (!dropSpace) lines.push([])
        dropSpace = false
      } else if (!(dropSpace && /[ \t]/u.test(char))) {
        if (dropSpace) lines.push([])
        dropSpace = false
        push(char, inWord ? wordClass(word, token.className) : token.className)
      }
      offset += char.length
      if (layout && breaks.has(offset) && text.slice(offset).trim()) {
        // A line break that follows the statement anyway is the break.
        dropSpace = !/^[ \t]*\n/u.test(text.slice(offset))
      }
    }
  }
  return lines
}
