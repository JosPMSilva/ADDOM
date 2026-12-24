import { unified } from 'unified'
import remarkParse from 'remark-parse'
import { APPLICATION_NOTICE_KIND } from '../../common/chat/turn-user-message.mjs'

const markdown = unified().use(remarkParse)

// Hold only text that can still become a call shape textualToolCallName accepts: an offered tool's
// name, an optional "(" and an object with a key; or an object that opens with a "name", "tool",
// "toolName" or "function" key. Any other brace (LaTeX, code, sets) streams at once. Once a call
// shape is confirmed, hold the rest without rescanning each token; decide from Markdown at settle.
const CALL_OBJECT_KEYS = ['"name"', '"tool"', '"toolName"', '"function"']

function objectCallState(rest) {
  const key = rest.replace(/^\s+/, '')
  if (/^"(?:name|tool|toolName|function)"\s*:/.test(key)) return 'confirmed'
  const keyEnd = key.indexOf('"', 1) + 1
  const partial = !key || CALL_OBJECT_KEYS.some(name => name.startsWith(key)
    || (keyEnd === name.length && key.startsWith(name) && !key.slice(keyEnd).trim()))
  return partial ? 'partial' : ''
}

function namedCallState(rest) {
  if (/^\s*(?:\(\s*)?\{\s*(?:["'][^"']+["']|[A-Za-z_]\w*)\s*:/.test(rest)) return 'confirmed'
  return /^\s*(?:\(\s*)?(?:\{\s*(?:["'][^"']*["']?|[A-Za-z_]\w*)?\s*)?$/.test(rest) ? 'partial' : ''
}

export function possibleTextToolSuffix(text, toolNames) {
  let start = -1, confirmed = false
  const consider = (index, state) => {
    if (state && (start < 0 || index < start)) { start = index; confirmed = state === 'confirmed' }
  }
  for (const match of text.matchAll(/\{/g)) {
    consider(match.index, objectCallState(text.slice(match.index + 1)))
    if (start >= 0) break
  }
  for (const match of text.matchAll(/\b[A-Za-z_]\w*/g)) {
    if (start >= 0 && match.index > start) break
    const rest = text.slice(match.index + match[0].length)
    if (!rest && toolNames.some(name => name.startsWith(match[0]))) consider(match.index, 'partial')
    else if (toolNames.includes(match[0])) consider(match.index, namedCallState(rest))
  }
  return { start, confirmed }
}

function closingBrace(text, start) {
  let depth = 0, quote = '', escaped = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '{') depth += 1
    else if (char === '}' && --depth === 0) return index
  }
  return -1
}

// Recognize only a trailing call-shaped object for an offered tool. Code and
// inline examples are data. Never parse this into an executable tool call.
export function textualToolCallName(text, tools = {}) {
  const source = String(text || '')
  const protectedRanges = [], stack = [markdown.parse(source)]
  while (stack.length) {
    const node = stack.pop()
    if (['code', 'inlineCode', 'link', 'image'].includes(node.type)) {
      protectedRanges.push([node.position.start.offset, node.position.end.offset])
    } else stack.push(...(node.children || []))
  }
  const protectedAt = offset => protectedRanges.some(([start, end]) => offset >= start && offset < end)
  const namedCall = /\b([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(\s*)?\{/g
  for (const match of source.matchAll(namedCall)) {
    if (!Object.hasOwn(tools, match[1]) || protectedAt(match.index)) continue
    const start = match.index + match[0].lastIndexOf('{')
    if (!/^\s*(?:["'][^"']+["']|[A-Za-z_]\w*)\s*:/.test(source.slice(start + 1))) continue
    const end = closingBrace(source, start)
    if (end < 0 || /^\s*\)?\s*[.;]?\s*$/.test(source.slice(end + 1))) return match[1]
  }
  for (const match of source.matchAll(/\{(?=\s*"(?:name|tool|toolName|function)"\s*:)/g)) {
    if (protectedAt(match.index)) continue
    const end = closingBrace(source, match.index)
    if (end < 0) {
      const partial = source.slice(match.index)
      const name = /^\{\s*"(?:name|tool|toolName)"\s*:\s*"([A-Za-z_]\w*)"/.exec(partial)?.[1]
      if (name && Object.hasOwn(tools, name) && /"(?:arguments|input|parameters)"\s*:/.test(partial)) return name
      continue
    }
    if (source.slice(end + 1).trim()) continue
    try {
      const value = JSON.parse(source.slice(match.index, end + 1))
      const call = value.function || value
      const name = call.name || call.tool || call.toolName
      if (Object.hasOwn(tools, name) && ['arguments', 'input', 'parameters'].some(key => Object.hasOwn(call, key))) return name
    } catch { /* Ordinary prose is not repaired into JSON. */ }
  }
  return ''
}

export function repairOllamaTextToolCall({ streamResult, providerId, loop, history, commitFailureTurn,
  send, sendTurnState, persistTimelineEvent }) {
  const name = streamResult.textualToolCallName
  if (providerId !== 'ollama' || !name) return null
  if (loop?.cancelled) return { shouldBreakRoundLoop: true }
  if (loop && !loop.textualToolCallRepairUsed) {
    loop.textualToolCallRepairUsed = true
    history.push({ role: 'user', addomHistory: { kind: APPLICATION_NOTICE_KIND }, content: `[ADDOM tool protocol correction, not a new user request] Your last response wrote ${name} as text; no action was executed from that text. Use the structured tool-calling mechanism for ${name} if it is still needed, subject to normal policy and approval. Keep the user's requested answer language. Do not repeat tool-call syntax or local paths as an answer. If you cannot call it, explain that it was not executed.` })
    return { shouldBreakRoundLoop: false, toolCalls: [] }
  }
  const message = 'The model wrote a tool call as text again. ADDOM did not execute that text. Retry or choose another model.'
  if (typeof commitFailureTurn === 'function') commitFailureTurn({ message, reason: 'textual_tool_call' })
  else {
    persistTimelineEvent('chat_error', { role: 'system', content: message, meta: { reason: 'textual_tool_call' } })
    send('chat:error', { message })
    sendTurnState('completed', { status: 'error', reason: 'textual_tool_call' })
  }
  return { shouldBreakRoundLoop: true }
}
