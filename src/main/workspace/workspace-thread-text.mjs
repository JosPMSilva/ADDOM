import { getDb } from '../memory/db.mjs'
import { MAX_INLINE_TEXT_BYTES } from '../../common/attachments/plain-text-attachment-policy.mjs'

// A chat as plain text, for a message in another chat that mentions it: what the user wrote and the
// replies, without the work in between. It fits the size of a text attachment, newest messages first
// to stay, and says how many earlier ones it leaves out.
const NOTE_BYTES = 512

function speaker(kind) {
  return kind.startsWith('assistant_') ? 'Assistant' : 'User'
}

export function readThreadTextInDb(db, threadId, { maxBytes = MAX_INLINE_TEXT_BYTES } = {}) {
  const thread = db.prepare('SELECT title FROM chat_threads WHERE id = ? AND archived = 0').get(String(threadId || ''))
  if (!thread) return { ok: false, error: 'thread_not_found' }
  const rows = db.prepare(`
    SELECT kind, content FROM chat_events
    WHERE thread_id = ? AND kind IN ('user_message', 'midturn_user_message', 'assistant_message', 'assistant_final')
      AND LENGTH(TRIM(content)) > 0
    ORDER BY event_id DESC
  `).all(String(threadId))
  if (!rows.length) return { ok: false, error: 'thread_empty' }
  const title = String(thread.title || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  let room = maxBytes - NOTE_BYTES - Buffer.byteLength(title)
  const kept = []
  for (const row of rows) {
    const text = `## ${speaker(row.kind)}\n\n${String(row.content).trim()}`
    const size = Buffer.byteLength(text) + 2
    if (size > room) {
      // The newest message alone can be longer than the room: its start is kept.
      if (!kept.length) kept.push(`${Buffer.from(text).subarray(0, room).toString('utf8').replace(/\uFFFD+$/, '')}\n(cut here)`)
      break
    }
    room -= size
    kept.push(text)
  }
  const left = rows.length - kept.length
  const text = [`# Chat: ${title}`, ...(left ? [`(Earlier messages left out: ${left})`] : []), ...kept.reverse()].join('\n\n').concat('\n')
  return { ok: true, title, text }
}

export function readThreadText(threadId) {
  return readThreadTextInDb(getDb(), threadId)
}
