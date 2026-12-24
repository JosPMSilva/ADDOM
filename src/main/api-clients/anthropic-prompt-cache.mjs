import { splitProviderTurnContext as splitAnthropicTurnContext } from './provider-turn-context.mjs'
export { splitAnthropicTurnContext }
import { normalizePartType, toStringSafe } from './provider-model-transform-content-utils.mjs'
import { isCheckpointRow, isSummaryRequestRow, isTurnUserMessageContent } from '../../common/chat/turn-user-message.mjs'

// A system row after the conversation has started (a prior-turn note, a notice) stays where it is
// as a user row. Gathered into the system, as the SDK would, each new note changed the system on
// the next turn and with it every cached message after it: round 1 of each turn then read only the
// tools and the stable system, as the prompt caching page says a system change invalidates the
// messages cache.
const LATE_SYSTEM_CONTEXT = 'late_system_context'
const lateSystemRow = message => ({ ...message, role: 'user', addomContext: { ...message.addomContext, kind: LATE_SYSTEM_CONTEXT } })

// Request-wide limit across tools, system and messages.
const ANTHROPIC_MAX_CACHE_BREAKPOINTS = 4
// Last-part types the provider SDK attaches cache_control to, per message role.
const ANTHROPIC_CACHEABLE_LAST_PART_TYPES = Object.freeze({
  user: Object.freeze(['text', 'image', 'file']),
  assistant: Object.freeze(['text', 'tool-call', 'tool-result']),
  tool: Object.freeze(['tool-result']),
})

function roleOf(message = {}) {
  return String(message?.role || '').trim().toLowerCase()
}

function addAnthropicEphemeralCacheControl(providerOptions = undefined) {
  const base = providerOptions && typeof providerOptions === 'object'
    ? providerOptions
    : {}
  const anthropic = base.anthropic && typeof base.anthropic === 'object'
    ? base.anthropic
    : {}
  if (anthropic.cacheControl || anthropic.cache_control) {
    return base
  }
  return {
    ...base,
    anthropic: {
      ...anthropic,
      cacheControl: { type: 'ephemeral' },
    },
  }
}

// The request that opened this turn: the last user message that is not the image
// carrier of a tool result (those follow a tool message) nor a message the user sent
// while the turn was running.
/** A user row that opens a turn: not one added mid-turn (after tool results, or an ADDOM notice) or by a summary request. */
export function isAnthropicTurnOpener(messages = [], index = -1) {
  const kind = messages[index]?.addomContext?.kind
  return roleOf(messages[index]) === 'user'
    && roleOf(messages[index - 1]) !== 'tool'
    && kind !== 'tool_recovery_note'
    && kind !== 'agent_mid_turn_message'
    && kind !== LATE_SYSTEM_CONTEXT
    && !isTurnUserMessageContent(messages[index]?.content)
    && !isSummaryRequestRow(messages[index]) && !isCheckpointRow(messages[index])
}

export function findAnthropicTurnOpenerIndex(messages = []) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (isAnthropicTurnOpener(messages, index)) return index
  }
  return -1
}

// Earlier turns keep their signed thinking: Haiku 5.5 and the Opus 4.5+ / Sonnet 4.6+ models keep
// prior turns' thinking in context, the thinking page recommends passing everything back, and it
// allows omitting prior thinking "but not a block between two that you keep" (read 2026-12-01).
// Earlier tool rounds replay their thinking, so a turn's final reply keeps its own too. Thinking
// without an Anthropic signature (another route's reasoning text) is dropped from earlier turns.
const signedAnthropicThinking = part => {
  // Read each field from either place, so an empty providerOptions.anthropic never hides the metadata.
  const signature = part?.providerOptions?.anthropic?.signature ?? part?.providerMetadata?.anthropic?.signature
  const redactedData = part?.providerOptions?.anthropic?.redactedData ?? part?.providerMetadata?.anthropic?.redactedData
  return typeof signature === 'string' && signature.length > 0
    || typeof redactedData === 'string' && redactedData.length > 0
}
export function dropAnthropicEarlierTurnReasoning(messages = []) {
  const rows = Array.isArray(messages) ? messages : []
  const openerIndex = findAnthropicTurnOpenerIndex(rows)
  if (openerIndex <= 0) return rows
  const next = []
  rows.forEach((message, index) => {
    if (index >= openerIndex || roleOf(message) !== 'assistant' || !Array.isArray(message?.content) || message.addomNativeReplay?.version === 1) {
      next.push(message)
      return
    }
    const content = message.content.filter((part) => normalizePartType(part?.type) !== 'reasoning' || signedAnthropicThinking(part))
    if (content.length === message.content.length) next.push(message)
    else if (content.length > 0) next.push({ ...message, content })
  })
  return next
}

