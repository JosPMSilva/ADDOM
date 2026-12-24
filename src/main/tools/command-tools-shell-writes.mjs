import { classifyPathAccess } from './path-guards.mjs'
import { isGitMetadataPath } from './git-metadata-paths.mjs'
import { resolvePathRefForPolicy } from './command-tools-path-refs.mjs'
import { resolveCommandPathStatements } from './command-tools-path-variables.mjs'
import { commandArgumentValue, invokedVerb, quotedCommandTokenEnd, splitCommandStatements, unquoteToken } from './command-tools-statements.mjs'

const CONTENT_WRITERS = new Set(['set-content', 'sc', 'add-content', 'ac', 'clear-content', 'clc', 'out-file', 'tee-object', 'new-item', 'ni', 'touch'])
const COPY_WRITERS = new Set(['copy-item', 'cpi', 'copy', 'cp', 'xcopy', 'move-item', 'mi', 'move', 'mv'])
const DIRECTORY_CHANGES = new Set(['cd', 'chdir', 'set-location', 'sl', 'pushd', 'push-location', 'popd', 'pop-location'])
const PATH_FLAGS = new Set(['-path', '-literalpath', '-filepath', '-destination'])
const VALUE_FLAGS = new Set(['-value', '-encoding', '-filter', '-include', '-exclude', '-erroraction', '-ea', '-itemtype', '-type', '-name'])

// Split redirect operators from raw shell words, before removing quoting/escapes.
// Quoted or escaped '>' is data. Nested payloads already have their own grammar.
function redirectParts(word) {
  const grammar = word.inCmd ? 'cmd' : word.grammar
  const text = word.part
  const parts = []
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '"' || (char === "'" && grammar !== 'cmd')) {
      index = quotedCommandTokenEnd(text, index, grammar) - 1
    } else if (char === (grammar === 'cmd' ? '^' : grammar === 'powershell' ? '`' : '\\')) index += 1
    else if (char === '>' || (char === '<' && grammar !== 'powershell')) {
      if (index > start) parts.push({ part: text.slice(start, index) })
      const writes = char === '>' || text[index + 1] === '>'
      if (text[index + 1] === char || text[index + 1] === '>' || text[index + 1] === '|') index += 1
      if (char === '<' && text[index + 1] === '<') index += 1
      parts.push({ redirect: true, writes })
      start = index + 1
    }
  }
  if (start < text.length) parts.push({ part: text.slice(start) })
  return parts
}

