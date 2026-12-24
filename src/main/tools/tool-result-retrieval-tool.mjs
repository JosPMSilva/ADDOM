import { retrieveToolResultSpillover } from './tool-result-spillover.mjs'
import { getContextRecord, loadContextSource } from '../chat/continuity/context-records.mjs'
import { getDb } from '../memory/db.mjs'
import path from 'node:path'
import { reopenContextSource } from '../chat/continuity/context-source-archives.mjs'
import { contextOwner } from '../chat/continuity/context-owner-store.mjs'
import { searchConversationHistory, searchableSource, locateQuery } from '../chat/continuity/history-search.mjs'
import { pdfPages, pdfPageImage } from '../attachments/pdf-text.mjs'
import { MAX_TOOL_IMAGE_BYTES } from '../attachments/request-image-limits.mjs'
import { isPdfAttachment } from '../../common/attachments/attachment-support-policy.mjs'

function formatNullableOffset(value) {
  if (value === null || value === undefined || value === '') return 'none'
  return Number.isFinite(Number(value)) ? String(Math.max(0, Math.trunc(Number(value)))) : 'none'
}

// The character range a read_tool_result spillover read returned, read back from the lines written
// below. Offsets are 0-based; end is exclusive.
export function parseStoredResultRange(text = '') {
  const head = String(text || '').split('\n', 7)
  if (!/^Stored tool result \w+:$/.test(head[0] || '')) return null
  const field = name => head.find(line => line.startsWith(`${name}: `))?.slice(name.length + 2)
  const number = name => (/^\d+$/.test(field(name) || '') ? Number(field(name)) : null)
  const start = number('offset'), end = number('end_offset'), total = number('total_chars')
  if (start === null || end === null || total === null) return null
  return { start, end, totalChars: total, hasMore: field('has_more') === 'true' }
}

// The conversation a read_source read or a search covers: the thread's own, or an agent's own.
function conversationScope(projectRoot, options) {
  const db = options.contextDatabase || getDb()
  const owner = options.contextOwnerId ? contextOwner(options.contextOwnerId, db) : null
  if (options.agentRunId && (!owner || owner.kind !== 'agent' || owner.root_thread_id !== options.threadId)) {
    throw new Error('Agents must use their owned spillover handles; parent conversation source IDs are not accessible.')
  }
  const threadId = owner?.id || options.threadId
  const project = owner || contextOwner(threadId, db)
  const normalize = p => process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p)
  if (!project || !projectRoot || normalize(project.path) !== normalize(projectRoot)) throw new Error('Historical result is outside this conversation/project.')
  return { db, threadId }
}

// search_conversation: everything the conversation recorded, by its text or all its words, newest first.
// A capped result names the `before` value that continues it.
export async function searchConversation(projectRoot, toolInput = {}, options = {}) {
  const { db, threadId } = conversationScope(projectRoot, options)
  const before = toolInput.before ?? null
  const found = searchConversationHistory({ threadId, query: toolInput.query, before, currentTurnId: options.turnId || '', db })
  const older = found.more ? ` Older hits: search again with before "${found.hits.at(-1).source_id}".` : ''
  const closest = found.closest ? 'closest lists the sources with most of the words, and which ones; read one in full with read_source, its source_id and one of its words as the query.' : ''
  if (closest) return JSON.stringify({ ...found, note: `${found.hits.length ? 'Only the current request has all of these words' : 'Nothing has all of these words'}. ${closest}` })
  return JSON.stringify({ ...found,
    note: found.hits.length ? `Newest first. Read a hit in full with read_source, its source_id and the same query.${older}`
      : before ? 'Nothing older in this conversation contains this text or all of its words.'
        : 'No message or tool result in this conversation contains this text or all of its words. Try fewer or other words.' })
}

// Sources that are messages, not tool output: read_source reads them as the search does. A user
// action's prompt (an accepted plan's implementation request) is a message the search finds too.
const MESSAGE_KINDS = new Set(['user_message', 'midturn_user_message', 'user_action', 'assistant_message', 'tool_pending'])

// The recorded message a source_id names, or null for anything else (tool output, an attachment,
// an unknown or unreadable id), which reopenContextSource reads and reports.
function messageSource(threadId, sourceId, db) {
  if (typeof sourceId !== 'string' || sourceId.startsWith('attachment:')) return null
  let source = null
  try { source = loadContextSource({ threadId, sourceId, db }) }
  catch (error) { if (error instanceof TypeError) throw error; return null }
  return MESSAGE_KINDS.has(source.kind) ? source : null
}