function hasAnthropicCacheControl(providerOptions = undefined) {
  const anthropic = providerOptions?.anthropic
  return !!(anthropic && typeof anthropic === 'object' && (anthropic.cacheControl || anthropic.cache_control))
}

// Counts every place the provider SDK may read a breakpoint from. Over-counting
// is safe; under-counting is not, because the SDK drops the breakpoints past the
// limit in request order, which would drop the newest (most valuable) one.
function countAnthropicCacheBreakpoints(message = {}) {
  let count = hasAnthropicCacheControl(message?.providerOptions) ? 1 : 0
  if (!Array.isArray(message?.content)) return count
  for (const part of message.content) {
    if (hasAnthropicCacheControl(part?.providerOptions)) count += 1
    if (hasAnthropicCacheControl(part?.output?.providerOptions)) count += 1
    if (!Array.isArray(part?.output?.value)) continue
    if (part.output.value.some((entry) => hasAnthropicCacheControl(entry?.providerOptions))) count += 1
  }
  return count
}

function isAnthropicCacheablePart(role = '', part = {}) {
  const type = normalizePartType(part?.type)
  if (!ANTHROPIC_CACHEABLE_LAST_PART_TYPES[role]?.includes(type)) return false
  return type !== 'text' || toStringSafe(part?.text).length > 0
}

// Where a breakpoint can go on this message: 'message' (message-level option,
// applied by the SDK to the last content part), 'part' (on the last part
// itself), or null when the last part cannot carry one (reasoning, approvals,
// empty text). Tool messages use 'part' because consecutive tool messages are
// merged before conversion and only the first one keeps its message options.
function resolveAnthropicCacheBreakpointTarget(message = {}) {
  const role = roleOf(message)
  if (!ANTHROPIC_CACHEABLE_LAST_PART_TYPES[role]) return null
  if (typeof message?.content === 'string') {
    return role !== 'tool' && toStringSafe(message.content) ? 'message' : null
  }
  if (!Array.isArray(message?.content) || message.content.length === 0) return null
  const lastPart = message.content[message.content.length - 1]
  if (!isAnthropicCacheablePart(role, lastPart)) return null
  return role === 'tool' ? 'part' : 'message'
}

function addAnthropicPartCacheBreakpoint(message = {}, partIndex = 0) {
  const content = [...message.content]
  content[partIndex] = {
    ...content[partIndex],
    providerOptions: addAnthropicEphemeralCacheControl(content[partIndex]?.providerOptions),
  }
  return { ...message, content }
}

function addAnthropicMessageCacheBreakpoint(message = {}) {
  const target = resolveAnthropicCacheBreakpointTarget(message)
  if (target === 'message') {
    return { ...message, providerOptions: addAnthropicEphemeralCacheControl(message?.providerOptions) }
  }
  return addAnthropicPartCacheBreakpoint(message, message.content.length - 1)
}

function findAnthropicCacheableMessageIndex(messages = [], fromIndex = messages.length - 1) {
  for (let index = fromIndex; index >= 0; index -= 1) {
    if (resolveAnthropicCacheBreakpointTarget(messages[index])) return index
  }
  return -1
}

// The previous request of this thread ended just before the newest run of
// assistant replies (each tool round and each turn appends one reply after the
// message the last request was cached on).
function findAnthropicPreviousRequestTailIndex(messages = [], fromIndex = messages.length - 1) {
  let index = fromIndex
  while (index >= 0 && roleOf(messages[index]) !== 'assistant') index -= 1
  while (index >= 0 && roleOf(messages[index]) === 'assistant') index -= 1
  return index
}

// Breakpoint 1 sits on the last cacheable message so the whole conversation is
// written and the next tool round or turn reads it. Breakpoint 2 sits on the
// tail of the previous request (where that request's breakpoint 1 was): the
// cache lookup only walks back about 20 content blocks from a breakpoint, so a
// round with many parallel tool calls would otherwise miss the earlier entry.
// Using the previous tail instead of the turn's user message also reads the
// earlier tool rounds of the current turn from cache, not just the turn start.
// A compaction summary or merge request ends with its one-off prompt rows and
// is never extended by a later chat turn: writing a breakpoint on the newly
// appended tail (or on a merge/transcript request) pays Anthropic's 1.25x cache
// write surcharge for zero future reads. A forked summary keeps only the
// previous chat tail breakpoint so it reads the already-cached chat prefix.
function resolveAnthropicConversationBreakpointIndexes(messages = []) {
  const summaryRequest = isSummaryRequestRow(messages.at(-1))
  let end = messages.length - 1
  while (end >= 0 && isSummaryRequestRow(messages[end])) end -= 1
  if (end < 0) return []
  const tailIndex = findAnthropicPreviousRequestTailIndex(messages, end)
  const previousIndex = tailIndex >= 0 ? findAnthropicCacheableMessageIndex(messages, tailIndex) : -1
  if (summaryRequest) return previousIndex >= 0 ? [previousIndex] : []
  const lastIndex = findAnthropicCacheableMessageIndex(messages, end)
  if (lastIndex < 0) return []
  return previousIndex >= 0 && previousIndex !== lastIndex ? [lastIndex, previousIndex] : [lastIndex]
}