function targetValue(part, word) {
  if (word.inCmd) return commandArgumentValue({ ...word, part })
  const grammar = word.grammar
  let value = ''
  let quote = ''
  for (let index = 0; index < part.length; index += 1) {
    const char = part[index]
    if ((char === '"' || char === "'") && (!quote || quote === char)) {
      if (quote && grammar === 'powershell' && part[index + 1] === char) { value += char; index += 1 }
      else quote = quote ? '' : char
    } else if (quote !== "'" && char === (grammar === 'powershell' ? '`' : '\\') && index + 1 < part.length) {
      if (grammar === 'powershell') value += commandArgumentValue({ ...word, part: part.slice(index, index + 2), token: part.slice(index, index + 2) })
      else if (!quote || /[$`"\\\n]/.test(part[index + 1])) value += part[index + 1]
      else value += char + part[index + 1]
      index += 1
    } else value += char
  }
  return value
}

function splitWriteTargets(words) {
  const argumentsOnly = []
  const targets = []
  let pending = null
  for (const word of words) {
    const parts = redirectParts(word)
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index]
      if (part.redirect) { pending = part; continue }
      if (pending) {
        if (pending.writes && !/^&(?:\d+|-)$/.test(part.part)
          && !(word.grammar === 'powershell' && part.part.toLowerCase() === '$null')) targets.push(targetValue(part.part, word))
        pending = null
      } else if (!parts[index + 1]?.redirect || !/^(?:\d+|&|<)$/.test(part.part)) {
        argumentsOnly.push({ ...word, part: part.part, token: targetValue(part.part, word) })
      }
    }
  }
  return { argumentsOnly, targets, unresolved: !!pending }
}

function writerTargets(words) {
  const targets = []
  for (let index = 0; index < words.length; index += 1) {
    const verb = invokedVerb(words[index], index, words)
    const content = CONTENT_WRITERS.has(verb) && (!words[index].inCmd || verb === 'touch')
    const copy = COPY_WRITERS.has(verb)
    const tee = verb === 'tee' && words[index].grammar === 'posix'
    if (!content && !copy && !tee) continue
    if (['new-item', 'ni'].includes(verb) && words.slice(index + 1).some((word, position, args) => {
      const value = commandArgumentValue(word).toLowerCase()
      return value === '-itemtype:directory' || value === '-type:directory'
        || (['-itemtype', '-type'].includes(value) && commandArgumentValue(args[position + 1] || { part: '', token: '' }).toLowerCase() === 'directory')
    })) continue
    const positional = []
    let named = false
    for (let next = index + 1; next < words.length && !words[next].isCommand; next += 1) {
      const word = words[next]
      const value = commandArgumentValue(word)
      const [flag, inline] = value.split(/:(.*)/s)
      if (PATH_FLAGS.has(flag.toLowerCase())) {
        const target = inline === undefined ? commandArgumentValue(words[++next] || { part: '', token: '' }) : unquoteToken(inline)
        // Copy source paths are reads; only its destination is a write target.
        const values = [target]
        if (inline === undefined && words[next]?.splatParameter) {
          while (words[next + 1]?.splatParameter === words[next].splatParameter) values.push(commandArgumentValue(words[++next]))
        }
        if (!copy || flag.toLowerCase() === '-destination') { targets.push(...values); named = true }
      } else if (copy && (flag === '-t' || flag === '--target-directory' || value.startsWith('--target-directory='))) {
        targets.push(value.includes('=') ? value.slice(value.indexOf('=') + 1) : commandArgumentValue(words[++next] || { part: '', token: '' }))
        named = true
      } else if (VALUE_FLAGS.has(flag.toLowerCase())) { if (inline === undefined) next += 1 }
      else if (!value.startsWith('-') && !(word.inCmd && /^\/[a-z?]+$/i.test(value))) positional.push(value)
    }
    if (!named) targets.push(...(tee ? positional : copy ? positional.slice(-1) : positional.slice(0, 1)))
  }
  return targets
}

// Shared destinations for filesystem and raw-device safety checks.
export function extractShellWriteTargets(commandText, options = {}) {
  const statements = resolveCommandPathStatements(splitCommandStatements(commandText, options))
  const targets = []
  let unresolved = false
  const changesDirectory = statements.some(words => words.some((word, index) => DIRECTORY_CHANGES.has(invokedVerb(word, index, words))))
  for (const words of statements) {
    const redirects = splitWriteTargets(words)
    targets.push(...redirects.targets, ...writerTargets(redirects.argumentsOnly))
    if (redirects.unresolved) unresolved = true
  }
  return { targets, unresolved, changesDirectory }
}

export function analyzeShellWrites(commandText, { shell, projectRoot, resolvedCwd } = {}) {
  const writes = extractShellWriteTargets(commandText, { shell })
  let gitMetadataWrite = false
  let unresolved = writes.unresolved
  for (const target of writes.targets) {
    if (!projectRoot || !target || writes.changesDirectory) { unresolved = true; continue }
    const resolved = resolvePathRefForPolicy(target, { projectRoot, resolvedCwd })
    if (!resolved) { unresolved = true; continue }
    try {
      if (isGitMetadataPath(projectRoot, classifyPathAccess(projectRoot, resolved))) gitMetadataWrite = true
    } catch { unresolved = true }
  }
  return { gitMetadataWrite, unresolved }
}
