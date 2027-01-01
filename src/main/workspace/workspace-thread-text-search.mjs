import { getDb } from '../memory/db.mjs'
import { messageAsWritten } from '../../common/chat/message-notes.mjs'

const MIN_QUERY_LENGTH = 2
const MAX_QUERY_LENGTH = 200
const MAX_MATCHING_THREADS = 200
const EXCERPT_BEFORE = 16
const EXCERPT_AFTER = 120

// SQLite's LIKE ignores case for plain letters only, so accented letters are looked up in each case.
function likePatterns(query) {
  const lower = query.toLowerCase()
  const variants = new Set([query, lower, query.toUpperCase(), lower.charAt(0).toUpperCase() + lower.slice(1)])
  return [...variants].map((text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`)
}

// One line of plain words: line breaks and the marks of bold, code and headings are left out.
function plainLine(text) {
  return text.replace(/\*\*|`+|(^|\n)\s*(#{1,6}|[-*>])\s+/g, ' ').replace(/\s+/g, ' ')
}

// The words around the first match, split so the list can mark the match itself.
export function excerptAroundMatch(content, query) {
  const text = String(content || '')
  const at = text.toLowerCase().indexOf(query.toLowerCase())
  if (at < 0) return { before: '', match: '', after: plainLine(text.slice(0, EXCERPT_AFTER)).trim() }
  const from = Math.max(0, at - EXCERPT_BEFORE)
  let before = plainLine(text.slice(from, at)).trimStart()
  if (from > 0) before = `…${before.includes(' ') ? before.slice(before.indexOf(' ') + 1) : before}`
  const end = at + query.length
  return {
    before,
    match: text.slice(at, end).replace(/\s+/g, ' '),
    after: plainLine(text.slice(end, end + EXCERPT_AFTER)).replace(/^ (?=[,.;:!?])/, '').trimEnd(),
  }
}

// Threads whose messages contain the text, each with its newest matching message.
export function searchThreadTextInDb(db, rawQuery) {
  const query = String(rawQuery ?? '').trim().slice(0, MAX_QUERY_LENGTH)
  if (query.length < MIN_QUERY_LENGTH) return []
  const patterns = likePatterns(query)
  const rows = db.prepare(`
    SELECT e.thread_id, t.project_id, e.content, MAX(e.event_id) AS event_id
    FROM chat_events e
    INNER JOIN chat_threads t ON t.id = e.thread_id
    WHERE e.kind IN ('user_message', 'assistant_message', 'assistant_final')
      AND t.archived = 0
      AND (${patterns.map(() => "e.content LIKE ? ESCAPE '\\'").join(' OR ')})
    GROUP BY e.thread_id
    ORDER BY event_id DESC
    LIMIT ${MAX_MATCHING_THREADS}
  `).all(...patterns)
  return rows.map((row) => ({
    threadId: row.thread_id,
    projectId: row.project_id,
    excerpt: excerptAroundMatch(messageAsWritten(row.content), query),
  }))
}

export function searchThreadText(query) {
  return searchThreadTextInDb(getDb(), query)
}
