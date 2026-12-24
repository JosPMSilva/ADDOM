import crypto from 'node:crypto'
import { flattenProviderInstructionContent, isProjectContextText, PROJECT_CONTEXT_UPDATE_HEADER, splitProviderTurnContext } from './provider-turn-context.mjs'
import { isApplicationNoticeMessage, isCheckpointRow, isSummaryRequestRow, isTurnUserMessageContent, isWakeTurnOpenerMessage } from '../../common/chat/turn-user-message.mjs'
import { isBrowserRuntimeContextMessage } from '../../common/browser-action-evidence.mjs'
import { isHistoryExecutionContext } from '../../common/chat/history-execution-context.mjs'

const isInstruction = (message) => ['system', 'developer'].includes(message?.role)
// The user's instruction files stay an input item: from GPT-6.2 on, the Responses API bills the
// top-level instructions uncached on every request, and an input item is part of the cached prefix.
export const isProjectContextInstruction = (message) => isInstruction(message)
  && isProjectContextText(flattenProviderInstructionContent(message.content))
// A change to those files is recorded as a user-role notice for every provider. OpenAI models rank
// developer items above user text, so a user-role change lost to the developer baseline it replaces
// (live, gpt-6.2-sol, 2026-12-09); it goes as a developer item in the same place.
// Only a row ADDOM recorded as such a change qualifies, never a user message that quotes one: the model
// transform registers the recorded rows (they still carry their record there), and the request
// rewrite, which sees only the serialised items, promotes the items whose text matches one of them.
const recordedUpdateTexts = new Set()
const RECORDED_UPDATE_LIMIT = 1000
const updateTextKey = content => crypto.createHash('sha256').update(flattenProviderInstructionContent(content)).digest('hex')
export function noteRecordedProjectContextUpdates(rows = []) {
  for (const row of rows) {
    if (row?.role !== 'user' || !row?.addomHistory?.projectContext) continue
    const key = updateTextKey(row.content)
    recordedUpdateTexts.delete(key)
    recordedUpdateTexts.add(key)
    if (recordedUpdateTexts.size > RECORDED_UPDATE_LIMIT) recordedUpdateTexts.delete(recordedUpdateTexts.values().next().value)
  }
}
const isProjectContextUpdate = item => item?.role === 'user'
  && flattenProviderInstructionContent(item.content).startsWith(`${PROJECT_CONTEXT_UPDATE_HEADER}\n`)
  && recordedUpdateTexts.has(updateTextKey(item.content))
const TURN_CONTEXT_MARKER = '[ADDOM CURRENT TURN CONTEXT]'
const isTurnContextPart = part => ['text', 'input_text'].includes(part?.type) && String(part.text || '').startsWith(TURN_CONTEXT_MARKER)

// A request without the turn context ADDOM appends to a turn's opening message
// for the prompt cache: the user's own words, as the summary reads them.
export function withoutTurnContext(message) {
  if (message?.role !== 'user' || !Array.isArray(message.content) || !message.content.some(isTurnContextPart)) return message
  return { ...message, content: message.content.filter(part => !isTurnContextPart(part)) }
}
export function usesPromptCacheOptions(modelId = '') {
  return /^gpt-(?:5\.6|6(?:\.\d+)?)-/.test(String(modelId || '').trim().toLowerCase())
}
const isToolImageCarrier = (message) => Array.isArray(message?.content)
  && message.content.some((part) => part?.type === 'image')
  && message.content.every((part) => part?.type === 'image'
    || (part?.type === 'text' && part.text === 'Visual output from the preceding tool result.'))

export function isOpenAINewUserTurn(message, precedingMessage) {
  return message?.role === 'user' && !isBrowserRuntimeContextMessage(message) && !isTurnUserMessageContent(message.content)
    && !isApplicationNoticeMessage(message) && !isSummaryRequestRow(message) && !isCheckpointRow(message)
    && !(precedingMessage?.role === 'tool' && isToolImageCarrier(message))
}

// The row that carries a turn's context: a new user request, or the ADDOM notice that opened a wake
// turn. A wake opener is no new request, so it keeps the stored response chain (isOpenAINewUserTurn).
export function isTurnContextOpener(message, precedingMessage) {
  return isOpenAINewUserTurn(message, precedingMessage) || isWakeTurnOpenerMessage(message)
}