function annotateAnthropicConversationCacheControl(messages = [], breakpointBudget = 0, questionPart = null) {
  let remaining = breakpointBudget
  const annotated = [...messages]
  const summaryRequest = isSummaryRequestRow(messages.at(-1))
  for (const index of resolveAnthropicConversationBreakpointIndexes(messages)) {
    if (countAnthropicCacheBreakpoints(annotated[index]) > 0) continue
    if (remaining <= 0) break
    annotated[index] = addAnthropicMessageCacheBreakpoint(annotated[index])
    remaining -= 1
  }
  // The next turn replays this request without its turn context and reads up to here.
  // A one-off summary or merge call has no next turn, so skip writing an opener breakpoint.
  if (!summaryRequest && questionPart && remaining > 0
    && !hasAnthropicCacheControl(annotated[questionPart.index].content[questionPart.partIndex]?.providerOptions)) {
    annotated[questionPart.index] = addAnthropicPartCacheBreakpoint(annotated[questionPart.index], questionPart.partIndex)
  }
  return annotated
}

function toUserContentParts(content) {
  if (Array.isArray(content)) return content
  const text = toStringSafe(content)
  return text ? [{ type: 'text', text }] : []
}

// Appends the turn context after the turn's request and returns where the request
// itself ends, so that point can be cached for the next turn.
function attachAnthropicTurnContext(messages = [], turnContext = '') {
  const openerIndex = findAnthropicTurnOpenerIndex(messages)
  if (!turnContext || openerIndex < 0) return null
  const opener = messages[openerIndex]
  const parts = toUserContentParts(opener.content)
  const rows = [...messages]
  rows[openerIndex] = { ...opener, content: [...parts, { type: 'text', text: turnContext }] }
  const partIndex = parts.length - 1
  const questionPart = partIndex >= 0 && isAnthropicCacheablePart('user', parts[partIndex])
    ? { index: openerIndex, partIndex }
    : null
  return { rows, questionPart }
}

export function annotateAnthropicPromptCacheControl(messages = []) {
  const rows = Array.isArray(messages) ? messages : []
  if (rows.length === 0) return rows

  const start = rows.findIndex(message => roleOf(message) !== 'system')
  const systemMessages = start < 0 ? rows : rows.slice(0, start)
  let nonSystemMessages = start < 0 ? [] : rows.slice(start).map(message => roleOf(message) === 'system' ? lateSystemRow(message) : message)

  const contexts = systemMessages.map(message => splitAnthropicTurnContext(message.content))
  const turnContext = contexts.map(context => context.turnContext).filter(Boolean).join('\n\n')
  const attached = attachAnthropicTurnContext(nonSystemMessages, turnContext)
  if (attached) nonSystemMessages = attached.rows
  const systemRows = []
  const questionPart = attached?.questionPart || null
  const summaryRequest = isSummaryRequestRow(nonSystemMessages.at(-1))
  const cacheStableSystem = !summaryRequest || resolveAnthropicConversationBreakpointIndexes(nonSystemMessages).length > 0
  for (let index = 0; index < systemMessages.length; index++) {
    const message = systemMessages[index]
    const { stable, turnContext } = contexts[index]
    if (stable) {
      systemRows.push({
        ...message,
        content: stable,
        ...(cacheStableSystem && systemRows.length === 0 ? { providerOptions: addAnthropicEphemeralCacheControl(message?.providerOptions) } : {}),
      })
    }
    // Without a request to carry it, the turn context stays in the system, after the cached part.
    if (turnContext && !attached) systemRows.push({ ...message, content: turnContext })
    if (!stable && !turnContext) systemRows.push(message)
  }
  const usedBreakpoints = [...systemRows, ...nonSystemMessages]
    .reduce((total, message) => total + countAnthropicCacheBreakpoints(message), 0)
  return [
    ...systemRows,
    ...annotateAnthropicConversationCacheControl(
      nonSystemMessages,
      ANTHROPIC_MAX_CACHE_BREAKPOINTS - usedBreakpoints,
      questionPart,
    ),
  ]
}
