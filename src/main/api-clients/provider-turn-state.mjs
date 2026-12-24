import { createHash } from 'node:crypto'
import { findAnthropicTurnOpenerIndex } from './anthropic-prompt-cache.mjs'
import { splitProviderTurnContext } from './provider-turn-context.mjs'
import {
  clearPersistedTurnStateLedgersForTests,
  deletePersistedTurnStateLedgers,
  flushPersistedTurnStateLedgersSync,
  loadPersistedTurnStateLedger,
  resetTurnStateLedgerStoreCacheForTests,
  savePersistedTurnStateLedger,
} from './provider-turn-state-store.mjs'

// Digest of the newest Turn State each OpenAI response chain holds, by the
// response or conversation id a later request continues from.
const chainTurnStates = new Map()
const CHAIN_TURN_STATE_LIMIT = 256
const digest = text => createHash('sha256').update(text).digest('hex')
const chainAnchor = openAIContext => String(openAIContext?.previousResponseId || openAIContext?.conversationId || '').trim()

const textParts = texts => texts.map(text => ({ type: 'text', text }))
const userParts = row => Array.isArray(row?.content) ? row.content : [{ type: 'text', text: String(row?.content ?? '') }]

// Mistral sends a tool result's output as text (its SDK sends any non-text output as JSON).
function withTextInToolResult(row, texts) {
  const content = Array.isArray(row?.content) ? row.content : null
  const resultIndex = row?.role === 'tool' && content ? content.findLastIndex(part => part?.type === 'tool-result') : -1
  if (resultIndex < 0) return null
  const output = content[resultIndex].output || {}
  const value = ['text', 'error-text'].includes(output.type) ? String(output.value ?? '')
    : output.type === 'execution-denied' ? String(output.reason ?? 'Tool call execution denied.')
      : JSON.stringify(output.value)
  const merged = { type: ['error-text', 'error-json'].includes(output.type) ? 'error-text' : 'text', value: [value, ...texts].join('\n\n') }
  return { ...row, content: content.map((part, index) => index === resultIndex ? { ...part, output: merged } : part) }
}

// How each route carries a Turn State copy after the row it follows (placed: row index -> texts).
// OpenAI reads a developer item at that place. Anthropic gets its own user row: its SDK merges
// adjacent user rows, and joining the block to a row would move that row's cache breakpoint onto
// the block. Strict chat templates (the other routes) reject two user rows in a row, so there the
// block joins a user row it follows or precedes; Mistral also rejects a user row right after a
// tool row, so there it joins the tool result.
function shapeTurnStateRows(messages, placed, provider) {
  const after = index => placed.get(index) || []
  if (provider === 'openai' || provider === 'anthropic') {
    const row = text => provider === 'openai' ? developerRow(text) : { role: 'user', content: textParts([text]) }
    return [...after(-1).map(row), ...messages.flatMap((message, index) => [message, ...after(index).map(row)])]
  }
  const rows = [...messages]
  const leading = after(-1)
  const inserts = new Map()
  for (let index = rows.length - 1; index >= -1; index -= 1) {
    const texts = index < 0 ? leading : after(index)
    if (!texts.length) continue
    const row = rows[index]
    const next = rows[index + 1]
    if (row?.role === 'user') rows[index] = { ...row, content: [...userParts(row), ...textParts(texts)] }
    else if (provider === 'mistral' && withTextInToolResult(row, texts)) rows[index] = withTextInToolResult(row, texts)
    else if (next?.role === 'user') rows[index + 1] = { ...next, content: [...textParts(texts), ...userParts(next)] }
    else inserts.set(index, texts)
  }
  const userRow = texts => ({ role: 'user', content: textParts(texts) })
  return [...(inserts.has(-1) ? [userRow(inserts.get(-1))] : []),
    ...rows.flatMap((message, index) => [message, ...(inserts.has(index) ? [userRow(inserts.get(index))] : [])])]
}

