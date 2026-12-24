// Recall: search everything this conversation recorded. Older tool output is
// trimmed from requests and older messages end up in a summary, but the
// originals stay stored; a hit names its source_id, which read_source
// reads in full.
import { getDb } from '../../memory/db.mjs'
import { readContinuitySources, readContinuitySourcesNewestFirst } from './recorded-source-store.mjs'
import { isOperationalSource, summarySourceText } from './context-source-policy.mjs'

export const HISTORY_SEARCH_HITS = 8
// When nothing has every word, this many of the closest sources are returned instead.
const CLOSEST_HITS = 4
const CLOSEST_POOL = 40
const SNIPPET_CHARS = 400
// A tool call's hit carries the start of its result, so a hit on a step shows whether it ran
// and what it returned without a second read.
const RESULT_CHARS = 200
const SEARCHED_KINDS = new Set(['user_message', 'midturn_user_message', 'agent_midturn_message', 'user_action', 'assistant_message', 'tool_pending', 'tool_result', 'tool_result_late'])

const bodyText = body => typeof body === 'string' ? body : Array.isArray(body)
  ? body.map(part => typeof part === 'string' ? part : part?.type === 'text' ? part.text || ''
    : part?.type === 'tool-call' ? `${part.toolName}(${typeof part.input === 'string' ? part.input : JSON.stringify(part.input ?? part.args ?? {})})`
      : part?.type === 'tool-result' ? (typeof part.output?.value === 'string' ? part.output.value : JSON.stringify(part.output ?? part.result ?? ''))
        : '').filter(Boolean).join('\n')
  : body == null ? '' : JSON.stringify(body)

// A search's own calls hold its query word for word, so a search would find every earlier search,
// and itself (its call is recorded before it runs). A search's results hold the snippets of other
// sources, so a later search would find them again there. Both are left out of what a search reads.
const isSearchCall = part => part?.type === 'tool-call' && part.toolName === 'search_conversation'
const isSearchResult = source => source.meta?.toolName === 'search_conversation'

// What a search reads for one source: its model-visible body, original tool
// output included, and the names of its attachments, which a hit lists by
// source_id so an image or document reopens directly. read_source reads a
// message through it too, so a query the search found is found again.
export function searchableSource(source, { leaveOutSearches = false } = {}) {
  const shown = JSON.parse(summarySourceText(source)), archives = shown.archives || []
  const body = leaveOutSearches && Array.isArray(shown.body) ? shown.body.filter(part => !isSearchCall(part)) : shown.body
  const text = [bodyText(body), ...archives.map(p => `(attached ${p.kind}: ${p.description})`)].filter(Boolean).join('\n')
  return { text, attachments: archives.map(p => ({ source_id: p.sourceId, kind: p.kind, description: p.description })) }
}