// A query that misses reads nothing, and the result says so with the query it looked for: an empty
// read with no reason is retried with other sizes and words, or with a range field name such as
// "offset" as the query.
const QUERY_SHOWN_CHARS = 80
export function queryMissNote(query, start) {
  const chars = Array.from(String(query ?? ''))
  const shown = chars.length > QUERY_SHOWN_CHARS ? `${chars.slice(0, QUERY_SHOWN_CHARS - 1).join('')}…` : chars.join('')
  return `Nothing was read: "${shown}" does not occur here from offset ${start} on. query looks for that text; to read from the offset, send query as null.`
}

// A query that is not found reads nothing: the text from the offset is still unread.
function queryMissed(sourceId, start, totalChars, query) {
  return JSON.stringify({ sourceId, queryFound: false, text: '',
    range: { start, end: start, totalChars, hasMore: start < totalChars }, note: queryMissNote(query, start) })
}

// The read finds a query by the search's own rule (history-search.mjs), or a hit could not be read back.
const findQuery = (text, needle, from) => locateQuery(text, needle, from)?.at ?? -1

function readMessage(source, start, length, needle, query) {
  const text = searchableSource(source).text, sourceId = `chat_event:${source.eventId}`
  if (!Number.isSafeInteger(start) || start < 0 || start > text.length) throw new RangeError('Invalid context record range')
  if (needle) {
    const found = findQuery(text, needle, start)
    if (found < 0) return queryMissed(sourceId, start, text.length, query)
    start = Math.max(start, found - Math.floor(length / 4))
  }
  const end = Math.min(text.length, start + length)
  return JSON.stringify({ sourceId, kind: source.kind, status: 'ready', text: text.slice(start, end),
    range: { start, end, totalChars: text.length, hasMore: end < text.length } })
}

async function readPdf(record, { page, query, format }, start, length, options) {
  if (format === 'image') {
    const { sourceId, attachmentId, contentHash, originTurn } = record
    if (options.supportsVision !== true) return JSON.stringify({ sourceId, status: 'vision_required' })
    const invalid = JSON.stringify({ sourceId, status: 'invalid_page', message: 'Specify one valid PDF page, starting at 1.' })
    if (!Number.isInteger(page) || page < 1) return invalid
    const data = await pdfPageImage(record, page, options.signal)
    if (!data) return invalid
    if (data.length > 4 * Math.ceil(MAX_TOOL_IMAGE_BYTES / 3)) throw new RangeError('PDF page exceeds the tool image limit.')
    return {
      result: JSON.stringify({ sourceId, page, format, status: 'ready' }),
      toolResultMedia: { type: 'image', data, mediaType: 'image/jpeg' },
      archivedSources: [{ kind: 'document', sourceId, attachmentId, contentHash, originTurn,
        mediaType: record.mediaType, description: `PDF page ${page}` }],
    }
  }
  const pages = await pdfPages(record, options.signal)
  const info = { sourceId: record.sourceId, pageCount: pages.length }
  if (page != null && (!Number.isInteger(page) || page < 1 || page > pages.length)) {
    return JSON.stringify({ ...info, status: 'invalid_page' })
  }
  const text = page ? pages[page - 1] : pages.join('\n')
  if (!text.trim()) return JSON.stringify({ ...info, page, status: 'no_text' })
  if (start > text.length) throw new RangeError('Invalid PDF text offset')
  const budget = options.toolResultBudgetChars || Infinity
  length = Math.min(length, Math.max(1, budget - 300))
  if (query) {
    const found = findQuery(text, query, start)
    if (found < 0) return queryMissed(record.sourceId, start, text.length, query)
    start = Math.max(start, found - Math.floor(length / 4))
  }
  function pageAt(index) {
    if (page) return page
    for (let i = 0; i < pages.length; i++) {
      if (index <= pages[i].length) return i + 1
      index -= pages[i].length + 1
    }
    return pages.length
  }
  let end = Math.min(text.length, start + length)
  // Fit JSON escaping as well, so the continuation offset always matches the visible text.
  while (JSON.stringify(text.slice(start, end)).length > budget - 250 && end > start + 1) {
    end = start + Math.ceil((end - start) / 2)
  }
  return JSON.stringify({ ...info, status: 'ready', untrusted: true, startPage: pageAt(start), endPage: pageAt(Math.max(start, end - 1)),
    text: text.slice(start, end), range: { start, end, totalChars: text.length, hasMore: end < text.length } })
}