export function prepareOpenAITurnMessages(messages = []) {
  const rows = Array.isArray(messages) ? messages : []
  const contexts = []
  const fields = {}
  const prepared = rows.map(message => {
    if (!isInstruction(message)) return message
    Object.assign(fields, message.addomTurnContext || {})
    const content = message.content
    if (typeof content !== 'string' && (!Array.isArray(content)
      || content.some(part => !['text', 'input_text'].includes(part?.type)))) return message
    const { stable, turnContext } = splitProviderTurnContext(content)
    if (turnContext) contexts.push(turnContext)
    return turnContext ? { ...message, content: stable } : message
  })
  let opener = -1
  for (let index = rows.length - 1; index >= 0; index--) {
    if (isTurnContextOpener(rows[index], rows[index - 1])) { opener = index; break }
  }
  if (opener < 0) return rows
  const message = prepared[opener]
  if (message.addomHistory?.turnContextCaptured) return prepared
  if (contexts.length) fields.hostContext = contexts.join('\n\n')
  const previous = rows.slice(0, opener).findLast(row => row.addomHistory?.turnContextCaptured)?.addomHistory?.turnContextFields || {}
  if (!Object.keys(fields).length && !Object.keys(previous).length) return prepared
  for (const key of Object.keys(previous)) if (!(key in fields)) fields[key] = null
  const changed = Object.fromEntries(Object.entries(fields).filter(([key, value]) => JSON.stringify(previous[key]) !== JSON.stringify(value)))
  const content = Array.isArray(message.content) ? message.content : [{ type: 'text', text: String(message.content || '') }]
  prepared[opener] = { ...message, content: Object.keys(changed).length
    ? [...content, { type: 'text', text: `${TURN_CONTEXT_MARKER}\n${Object.keys(fields).length === 1 && fields.hostContext ? fields.hostContext : JSON.stringify(changed)}` }] : message.content,
    addomHistory: { ...message.addomHistory, requestContent: message.addomHistory?.requestContent ?? message.content,
      turnContextCaptured: true, turnContextFields: fields } }

  return prepared
}

export const isToolResultRow = message => message?.role === 'tool'
  || (Array.isArray(message?.content) && message.content.some(part => part?.type === 'tool-result'))

// Where each prior-turn note goes: after the last row of its own turn and any
// tool results that close it, so a tool batch is never split. A note whose
// turn has no later row stays where it is. Keyed by the index it follows.
export function executionNoteAnchors(rows, { keep = () => true, closes = isToolResultRow } = {}) {
  const lastByTurn = new Map()
  rows.forEach((row, index) => { if (!isInstruction(row) && row?.addomHistory?.turnId) lastByTurn.set(row.addomHistory.turnId, index) })
  const notesAt = new Map()
  for (const [index, row] of rows.entries()) {
    if (!isHistoryExecutionContext(row) || !keep(row) || !(lastByTurn.get(row.addomHistory.turnId) > index)) continue
    let at = lastByTurn.get(row.addomHistory.turnId)
    while (rows[at + 1] && closes(rows[at + 1])) at++
    notesAt.set(at, [...(notesAt.get(at) || []), row])
  }
  return notesAt
}

// GPT-5.6+ read the prompt cache only at message boundaries, so a row that
// changes early in the input costs every boundary after it. A full-input
// request keeps each note with its turn, where a full history places it.
export function placeOpenAIRecordedContext(messages = []) {
  const rows = Array.isArray(messages) ? messages : []
  const notesAt = executionNoteAnchors(rows)
  if (!notesAt.size) return rows
  const moved = new Set([...notesAt.values()].flat())
  return rows.flatMap((row, index) => [...(moved.has(row) ? [] : [row]), ...(notesAt.get(index) || [])])
}

