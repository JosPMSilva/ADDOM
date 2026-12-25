// OpenAI's own web search runs inside a response, so its calls are output items rather than ADDOM
// tool calls. ADDOM sends its own history on every request, on the plan and on the API key route, so
// every output item has to go back in order (Responses API, conversation state), and the SDK leaves
// these items out. Sending the item back is not enough either: the model then sees only what it searched
// for, even when the item carries its results (checked live, 2026-12-25). So each search, opened page and
// in-page find goes back as its item followed by its results as a tool result, which is also the
// place for text that comes from the web.
//
// In the history a search is a reasoning part: that part already holds an opaque provider value in
// order, is saved with its round and replays only on its own route. `text` is what the model reads.
const MARK = 'addom-web-search-item:'
const RESULTS_INCLUDE = 'web_search_call.results'
const RESULTS_CALL = 'web_search_results'
const SEARCH_CHARS = 6_000
const PAGE_CHARS = 8_000
const MAX_RESULTS = 12

const isSearchItem = item => item?.type === 'web_search_call' && typeof item.id === 'string' && !!item.id
const isOpenedPage = action => action?.type === 'open_page' || action?.type === 'find_in_page'

function clip(text, limit) {
  const chars = text.length > limit ? Array.from(text) : []
  return chars.length <= limit ? text : `${chars.slice(0, limit).join('').trimEnd()}\n(rest left out)`
}

// Result text carries citation codes in private-use characters, link codes and service notes.
function plainResultText(value) {
  return String(value || '')
    .replace(/\uE200.*?\uE201/gsu, '')
    .replace(/[\uE000-\uF8FF]/gu, '')
    .replace(/【\d+†([^】†]*)(?:†[^】]*)?】/gu, '$1')
    .replace(/\[wordlim: \d+\]\s*/gu, '')
    .replace(/^L\d+: ?/gmu, '')
    .replace(/[ \t]+$/gmu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}

function searchText({ action = {}, results = [] }) {
  const found = (Array.isArray(results) ? results : []).filter(result => result?.url || result?.title || result?.snippet)
  if (isOpenedPage(action)) {
    const page = found[0]
    const heading = action.type === 'find_in_page' ? `Searched for "${action.pattern || ''}" in the page` : 'Opened the page'
    return [heading, page?.title, action.url || page?.url, clip(plainResultText(page?.snippet), PAGE_CHARS)].filter(Boolean).join('\n')
  }
  const queries = (action.queries?.length ? action.queries : [action.query]).filter(Boolean).map(query => `"${query}"`)
  const listed = (found.length ? found : (action.sources || []).filter(source => source?.url)).slice(0, MAX_RESULTS)
  const share = Math.floor(SEARCH_CHARS / Math.max(1, listed.length))
  return [`Searched the web for ${queries.join(', ') || '(query not reported)'}`,
    ...listed.map((result, index) => [`${index + 1}. ${result.title || result.url}`, result.title ? result.url : '',
      clip(plainResultText(result.snippet), share)].filter(Boolean).join('\n'))].join('\n\n')
}

function searchHistoryPart({ results, action, ...item }) {
  const { sources, ...kept } = action || {}
  return { type: 'reasoning', text: searchText({ action: { ...kept, sources }, results }),
    providerOptions: { openai: { itemId: item.id, reasoningEncryptedContent: MARK + JSON.stringify({ ...item, action: kept }) } } }
}

export const isHostedSearchPart = part => part?.type === 'reasoning'
  && String(part.providerOptions?.openai?.reasoningEncryptedContent || '').startsWith(MARK)

// A saved search as the SDK has to receive it. Without its id the SDK passes the part through whole;
// with it, a stored conversation would get only a reference, and the results would be lost.
export function hostedSearchRequestPart(part) {
  if (!isHostedSearchPart(part) || !part.providerOptions.openai.itemId) return part
  const openai = { ...part.providerOptions.openai }
  delete openai.itemId
  return { ...part, providerOptions: { ...part.providerOptions, openai } }
}

// The searches of a message for a model that did not run them, since the items replay only on the
// route that made them: a tool call and its results before the message. As text in the message, a
// model took them for its own words and doubted them (checked live, 2026-12-25).
export function hostedSearchToolRows(message) {
  const rows = hostedSearchTexts(message).map((text, index) => ({
    toolCallId: `web_search_${message.addomHistory?.sourceEventId || 0}_${index}`, toolName: RESULTS_CALL, text }))
  return rows.length ? [
    { role: 'assistant', content: rows.map(({ toolCallId, toolName }) => ({ type: 'tool-call', toolCallId, toolName, input: {} })) },
    { role: 'tool', content: rows.map(({ text, ...call }) => ({ type: 'tool-result', ...call, output: { type: 'text', value: text } })) },
  ] : []
}

// The same as plain text, for a model that refuses earlier tool calls without their reasoning.
export function hostedSearchNote(message) {
  const texts = hostedSearchTexts(message)
  return texts.length ? `[Results of web searches made earlier in this conversation]\n\n${texts.join('\n\n')}` : ''
}

// The readable text of every search a history message holds: inline in the running turn, or beside
// the message once it was saved (native-tool-capture.mjs).
export function hostedSearchTexts(message) {
  const saved = message?.addomToolCapture?.native?.parts?.map(row => row.part)
  return (saved || (Array.isArray(message?.content) ? message.content : []))
    .filter(isHostedSearchPart).map(part => String(part.text || '')).filter(Boolean)
}

// Collects a response's reasoning and search items as they finish, in output order.
export function createHostedSearchHistory() {
  const items = []
  return {
    noteItem(item) {
      if (isSearchItem(item) ? item.status === 'completed' : item?.type === 'reasoning') items.push(item)
    },
    // The reasoning parts the SDK returned, with each search back in its place between them.
    arrange(parts = []) {
      if (!items.some(isSearchItem)) return parts
      const placed = items.flatMap(item => isSearchItem(item) ? [searchHistoryPart(item)]
        : parts.filter(part => part?.providerOptions?.openai?.itemId === item.id))
      return [...parts.filter(part => !placed.includes(part)), ...placed]
    },
  }
}

function replayedItems(entry, stored) {
  const content = entry?.type === 'reasoning' ? entry.encrypted_content : null
  if (typeof content !== 'string' || !content.startsWith(MARK)) return [entry]
  const item = JSON.parse(content.slice(MARK.length))
  const { query, url, pattern } = item.action || {}
  return [stored ? { type: 'item_reference', id: item.id } : item,
    { type: 'function_call', call_id: item.id, name: RESULTS_CALL, arguments: JSON.stringify({ query, url, pattern }) },
    { type: 'function_call_output', call_id: item.id, output: (entry.summary || []).map(part => part?.text || '').join('') }]
}

// The request body with every saved search as OpenAI's item (a reference when OpenAI stores the
// conversation) and its results, and with the results of new searches asked for. Same object when
// nothing changes.
export function applyHostedSearchHistory(body) {
  if (!body || typeof body !== 'object') return body
  const include = Array.isArray(body.include) ? body.include : []
  const asks = Array.isArray(body.tools) && body.tools.some(tool => tool?.type === 'web_search') && !include.includes(RESULTS_INCLUDE)
  const input = Array.isArray(body.input) ? body.input.flatMap(entry => replayedItems(entry, body.store !== false)) : body.input
  const replays = Array.isArray(input) && input.length !== body.input.length
  if (!asks && !replays) return body
  return { ...body, ...(replays ? { input } : {}), ...(asks ? { include: [...include, RESULTS_INCLUDE] } : {}) }
}
