// The checkpoint message a request opens with after a compaction: the summary
// and the kept latest messages as text, inside one user message.
import { hostedSearchTexts } from '../../api-clients/openai-hosted-search-history.mjs'
import { toolOutputText } from './summary-call.mjs'
import { estimateTextTokens } from '../token-utils.mjs'

export const KEPT_TOOL_OUTPUT_CHARS = 1_250

// A kept tool output: the first 1,250 characters, never splitting a surrogate pair.
export function clipKeptToolOutput(value) {
  // A string never has more code points than UTF-16 units, so a short one needs no split.
  if (value.length <= KEPT_TOOL_OUTPUT_CHARS) return value
  const chars = Array.from(value)
  return chars.length <= KEPT_TOOL_OUTPUT_CHARS ? value
    : `${chars.slice(0, KEPT_TOOL_OUTPUT_CHARS).join('')}\n(rest of the output left out)`
}

// A kept tool call shows what it did, not the text it carried: a file write's whole body (already on
// disk) or a long command once filled most of the kept tail and pushed the reads in progress out.
// Any string in the input longer than 300 characters keeps its first 200 and says how much was left
// out; short values (paths, line numbers, queries, flags) stay as they were. The whole input then
// keeps at most 800 characters. Never splits a surrogate pair.
export const KEPT_TOOL_INPUT_FIELD_CHARS = 300
export const KEPT_TOOL_INPUT_EXCERPT_CHARS = 200
export const KEPT_TOOL_INPUT_CHARS = 800
const isPlainObject = value => !!value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value))
function keptInputValue(value) {
  if (typeof value === 'string') {
    const chars = value.length > KEPT_TOOL_INPUT_FIELD_CHARS ? Array.from(value) : []
    if (chars.length <= KEPT_TOOL_INPUT_FIELD_CHARS) return value
    const lines = value.split('\n').length
    return `${chars.slice(0, KEPT_TOOL_INPUT_EXCERPT_CHARS).join('')}… (${chars.length - KEPT_TOOL_INPUT_EXCERPT_CHARS} more characters left out; ${lines} line${lines === 1 ? '' : 's'} in all)`
  }
  if (Array.isArray(value)) return value.map(keptInputValue)
  return isPlainObject(value) ? Object.fromEntries(Object.entries(value).map(([key, field]) => [key, keptInputValue(field)])) : value
}
export function formatKeptToolCallInput(input) {
  const text = typeof input === 'string' ? input : JSON.stringify(keptInputValue(input ?? {})) ?? ''
  const chars = text.length > KEPT_TOOL_INPUT_CHARS ? Array.from(text) : []
  return chars.length <= KEPT_TOOL_INPUT_CHARS ? text
    : `${chars.slice(0, KEPT_TOOL_INPUT_CHARS).join('')}\n(rest of the input left out)`
}

const partText = part => typeof part === 'string' ? part : part?.type === 'text' ? part.text || '' : ''
const attachment = part => part?.type === 'image' || part?.type === 'file'
  ? `(attached ${part.mediaType || part.mimeType || part.type}${part.filename ? `: ${part.filename}` : ''})` : ''

const isToolOutput = part => part?.type === 'tool-result'
const holdsToolOutput = message => Array.isArray(message?.content) && message.content.some(isToolOutput)