// A one-shot request (a compaction summary) is not sent again, so a write is
// paid at 1.25x and never read. On GPT-5.6+ explicit mode with no breakpoint
// makes no cache writes at all.
export function applyOpenAIPromptCacheWrites(body = {}, openAIContext = {}) {
  if (openAIContext?.cacheWrites !== false || !usesPromptCacheOptions(body.model)) return body
  const unmark = part => {
    if (!part?.prompt_cache_breakpoint) return part
    const next = { ...part }
    delete next.prompt_cache_breakpoint
    return next
  }
  const input = Array.isArray(body.input) ? body.input.map(item => Array.isArray(item?.content)
    && item.content.some(part => part?.prompt_cache_breakpoint) ? { ...item, content: item.content.map(unmark) } : item) : body.input
  return { ...body, prompt_cache_options: { ...body.prompt_cache_options, mode: 'explicit' }, input }
}

// Reusable host instructions stay as leading developer input items rather than
// top-level `instructions`: from GPT-6.2 on, the Responses API appends
// top-level `instructions` after `input` and bills them uncached on every
// request (developers.openai.com prompt-caching & prompt-guidance, 2026-12-09).
// Leaving them at the front of `input` keeps them cached on all Responses
// models and persisted across `previous_response_id` chains. Any per-turn
// context not already moved onto an opener goes into `instructions` so the
// leading developer item stays stable across turns.
export function applyOpenAITurnInstructions(body = {}, openAIContext = null) {
  if (!Array.isArray(body.input)) return body
  const naturalLead = body.input.findIndex(item => !isInstruction(item) || isProjectContextInstruction(item))
  const rawLead = naturalLead < 0 ? body.input.length : naturalLead
  // On chained requests a post-assistant execution-context note can sit at the start of
  // `input`; `instructionCount: 0` leaves it untouched while keeping breakpoints on openers.
  const lead = Number.isInteger(openAIContext?.instructionCount) && openAIContext.instructionCount >= 0
    ? Math.min(rawLead, openAIContext.instructionCount)
    : rawLead
  const system = body.input.slice(0, lead)
  const rest = body.input.slice(lead)
  // Preserve unfamiliar instruction content instead of silently dropping it.
  const canSplitSystem = system.length > 0 && !system.some(item => typeof item.content !== 'string'
    && (!Array.isArray(item.content) || item.content.some(part => !['text', 'input_text'].includes(part?.type))))
  const dynamicContexts = []
  const leading = canSplitSystem
    ? system.flatMap(item => {
      const { stable, turnContext } = splitProviderTurnContext(item.content)
      if (turnContext) dynamicContexts.push(turnContext)
      if (!turnContext) return [item.role === 'developer' ? item : { ...item, role: 'developer' }]
      return stable ? [{ ...item, role: 'developer', content: stable }] : []
    })
    : system
  let changed = leading.length !== system.length || leading.some((item, index) => item !== system[index])
  const mappedRest = rest.map((item, index) => {
    // Keep any leading project-context baseline (ADDOM.md / AGENTS.md) right after host
    // instructions as a developer item across HTTP, WebSocket and background transports.
    if (index === 0 && isProjectContextInstruction(item) && item.role !== 'developer') {
      changed = true
      return { ...item, role: 'developer' }
    }
    if (isProjectContextUpdate(item)) {
      changed = true
      return { ...item, role: 'developer' }
    }
    if (!usesPromptCacheOptions(body.model)) return item
    if (item.role !== 'user' || !Array.isArray(item.content)) return item
    const markerIndex = item.content.findIndex(part => part.type === 'input_text' && part.text?.startsWith(`${TURN_CONTEXT_MARKER}\n`))
    if (markerIndex <= 0) return item
    const content = [...item.content]
    // GPT-5.6+ look up explicit boundaries, not arbitrary prefix intervals.
    // Cache the user's request before its changing runtime context for next turn.
    content[markerIndex - 1] = { ...content[markerIndex - 1], prompt_cache_breakpoint: { mode: 'explicit' } }
    changed = true
    return { ...item, content }
  })
  const nextInstructions = dynamicContexts.length > 0
    ? [body.instructions, ...dynamicContexts].filter(Boolean).join('\n\n')
    : body.instructions
  if (!changed && nextInstructions === body.instructions) return body
  return {
    ...body,
    ...(nextInstructions !== undefined ? { instructions: nextInstructions } : {}),
    input: [...leading, ...mappedRest],
  }
}