// The query's words, lowercased, without the quotes and punctuation around them.
const queryWords = query => String(query || '').toLowerCase().split(/\s+/)
  .map(word => word.replace(/^["'`([{]+|["'`)\]},.;:!?]+$/g, '')).filter(Boolean)

/**
 * Where a query is in a text, from `from` on, or null. The whole query word for word wins; otherwise
 * every word of it must be in the text, in any order (the default of SQLite full-text search), and
 * the place is the first one of its longest word. Case does not matter. read_source uses the same rule.
 */
export function locateQuery(text, query, from = 0) {
  const lower = String(text || '').toLowerCase(), needle = String(query || '').toLowerCase()
  if (!needle) return null
  const at = lower.indexOf(needle, from)
  if (at >= 0) return { at, length: needle.length }
  const words = queryWords(needle)
  if (words.length < 2 || words.some(word => !lower.includes(word))) return null
  const longest = words.reduce((a, b) => (b.length > a.length ? b : a))
  const place = lower.indexOf(longest, from)
  return place >= 0 ? { at: place, length: longest.length } : null
}

const toolParts = (source, type) => {
  const content = (source.meta?.contextEvidence || source.meta?.modelHistorySnapshot)?.message?.content
  return Array.isArray(content) ? content.filter(part => part?.type === type && part.toolCallId) : []
}
const clipResult = text => text.length > RESULT_CHARS ? `${text.slice(0, RESULT_CHARS)}…` : text

function snippet(text, at, length) {
  const start = Math.max(0, at - Math.floor((SNIPPET_CHARS - length) / 2)), end = Math.min(text.length, start + SNIPPET_CHARS)
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

// The place in a text where most of the words stand within one snippet of each other.
function densestPlace(text, words) {
  const lower = text.toLowerCase()
  let best = { at: 0, length: 0, count: 0 }
  for (const word of words) {
    const at = lower.indexOf(word), near = lower.slice(Math.max(0, at - SNIPPET_CHARS / 2), at + SNIPPET_CHARS / 2)
    const count = words.filter(other => near.includes(other)).length
    if (count > best.count) best = { at, length: word.length, count }
  }
  return best
}

// Sources that have some of the words, two at least, the closest first. A word few sources have
// says more than one that is everywhere, so it counts for more.
function closestSources(pool, words, seen, sourceCount) {
  const weight = word => Math.log(1 + sourceCount / (seen.get(word) || 1))
  return pool.map(entry => ({ ...entry, score: entry.matched.reduce((sum, word) => sum + weight(word), 0) }))
    .sort((a, b) => b.score - a.score || b.source.eventId - a.source.eventId).slice(0, CLOSEST_HITS)
}

// The event id of `before`: a hit's source_id, with or without its "chat_event:" prefix.
function beforeEventId(before) {
  if (before == null || before === '') return null
  const match = String(before).match(/^(?:chat_event:)?([1-9][0-9]*)$/)
  if (!match) throw new TypeError('before takes the source_id of a search hit, such as chat_event:120')
  return Number(match[1])
}

/**
 * The newest hits first, up to `limit`; `before` (a hit's source_id) continues with the hits older
 * than it. In a long conversation the newest output of a file, a test run or a page is the one
 * usually wanted, and an oldest-first order would hide it behind the limit.
 * When only the current turn's own request has every word, or nothing has, `closest` lists the
 * sources with most of them: a query of many words otherwise finds nothing that is there.
 */
export function searchConversationHistory({ threadId, query, before = null, currentTurnId = '', limit = HISTORY_SEARCH_HITS, db = getDb() } = {}) {
  const needle = String(query || '').toLowerCase()
  if (!needle) throw new TypeError('A search needs query text')
  const hits = [], results = new Map(), awaiting = new Map()
  // Newest first, a tool call's result comes by before the call: a hit on the call takes its start.
  const keepResults = (source, text) => {
    for (const part of toolParts(source, 'tool-result')) if (!results.has(part.toolCallId)) results.set(part.toolCallId, clipResult(text))
  }
  let cursor = beforeEventId(before), unreadable = 0, more = false
  const words = before ? [] : [...new Set(queryWords(needle))], seen = new Map()
  let pool = [], sourceCount = 0, foundEarlier = false
  for (;;) {
    const page = readContinuitySourcesNewestFirst({ threadId, beforeEventId: cursor, limit: 250, db })
    for (const source of page.sources) {
      if (!SEARCHED_KINDS.has(source.kind) || isOperationalSource(source) || isSearchResult(source)) continue
      let text, attachments
      try { ({ text, attachments } = searchableSource(source, { leaveOutSearches: true })) } catch { unreadable++; continue }
      keepResults(source, text)
      const found = locateQuery(text, needle)
      const ownRequest = currentTurnId && source.turnId === currentTurnId && source.kind === 'user_message'
      if (found && !ownRequest) foundEarlier = true
      if (words.length > 2 && !foundEarlier && !ownRequest) {
        const lower = text.toLowerCase(), matched = words.filter(word => lower.includes(word))
        sourceCount++
        for (const word of matched) seen.set(word, (seen.get(word) || 0) + 1)
        if (matched.length > 1) pool.push({ source, text, matched })
        if (pool.length > 2 * CLOSEST_POOL) pool = pool.sort((a, b) => b.matched.length - a.matched.length).slice(0, CLOSEST_POOL)
      }
      if (!found) continue
      if (hits.length === limit) { more = true; break }
      const hit = { source_id: `chat_event:${source.eventId}`, kind: source.kind, turn: source.turnId || '',
        ...(source.meta?.toolName ? { tool: source.meta.toolName } : {}), snippet: snippet(text, found.at, found.length),
        ...(attachments.length ? { attachments } : {}) }
      for (const part of toolParts(source, 'tool-call')) {
        if (hit.result !== undefined) break
        if (results.has(part.toolCallId)) hit.result = results.get(part.toolCallId)
        else awaiting.set(part.toolCallId, hit)
      }
      hits.push(hit)
    }
    if (more || !page.hasMore) break
    cursor = page.nextBeforeEventId
  }
  // A call whose result is newer than `before` was not read: its result follows the call.
  if (awaiting.size) {
    const first = Math.min(...[...awaiting.values()].map(hit => Number(hit.source_id.split(':')[1])))
    for (const source of readContinuitySources({ threadId, afterEventId: first, limit: 250, db }).sources) {
      if (!awaiting.size) break
      if (!SEARCHED_KINDS.has(source.kind) || isOperationalSource(source)) continue
      for (const part of toolParts(source, 'tool-result')) {
        const hit = awaiting.get(part.toolCallId)
        if (!hit) continue
        awaiting.delete(part.toolCallId)
        if (hit.result !== undefined) continue
        try { hit.result = clipResult(searchableSource(source).text) } catch { /* the hit stays without a result */ }
      }
    }
  }
  const closest = foundEarlier ? [] : closestSources(pool, words, seen, sourceCount).map(({ source, text, matched }) => {
    const place = densestPlace(text, matched)
    return { source_id: `chat_event:${source.eventId}`, kind: source.kind, turn: source.turnId || '',
      ...(source.meta?.toolName ? { tool: source.meta.toolName } : {}), words: matched, snippet: snippet(text, place.at, place.length) }
  })
  return { status: 'ready', hits, more, ...(closest.length ? { closest } : {}),
    ...(unreadable ? { unreadableSources: unreadable } : {}) }
}