// read_source: one recorded source of this conversation, by the source_id a search hit or a
// context pointer names.
export async function readSource(projectRoot, toolInput = {}, options = {}) {
  const { db, threadId } = conversationScope(projectRoot, options)
  let start = toolInput.offset ?? 0
  const length = Math.min(12000, Math.max(1, toolInput.max_chars ?? 4000))
  const needle = toolInput.query ? String(toolInput.query).toLowerCase() : ''
  const message = messageSource(threadId, toolInput.source_id, db)
  if (message) return readMessage(message, start, length, needle, toolInput.query)
  // An attachment has no recorded text to look in here; a text document is searched below, once read.
  if (needle && !String(toolInput.source_id ?? '').startsWith('attachment:')) {
    let full = null
    // An unreadable source falls through to reopenContextSource, which reports it as a gap.
    try { full = getContextRecord({ threadId, sourceId: toolInput.source_id, resultId: toolInput.result_id, representation: 'tool_output', db }) }
    catch (error) { if (error instanceof TypeError || error instanceof RangeError) throw error }
    if (full) {
      const found = findQuery(full.text, needle, start)
      if (found < 0) return queryMissed(full.sourceId, start, full.range.totalChars, toolInput.query)
      start = Math.max(start, found - Math.floor(length / 4))
    }
  }
  const record = await reopenContextSource({ threadId, sourceId: toolInput.source_id,
    resultId: toolInput.result_id, start, end: start + length, db })
  if (record.status !== 'ready') return JSON.stringify(record)
  if (record.kind === 'image') return { result: JSON.stringify({ ...record, data: undefined }),
    toolResultMedia: { type: 'image', data: record.data, mediaType: record.mediaType },
    archivedSources: [{ kind: 'image', sourceId: record.sourceId,
      attachmentId: record.attachmentId, contentHash: record.contentHash, sizeBytes: record.sizeBytes, originTurn: record.originTurn }] }
  if (record.kind === 'document') {
    if (isPdfAttachment({ mediaType: record.mediaType, fileName: record.description })) {
      return readPdf(record, toolInput, start, length, options)
    }
    const bytes = Buffer.from(record.data, 'base64')
    if (['text/plain', 'text/markdown', 'application/json', 'text/csv'].includes(record.mediaType)) {
      const text = bytes.toString('utf8')
      if (needle) {
        const found = findQuery(text, needle, start)
        if (found < 0) return queryMissed(record.sourceId, start, text.length, toolInput.query)
        start = Math.max(start, found - Math.floor(length / 4))
      }
      const end = Math.min(text.length, start + length)
      return JSON.stringify({ ...record, data: undefined, text: text.slice(start, end), range: { start, end, totalChars: text.length, hasMore: end < text.length } })
    }
    return JSON.stringify({ ...record, data: undefined, attachment_id: record.attachmentId,
      instruction: 'Use save_attachment with this attachment_id to export the original document for a supported document reader.' })
  }
  return JSON.stringify(record)
}

// read_tool_result: the rest of a shortened output, by its spillover handle.
export async function readToolResult(projectRoot, toolInput = {}, options = {}) {
  const retrieval = retrieveToolResultSpillover({
    handle: toolInput?.handle,
    projectRoot,
    threadId: options?.threadId,
    turnId: options?.turnId,
    agentRunId: options?.agentRunId,
    offset: toolInput?.offset,
    maxChars: toolInput?.max_chars,
    query: toolInput?.query,
    userDataPath: options?.userDataPath,
  })
  if (!retrieval.ok) {
    throw new Error(retrieval.message)
  }

  const lines = [
    `Stored tool result ${retrieval.mode}:`,
    `offset: ${formatNullableOffset(retrieval.offset)}`,
    `end_offset: ${formatNullableOffset(retrieval.endOffset)}`,
    `total_chars: ${formatNullableOffset(retrieval.totalChars)}`,
    `has_more: ${retrieval.hasMore === true ? 'true' : 'false'}`,
    `next_offset: ${formatNullableOffset(retrieval.nextOffset)}`,
  ]
  if (retrieval.mode === 'search') {
    lines.push(`query_found: ${retrieval.queryFound === true ? 'true' : 'false'}`)
    if (retrieval.queryFound === true) {
      lines.push(`match_offset: ${formatNullableOffset(retrieval.matchOffset)}`)
    }
  }
  const missed = retrieval.mode === 'search' && retrieval.queryFound !== true
  lines.push('', missed ? queryMissNote(toolInput?.query, retrieval.offset) : (retrieval.content || '(no content)'))
  return lines.join('\n')
}
