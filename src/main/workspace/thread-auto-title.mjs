import { splitMessageNotes } from '../../common/chat/message-notes.mjs'

// Long enough to fill a wide header; each surface truncates it to its own width and shows the whole title on hover.
const AUTO_THREAD_TITLE_MAX_CHARS = 120
// A longer title stops at its first clause; the start before that break must still say something.
const AUTO_THREAD_TITLE_CLAUSE_CHARS = 60
const AUTO_THREAD_TITLE_MIN_CLAUSE_CHARS = 20
// An opening line about the user's situation ("I'm in Lisbon with binoculars") names nothing to do.
const CONTEXT_OPENER = /^(?:i(?:['’]m| am|['’]ve| have)|we(?:['’]re| are|['’]ve| have)|new project)\b/i
// "In Nightly's settings, add a switch": the opening words only say where, so the title goes on past them.
const PLACE_OPENER = /^(?:in|on|at|for|from|when|while|with|after|before|inside|under)\s/i
const CLAUSE_BREAK = /[,:]\s|\s[(–—-]\s?(?=\S)|[，、：；（]/gu

// A name in quotation marks right after a colon says what the title is about: Build a page: "Around the Sun".
const QUOTED_NAME = /^[:：]\s*(?:"[^"]{2,40}"|“[^”]{2,40}”|„[^“”]{2,40}[“”]|«[^»]{2,40}»|「[^」]{2,40}」)/u

function trimAtWordBoundary(value, maxChars) {
  if (value.length <= maxChars) return value
  const clipped = value.slice(0, Math.max(1, maxChars - 1))
  const boundary = clipped.lastIndexOf(' ')
  return `${(boundary > 20 ? clipped.slice(0, boundary) : clipped).trim()}…`
}

function firstClause(value) {
  if (value.length <= AUTO_THREAD_TITLE_CLAUSE_CHARS) return value
  let skip = PLACE_OPENER.test(value) ? 1 : 0
  for (const { index } of value.matchAll(CLAUSE_BREAK)) {
    if (skip-- > 0) continue
    if (index < AUTO_THREAD_TITLE_MIN_CLAUSE_CHARS) continue
    const name = value.slice(index).match(QUOTED_NAME)?.[0] || ''
    return `${value.slice(0, index).trim()}${name}`
  }
  return value
}

function normalizePromptStart(prompt) {
  let fence = ''
  let context = ''
  for (const raw of String(prompt ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (fence) {
      if (line.startsWith(fence) && !line.slice(fence.length).trim()) fence = ''
      continue
    }
    fence = line.match(/^(`{3,}|~{3,})/)?.[0] || ''
    if (fence) continue

    // A mark inside a name ("Plan a What's that light? page") goes on in small letters.
    for (const part of line.split(/(?<=[.!?])\s+(?!\p{Ll})/u)) {
      const sentence = part
        .replace(/^>\s*/, '')
        .replace(/^#{1,6}\s+/, '')
        .replace(/^(?:@(?:\{[^}]+\}|[A-Za-z0-9._:-]+)(?:[\s,]+|$))+/, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[`*~]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      // Skip only complete introductory phrases. Keep the first actual request, including file names.
      if (!sentence || /^(?:hi|hello|hey|yo|thanks|thank you|quick question)[!?,.\s]*$/i.test(sentence)) continue
      if (!context) {
        if (!CONTEXT_OPENER.test(sentence)) return sentence
        context = sentence
        continue
      }
      // After such an opening, the first question or plain request names the thread, unless it is too
      // short to stand alone ("Can you fix it?").
      const request = removeConversationPrefix(sentence)
      if ((/[?？]$/.test(sentence) || request !== sentence) && request.length >= AUTO_THREAD_TITLE_MIN_CLAUSE_CHARS) return sentence
    }
  }
  return context
}

function removeConversationPrefix(value) {
  let title = value
  const prefixes = [
    /^(?:hi|hello|hey)[,!\s]+/i,
    /^(?:please\s+)?(?:can|could|would) you\s+/i,
    /^please\s+/i,
    /^i need(?: help)?(?: you)?(?: to| with)?\s+/i,
    /^i want(?: you)?(?: to)?\s+/i,
    /^help me(?: to)?\s+/i,
    /^(?:let's|we need to|we should)\s+/i,
  ]
  for (const prefix of prefixes) title = title.replace(prefix, '')
  return title.trim()
}

export function deriveThreadTitleFromPrompt(prompt) {
  const { quotes, notes, text } = splitMessageNotes(prompt)
  const normalized = normalizePromptStart(text.trim() ? text : quotes.find((quote) => quote.text)?.text || notes[0]?.text || quotes[0]?.quote)
  if (!normalized || normalized.startsWith('/')) return ''

  const title = removeConversationPrefix(normalized)
    .split(
      /;|,?\s+(?:and\s+)?then\s+|\s+and\s+(?=(?:read|run|tell|create|add|write|explain|review|fix|implement|test|check|show|summarize|propose)\b)/i,
    )[0]
    .replace(/[.!?]+$/, '')
    .trim()
  if (!title || /^(?:hi|hello|hey|yo|thanks|thank you)[!,.\s]*$/i.test(title)) return ''
  const sentenceCaseTitle = `${title.charAt(0).toUpperCase()}${title.slice(1)}`
  return trimAtWordBoundary(firstClause(sentenceCaseTitle), AUTO_THREAD_TITLE_MAX_CHARS)
}
