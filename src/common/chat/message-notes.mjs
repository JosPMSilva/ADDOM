import { serializePageNotes, splitPageNotes } from './page-notes.mjs'
import { serializeReplyQuotes, splitReplyQuotes } from './reply-quotes.mjs'

/** What goes after the user's text: passages quoted from replies, then notes on the browser's page. */
export function serializeMessageNotes(blocks = []) {
  return [
    serializeReplyQuotes(blocks.filter((block) => block?.type === 'reply_quote')),
    serializePageNotes(blocks.filter((block) => block?.type === 'page_note')),
  ].filter(Boolean).join('\n\n')
}

/** A message's quotes, its page notes, and the message without them. */
export function splitMessageNotes(message = '') {
  const { notes, text: rest } = splitPageNotes(message)
  const { quotes, text } = splitReplyQuotes(rest)
  return { quotes, notes, text }
}

/** Opens the hidden message that goes before a question about code selected in the editor. */
export const EDITOR_CONTEXT_MARK = '[Editor Selection Task Context]'

const pageNoteList = (notes) => notes.map((note, index) => `${index + 1}. ${note.text} (${note.elementName})`).join('\n')

/** The message on one line, for lists: a quote reads as “passage” and its note. */
export function messagePreview(message = '') {
  const { quotes, notes, text } = splitMessageNotes(message)
  return [text, ...quotes.flatMap(({ quote, text: note }) => [`“${quote.trim()}”`, note]), pageNoteList(notes)]
    .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
}

/** The message as the user made it, for copying. */
export function messageAsWritten(message = '') {
  const { quotes, notes, text } = splitMessageNotes(message)
  return [
    text,
    ...quotes.map(({ quote, text: note }) => [quote.replace(/^/gm, '> '), note].filter(Boolean).join('\n')),
    pageNoteList(notes),
  ].filter(Boolean).join('\n\n')
}

/** Only the user's own words: no quoted reply, no text of a page. */
export function userWordsOf(message = '') {
  const { quotes, notes, text } = splitMessageNotes(message)
  return [text, ...quotes.map((quote) => quote.text), ...notes.map((note) => note.text)].filter(Boolean).join('\n')
}