// Prefix-cached routes reuse a request only up to its first changed token. The
// per-turn context (brief, memory, terminal counters) moves from the system row
// onto the request that opened this turn, as Anthropic's adapter does, so the
// system row stays the same for the whole conversation. Without such a request
// it stays in the system row.
export function moveTurnContextToOpener(messages = []) {
  if (!Array.isArray(messages)) return messages
  const openerIndex = findAnthropicTurnOpenerIndex(messages)
  if (openerIndex < 0) return messages
  const contexts = []
  const rows = messages.flatMap((message, index) => {
    if (message?.role !== 'system' || index > openerIndex) return [message]
    const { stable, turnContext } = splitProviderTurnContext(message.content)
    if (!turnContext) return [message]
    contexts.push(turnContext)
    return stable ? [{ ...message, content: stable }] : []
  })
  if (contexts.length === 0) return messages
  const index = openerIndex - (messages.length - rows.length)
  const opener = rows[index]
  const parts = Array.isArray(opener.content) ? opener.content : [{ type: 'text', text: String(opener.content ?? '') }]
  rows[index] = { ...opener, content: [...parts, { type: 'text', text: contexts.join('\n\n') }] }
  return rows
}

// The copies of the Turn State a conversation without a provider response chain
// has sent, keyed by thread (and reset on compaction epoch, rewind or a route
// change). Each request is a full replay there, and every route's prompt cache
// reads only a byte-identical prefix. Keeping earlier copies anchored after the
// rows they followed preserves that prefix across rounds, follow-up turns and
// app restarts, while a fresh copy is appended for each new turn or state change.
const turnStateLedgers = new Map()
const TURN_STATE_LEDGER_LIMIT = 64
const ledgerKey = requestContext => {
  const threadId = String(requestContext?.threadId || '').trim()
  const turnId = String(requestContext?.turnId || '').trim()
  return threadId && turnId ? threadId : ''
}
function readTurnStateLedger(key) {
  if (!key) return null
  if (turnStateLedgers.has(key)) return turnStateLedgers.get(key)
  const persisted = loadPersistedTurnStateLedger(key)
  if (persisted) {
    turnStateLedgers.set(key, persisted)
    while (turnStateLedgers.size > TURN_STATE_LEDGER_LIMIT) turnStateLedgers.delete(turnStateLedgers.keys().next().value)
  }
  return persisted
}
// A row's identity across requests: its tool call ids, else its normalized content. Part
// provider options are left out: Anthropic's cache breakpoints move from request to request.
function rowIdentity(message) {
  const parts = Array.isArray(message?.content) ? message.content : []
  const ids = parts.filter(part => ['tool-call', 'tool-result'].includes(part?.type) && part.toolCallId)
    .map(part => `${part.type}:${part.toolCallId}`)
  if (ids.length) return `${message?.role}|${ids.join(',')}`
  const normalizedContent = parts.length > 0 && parts.every(part => part?.type === 'text')
    ? parts.map(part => String(part.text ?? '')).join('')
    : Array.isArray(message?.content)
      ? parts.map(part => part && typeof part === 'object' && 'providerOptions' in part ? { ...part, providerOptions: undefined } : part)
      : (message?.content ?? '')
  return `${message?.role}|${digest(JSON.stringify(normalizedContent))}`
}
const developerRow = text => ({ role: 'developer', content: text })

function occurrenceCountBefore(ids, index, startIndex) {
  const target = ids[index]
  let count = 0
  for (let i = startIndex; i < index; i += 1) {
    if (ids[i] === target) count += 1
  }
  return count
}

function findNthAnchor(ids, anchor, occurrence, startIndex) {
  let seen = 0
  for (let i = startIndex; i < ids.length; i += 1) {
    if (ids[i] !== anchor) continue
    if (seen === occurrence) return i
    seen += 1
  }
  return -1
}

