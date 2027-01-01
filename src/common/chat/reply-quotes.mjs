import { splitTrailingBlock } from './page-notes.mjs'

// Passages the user quoted from replies travel in the user's message as one marked block, each with the
// user's note, if any. Quoted lines start with ">" and further lines of a note are indented, so a line
// that starts at the margin is always one of ours.
const OPEN = '<reply_quotes>'
const CLOSE = '</reply_quotes>'
const GUIDE = 'Passages the user quoted from replies in this chat. Lines starting with ">" are the quoted text; "Note:" is what the user says about it.'
const START = `${OPEN}\n${GUIDE}\n`
const END = `\n${CLOSE}`
const NOTE = 'Note: '

export function serializeReplyQuotes(quotes = []) {
  if (!quotes.length) return ''
  return START + quotes.map(({ quote, text = '' }, index) => {
    const lines = quote.replace(/^\n+|\s+$/g, '').split(/\r?\n/).map((line) => `> ${line}`)
    if (text.trim()) lines.push(...`${NOTE}${text.trim()}`.split(/\r?\n/))
    return `${index + 1}. ${lines.join('\n   ')}`
  }).join('\n') + END
}

/** The quotes in a message without page notes, and the message without them. */
export function splitReplyQuotes(message = '') {
  const { block, text } = splitTrailingBlock(message, START, END)
  if (block === null) return { quotes: [], text }
  const quotes = []
  for (const line of block.split('\n')) {
    const first = line.match(/^\d+\. > (.*)$/)
    const current = quotes.at(-1)
    if (first) quotes.push({ quote: [first[1]], note: [] })
    else if (!current) continue
    else if (current.note.length) current.note.push(line.slice(3))
    else if (line.startsWith('   > ')) current.quote.push(line.slice(5))
    else current.note.push(line.slice(3 + NOTE.length))
  }
  return { quotes: quotes.map(({ quote, note }) => ({ quote: quote.join('\n'), text: note.join('\n') })), text }
}