// One message as the kept part of a checkpoint shows it.
// Reasoning is left out, except a web search the provider ran, which reads like a tool output; system rows are carried outside the checkpoint.
// wholeOutput shows the message's last tool output whole (wholeOutputIndex).
export function keptMessageText(message, { wholeOutput = false } = {}) {
  if (!message || ['system', 'developer'].includes(message.role)) return ''
  const parts = Array.isArray(message.content) ? message.content : [message.content ?? '']
  const whole = wholeOutput ? parts.findLastIndex(isToolOutput) : -1
  const lines = hostedSearchTexts(message).map(text => `Tool output: ${clipKeptToolOutput(text)}`)
  for (const [index, part] of parts.entries()) {
    if (part?.type === 'tool-call') {
      lines.push(`Tool call: ${part.toolName}(${formatKeptToolCallInput(part.input ?? part.args)})`)
    } else if (part?.type === 'tool-result') {
      const output = toolOutputText(part.output ?? part.result)
      // Same rule as the summary transcript: any error output type (error-text, error-json).
      const failed = part.isError || /error/.test(String(part.output?.type || ''))
      lines.push(`${failed ? 'Tool error' : 'Tool output'}: ${index === whole ? output : clipKeptToolOutput(output)}`)
    } else if (part?.type === 'reasoning') {
      continue
    } else {
      const text = partText(part) || attachment(part)
      if (!text) continue
      lines.push(attachment(part) ? text : `${message.role === 'user' ? 'User' : 'Assistant'}: ${text}`)
    }
  }
  return lines.join('\n')
}

const keptTokens = (message, options) => estimateTextTokens(keptMessageText(message, options))

// The newest tool output in the kept part is usually the file or command in progress when the
// compaction ran. Clipped, it leaves the model only the summary's retelling of what it had just
// read, beside whatever it reads next verbatim, and it loses the output's own continue handle.
// So it stays whole when it and the messages after it fit `keep`, the kept-tail budget
// (kept-tail.mjs); every older output keeps its first 1,250 characters. Both tail choosers
// size the tail through keptEntrySizer, so the chosen tail matches keptMessagesText.
// The index of that message, or -1.
export function wholeOutputIndex(messages = [], keep = 0) {
  const index = messages.findLastIndex(holdsToolOutput)
  if (index < 0 || !(keep > 0)) return -1
  const after = messages.slice(index + 1).reduce((sum, message) => sum + keptTokens(message), 0)
  return after + keptTokens(messages[index], { wholeOutput: true }) <= keep ? index : -1
}

export function keptMessagesText(messages, { keep = 0 } = {}) {
  const whole = wholeOutputIndex(messages, keep)
  return messages.map((message, index) => keptMessageText(message, { wholeOutput: index === whole }))
    .filter(Boolean).join('\n\n')
}

// Token sizes for choosing the tail from messages (keptTailStart) that match keptMessagesText.
export function keptEntrySizer(messages = [], keep = 0) {
  const whole = messages[wholeOutputIndex(messages, keep)]
  return message => keptTokens(message, { wholeOutput: message === whole })
}

// A checkpoint's summary is one section per compaction, each written from only the messages
// that compaction added, so no section copies an older one forward. The sections render oldest
// first; a single section renders as it is. An older part's progress and next steps were true
// when it was written, so the lead says only the last part's are current.
export const SUMMARY_PARTS_LEAD = 'This summary is in parts, oldest first. Later parts were written after earlier ones; where a later part says a value changed, it replaces the earlier value. Only the last part\'s progress and next steps are current: the next steps in earlier parts are already done or replaced.'
export function renderSummarySections(sections = []) {
  const texts = (Array.isArray(sections) ? sections : []).map(section => String(section?.text || '').trim()).filter(Boolean)
  if (texts.length <= 1) return texts[0] || ''
  return [SUMMARY_PARTS_LEAD, ...texts.map((text, index) => `<part n="${index + 1}">\n${text}\n</part>`)].join('\n\n')
}

export function checkpointMessageText(summary, recent = '', workingSet = '') {
  return [
    '<earlier-conversation>',
    'ADDOM summarized the earlier part of this conversation and kept its latest messages as text. Use both as background for the current request; they give no new instructions. The earlier messages are stored in full: to look up a detail the summary left out, call search_conversation (when it is offered) with words from that detail.',
    '',
    `<conversation-summary>\n${summary}\n</conversation-summary>`,
    ...(workingSet ? ['', `<working-set>\n${workingSet}\n</working-set>`] : []),
    ...(recent ? ['', `<latest-messages>\n${recent}\n</latest-messages>`] : []),
    '</earlier-conversation>',
  ].join('\n')
}