// Every earlier copy goes back after its row. A new copy is appended when a new
// turn starts or when the state that needs one changed (changeKey: the task list
// and read progress leave it out, since their own tool results report them). A
// missing or shifted row (compaction, rewind, or pruned head) keeps only the
// surviving aligned prefix; re-anchoring on the current tail replaces in place.
function placeChainlessTurnState(messages, text, changeKey, turnId, copies, provider, { replay = false } = {}) {
  const ids = messages.map(rowIdentity)
  const lead = messages.findIndex(row => !['system', 'developer'].includes(row?.role))
  const minAnchor = lead < 0 ? messages.length : lead
  const anchors = []
  for (const copy of copies) {
    const at = findNthAnchor(ids, copy.anchor, copy.occurrence ?? 0, minAnchor)
    const expectedOffset = Number.isInteger(copy.offset) ? copy.offset : null
    const actualOffset = at - minAnchor
    const actualPrev = at > minAnchor ? ids[at - 1] : ''
    if (
      at < 0
      || (anchors.length > 0 && at <= anchors.at(-1))
      || (expectedOffset !== null && actualOffset !== expectedOffset)
      || (typeof copy.prevAnchor === 'string' && actualPrev !== copy.prevAnchor)
    ) {
      break
    }
    anchors.push(at)
  }
  const lastIndex = messages.length - 1
  const hashedChangeKey = digest(String(changeKey || ''))
  const fresh = {
    anchor: ids.at(-1) ?? '',
    occurrence: lastIndex >= minAnchor ? occurrenceCountBefore(ids, lastIndex, minAnchor) : 0,
    offset: lastIndex >= minAnchor ? lastIndex - minAnchor : 0,
    prevAnchor: lastIndex > minAnchor ? ids[lastIndex - 1] : '',
    text,
    changeKey: hashedChangeKey,
    turnId,
  }
  const shape = (kept, extra) => {
    const placed = new Map()
    kept.forEach((copy, n) => placed.set(anchors[n], [...(placed.get(anchors[n]) || []), copy.text]))
    if (extra) placed.set(lastIndex, [...(placed.get(lastIndex) || []), extra])
    return shapeTurnStateRows(messages, placed, provider)
  }
  const base = copies.slice(0, anchors.length)
  // A replay places the copies it finds and adds none: a missing row means the request is no
  // longer the one those copies were sent with.
  if (replay) return { messages: shape(base, ''), copies }
  if (!base.length) return { messages: shape([], text), copies: [fresh] }
  const tail = base.at(-1)
  const tailAnchor = anchors.at(-1)
  const unchangedInTurn = tail.turnId === turnId && tail.changeKey === hashedChangeKey
  const identicalAtTail = tailAnchor === lastIndex && tail.text === text
  if (unchangedInTurn || identicalAtTail) return { messages: shape(base, ''), copies: base }
  if (tailAnchor === lastIndex) {
    const prefix = base.slice(0, -1)
    return { messages: shape(prefix, text), copies: [...prefix, fresh] }
  }
  return { messages: shape(base, text), copies: [...base, fresh] }
}

// The block goes after the rows, behind the cache breakpoints the adapter set,
// shaped for the route (shapeTurnStateRows). A request that continues an OpenAI
// chain already holding the same block sends nothing, so the stored chain keeps
// one copy per change, not per round. Without a chain (every other route, and
// OpenAI without one), earlier copies stay where they were sent across rounds
// and follow-ups, and a round whose state needs no new copy appends nothing.
// Placing reads the copies; only a request that is sent records them
// (record: true), so a measured request matches the one sent.
// OpenAI and Anthropic split the turn context in their own adapters; the
// other routes get it moved here, at the same step on every dispatch path.
export function appendTurnStateMessage(messages = [], turnState = '', providerId = '', openAIContext = null,
  { requestContext = null, record = false } = {}) {
  if (!Array.isArray(messages)) return messages
  const text = String(turnState || '').trim()
  const provider = String(providerId || '').trim().toLowerCase()
  const chain = provider === 'openai' ? chainAnchor(openAIContext) : ''
  if (chain) return !text || chainTurnStates.get(chain) === digest(text) ? messages : [...messages, developerRow(text)]
  const rows = provider === 'openai' || provider === 'anthropic' ? messages : moveTurnContextToOpener(messages)
  // A compaction summary forked from the chat's request (turnStateReplay) sends the copies that
  // request carried, where it carried them, so its prefix stays the chat's: no new copy, and
  // nothing recorded.
  if (requestContext?.turnStateReplay === true) return replayTurnStateCopies(rows, requestContext, provider)
  if (!text) return rows
  const key = ledgerKey(requestContext)
  if (!key) return shapeTurnStateRows(rows, new Map([[rows.length - 1, [text]]]), provider)
  // A new checkpoint (epoch) or another route starts over: copies placed before it are not kept.
  const epoch = String(requestContext?.turnStateEpoch || '')
  const turnId = String(requestContext?.turnId || '').trim()
  const ledger = readTurnStateLedger(key)
  const kept = ledger?.epoch === epoch && ledger?.provider === provider ? ledger.copies : []
  const placed = placeChainlessTurnState(rows, text, String(requestContext?.turnStateChangeKey || text), turnId, kept, provider)
  if (record) {
    const nextLedger = { epoch, provider, copies: placed.copies }
    turnStateLedgers.delete(key)
    turnStateLedgers.set(key, nextLedger)
    while (turnStateLedgers.size > TURN_STATE_LEDGER_LIMIT) turnStateLedgers.delete(turnStateLedgers.keys().next().value)
    savePersistedTurnStateLedger(key, nextLedger)
  }
  return placed.messages
}

function replayTurnStateCopies(rows, requestContext, provider) {
  const key = ledgerKey(requestContext)
  const ledger = readTurnStateLedger(key)
  if (!ledger?.copies?.length || ledger.provider !== provider) return rows
  const epoch = String(requestContext?.turnStateEpoch || '')
  if (epoch !== ledger.epoch) return rows
  const last = ledger.copies.at(-1)
  return placeChainlessTurnState(rows, last.text, last.changeKey, last.turnId, ledger.copies, provider, { replay: true }).messages
}

export function deleteTurnStateLedgersForThreads(threadIds = []) {
  const ids = (Array.isArray(threadIds) ? threadIds : [threadIds])
    .map((value) => String(value || '').trim())
    .filter(Boolean)
  for (const id of ids) turnStateLedgers.delete(id)
  return deletePersistedTurnStateLedgers(ids)
}

// Called once the provider returns a response id: that chain now holds the
// block, sent or carried. A server-side compaction may have folded it away,
// so the next request sends it again.
export function recordChainTurnState(turnState = '', meta = null) {
  const text = String(turnState || '').trim()
  if (!text || !meta) return
  const ids = [meta.responseId, meta.conversationId].map(id => String(id || '').trim()).filter(Boolean)
  const compacted = meta.autoCompactionApplied === true || meta.autoCompactionIds?.length > 0
  for (const id of ids) {
    chainTurnStates.delete(id)
    if (!compacted) chainTurnStates.set(id, digest(text))
  }
  while (chainTurnStates.size > CHAIN_TURN_STATE_LIMIT) chainTurnStates.delete(chainTurnStates.keys().next().value)
}

// The earlier copies a conversation's next request carries, for its token estimate.
export function keptTurnStateText(requestContext = null) {
  const key = ledgerKey(requestContext)
  if (!key) return ''
  const ledger = readTurnStateLedger(key)
  if (!ledger) return ''
  const epoch = requestContext?.turnStateEpoch
  if (epoch !== undefined && String(epoch || '') !== ledger.epoch) return ''
  return (ledger.copies || []).map(copy => copy.text).join('\n')
}

export function __resetChainTurnStatesForTests() {
  chainTurnStates.clear()
  turnStateLedgers.clear()
  clearPersistedTurnStateLedgersForTests()
}

export function __simulateTurnStateProcessRestartForTests() {
  flushPersistedTurnStateLedgersSync()
  chainTurnStates.clear()
  turnStateLedgers.clear()
  resetTurnStateLedgerStoreCacheForTests()
}

// The renderer runs once per dispatch, so each request and round reads the
// plan state as it is now. A renderer may name the part of its text that
// needs a new copy when it changes (renderer.lastChangeKey).
export function withRenderedTurnState(options = {}) {
  if (typeof options?.renderTurnState !== 'function') return options
  const turnState = String(options.renderTurnState() || '').trim()
  const changeKey = String(options.renderTurnState.lastChangeKey || '')
  const epoch = String(options.renderTurnState.lastEpoch || '')
  return turnState ? { ...options, requestContext: { ...options.requestContext, turnState,
    ...(changeKey ? { turnStateChangeKey: changeKey } : {}), turnStateEpoch: epoch } } : options
}
